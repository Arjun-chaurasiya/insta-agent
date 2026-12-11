import { getState, query, spentThisMonth, spentToday, startOfLocalDay } from '../trends/trend-database.js';
import { ChannelType } from '../types.js';
import { AUTOPILOT, CHANNELS } from './config.js';
import { REGENERATION_CAPABILITIES } from './drafts.js';

/**
 * Read models for the Command Center. Every number comes from a persisted row; a metric the platform did not
 * report stays null rather than being estimated.
 */

const channelParam = (c?: string) => (c && (CHANNELS as string[]).includes(c) ? c : null);
const clampLimit = (n: unknown, d: number, max = 200) => Math.max(1, Math.min(Number(n) || d, max));

export async function overview() {
  const today = startOfLocalDay();
  const rows = await query<{ channel: ChannelType } & Record<string, number>>(
    `SELECT c.channel,
      (SELECT COUNT(*) FROM discovered_videos WHERE channel = c.channel)::int AS trends_discovered,
      (SELECT COUNT(*) FROM discovered_videos WHERE channel = c.channel AND discovered_at >= $1)::int AS trends_discovered_today,
      (SELECT COUNT(*) FROM trend_scores WHERE channel = c.channel)::int AS trends_analyzed,
      (SELECT COUNT(*) FROM content_ideas WHERE channel = c.channel AND status = 'selected')::int AS content_ideas,
      (SELECT COUNT(*) FROM production_jobs WHERE channel = c.channel AND video_ref IS NOT NULL)::int AS videos_generated,
      (SELECT COUNT(*) FROM production_jobs WHERE channel = c.channel AND status IN ('queued', 'producing'))::int AS in_production,
      (SELECT COUNT(*) FROM production_jobs WHERE channel = c.channel AND status = 'awaiting_approval')::int AS drafts_awaiting,
      (SELECT COUNT(*) FROM production_jobs WHERE channel = c.channel AND status = 'ready')::int AS scheduled,
      (SELECT COUNT(DISTINCT production_job_id) FROM published_content WHERE channel = c.channel AND dry_run = false)::int AS published,
      (SELECT COUNT(DISTINCT production_job_id) FROM published_content WHERE channel = c.channel AND dry_run = true)::int AS simulated,
      (SELECT COUNT(*) FROM production_jobs WHERE channel = c.channel AND status IN ('failed', 'publish_failed'))::int AS failed_jobs
     FROM unnest($2::text[]) AS c(channel)`,
    [today, CHANNELS]
  );
  const spend = Object.fromEntries(await Promise.all(CHANNELS.map(async c => [c, Math.round((await spentToday(c)) * 100) / 100])));
  return {
    channels: rows,
    spendTodayUsd: spend,
    spendMonthUsd: Math.round((await spentThisMonth()) * 100) / 100,
    budgetUsd: AUTOPILOT.dailyBudgetUsd,
    monthlyBudgetUsd: AUTOPILOT.monthlyBudgetUsd,
  };
}

export async function trends(q: Record<string, unknown>) {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (channelParam(q.channel as string)) add('COALESCE(ts.channel, dv.channel) = ?', q.channel);
  if (q.source) add('dv.source = ?', q.source);
  if (q.status) add('dv.status = ?', q.status);
  if (q.minScore) add('ts.total >= ?', Number(q.minScore));
  if (q.tier) add('ts.tier = ?', q.tier);
  if (q.creator) add('dv.creator_username ILIKE ?', `%${q.creator}%`);
  if (q.search) add('(dv.title ILIKE ? OR dv.caption ILIKE ?)', `%${q.search}%`);
  if (q.since) add('dv.discovered_at >= ?', new Date(String(q.since)));
  if (q.production === 'yes') where.push('pj.id IS NOT NULL');
  if (q.production === 'no') where.push('pj.id IS NULL');
  const sort = ({ score: 'ts.total DESC NULLS LAST', likes: 'dv.like_count DESC NULLS LAST', published: 'dv.published_at DESC NULLS LAST' } as Record<string, string>)[String(q.sort)] || 'dv.discovered_at DESC';
  const limit = clampLimit(q.limit, 30);
  const offset = Math.max(0, Number(q.offset) || 0);
  params.push(limit, offset);
  const rows = await query(
    `SELECT dv.id, dv.source, dv.channel AS discovered_for, dv.category, dv.media_kind, dv.url, dv.creator_username, dv.creator_profile_url,
            dv.title, dv.caption, dv.hashtags, dv.published_at, dv.view_count, dv.like_count, dv.comment_count, dv.thumbnail_url,
            dv.discovered_at, dv.status, ts.channel, ts.total, ts.tier, ts.confidence, ts.metrics_verified, ta.basis AS analysis_basis,
            ta.analysis->'scores'->'relevance' AS relevance, pj.id AS production_job_id, pj.status AS production_status,
            COUNT(*) OVER()::int AS total_count
     FROM discovered_videos dv
     LEFT JOIN trend_scores ts ON ts.video_id = dv.id
     LEFT JOIN trend_analysis ta ON ta.video_id = dv.id
     LEFT JOIN content_ideas ci ON ci.video_id = dv.id AND ci.channel = ts.channel
     LEFT JOIN production_jobs pj ON pj.idea_id = ci.id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY ${sort} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { items: rows, total: rows[0]?.total_count ?? 0, limit, offset };
}

export async function trendDetail(id: string) {
  const [row] = await query(
    `SELECT dv.*, ta.analysis, ta.basis AS analysis_basis, ta.model AS analysis_model, ta.updated_at AS analyzed_at,
            ts.channel, ts.total, ts.tier, ts.confidence, ts.metrics_verified, ts.components
     FROM discovered_videos dv LEFT JOIN trend_analysis ta ON ta.video_id = dv.id LEFT JOIN trend_scores ts ON ts.video_id = dv.id
     WHERE dv.id = $1`,
    [id]
  );
  if (!row) return null;
  const ideas = await query(
    `SELECT ci.id, ci.channel, ci.status, ci.decision, ci.created_at, pj.id AS production_job_id, pj.status AS production_status
     FROM content_ideas ci LEFT JOIN production_jobs pj ON pj.idea_id = ci.id WHERE ci.video_id = $1`,
    [id]
  );
  return { ...row, ideas };
}

const JOB_COLUMNS = `pj.id, pj.channel, pj.status, pj.stage, pj.stage_history, pj.video_ref IS NOT NULL AS has_video, pj.public_url, pj.scheduled_at,
  pj.approved_by, pj.approved_at, pj.regenerations, pj.error, pj.quality, pj.created_at, pj.updated_at,
  pj.payload->>'concept' AS concept, pj.payload->>'hook' AS hook, pj.payload->>'style' AS style, pj.payload->>'trendScore' AS trend_score,
  pj.payload->'plan'->>'headline' AS headline, pj.payload->'plan'->>'caption' AS caption, pj.payload->'plan'->>'hashtags' AS hashtags,
  pj.payload->'plan'->>'engagementQuestion' AS engagement_question, (pj.payload->>'renderedDurationSec')::float AS duration_sec,
  ci.video_id AS source_trend_id, dv.url AS source_url, dv.title AS source_title`;

const JOB_JOINS = `FROM production_jobs pj JOIN content_ideas ci ON ci.id = pj.idea_id LEFT JOIN discovered_videos dv ON dv.id = ci.video_id`;

export async function studioJobs(q: Record<string, unknown>) {
  const params: unknown[] = [channelParam(q.channel as string), clampLimit(q.limit, 50)];
  const statuses = q.status ? String(q.status).split(',') : null;
  params.push(statuses);
  return query(
    `SELECT ${JOB_COLUMNS} ${JOB_JOINS}
     WHERE ($1::text IS NULL OR pj.channel = $1) AND ($3::text[] IS NULL OR pj.status = ANY($3)) AND pj.status <> 'deleted'
     ORDER BY pj.updated_at DESC LIMIT $2`,
    params
  );
}

/** Drafts = generated or generating reels that have not been published (or deleted). */
export async function drafts(q: Record<string, unknown>) {
  return studioJobs({ ...q, status: q.status || 'queued,producing,awaiting_approval,ready,rejected,failed', limit: q.limit || 100 });
}

export async function jobDetail(id: string) {
  if (!/^\d+$/.test(id)) return null;
  const [job] = await query(`SELECT ${JOB_COLUMNS}, pj.payload ${JOB_JOINS} WHERE pj.id = $1`, [id]);
  if (!job) return null;
  const [published, activity, queue, cost] = await Promise.all([
    query(`SELECT platform, post_id, url, dry_run, status, published_at FROM published_content WHERE production_job_id = $1 ORDER BY published_at`, [id]),
    query(`SELECT * FROM activity_events WHERE ref_type = 'job' AND ref_id = $1 ORDER BY created_at DESC LIMIT 100`, [id]),
    query(`SELECT kind, status, attempts, max_attempts, run_after, last_error, updated_at FROM job_queue WHERE payload->>'productionJobId' = $1 ORDER BY id`, [id]),
    query(`SELECT COALESCE(SUM(usd), 0)::float AS usd FROM cost_ledger WHERE ref = $1`, [id]),
  ]);
  return { ...job, published, activity, queue, costUsd: cost[0].usd, regeneration: REGENERATION_CAPABILITIES };
}

/** Published reels with their latest platform metrics (from the account media sync). */
export async function published(q: Record<string, unknown>) {
  return query(
    `SELECT pj.id, pj.channel, pj.payload->'plan'->>'headline' AS headline, pj.video_ref IS NOT NULL AS has_video,
            MIN(pc.published_at) AS published_at, BOOL_OR(pc.dry_run) AS dry_run,
            jsonb_agg(jsonb_build_object('platform', pc.platform, 'post_id', pc.post_id, 'url', pc.url, 'dry_run', pc.dry_run) ORDER BY pc.platform) AS platforms,
            (ARRAY_AGG(am.metrics) FILTER (WHERE am.metrics IS NOT NULL))[1] AS metrics,
            (ARRAY_AGG(am.thumbnail_url) FILTER (WHERE am.thumbnail_url IS NOT NULL))[1] AS thumbnail_url
     FROM published_content pc
     JOIN production_jobs pj ON pj.id = pc.production_job_id
     LEFT JOIN account_media am ON am.media_id = pc.post_id AND pc.platform = 'instagram'
     WHERE ($1::text IS NULL OR pc.channel = $1) AND ($2::boolean OR pc.dry_run = false)
     GROUP BY pj.id ORDER BY MIN(pc.published_at) DESC LIMIT $3`,
    [channelParam(q.channel as string), q.includeDryRun === 'true', clampLimit(q.limit, 50)]
  );
}

export async function publishedDetail(id: string) {
  const job = await jobDetail(id);
  if (!job) return null;
  const ig = (job.published as any[]).find(p => p.platform === 'instagram' && !p.dry_run);
  const [media] = ig ? await query(`SELECT * FROM account_media WHERE media_id = $1`, [ig.post_id]) : [];
  const history = ig
    ? await query(
        `SELECT cp.metrics, cp.collected_at FROM content_performance cp JOIN published_content pc ON pc.id = cp.published_id
         WHERE pc.production_job_id = $1 AND pc.platform = 'instagram' ORDER BY cp.collected_at`,
        [id]
      )
    : [];
  return { ...job, media: media || null, metricsHistory: history };
}

/** Everything with a date in [from, to): scheduled, published, awaiting review, failed. */
export async function calendar(from: Date, to: Date, channel?: string) {
  const c = channelParam(channel);
  return query(
    `SELECT 'scheduled' AS kind, pj.id, pj.channel, pj.payload->'plan'->>'headline' AS title, pj.scheduled_at AS at FROM production_jobs pj
       WHERE pj.status = 'ready' AND pj.scheduled_at >= $1 AND pj.scheduled_at < $2 AND ($3::text IS NULL OR pj.channel = $3)
     UNION ALL
     SELECT 'approved', pj.id, pj.channel, pj.payload->'plan'->>'headline', pj.approved_at FROM production_jobs pj
       WHERE pj.status = 'ready' AND pj.scheduled_at IS NULL AND pj.approved_at >= $1 AND pj.approved_at < $2 AND ($3::text IS NULL OR pj.channel = $3)
     UNION ALL
     SELECT CASE WHEN BOOL_OR(pc.dry_run) THEN 'simulated' ELSE 'published' END, pj.id, pj.channel, pj.payload->'plan'->>'headline', MIN(pc.published_at)
       FROM published_content pc JOIN production_jobs pj ON pj.id = pc.production_job_id
       WHERE pc.published_at >= $1 AND pc.published_at < $2 AND ($3::text IS NULL OR pj.channel = $3) GROUP BY pj.id
     UNION ALL
     SELECT 'draft', pj.id, pj.channel, COALESCE(pj.payload->'plan'->>'headline', pj.payload->>'concept'), pj.updated_at FROM production_jobs pj
       WHERE pj.status = 'awaiting_approval' AND pj.updated_at >= $1 AND pj.updated_at < $2 AND ($3::text IS NULL OR pj.channel = $3)
     UNION ALL
     SELECT 'failed', pj.id, pj.channel, COALESCE(pj.payload->'plan'->>'headline', pj.payload->>'concept'), pj.updated_at FROM production_jobs pj
       WHERE pj.status IN ('publish_failed', 'failed') AND pj.updated_at >= $1 AND pj.updated_at < $2 AND ($3::text IS NULL OR pj.channel = $3)
     ORDER BY at`,
    [from, to, c]
  );
}

export async function activity(q: Record<string, unknown>) {
  const category = q.category && q.category !== 'all' ? String(q.category) : null;
  return query(
    `SELECT * FROM activity_events
     WHERE ($1::text IS NULL OR category = $1) AND ($2::boolean = false OR level IN ('error', 'warning'))
       AND ($3::bigint IS NULL OR id < $3)
     ORDER BY id DESC LIMIT $4`,
    [category === 'errors' ? null : category, category === 'errors', q.before ? Number(q.before) : null, clampLimit(q.limit, 50)]
  );
}

const METRIC_KEYS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved'] as const;

/** Channel-wide analytics from the mirrored account media (all reels, not only autopilot ones). */
export async function analyticsOverview(days: number) {
  const since = new Date(Date.now() - days * 24 * 3600_000);
  const media = await query<{ channel: ChannelType; published_at: Date; metrics: Record<string, number>; media_product_type: string }>(
    `SELECT channel, published_at, metrics, media_product_type FROM account_media WHERE published_at >= $1`,
    [since]
  );
  const sum = (rows: typeof media, k: string) => {
    const vals = rows.map(r => r.metrics[k]).filter((v): v is number => typeof v === 'number');
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null; // null = platform never reported it
  };
  const engagement = (rows: typeof media) => {
    const r = rows.filter(x => typeof x.metrics.reach === 'number' && x.metrics.reach > 0);
    if (!r.length) return null;
    return Math.round((r.reduce((a, x) => a + ((x.metrics.likes || 0) + (x.metrics.comments || 0) + (x.metrics.shares || 0) + (x.metrics.saved || 0)) / x.metrics.reach, 0) / r.length) * 10000) / 100;
  };
  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: AUTOPILOT.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });

  const perChannel = CHANNELS.map(channel => {
    const rows = media.filter(m => m.channel === channel);
    const reels = rows.filter(m => m.media_product_type === 'REELS');
    const byDay = new Map<string, Record<string, number>>();
    for (const m of rows) {
      const d = dayFmt.format(new Date(m.published_at));
      const acc = byDay.get(d) || { posts: 0 };
      acc.posts++;
      for (const k of METRIC_KEYS) if (typeof m.metrics[k] === 'number') acc[k] = (acc[k] || 0) + m.metrics[k];
      byDay.set(d, acc);
    }
    return {
      channel,
      posts: rows.length,
      reels: reels.length,
      totals: Object.fromEntries(METRIC_KEYS.map(k => [k, sum(rows, k)])),
      avgEngagementRatePct: engagement(rows),
      series: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date, ...v })),
    };
  });

  const followers = await query<{ channel: ChannelType; date: string; followers: number }>(
    `SELECT DISTINCT ON (channel, d) channel, d AS date, (metrics->>'followers_count')::int AS followers
     FROM (SELECT channel, metrics, collected_at, to_char(collected_at AT TIME ZONE $2, 'YYYY-MM-DD') AS d FROM content_performance
           WHERE published_id IS NULL AND metrics ? 'followers_count' AND collected_at >= $1) s
     ORDER BY channel, d, collected_at DESC`,
    [since, AUTOPILOT.timezone]
  );
  const [{ synced_at }] = await query<{ synced_at: Date | null }>(`SELECT MAX(updated_at) AS synced_at FROM account_media`);
  const insightsErrors = Object.fromEntries(await Promise.all(CHANNELS.map(async c => [c, await getState<string | null>(`insights_error:${c}`, null)])));
  return { days, perChannel, followers, lastSyncedAt: synced_at, insightsErrors, source: 'Instagram Graph API (platform-reported)' };
}

export async function topContent(metric: string, channel?: string, limit = 10) {
  const order: Record<string, string> = {
    views: "COALESCE((metrics->>'views')::numeric, -1)",
    shares: "COALESCE((metrics->>'shares')::numeric, -1)",
    saves: "COALESCE((metrics->>'saved')::numeric, -1)",
    engagement: `CASE WHEN (metrics->>'reach')::numeric > 0 THEN (COALESCE((metrics->>'likes')::numeric,0) + COALESCE((metrics->>'comments')::numeric,0)
                 + COALESCE((metrics->>'shares')::numeric,0) + COALESCE((metrics->>'saved')::numeric,0)) / (metrics->>'reach')::numeric ELSE -1 END`,
  };
  if (!order[metric]) throw new Error('metric must be views, engagement, shares or saves');
  return query(
    `SELECT am.*, pc.production_job_id FROM account_media am
     LEFT JOIN published_content pc ON pc.post_id = am.media_id AND pc.platform = 'instagram'
     WHERE ($1::text IS NULL OR am.channel = $1) AND ${order[metric]} >= 0
     ORDER BY ${order[metric]} DESC LIMIT $2`,
    [channelParam(channel), clampLimit(limit, 10, 50)]
  );
}
