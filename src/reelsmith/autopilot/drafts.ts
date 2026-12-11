import { query, startOfLocalDay } from '../trends/trend-database.js';
import type { ProductionPayload } from '../trends/content-strategist.js';
import { ChannelType } from '../types.js';
import { AUTOPILOT, CHANNELS } from './config.js';
import { jobQueue } from './job-queue.js';
import { logActivity } from './notifier.js';
import { isDryRun, nextAllowedPublishTime } from './publishing-worker.js';

/** Thrown for a request that is understood but not allowed in the draft's current state. */
export class DraftActionError extends Error {
  constructor(message: string, public readonly status = 409) {
    super(message);
  }
}

/** What the dashboard can offer; partial regeneration needs pipeline support that does not exist yet. */
export const REGENERATION_CAPABILITIES = {
  full: true,
  changeChannel: true,
  scene: false,
  voiceover: false,
  subtitles: false,
  reason: 'The production pipeline renders a reel in one pass and does not keep per-scene clips or separate audio tracks, so only a full regeneration is possible.',
};

interface JobRow {
  id: string;
  status: string;
  channel: ChannelType;
  payload: ProductionPayload;
  scheduled_at: Date | null;
  approved_by: string | null;
  regenerations: number;
}

const LOCKED = ['publishing', 'published', 'published_dry_run', 'deleted'];

async function load(id: string): Promise<JobRow> {
  if (!/^\d+$/.test(id)) throw new DraftActionError('invalid draft id', 400);
  const [row] = await query<JobRow>('SELECT id, status, channel, payload, scheduled_at, approved_by, regenerations FROM production_jobs WHERE id = $1', [id]);
  if (!row) throw new DraftActionError('draft not found', 404);
  return row;
}

/** Removes a publish job that has not started, so a rejected/cancelled draft cannot go out. */
async function dropPendingPublish(id: string): Promise<void> {
  await query(`DELETE FROM job_queue WHERE dedupe_key = $1 AND status IN ('queued', 'dead', 'done')`, [`publish:${id}`]);
}

/** Puts (or moves) the publish job at runAfter; the worker still applies every publishing guard. */
async function queuePublish(id: string, runAfter: Date, priority = 0): Promise<void> {
  await dropPendingPublish(id);
  const created = await jobQueue.enqueue('publish', `publish:${id}`, { productionJobId: id }, { maxAttempts: 4, runAfter, priority });
  if (!created) throw new DraftActionError('this draft is being published right now');
}

export async function approve(id: string, actor: string): Promise<void> {
  const row = await load(id);
  if (row.status !== 'awaiting_approval') throw new DraftActionError(`draft is ${row.status}, not awaiting approval`);
  await query(`UPDATE production_jobs SET status = 'ready', approved_by = $2, approved_at = now(), updated_at = now() WHERE id = $1`, [id, actor]);
  // Approval queues the draft; it goes out at the next slot the publishing limits allow (or its scheduled time)
  await queuePublish(id, row.scheduled_at ? new Date(row.scheduled_at) : new Date());
  await logActivity('audit', `Draft #${id} approved by ${actor}`, { actor, refType: 'job', refId: id, level: 'success' });
}

export async function reject(id: string, actor: string, reason = ''): Promise<void> {
  const row = await load(id);
  if (!['awaiting_approval', 'ready', 'queued', 'failed', 'quality_failed'].includes(row.status)) throw new DraftActionError(`draft is ${row.status} and cannot be rejected`);
  await query(`UPDATE production_jobs SET status = 'rejected', scheduled_at = NULL, error = NULLIF($2, ''), updated_at = now() WHERE id = $1`, [id, reason]);
  await dropPendingPublish(id);
  await logActivity('audit', `Draft #${id} rejected by ${actor}${reason ? `: ${reason}` : ''}`, { actor, refType: 'job', refId: id, level: 'warning' });
}

export interface DraftEdits {
  headline?: string;
  caption?: string;
  hashtags?: string;
  engagementQuestion?: string;
}

export async function edit(id: string, changes: DraftEdits, actor: string): Promise<void> {
  const row = await load(id);
  if (LOCKED.includes(row.status)) throw new DraftActionError(`draft is ${row.status} and can no longer be edited`);
  if (!row.payload.plan) throw new DraftActionError('draft has no generated script yet');
  const clean: DraftEdits = {};
  for (const k of ['headline', 'caption', 'hashtags', 'engagementQuestion'] as const) {
    const v = changes[k];
    if (v === undefined) continue;
    if (typeof v !== 'string') throw new DraftActionError(`${k} must be text`, 400);
    if (v.length > 2200) throw new DraftActionError(`${k} is longer than Instagram's 2,200 character limit`, 400);
    clean[k] = v.trim();
  }
  if (clean.headline === '') throw new DraftActionError('headline cannot be empty', 400);
  const caption = [clean.headline ?? row.payload.plan.headline, clean.caption ?? row.payload.plan.caption, clean.engagementQuestion ?? row.payload.plan.engagementQuestion, clean.hashtags ?? row.payload.plan.hashtags].join('\n\n');
  if (caption.length > 2200) throw new DraftActionError(`full caption would be ${caption.length} characters; Instagram allows 2,200`, 400);
  if ((caption.match(/#\S+/g) || []).length > 30) throw new DraftActionError('Instagram allows at most 30 hashtags', 400);

  await query(`UPDATE production_jobs SET payload = jsonb_set(payload, '{plan}', (payload->'plan') || $2::jsonb), updated_at = now() WHERE id = $1`, [id, JSON.stringify(clean)]);
  await logActivity('audit', `Draft #${id} edited by ${actor} (${Object.keys(clean).join(', ')})`, { actor, refType: 'job', refId: id });
}

/** Checks a proposed time against the channel's publishing rules and other scheduled posts. Returns a reason or null. */
export async function scheduleConflict(id: string, channel: ChannelType, at: Date): Promise<string | null> {
  const gapMs = AUTOPILOT.minPostIntervalMin * 60_000;
  const near = await query<{ id: string; t: Date }>(
    `SELECT id, scheduled_at AS t FROM production_jobs WHERE channel = $1 AND id <> $2 AND status = 'ready' AND scheduled_at IS NOT NULL
       AND scheduled_at BETWEEN $3 AND $4
     UNION ALL
     SELECT production_job_id, published_at FROM published_content WHERE channel = $1 AND dry_run = false AND published_at BETWEEN $3 AND $4`,
    [channel, id, new Date(at.getTime() - gapMs + 1), new Date(at.getTime() + gapMs - 1)]
  );
  if (near.length) return `another ${channel === 'TECH_MEME_CHANNEL' ? 'tech' : 'story'} post is within ${AUTOPILOT.minPostIntervalMin} minutes (job #${near[0].id})`;
  const dayStart = startOfLocalDay(at);
  const [{ n }] = await query<{ n: number }>(
    `SELECT COUNT(DISTINCT x)::int AS n FROM (
       SELECT id AS x FROM production_jobs WHERE channel = $1 AND id <> $2 AND status = 'ready' AND scheduled_at >= $3 AND scheduled_at < $4
       UNION SELECT production_job_id FROM published_content WHERE channel = $1 AND dry_run = false AND published_at >= $3 AND published_at < $4
     ) s`,
    [channel, id, dayStart, new Date(dayStart.getTime() + 24 * 3600_000)]
  );
  if (n >= AUTOPILOT.maxDailyPosts[channel]) return `that day already has ${n} of ${AUTOPILOT.maxDailyPosts[channel]} allowed posts`;
  return null;
}

/** Schedules (and thereby approves) a draft; `at = null` cancels the schedule and sends it back to review. */
export async function schedule(id: string, at: Date | null, actor: string): Promise<void> {
  const row = await load(id);
  if (!['awaiting_approval', 'ready'].includes(row.status)) throw new DraftActionError(`draft is ${row.status} and cannot be scheduled`);
  if (at === null) {
    await query(`UPDATE production_jobs SET status = 'awaiting_approval', scheduled_at = NULL, approved_by = NULL, approved_at = NULL, updated_at = now() WHERE id = $1`, [id]);
    await dropPendingPublish(id);
    await logActivity('audit', `Schedule for draft #${id} cancelled by ${actor}; back in review`, { actor, refType: 'job', refId: id });
    return;
  }
  if (isNaN(at.getTime()) || at.getTime() < Date.now() + 60_000) throw new DraftActionError('pick a time at least a minute in the future', 400);
  const conflict = await scheduleConflict(id, row.channel, at);
  if (conflict) throw new DraftActionError(`Can't schedule: ${conflict}`);
  await query(
    `UPDATE production_jobs SET status = 'ready', scheduled_at = $2, approved_by = COALESCE(approved_by, $3), approved_at = COALESCE(approved_at, now()), updated_at = now() WHERE id = $1`,
    [id, at, actor]
  );
  await queuePublish(id, at);
  await logActivity('audit', `Draft #${id} scheduled for ${at.toISOString()} by ${actor}`, { actor, refType: 'job', refId: id });
}

/** Publishes at the next worker tick, still subject to daily limit, minimum interval and dry-run mode. */
export async function publishNow(id: string, actor: string): Promise<{ dryRun: boolean }> {
  const row = await load(id);
  if (!['awaiting_approval', 'ready'].includes(row.status)) throw new DraftActionError(`draft is ${row.status} and cannot be published`);
  const dryRun = await isDryRun();
  if (!dryRun) {
    const wait = await nextAllowedPublishTime(row.channel);
    if (wait) throw new DraftActionError(`Can't publish now: ${wait.reason}. Earliest: ${wait.until.toISOString()}`);
  }
  await query(
    `UPDATE production_jobs SET status = 'ready', scheduled_at = NULL, approved_by = COALESCE(approved_by, $2), approved_at = COALESCE(approved_at, now()), updated_at = now() WHERE id = $1`,
    [id, actor]
  );
  await queuePublish(id, new Date(), 1000);
  await logActivity('audit', `Draft #${id} sent to publishing by ${actor}${dryRun ? ' (dry run)' : ''}`, { actor, refType: 'job', refId: id, level: 'success' });
  return { dryRun };
}

export async function remove(id: string, actor: string): Promise<void> {
  const row = await load(id);
  if (['publishing', 'published', 'producing'].includes(row.status)) throw new DraftActionError(`draft is ${row.status} and cannot be deleted`);
  // Soft delete: the record, its cost and its source trend stay for reports
  await query(`UPDATE production_jobs SET status = 'deleted', scheduled_at = NULL, updated_at = now() WHERE id = $1`, [id]);
  await dropPendingPublish(id);
  await logActivity('audit', `Draft #${id} deleted by ${actor}`, { actor, refType: 'job', refId: id, level: 'warning' });
}

/** Full re-render through the production queue, optionally for the other channel (different voice and style). */
export async function regenerate(id: string, actor: string, opts: { mode?: string; channel?: ChannelType } = {}): Promise<void> {
  const mode = opts.mode || 'full';
  if (mode !== 'full') throw new DraftActionError(`Regenerating only the ${mode} is not supported: ${REGENERATION_CAPABILITIES.reason}`, 501);
  if (opts.channel && !CHANNELS.includes(opts.channel)) throw new DraftActionError('unknown channel', 400);
  const row = await load(id);
  if (['producing', 'publishing', 'published', 'deleted'].includes(row.status)) throw new DraftActionError(`draft is ${row.status} and cannot be regenerated`);

  const channel = opts.channel || row.channel;
  const payload: ProductionPayload = { ...row.payload, channel, plan: undefined, words: undefined, renderedDurationSec: undefined };
  if (channel !== row.channel) {
    payload.channelChangedFrom = row.channel;
    // A story reel must keep the four-scene structure; a tech reel can't be one
    payload.style = channel === 'STORY_CHANNEL' ? 'FOUR_SCENE_STORY' : payload.style === 'FOUR_SCENE_STORY' ? 'MULTI_SCENE' : payload.style;
  }
  const n = row.regenerations + 1;
  await query(
    `UPDATE production_jobs SET status = 'queued', stage = 'queued', channel = $2, payload = $3, video_ref = NULL, public_url = NULL, quality = NULL,
       scheduled_at = NULL, approved_by = NULL, approved_at = NULL, error = NULL, regenerations = $4, updated_at = now() WHERE id = $1`,
    [id, channel, JSON.stringify(payload), n]
  );
  await dropPendingPublish(id);
  await jobQueue.enqueue('produce', `produce:${id}:r${n}`, { productionJobId: id }, { maxAttempts: AUTOPILOT.maxVideoGenerationAttempts, priority: 500 });
  await logActivity('audit', `Draft #${id} sent for full regeneration by ${actor}${channel !== row.channel ? ` (moved to ${channel})` : ''}`, { actor, refType: 'job', refId: id });
}
