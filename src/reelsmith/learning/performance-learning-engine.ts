import axios from 'axios';
import { CONFIG } from '../config.js';
import { AUTOPILOT, CHANNELS } from '../autopilot/config.js';
import { query, setState, getState } from '../trends/trend-database.js';
import { ChannelType } from '../types.js';

const GRAPH = `https://graph.facebook.com/${CONFIG.meta.apiVersion}`;
// Requested in order; Meta rejects the whole call if one metric is unsupported, so fall back to the basic set
const REEL_METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'];
const BASIC_METRICS = ['reach', 'likes', 'comments', 'shares', 'saved'];

function account(channel: ChannelType) {
  return channel === 'TECH_MEME_CHANNEL' ? CONFIG.accounts.tech : CONFIG.accounts.story;
}

export interface GroupStat {
  group: string;
  posts: number;
  avgScore: number;
}

export interface ChannelInsights {
  channel: ChannelType;
  postsMeasured: number;
  byStyle: GroupStat[];
  byHookCategory: GroupStat[];
  byDuration: GroupStat[];
  byPostingHour: GroupStat[];
  topPosts: { headline: string; score: number; url: string | null }[];
  bottomPosts: { headline: string; score: number; url: string | null }[];
  followers: number | null;
  followerChange24h: number | null;
}

/** Engagement score that rewards shares and saves (the strongest distribution signals) over likes. */
export function engagementScore(m: Record<string, number | undefined>): number {
  const reach = m.reach || m.views || 0;
  if (!reach) return 0;
  const weighted = (m.likes || 0) + 2 * (m.comments || 0) + 3 * (m.shares || 0) + 3 * (m.saved || 0);
  return Math.round((weighted / reach) * 1000) / 10; // per 100 reached accounts
}

export function groupStats<T>(rows: T[], key: (r: T) => string, score: (r: T) => number): GroupStat[] {
  const groups = new Map<string, number[]>();
  for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) || []), score(r)]);
  return [...groups.entries()]
    .map(([group, s]) => ({ group, posts: s.length, avgScore: Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10 }))
    .sort((a, b) => b.avgScore - a.avgScore);
}

/**
 * Collects post metrics through the Instagram Graph API and turns them into content-strategy learnings
 * (fed into the strategist prompt). It never touches code: engagement is too noisy for that, and
 * code self-improvement stays in devops/repo-improver.
 */
export class PerformanceLearningEngine {
  /** Snapshots metrics for every real Instagram post from the last 14 days plus each account's followers. */
  async collect(): Promise<number> {
    const posts = await query<{ id: string; channel: ChannelType; post_id: string }>(
      `SELECT id, channel, post_id FROM published_content
       WHERE platform = 'instagram' AND dry_run = false AND post_id IS NOT NULL AND published_at >= now() - interval '14 days'`
    );
    let collected = 0;
    for (const p of posts) {
      const token = account(p.channel).accessToken;
      if (!token) continue;
      try {
        const metrics = await this.insights(p.post_id, token);
        await query(`INSERT INTO content_performance (published_id, channel, metrics) VALUES ($1, $2, $3)`, [p.id, p.channel, JSON.stringify(metrics)]);
        collected++;
      } catch (err: any) {
        console.warn(`[Learning] Insights unavailable for ${p.post_id}:`, err.response?.data?.error?.message || err.message);
      }
    }
    for (const channel of CHANNELS) {
      const acc = account(channel);
      if (!acc.igUserId || !acc.accessToken) continue;
      await this.syncAccountMedia(channel).catch(err => console.warn(`[Learning] Account media sync failed for ${channel}:`, err.response?.data?.error?.message || err.message));
      try {
        const res = await axios.get(`${GRAPH}/${acc.igUserId}`, { params: { fields: 'followers_count', access_token: acc.accessToken }, timeout: 15000 });
        if (typeof res.data?.followers_count === 'number') {
          await query(`INSERT INTO content_performance (published_id, channel, metrics) VALUES (NULL, $1, $2)`, [channel, JSON.stringify({ followers_count: res.data.followers_count })]);
        }
      } catch (err: any) {
        console.warn(`[Learning] Follower count unavailable for ${channel}:`, err.message);
      }
    }
    return collected;
  }

  /**
   * Mirrors the account's latest 50 posts with their insights, so analytics also cover reels published
   * before the autopilot (story-agent, daily tech agent). Reels get the full reel metric set.
   */
  async syncAccountMedia(channel: ChannelType): Promise<number> {
    const acc = account(channel);
    const res = await axios.get(`${GRAPH}/${acc.igUserId}/media`, {
      params: { fields: 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count', limit: 50, access_token: acc.accessToken },
      timeout: 20000,
    });
    let n = 0;
    let insightsError: string | null = null;
    let insightsOk = false;
    for (const m of res.data?.data || []) {
      let metrics: Record<string, number> = { likes: m.like_count ?? 0, comments: m.comments_count ?? 0 };
      try {
        metrics = { ...metrics, ...(await this.insights(m.id, acc.accessToken)) };
        insightsOk = true;
      } catch (err: any) {
        // Older or non-reel media may not support insights; keep the counts the media object gave us
        insightsError = err.response?.data?.error?.message || err.message;
      }
      await query(
        `INSERT INTO account_media (media_id, channel, permalink, caption, media_product_type, thumbnail_url, published_at, metrics)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (media_id) DO UPDATE SET metrics = EXCLUDED.metrics, thumbnail_url = EXCLUDED.thumbnail_url, caption = EXCLUDED.caption, updated_at = now()`,
        [m.id, channel, m.permalink, m.caption || null, m.media_product_type || m.media_type, m.thumbnail_url || (m.media_type === 'IMAGE' ? m.media_url : null) || null, m.timestamp, JSON.stringify(metrics)]
      );
      n++;
    }
    // Shown on the analytics page: e.g. a token without instagram_manage_insights gets likes/comments only
    await setState(`insights_error:${channel}`, insightsOk ? null : insightsError);
    return n;
  }

  private async insights(mediaId: string, token: string): Promise<Record<string, number>> {
    for (const metrics of [REEL_METRICS, BASIC_METRICS]) {
      try {
        const res = await axios.get(`${GRAPH}/${mediaId}/insights`, { params: { metric: metrics.join(','), access_token: token }, timeout: 15000 });
        return Object.fromEntries((res.data?.data || []).map((d: any) => [d.name, d.values?.[0]?.value ?? d.total_value?.value ?? 0]));
      } catch (err) {
        if (metrics === BASIC_METRICS) throw err;
      }
    }
    return {};
  }

  /** Latest metrics per published post joined with how it was made, grouped into what works. */
  async analyze(channel: ChannelType): Promise<ChannelInsights> {
    const rows = await query<{ metrics: Record<string, number>; payload: any; published_at: Date; url: string | null }>(
      `SELECT DISTINCT ON (pc.id) cp.metrics, pj.payload, pc.published_at, pc.url
       FROM content_performance cp
       JOIN published_content pc ON pc.id = cp.published_id
       JOIN production_jobs pj ON pj.id = pc.production_job_id
       WHERE pc.channel = $1 AND pc.dry_run = false
       ORDER BY pc.id, cp.collected_at DESC`,
      [channel]
    );
    const scored = rows.map(r => ({ ...r, score: engagementScore(r.metrics) }));
    const hourFmt = new Intl.DateTimeFormat('en-US', { timeZone: AUTOPILOT.timezone, hour: '2-digit', hourCycle: 'h23' });
    const durationBucket = (d: number | undefined) => (!d ? 'unknown' : d < 30 ? '<30s' : d < 45 ? '30-45s' : '45s+');
    const ranked = [...scored].sort((a, b) => b.score - a.score);
    const toPost = (r: (typeof scored)[number]) => ({ headline: r.payload?.plan?.headline || r.payload?.concept || '?', score: r.score, url: r.url });

    const followers = await query<{ f: number; collected_at: Date }>(
      `SELECT (metrics->>'followers_count')::int AS f, collected_at FROM content_performance
       WHERE channel = $1 AND published_id IS NULL ORDER BY collected_at DESC LIMIT 50`,
      [channel]
    );
    const latest = followers[0];
    const dayAgo = followers.find(f => latest && latest.collected_at.getTime() - f.collected_at.getTime() >= 20 * 3600_000);

    return {
      channel,
      postsMeasured: scored.length,
      byStyle: groupStats(scored, r => r.payload?.style || 'unknown', r => r.score),
      byHookCategory: groupStats(scored, r => r.payload?.deconstruction?.hook?.hookCategory || 'unknown', r => r.score),
      byDuration: groupStats(scored, r => durationBucket(r.payload?.expectedDurationSec), r => r.score),
      byPostingHour: groupStats(scored, r => `${hourFmt.format(r.published_at)}:00`, r => r.score),
      topPosts: ranked.slice(0, 3).map(toPost),
      bottomPosts: ranked.slice(-3).reverse().map(toPost),
      followers: latest?.f ?? null,
      followerChange24h: latest && dayAgo ? latest.f - dayAgo.f : null,
    };
  }

  /** Recomputes insights and stores a short text summary the strategist reads every cycle. */
  async updateStrategy(): Promise<ChannelInsights[]> {
    const all: ChannelInsights[] = [];
    for (const channel of CHANNELS) {
      const ins = await this.analyze(channel);
      all.push(ins);
      if (ins.postsMeasured < 3) continue; // too little data to steer strategy
      const best = (g: GroupStat[]) => g.filter(x => x.group !== 'unknown').slice(0, 2).map(x => `${x.group} (${x.avgScore})`).join(', ') || 'n/a';
      const summary = [
        `Measured ${ins.postsMeasured} posts (score = weighted interactions per 100 reached; shares/saves count 3x).`,
        `Best styles: ${best(ins.byStyle)}. Best hook types: ${best(ins.byHookCategory)}. Best durations: ${best(ins.byDuration)}. Best posting hours: ${best(ins.byPostingHour)}.`,
        `Top posts: ${ins.topPosts.map(p => `"${p.headline}" (${p.score})`).join('; ')}.`,
        `Weakest posts: ${ins.bottomPosts.map(p => `"${p.headline}" (${p.score})`).join('; ')}.`,
      ].join('\n');
      await setState(`learnings:${channel}`, summary);
    }
    return all;
  }

  async learningsFor(channel: ChannelType): Promise<string> {
    return getState<string>(`learnings:${channel}`, '');
  }
}
