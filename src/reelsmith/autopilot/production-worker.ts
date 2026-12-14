import * as os from 'os';
import { AnimationQualityGate } from '../../story/animation-quality-gate.js';
import { TrendSynthesizer } from '../engine/trend-synthesizer.js';
import { escapeHtml } from '../bot/telegram-bot.js';
import type { ProductionPayload } from '../trends/content-strategist.js';
import { query, recordCost, spentThisMonth, spentToday, transaction } from '../trends/trend-database.js';
import { AUTOPILOT } from './config.js';
import { DeferJob, jobQueue, QueueJob } from './job-queue.js';
import { notify } from './notifier.js';
import { saveVideo } from './video-store.js';

const PRODUCTION_LOCK_MIN = 60;
/** Serializes the concurrency-cap and budget checks with the claim/charge they guard, across all instances. */
const PRODUCE_LOCK_KEY = 724003;

export type ProductionStage =
  | 'queued' | 'script' | 'voiceover' | 'audio_sync' | 'video_generation' | 'rendering' | 'quality_check' | 'saving' | 'draft_ready';

/** Records the stage the job is really in; there is no percentage because no provider reports one. */
export async function setStage(id: string, stage: ProductionStage): Promise<void> {
  await query(
    `UPDATE production_jobs SET stage = $2, stage_history = stage_history || $3::jsonb, updated_at = now() WHERE id = $1`,
    [id, stage, JSON.stringify([{ stage, at: new Date().toISOString() }])]
  );
}

function tomorrow(): Date {
  return new Date(Date.now() + 24 * 3600_000);
}

/**
 * Takes one queued production job and runs it through the existing clone pipeline
 * (TrendSynthesizer.produceClone: Gemini plan -> voiceover -> Veo clips -> Remotion), then the
 * existing AnimationQualityGate. Only a video that passes the gate becomes a draft.
 */
export class ProductionWorker {
  constructor(private readonly synthesizer = new TrendSynthesizer()) {}

  /** Returns true if a job was processed. */
  async runOnce(): Promise<boolean> {
    const job = await transaction(async c => {
      await c.query('SELECT pg_advisory_xact_lock($1)', [PRODUCE_LOCK_KEY]);
      if ((await jobQueue.countRunning('produce')) >= AUTOPILOT.maxConcurrentProductions) return null;
      return jobQueue.claim<{ productionJobId: string }>('produce', PRODUCTION_LOCK_MIN);
    });
    if (!job) return false;
    activeJobs.add(job);
    try {
      await this.process(job);
      await jobQueue.complete(job);
    } catch (err: any) {
      if (err instanceof DeferJob) {
        await jobQueue.release(job, err.until, err.message);
      } else {
        const id = job.payload.productionJobId;
        const outcome = await jobQueue.fail(job, err.message);
        if (outcome === 'lost') {
          console.warn(`[Production] Job #${id} lock was taken over by another worker; leaving it to that worker.`);
          return true;
        }
        const dead = outcome === 'dead';
        await query(`UPDATE production_jobs SET status = $2, error = $3, updated_at = now() WHERE id = $1`, [id, dead ? 'failed' : 'queued', err.message]);
        await notify(
          `❌ <b>Production job #${id} ${dead ? 'failed permanently' : `failed (attempt ${job.attempts}/${job.max_attempts}), will retry`}</b>\n${escapeHtml(err.message.slice(0, 500))}`,
          'production',
          { level: 'error', refType: 'job', refId: id }
        );
      }
    } finally {
      activeJobs.delete(job);
    }
    return true;
  }

  private async process(job: QueueJob<{ productionJobId: string }>): Promise<void> {
    const id = job.payload.productionJobId;
    const [row] = await query<{ status: string; channel: ProductionPayload['channel']; payload: ProductionPayload }>(
      'SELECT status, channel, payload FROM production_jobs WHERE id = $1',
      [id]
    );
    if (!row) throw new Error(`production job ${id} not found`);
    // Idempotency: a re-delivered job whose video already exists must not render (and pay) again
    if (!['queued', 'producing'].includes(row.status)) return;

    const { channel, payload } = row;
    // Budget check and charge under one lock so two workers cannot both fit under the remaining budget.
    // Charged before rendering: a crash mid-render still spent the provider credits.
    await transaction(async c => {
      await c.query('SELECT pg_advisory_xact_lock($1)', [PRODUCE_LOCK_KEY]);
      await this.chargeBudget(id, channel);
    });

    await query(`UPDATE production_jobs SET status = 'producing', error = NULL, updated_at = now() WHERE id = $1`, [id]);
    await notify(`🎬 <b>Production started</b> #${id} (${channel})\n${escapeHtml(payload.concept)}`, 'production', { refType: 'job', refId: id });

    // Each stage reached also renews the queue lock, so a long render is not reclaimed by another worker
    const progress = async (stage: ProductionStage) => {
      await setStage(id, stage);
      await jobQueue.extend(job, PRODUCTION_LOCK_MIN);
    };

    const notes = [
      `ORIGINAL CONCEPT (use this, not the reference's content): ${payload.concept}`,
      `Opening hook: ${payload.hook}`,
      `Storytelling approach: ${payload.approach}`,
      `Format: ${payload.style}`,
      payload.avoidCopying.length ? `Do NOT copy: ${payload.avoidCopying.join('; ')}` : '',
    ].filter(Boolean).join('\n');

    const out = await this.synthesizer.produceClone(
      { ...payload.deconstruction, sourceUrl: payload.sourceUrl, deconstructedAt: new Date().toISOString() },
      channel,
      notes,
      progress
    );

    await progress('quality_check');
    const quality = await AnimationQualityGate.validateVideo(out.videoPath, os.tmpdir(), 1);
    await query(`UPDATE production_jobs SET quality = $2, updated_at = now() WHERE id = $1`, [id, JSON.stringify(quality)]);
    if (!quality.isValid) throw new Error(`Quality gate rejected the video: ${quality.failureReasons.join('; ')}`);

    // Private storage: the draft must survive this instance but must not be public before approval
    await progress('saving');
    const videoRef = await saveVideo(out.videoPath, `drafts/job-${id}-${Date.now()}.mp4`);
    const needsApproval = AUTOPILOT.approvalChannels.includes(channel);
    const newPayload: ProductionPayload = {
      ...payload,
      engineUsed: out.engineUsed,
      videoProvider: out.videoProvider,
      plan: out.plan,
      words: out.words,
      renderedDurationSec: out.durationSec,
    };
    await query(
      `UPDATE production_jobs SET status = $2, video_ref = $3, payload = $4, error = NULL, updated_at = now() WHERE id = $1`,
      [id, needsApproval ? 'awaiting_approval' : 'ready', videoRef, JSON.stringify(newPayload)]
    );
    await setStage(id, 'draft_ready');
    if (!needsApproval) await jobQueue.enqueue('publish', `publish:${id}`, { productionJobId: id }, { maxAttempts: 4 });

    await notify(
      `✅ <b>Video passed quality gate</b> #${id} (${channel})\n<b>${escapeHtml(out.plan.headline)}</b>\n` +
      `${quality.videoDurationSec.toFixed(1)}s, motion ${quality.motionScore.toFixed(2)}` +
      (needsApproval ? `\n\nReview it in the dashboard, or /approve ${id} · /reject ${id}` : ''),
      'production',
      { level: 'success', refType: 'job', refId: id }
    );
  }

  private async chargeBudget(id: string, channel: ProductionPayload['channel']): Promise<void> {
    const spent = await spentToday(channel);
    if (spent + AUTOPILOT.costPerVideoUsd > AUTOPILOT.dailyBudgetUsd[channel]) {
      await notify(`💸 <b>Budget reached for ${channel}</b>: $${spent.toFixed(2)} of $${AUTOPILOT.dailyBudgetUsd[channel]} spent today. Job #${id} deferred to tomorrow.`, 'production', { level: 'warning', refType: 'job', refId: id });
      throw new DeferJob(tomorrow(), 'daily budget exhausted');
    }
    const month = await spentThisMonth();
    if (AUTOPILOT.monthlyBudgetUsd > 0 && month + AUTOPILOT.costPerVideoUsd > AUTOPILOT.monthlyBudgetUsd) {
      await notify(`💸 <b>Monthly budget reached</b>: $${month.toFixed(2)} of $${AUTOPILOT.monthlyBudgetUsd}. Job #${id} deferred.`, 'production', { level: 'warning', refType: 'job', refId: id });
      throw new DeferJob(tomorrow(), 'monthly budget exhausted');
    }
    await recordCost(channel, 'video_generation', AUTOPILOT.costPerVideoUsd, id);
  }
}

/** Jobs this process holds, released on SIGTERM so another instance can pick them up without losing an attempt. */
export const activeJobs = new Set<QueueJob>();
