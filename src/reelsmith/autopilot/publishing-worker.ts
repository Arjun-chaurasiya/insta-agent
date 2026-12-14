import axios from 'axios';
import * as fs from 'fs';
import { CONFIG } from '../config.js';
import { escapeHtml } from '../bot/telegram-bot.js';
import { CustomVideoPublisher } from '../syndication/custom-video-publisher.js';
import { FacebookPagePublisher } from '../syndication/facebook-publisher.js';
import { YouTubeShortsPublisher } from '../syndication/youtube-publisher.js';
import type { ProductionPayload } from '../trends/content-strategist.js';
import { getState, query, startOfLocalDay, transaction } from '../trends/trend-database.js';
import { ChannelType } from '../types.js';
import { AUTOPILOT } from './config.js';
import { DeferJob, jobQueue, QueueJob } from './job-queue.js';
import { notify } from './notifier.js';
import { activeJobs } from './production-worker.js';
import { downloadVideo } from './video-store.js';

const PUBLISH_LOCK_KEY = 724002;

export async function isDryRun(): Promise<boolean> {
  return getState<boolean>('dry_run', AUTOPILOT.dryRun);
}

function account(channel: ChannelType) {
  if (channel === 'TECH_MEME_CHANNEL') return CONFIG.accounts.tech;
  return channel === 'MYSTERY_CHANNEL' ? CONFIG.accounts.mystery : CONFIG.accounts.story;
}

/** Guards that decide whether a channel may post right now. Returns the time to retry at, or null if clear. */
export async function nextAllowedPublishTime(channel: ChannelType, now = new Date()): Promise<{ until: Date; reason: string } | null> {
  const [{ n, last }] = await query<{ n: number; last: Date | null }>(
    `SELECT COUNT(DISTINCT production_job_id) FILTER (WHERE published_at >= $2)::int AS n, MAX(published_at) AS last
     FROM published_content WHERE channel = $1 AND dry_run = false`,
    [channel, startOfLocalDay(now)]
  );
  if (n >= AUTOPILOT.maxDailyPosts[channel]) {
    return { until: new Date(startOfLocalDay(now).getTime() + 24 * 3600_000 + 60_000), reason: `daily limit of ${AUTOPILOT.maxDailyPosts[channel]} posts reached` };
  }
  if (last) {
    const earliest = new Date(new Date(last).getTime() + AUTOPILOT.minPostIntervalMin * 60_000);
    if (earliest > now) return { until: earliest, reason: `minimum ${AUTOPILOT.minPostIntervalMin} min between posts` };
  }
  return null;
}

/**
 * Publishes ready videos one at a time (Postgres advisory lock across all instances).
 * Each platform is recorded in published_content as soon as it succeeds, so a retry after a
 * partial failure only re-attempts the platforms that did not go out — never a duplicate post.
 */
export class PublishingWorker {
  async runOnce(): Promise<boolean> {
    const job = await jobQueue.claim<{ productionJobId: string }>('publish', 30);
    if (!job) return false;
    activeJobs.add(job);
    try {
      const published = await transaction(async c => {
        const { rows } = await c.query('SELECT pg_try_advisory_xact_lock($1) AS ok', [PUBLISH_LOCK_KEY]);
        if (!rows[0].ok) throw new DeferJob(new Date(Date.now() + 2 * 60_000), 'another publish is in progress');
        return this.process(job);
      });
      await jobQueue.complete(job);
      return published;
    } catch (err: any) {
      if (err instanceof DeferJob) {
        await jobQueue.release(job, err.until, err.message);
      } else {
        const outcome = await jobQueue.fail(job, err.message);
        if (outcome === 'lost') {
          console.warn(`[Publishing] Job for #${job.payload.productionJobId} was taken over by another worker; leaving it.`);
          return false;
        }
        const dead = outcome === 'dead';
        // Only a job still on its way out goes back to ready; a draft rejected or deleted meanwhile stays so
        await query(`UPDATE production_jobs SET status = $2, error = $3, updated_at = now() WHERE id = $1 AND status IN ('ready', 'publishing')`, [
          job.payload.productionJobId, dead ? 'publish_failed' : 'ready', err.message,
        ]);
        await notify(`❌ <b>Publishing #${job.payload.productionJobId} ${dead ? 'failed permanently' : 'failed, will retry'}</b>\n${escapeHtml(err.message.slice(0, 500))}`, 'publishing', {
          level: 'error', refType: 'job', refId: job.payload.productionJobId,
        });
      }
      return false;
    } finally {
      activeJobs.delete(job);
    }
  }

  private async process(job: QueueJob<{ productionJobId: string }>): Promise<boolean> {
    const id = job.payload.productionJobId;
    const [row] = await query<{ status: string; channel: ChannelType; payload: ProductionPayload; video_ref: string | null; public_url: string | null; quality: any; scheduled_at: Date | null }>(
      'SELECT status, channel, payload, video_ref, public_url, quality, scheduled_at FROM production_jobs WHERE id = $1',
      [id]
    );
    if (!row) throw new Error(`production job ${id} not found`);
    if (row.status === 'published') return false;
    // Hard safety rail: only a video that passed the quality gate and was approved (or needs no approval) goes out
    if (!['ready', 'publishing'].includes(row.status) || !row.quality?.isValid || !row.video_ref || !row.payload.plan) {
      throw new Error(`job ${id} is not publishable (status ${row.status}, quality ${row.quality?.isValid})`);
    }
    if (await getState<boolean>('paused', false)) throw new DeferJob(new Date(Date.now() + 10 * 60_000), 'autopilot paused');
    if (row.scheduled_at && new Date(row.scheduled_at) > new Date()) throw new DeferJob(new Date(row.scheduled_at), 'scheduled for later');

    const { channel, payload } = row;
    const plan = payload.plan!;
    const fullCaption = `${plan.headline}\n\n${plan.caption}\n\n${plan.engagementQuestion}\n\n.\n.\n${plan.hashtags}`;

    if (await isDryRun()) {
      await query(
        `INSERT INTO published_content (production_job_id, channel, platform, dry_run, status) VALUES ($1, $2, 'instagram', true, 'simulated')
         ON CONFLICT DO NOTHING`,
        [id, channel]
      );
      await query(`UPDATE production_jobs SET status = 'published_dry_run', updated_at = now() WHERE id = $1`, [id]);
      await notify(`🧪 <b>DRY RUN</b>: would publish #${id} to ${escapeHtml(account(channel).handle)}\n<b>${escapeHtml(plan.headline)}</b>`, 'publishing', { refType: 'job', refId: id });
      return true;
    }

    const wait = await nextAllowedPublishTime(channel);
    if (wait) throw new DeferJob(wait.until, wait.reason);

    // Never publish the same headline twice on a channel
    const dup = await query(
      `SELECT 1 FROM published_content pc JOIN production_jobs pj ON pj.id = pc.production_job_id
       WHERE pc.channel = $1 AND pc.dry_run = false AND pj.id <> $2 AND lower(pj.payload->'plan'->>'headline') = lower($3) LIMIT 1`,
      [channel, id, plan.headline]
    );
    if (dup.length) throw new Error(`duplicate headline already published on ${channel}: ${plan.headline}`);

    await query(`UPDATE production_jobs SET status = 'publishing', updated_at = now() WHERE id = $1`, [id]);
    const done = new Set(
      (await query<{ platform: string }>('SELECT platform FROM published_content WHERE production_job_id = $1 AND dry_run = false', [id])).map(r => r.platform)
    );
    const acc = account(channel);
    const record = (platform: string, postId: string | null, url: string | null) =>
      query(
        `INSERT INTO published_content (production_job_id, channel, platform, post_id, url, dry_run) VALUES ($1, $2, $3, $4, $5, false)
         ON CONFLICT DO NOTHING`,
        [id, channel, platform, postId, url]
      );

    // Public copy only now, after approval: Instagram and Facebook fetch the video from a public URL
    let publicUrl = row.public_url;
    if (!publicUrl) {
      if (/^https:\/\//.test(row.video_ref!)) publicUrl = row.video_ref!;
      else {
        const local = await downloadVideo(row.video_ref!);
        try {
          publicUrl = await CustomVideoPublisher.hostAssetOnGitHub(local, plan.headline);
        } finally {
          fs.rmSync(local, { force: true });
        }
      }
      await query(`UPDATE production_jobs SET public_url = $2 WHERE id = $1`, [id, publicUrl]);
    }

    let igUrl = '';
    if (!done.has('instagram')) {
      if (!acc.igUserId || !acc.accessToken) throw new Error(`Instagram credentials missing for ${channel}`);
      await this.checkInstagramQuota(acc.igUserId, acc.accessToken);
      const ig = await CustomVideoPublisher.publishInstagramReel(acc.igUserId, acc.accessToken, publicUrl, fullCaption, acc.handle);
      igUrl = ig.permalink;
      await record('instagram', ig.postId, ig.permalink || null);
    }
    if (!done.has('facebook') && acc.fbPageId && acc.accessToken) {
      try {
        const fbId = await FacebookPagePublisher.publishVideo(acc.fbPageId, acc.accessToken, publicUrl, plan.headline, fullCaption);
        if (fbId) await record('facebook', fbId, null);
      } catch (err: any) {
        // Cross-posts are best effort: Instagram already went out, so don't fail (and retry) the whole job
        console.warn(`[Publishing Worker] Facebook cross-post failed for #${id}:`, err.message);
      }
    }
    const yt = new YouTubeShortsPublisher();
    // YouTube has no mystery channel config; uploading would post it as a STORY with Ramayana tags
    if (!done.has('youtube') && channel !== 'MYSTERY_CHANNEL' && yt.isConfigured()) {
      let local = '';
      try {
        local = await downloadVideo(row.video_ref!);
        const ytRes = await yt.uploadShort({
          videoPath: local,
          title: plan.headline,
          description: fullCaption,
          tags: channel === 'TECH_MEME_CHANNEL' ? ['Tech', 'AI', 'Shorts'] : ['Ramayana', 'HindiStory', 'Shorts'],
          channelType: channel === 'TECH_MEME_CHANNEL' ? 'TECH' : 'STORY',
        });
        if (ytRes) await record('youtube', ytRes.videoId, ytRes.shortUrl);
      } catch (err: any) {
        console.warn(`[Publishing Worker] YouTube upload failed for #${id}:`, err.message);
      } finally {
        if (local) fs.rmSync(local, { force: true });
      }
    }

    await query(`UPDATE production_jobs SET status = 'published', updated_at = now() WHERE id = $1`, [id]);
    await notify(`🚀 <b>Published</b> #${id} on ${escapeHtml(acc.handle)}\n<b>${escapeHtml(plan.headline)}</b>\n${escapeHtml(igUrl)}`, 'publishing', { level: 'success', refType: 'job', refId: id });
    return true;
  }

  /** Meta allows 50 API-published posts per account per 24h; stop before hitting it. */
  private async checkInstagramQuota(igUserId: string, token: string): Promise<void> {
    try {
      const res = await axios.get(`https://graph.facebook.com/${CONFIG.meta.apiVersion}/${igUserId}/content_publishing_limit`, {
        params: { fields: 'quota_usage,config', access_token: token },
        timeout: 15000,
      });
      const d = res.data?.data?.[0];
      if (d && d.quota_usage >= (d.config?.quota_total ?? 50)) {
        throw new DeferJob(new Date(Date.now() + 3 * 3600_000), `Instagram publishing quota used (${d.quota_usage})`);
      }
    } catch (err) {
      if (err instanceof DeferJob) throw err;
      console.warn('[Publishing Worker] Could not read Instagram publishing quota; continuing.');
    }
  }
}
