import * as os from 'os';
import { AnimationQualityGate } from '../../story/animation-quality-gate.js';
import { TrendSynthesizer } from '../engine/trend-synthesizer.js';
import { CustomVideoPublisher } from '../syndication/custom-video-publisher.js';
import { escapeHtml } from '../bot/telegram-bot.js';
import type { ProductionPayload } from '../trends/content-strategist.js';
import { query, recordCost, spentToday } from '../trends/trend-database.js';
import { AUTOPILOT } from './config.js';
import { DeferJob, jobQueue, QueueJob } from './job-queue.js';
import { notify } from './notifier.js';

const PRODUCTION_LOCK_MIN = 60;

function tomorrow(): Date {
  return new Date(Date.now() + 24 * 3600_000);
}

/**
 * Takes one queued production job and runs it through the existing clone pipeline
 * (TrendSynthesizer.produceClone: Gemini plan -> voiceover -> Veo clips -> Remotion), then the
 * existing AnimationQualityGate. Only a video that passes the gate moves on to approval/publishing.
 */
export class ProductionWorker {
  constructor(private readonly synthesizer = new TrendSynthesizer()) {}

  /** Returns true if a job was processed. */
  async runOnce(): Promise<boolean> {
    if ((await jobQueue.countRunning('produce')) >= AUTOPILOT.maxConcurrentProductions) return false;
    const job = await jobQueue.claim<{ productionJobId: string }>('produce', PRODUCTION_LOCK_MIN);
    if (!job) return false;
    activeJobs.add(job);
    try {
      await this.process(job);
      await jobQueue.complete(job);
    } catch (err: any) {
      if (err instanceof DeferJob) {
        await jobQueue.release(job, err.until, err.message);
      } else {
        const dead = await jobQueue.fail(job, err.message);
        await query(`UPDATE production_jobs SET status = $2, error = $3, updated_at = now() WHERE id = $1`, [
          job.payload.productionJobId, dead ? 'failed' : 'queued', err.message,
        ]);
        await notify(`❌ <b>Production job #${job.payload.productionJobId} ${dead ? 'failed permanently' : `failed (attempt ${job.attempts}/${job.max_attempts}), will retry`}</b>\n${escapeHtml(err.message.slice(0, 500))}`);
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
    const spent = await spentToday(channel);
    if (spent + AUTOPILOT.costPerVideoUsd > AUTOPILOT.dailyBudgetUsd[channel]) {
      await notify(`💸 <b>Budget reached for ${channel}</b>: $${spent.toFixed(2)} of $${AUTOPILOT.dailyBudgetUsd[channel]} spent today. Job #${id} deferred to tomorrow.`);
      throw new DeferJob(tomorrow(), 'daily budget exhausted');
    }

    await query(`UPDATE production_jobs SET status = 'producing', updated_at = now() WHERE id = $1`, [id]);
    await notify(`🎬 <b>Production started</b> #${id} (${channel})\n${escapeHtml(payload.concept)}`);

    const notes = [
      `ORIGINAL CONCEPT (use this, not the reference's content): ${payload.concept}`,
      `Opening hook: ${payload.hook}`,
      `Storytelling approach: ${payload.approach}`,
      `Format: ${payload.style}`,
      payload.avoidCopying.length ? `Do NOT copy: ${payload.avoidCopying.join('; ')}` : '',
    ].filter(Boolean).join('\n');

    // Charged before rendering: a crash mid-render still spent the provider credits
    await recordCost(channel, 'video_generation', AUTOPILOT.costPerVideoUsd, id);
    const { plan, videoPath, engineUsed } = await this.synthesizer.produceClone(
      { ...payload.deconstruction, sourceUrl: payload.sourceUrl, deconstructedAt: new Date().toISOString() },
      channel,
      notes
    );

    const quality = await AnimationQualityGate.validateVideo(videoPath, os.tmpdir(), 1);
    await query(`UPDATE production_jobs SET quality = $2, updated_at = now() WHERE id = $1`, [id, JSON.stringify(quality)]);
    if (!quality.isValid) throw new Error(`Quality gate rejected the video: ${quality.failureReasons.join('; ')}`);

    // Hosted now so the video survives this Cloud Run instance; publishing may run elsewhere later
    const videoUrl = await CustomVideoPublisher.hostAssetOnGitHub(videoPath, plan.headline);
    const needsApproval = AUTOPILOT.approvalChannels.includes(channel);
    const newPayload: ProductionPayload = { ...payload, engineUsed, plan };
    await query(
      `UPDATE production_jobs SET status = $2, video_url = $3, payload = $4, error = NULL, updated_at = now() WHERE id = $1`,
      [id, needsApproval ? 'awaiting_approval' : 'ready', videoUrl, JSON.stringify(newPayload)]
    );
    if (!needsApproval) await jobQueue.enqueue('publish', `publish:${id}`, { productionJobId: id }, { maxAttempts: 4 });

    await notify(
      `✅ <b>Video passed quality gate</b> #${id} (${channel})\n<b>${escapeHtml(plan.headline)}</b>\n` +
      `${quality.videoDurationSec.toFixed(1)}s, motion ${quality.motionScore.toFixed(2)}\n${escapeHtml(videoUrl)}` +
      (needsApproval ? `\n\nApprove with /approve ${id} or reject with /reject ${id}` : '')
    );
  }
}

/** Jobs this process holds, released on SIGTERM so another instance can pick them up without losing an attempt. */
export const activeJobs = new Set<QueueJob>();
