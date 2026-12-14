import { AUTOPILOT, CHANNELS } from '../autopilot/config.js';
import { ChannelType } from '../types.js';
import { InstagramTrendScout } from './instagram-trend-scout.js';
import { GoogleTrendsSource, HackerNewsSource, RedditSource, YouTubeTrendSource } from './trend-sources/public-sources.js';
import { getState, query, setState } from './trend-database.js';

/** One discovered piece of content. Metrics a source does not expose are null, never estimated. */
export interface DiscoveredItem {
  source: string;
  externalId: string;
  channel: ChannelType;
  category: string;
  /** 'video' = a reel/short we can study; 'signal' = a text trend (HN story, search spike) */
  mediaKind: 'video' | 'signal';
  url: string;
  creatorUsername: string | null;
  creatorProfileUrl: string | null;
  title: string | null;
  caption: string | null;
  hashtags: string[];
  publishedAt: Date | null;
  viewCount: number | null;
  likeCount: number | null;
  commentCount: number | null;
  audioInfo: string | null;
  durationSec: number | null;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
}

/** A pluggable discovery provider. */
export interface TrendSource {
  readonly name: string;
  /** Per-source pacing so a 10-minute cycle never exceeds a provider's quota */
  readonly minIntervalMin: number;
  supports(channel: ChannelType): boolean;
  discover(channel: ChannelType, limit: number): Promise<DiscoveredItem[]>;
}

export interface DiscoverySummary {
  channel: ChannelType;
  source: string;
  found: number;
  inserted: number;
  requeued: number;
  error?: string;
}

/** Re-analyse an already analysed item only when its reach has grown this much since that analysis. */
export function metricsMateriallyChanged(
  before: { views: number | null; likes: number | null } | null,
  now: { views: number | null; likes: number | null }
): boolean {
  if (!before) return false;
  const grew = (a: number | null, b: number | null, minAbs: number) => a !== null && b !== null && b - a >= minAbs && b >= a * 1.5;
  return grew(before.views, now.views, 1000) || grew(before.likes, now.likes, 100);
}

export class TrendDiscoveryEngine {
  constructor(
    private readonly sources: TrendSource[] = [
      new InstagramTrendScout(),
      new YouTubeTrendSource(),
      new HackerNewsSource(),
      new GoogleTrendsSource(),
      new RedditSource(),
    ]
  ) {}

  /** One discovery cycle: every due source, for every channel, each recorded in discovery_runs. */
  async runCycle(now = new Date()): Promise<DiscoverySummary[]> {
    const summaries: DiscoverySummary[] = [];
    for (const channel of CHANNELS) {
      let budget = AUTOPILOT.maxDiscoveryResultsPerCycle;
      for (const source of this.sources) {
        if (budget <= 0 || !source.supports(channel)) continue;
        const lastRunKey = `source_last_run:${source.name}:${channel}`;
        const lastRun = await getState<string | null>(lastRunKey, null);
        // 30s slack so a source paced at exactly the cycle interval is not skipped by timer jitter
        if (lastRun && now.getTime() - new Date(lastRun).getTime() < source.minIntervalMin * 60_000 - 30_000) continue;
        await setState(lastRunKey, now.toISOString());

        const summary = await this.runSource(source, channel, budget);
        budget -= summary.found;
        summaries.push(summary);
      }
    }
    return summaries;
  }

  private async runSource(source: TrendSource, channel: ChannelType, limit: number): Promise<DiscoverySummary> {
    const [run] = await query<{ id: string }>(
      `INSERT INTO discovery_runs (channel, source) VALUES ($1, $2) RETURNING id`,
      [channel, source.name]
    );
    const summary: DiscoverySummary = { channel, source: source.name, found: 0, inserted: 0, requeued: 0 };
    try {
      const items = (await source.discover(channel, limit)).slice(0, limit);
      summary.found = items.length;
      for (const item of items) {
        const r = await this.store(item);
        if (r === 'inserted') summary.inserted++;
        if (r === 'requeued') summary.requeued++;
      }
      await query(
        `UPDATE discovery_runs SET status = 'success', items_found = $2, items_new = $3, finished_at = now() WHERE id = $1`,
        [run.id, summary.found, summary.inserted]
      );
    } catch (err: any) {
      summary.error = err.response?.data?.error?.message || err.message;
      await query(`UPDATE discovery_runs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1`, [run.id, summary.error]);
      console.warn(`[Trend Discovery] ${source.name}/${channel} failed: ${summary.error}`);
    }
    return summary;
  }

  /** Upsert keyed on source + external id, so re-discovery only refreshes metrics. */
  async store(item: DiscoveredItem): Promise<'inserted' | 'updated' | 'requeued'> {
    const id = `${item.source}:${item.externalId}`;
    const point = [{ t: new Date().toISOString(), views: item.viewCount, likes: item.likeCount, comments: item.commentCount }];
    const [row] = await query<{ inserted: boolean; status: string; analyzed_metrics: any }>(
      `INSERT INTO discovered_videos (id, source, external_id, channel, category, media_kind, url, creator_username,
         creator_profile_url, title, caption, hashtags, published_at, view_count, like_count, comment_count, audio_info,
         duration_sec, thumbnail_url, media_url, metrics_history)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       ON CONFLICT (id) DO UPDATE SET
         view_count = COALESCE(EXCLUDED.view_count, discovered_videos.view_count),
         like_count = COALESCE(EXCLUDED.like_count, discovered_videos.like_count),
         comment_count = COALESCE(EXCLUDED.comment_count, discovered_videos.comment_count),
         media_url = COALESCE(EXCLUDED.media_url, discovered_videos.media_url),
         -- append a snapshot only when the numbers moved (velocity() reads just the first and last entries)
         metrics_history = CASE WHEN (discovered_videos.metrics_history -> -1) - 't' IS DISTINCT FROM (EXCLUDED.metrics_history -> 0) - 't'
           THEN discovered_videos.metrics_history || EXCLUDED.metrics_history ELSE discovered_videos.metrics_history END,
         updated_at = now()
       RETURNING (xmax = 0) AS inserted, status, analyzed_metrics`,
      [
        id, item.source, item.externalId, item.channel, item.category, item.mediaKind, item.url, item.creatorUsername,
        item.creatorProfileUrl, item.title, item.caption, item.hashtags, item.publishedAt, item.viewCount, item.likeCount,
        item.commentCount, item.audioInfo, item.durationSec, item.thumbnailUrl, item.mediaUrl, JSON.stringify(point),
      ]
    );
    if (row.inserted) return 'inserted';
    if (
      ['analyzed', 'skipped'].includes(row.status) &&
      metricsMateriallyChanged(row.analyzed_metrics, { views: item.viewCount, likes: item.likeCount })
    ) {
      await query(`UPDATE discovered_videos SET status = 'new', updated_at = now() WHERE id = $1`, [id]);
      return 'requeued';
    }
    return 'updated';
  }
}
