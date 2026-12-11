import { query, startOfLocalDay } from '../trends/trend-database.js';
import { AUTOPILOT, CHANNELS } from './config.js';
import { autopilot } from './autopilot-orchestrator.js';

export type ReportType = 'daily' | 'weekly' | 'monthly' | 'production';

const DAY = 24 * 3600_000;

function periodFor(type: ReportType, date?: string): { from: Date; to: Date; label: string } {
  // `date` is a local calendar day (YYYY-MM-DD); the period ends at the end of that day
  const anchor = date ? new Date(`${date}T12:00:00Z`) : new Date();
  const end = new Date(startOfLocalDay(anchor).getTime() + DAY);
  const days = type === 'daily' ? 1 : type === 'weekly' ? 7 : 30;
  const from = new Date(end.getTime() - days * DAY);
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: AUTOPILOT.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return { from, to: end, label: days === 1 ? fmt.format(from) : `${fmt.format(from)} → ${fmt.format(new Date(end.getTime() - 1))}` };
}

async function productionStats(from: Date, to: Date) {
  const [s] = await query(
    `SELECT COUNT(*)::int AS jobs,
       COUNT(*) FILTER (WHERE video_ref IS NOT NULL OR status IN ('published', 'published_dry_run'))::int AS generated,
       COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
       COUNT(*) FILTER (WHERE quality IS NOT NULL)::int AS quality_checked,
       COUNT(*) FILTER (WHERE (quality->>'isValid')::boolean)::int AS quality_passed,
       COALESCE(SUM(regenerations), 0)::int AS regenerations
     FROM production_jobs WHERE created_at >= $1 AND created_at < $2`,
    [from, to]
  );
  // Durations from the recorded stage timestamps: script -> draft_ready (generation), rendering -> quality_check (render)
  const [t] = await query(
    `WITH st AS (
       SELECT id, (SELECT MIN((e->>'at')::timestamptz) FROM jsonb_array_elements(stage_history) e WHERE e->>'stage' = 'script') AS s,
              (SELECT MAX((e->>'at')::timestamptz) FROM jsonb_array_elements(stage_history) e WHERE e->>'stage' = 'draft_ready') AS d,
              (SELECT MAX((e->>'at')::timestamptz) FROM jsonb_array_elements(stage_history) e WHERE e->>'stage' = 'rendering') AS r,
              (SELECT MAX((e->>'at')::timestamptz) FROM jsonb_array_elements(stage_history) e WHERE e->>'stage' = 'quality_check') AS q
       FROM production_jobs WHERE created_at >= $1 AND created_at < $2)
     SELECT ROUND(AVG(EXTRACT(EPOCH FROM d - s)) FILTER (WHERE d > s))::int AS avg_generation_sec,
            ROUND(AVG(EXTRACT(EPOCH FROM q - r)) FILTER (WHERE q > r))::int AS avg_render_sec
     FROM st`,
    [from, to]
  );
  const [c] = await query(
    `SELECT COALESCE(SUM(usd) FILTER (WHERE kind = 'video_generation'), 0)::float AS video_usd, COALESCE(SUM(usd), 0)::float AS total_usd
     FROM cost_ledger WHERE created_at >= $1 AND created_at < $2`,
    [from, to]
  );
  const providerErrors = await query(
    `SELECT LEFT(error, 120) AS error, COUNT(*)::int AS n FROM production_jobs
     WHERE status = 'failed' AND created_at >= $1 AND created_at < $2 GROUP BY 1 ORDER BY 2 DESC LIMIT 5`,
    [from, to]
  );
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  return {
    jobs: s.jobs,
    generated: s.generated,
    failed: s.failed,
    generationSuccessRatePct: pct(s.generated, s.generated + s.failed),
    failureRatePct: pct(s.failed, s.generated + s.failed),
    qualityGatePassRatePct: pct(s.quality_passed, s.quality_checked),
    regenerations: s.regenerations,
    avgGenerationSec: t.avg_generation_sec,
    avgRenderSec: t.avg_render_sec,
    spendUsd: Math.round(c.total_usd * 100) / 100,
    avgCostPerVideoUsd: s.generated ? Math.round((c.video_usd / s.generated) * 100) / 100 : null,
    topFailureReasons: providerErrors,
  };
}

export async function buildReport(type: ReportType, date?: string) {
  const { from, to, label } = periodFor(type === 'production' ? 'weekly' : type, date);
  const count = async (sql: string) => (await query<{ n: number }>(sql, [from, to]))[0].n;

  const production = await productionStats(from, to);
  if (type === 'production') return { type, period: label, from, to, generatedAt: new Date(), production };

  const [discovered, analyzed, ideas, published, drafts] = await Promise.all([
    count(`SELECT COUNT(*)::int AS n FROM discovered_videos WHERE discovered_at >= $1 AND discovered_at < $2`),
    count(`SELECT COUNT(*)::int AS n FROM trend_analysis WHERE updated_at >= $1 AND updated_at < $2`),
    count(`SELECT COUNT(*)::int AS n FROM content_ideas WHERE status = 'selected' AND created_at >= $1 AND created_at < $2`),
    count(`SELECT COUNT(DISTINCT production_job_id)::int AS n FROM published_content WHERE dry_run = false AND published_at >= $1 AND published_at < $2`),
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM production_jobs WHERE status = 'awaiting_approval'`).then(r => r[0].n), // current backlog, not period-bound
  ]);
  const opportunities = await query(
    `SELECT dv.id, dv.url, COALESCE(dv.title, LEFT(dv.caption, 100)) AS title, ts.channel, ts.total, ts.tier, ts.metrics_verified
     FROM trend_scores ts JOIN discovered_videos dv ON dv.id = ts.video_id
     WHERE ts.updated_at >= $1 AND ts.updated_at < $2 ORDER BY ts.total DESC LIMIT 5`,
    [from, to]
  );
  const engagement = await query(
    `SELECT channel, COUNT(*)::int AS posts, SUM((metrics->>'views')::numeric)::bigint AS views, SUM((metrics->>'reach')::numeric)::bigint AS reach,
            SUM((metrics->>'likes')::numeric)::bigint AS likes, SUM((metrics->>'comments')::numeric)::bigint AS comments,
            SUM((metrics->>'shares')::numeric)::bigint AS shares, SUM((metrics->>'saved')::numeric)::bigint AS saves
     FROM account_media WHERE published_at >= $1 AND published_at < $2 GROUP BY channel`,
    [from, to]
  );
  const ranked = await query(
    `SELECT am.media_id, am.channel, am.permalink, LEFT(am.caption, 100) AS caption, (am.metrics->>'views')::bigint AS views,
            CASE WHEN (am.metrics->>'reach')::numeric > 0 THEN ROUND(((COALESCE((am.metrics->>'likes')::numeric,0) + COALESCE((am.metrics->>'comments')::numeric,0)
              + COALESCE((am.metrics->>'shares')::numeric,0) + COALESCE((am.metrics->>'saved')::numeric,0)) / (am.metrics->>'reach')::numeric) * 100, 2) END AS engagement_pct
     FROM account_media am WHERE am.published_at >= $1 AND am.published_at < $2 AND am.metrics ? 'reach'
     ORDER BY engagement_pct DESC NULLS LAST`,
    [from, to]
  );
  const failures = await query(
    `SELECT kind, LEFT(error, 160) AS error, attempts, failed_at FROM failed_jobs WHERE failed_at >= $1 AND failed_at < $2 ORDER BY failed_at DESC LIMIT 20`,
    [from, to]
  );
  const spend = await query(
    `SELECT channel, kind, ROUND(SUM(usd)::numeric, 2)::float AS usd FROM cost_ledger WHERE created_at >= $1 AND created_at < $2 GROUP BY 1, 2 ORDER BY 1, 2`,
    [from, to]
  );

  const base = {
    type, period: label, from, to, generatedAt: new Date(),
    summary: { discovered, analyzed, ideas, videosCreated: production.generated, draftsAwaitingApproval: drafts, published, failedJobs: failures.length },
    bestOpportunities: opportunities,
    engagement,
    spend,
    failures,
  };
  if (type === 'daily') return base;

  // Weekly/monthly: what worked, from the learning engine's grouping of our own published posts
  const insights = await Promise.all(CHANNELS.map(c => autopilot.learning.analyze(c)));
  const byChannel = engagement.map((e: any) => ({ channel: e.channel, reach: Number(e.reach) || 0 }));
  return {
    ...base,
    production,
    bestReel: ranked[0] || null,
    worstReel: ranked.length > 1 ? ranked[ranked.length - 1] : null,
    bestChannel: byChannel.sort((a, b) => b.reach - a.reach)[0]?.channel || null,
    whatWorked: insights.map(i => ({ channel: i.channel, styles: i.byStyle.slice(0, 2), hooks: i.byHookCategory.slice(0, 2), postsMeasured: i.postsMeasured })),
    whatDidNot: insights.map(i => ({ channel: i.channel, styles: i.byStyle.slice(-2), hooks: i.byHookCategory.slice(-2) })),
    recommendations: await Promise.all(CHANNELS.map(async c => ({ channel: c, learnings: await autopilot.learning.learningsFor(c) }))),
  };
}

/** Flattens a report into CSV rows of section,key,value so every field survives export. */
export function reportToCsv(report: unknown): string {
  const rows: string[][] = [['section', 'key', 'value']];
  const walk = (v: unknown, pathParts: string[]) => {
    if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
      for (const [k, child] of Object.entries(v)) walk(child, [...pathParts, k]);
    } else {
      rows.push([pathParts[0] || '', pathParts.slice(1).join('.'), v instanceof Date ? v.toISOString() : String(v ?? '')]);
    }
  };
  walk(report, []);
  // Leading = + - @ would run as a formula in Excel/Sheets (captions are untrusted text)
  const cell = (c: string) => (/^[=+\-@]/.test(c) && isNaN(Number(c)) ? `'${c}` : c);
  return rows.map(r => r.map(c => cell(c)).map(c => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
}
