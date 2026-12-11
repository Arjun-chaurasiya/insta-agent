import express from 'express';
import { ChannelType } from '../types.js';
import { authRoutes, AuthedRequest, rateLimit, requireAuth } from './auth.js';
import { autopilot } from './autopilot-orchestrator.js';
import { scheduler } from './autopilot-scheduler.js';
import { AUTOPILOT } from './config.js';
import * as q from './dashboard-queries.js';
import * as drafts from './drafts.js';
import { logActivity } from './notifier.js';
import { buildReport, reportToCsv, ReportType } from './reports.js';
import { describeSettings, refreshSettings, updateSettings } from './settings.js';
import { streamVideo } from './video-store.js';
import { query, getState } from '../trends/trend-database.js';

type Handler = (req: AuthedRequest, res: express.Response) => Promise<unknown>;

/** Wraps a handler: JSON result, 404 for null, 4xx for draft rule violations, 500 (logged, not leaked) otherwise. */
const handle = (fn: Handler) => async (req: express.Request, res: express.Response) => {
  try {
    const out = await fn(req as AuthedRequest, res);
    if (res.headersSent) return;
    if (out === null) return void res.status(404).json({ error: 'not found' });
    res.json(out);
  } catch (err: any) {
    if (err instanceof drafts.DraftActionError) return void res.status(err.status).json({ error: err.message });
    if (err?.message?.startsWith('Invalid autopilot configuration') || err?.message?.startsWith('Not editable')) return void res.status(400).json({ error: err.message });
    console.error('[Autopilot API]', err);
    if (!res.headersSent) res.status(500).json({ error: 'internal error' });
  }
};

const sensitiveLimiter = rateLimit(30, 60 * 60_000);
/** Publishing, regeneration and mode changes cost money or post publicly: cap them per user per hour. */
function sensitive(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  if (!sensitiveLimiter(req.actor || req.ip || 'unknown')) return void res.status(429).json({ error: 'too many sensitive actions this hour' });
  next();
}

/**
 * JSON API for the Command Center and for automation (Cloud Scheduler calls POST /api/autopilot/tick).
 * Every route except /auth/* needs a dashboard session or "Authorization: Bearer $AUTOPILOT_API_TOKEN".
 * Responses never include tokens, keys or credentials.
 */
export function createAutopilotRouter(): express.Router {
  const r = express.Router();
  r.use('/auth', authRoutes());
  r.use(requireAuth);
  r.use(async (_req, _res, next) => {
    await refreshSettings().catch(() => undefined);
    next();
  });

  // Global database guard: if TREND_DATABASE_URL is not set, safely return empty/default responses for database APIs
  r.use((req, res, next) => {
    if (AUTOPILOT.databaseUrl) return next();
    const path = req.path;
    if (path === '/dashboard/overview') {
      return res.json({
        channels: [],
        spendTodayUsd: {},
        spendMonthUsd: 0,
        budgetUsd: AUTOPILOT.dailyBudgetUsd,
        monthlyBudgetUsd: AUTOPILOT.monthlyBudgetUsd,
        status: {
          enabled: AUTOPILOT.enabled,
          paused: false,
          dryRun: AUTOPILOT.dryRun,
          approvalChannels: AUTOPILOT.approvalChannels,
          lastDiscoveryAt: null,
          nextDiscoveryAt: 'on next tick',
          lastAnalysisAt: null,
          nextAnalysisAt: 'on next tick',
          today: { discovered: 0, analyzed: 0, selected: 0, generated: 0, published: 0, simulated: 0, failed_jobs: 0, queued_jobs: 0 },
          spendTodayUsd: {},
          budgetUsd: AUTOPILOT.dailyBudgetUsd,
        },
      });
    }
    if (path === '/autopilot/status') {
      return res.json({
        enabled: AUTOPILOT.enabled,
        paused: false,
        dryRun: AUTOPILOT.dryRun,
        approvalChannels: AUTOPILOT.approvalChannels,
        lastDiscoveryAt: null,
        nextDiscoveryAt: 'on next tick',
        lastAnalysisAt: null,
        nextAnalysisAt: 'on next tick',
        today: { discovered: 0, analyzed: 0, selected: 0, generated: 0, published: 0, simulated: 0, failed_jobs: 0, queued_jobs: 0 },
        spendTodayUsd: {},
        budgetUsd: AUTOPILOT.dailyBudgetUsd,
        emergencyStop: false,
        engines: { leases: {}, discovery: { ok_runs: 0, failed_runs: 0, new_items: 0, sources: [], recent_errors: [] }, analysis: { analyzed: 0, selected: 0, failures: 0, models: [] }, queue: { producing: 0, production_queue: 0, publishing: 0, publish_queue: 0 }, production: { generated: 0, failed: 0, published: 0, publish_failed: 0, scheduled: 0 }, learning: [] },
      });
    }
    if (path === '/trends' || path === '/content/ideas') return res.json({ items: [], total: 0, limit: 30, offset: 0 });
    if (path.startsWith('/studio/') || path === '/drafts' || path === '/published') return res.json([]);
    if (path === '/calendar') return res.json({ timezone: AUTOPILOT.timezone, items: [] });
    if (path === '/activity') return res.json([]);
    if (path === '/analytics/overview') return res.json({ daily: [], totals: { views: 0, likes: 0, comments: 0, shares: 0, saves: 0, published: 0 } });
    if (path === '/analytics/content') return res.json({ top: { views: [], engagement: [], shares: [], saves: [] }, insights: [] });
    if (path === '/analytics') return res.json({});
    if (path === '/reports') return res.json({ type: 'daily', summary: {}, rows: [] });
    if (path === '/settings') return res.json(describeSettings());
    next();
  });

  // ---- Overview & autopilot ----
  r.get('/dashboard/overview', handle(async () => {
    if (!AUTOPILOT.databaseUrl) {
      return {
        channels: [],
        spendTodayUsd: {},
        spendMonthUsd: 0,
        budgetUsd: AUTOPILOT.dailyBudgetUsd,
        monthlyBudgetUsd: AUTOPILOT.monthlyBudgetUsd,
        status: await autopilot.status(),
      };
    }
    return { status: await autopilot.status(), ...(await q.overview()) };
  }));
  r.get('/autopilot/status', handle(async () => ({
    ...(await autopilot.status()),
    emergencyStop: AUTOPILOT.databaseUrl ? await getState<boolean>('emergency_stop', false) : false,
    engines: await engines(),
  })));
  r.get('/trends', handle(async req => {
    if (!AUTOPILOT.databaseUrl) return { items: [], total: 0, limit: 30, offset: 0 };
    return q.trends(req.query);
  }));
  r.get('/studio/jobs', handle(async req => {
    if (!AUTOPILOT.databaseUrl) return [];
    return q.studioJobs(req.query);
  }));
  r.get('/studio/drafts', handle(async req => {
    if (!AUTOPILOT.databaseUrl) return [];
    return q.drafts(req.query);
  }));
  r.get('/studio/published', handle(async req => {
    if (!AUTOPILOT.databaseUrl) return [];
    return q.published(req.query);
  }));
  r.post('/autopilot/pause', handle(async req => {
    await autopilot.setEmergencyStop(false);
    await autopilot.setPaused(false);
    await logActivity('audit', `Autopilot resumed by ${req.actor}`, { actor: req.actor });
    return { paused: false };
  }));
  r.post('/autopilot/emergency-stop', handle(async req => {
    await autopilot.setEmergencyStop(true);
    await logActivity('audit', `EMERGENCY STOP by ${req.actor}: all scheduled work halted`, { actor: req.actor, level: 'error' });
    return { emergencyStop: true };
  }));
  r.post('/autopilot/mode', sensitive, handle(async (req, res) => {
    const { dryRun, approvalChannels } = req.body || {};
    if (dryRun === undefined && approvalChannels === undefined) return void res.status(400).json({ error: 'send dryRun (boolean) and/or approvalChannels (array)' });
    if (dryRun !== undefined) {
      if (typeof dryRun !== 'boolean') return void res.status(400).json({ error: 'dryRun must be boolean' });
      await autopilot.setDryRun(dryRun);
      await logActivity('audit', `${dryRun ? 'Dry-run' : 'LIVE publishing'} mode set by ${req.actor}`, { actor: req.actor, level: dryRun ? 'info' : 'warning' });
    }
    if (approvalChannels !== undefined) {
      if (!Array.isArray(approvalChannels)) return void res.status(400).json({ error: 'approvalChannels must be an array' });
      await updateSettings({ AUTOPILOT_APPROVAL_CHANNELS: approvalChannels });
      await logActivity('audit', `Approval required for [${approvalChannels.join(', ') || 'none'}] set by ${req.actor}`, { actor: req.actor });
    }
    return { dryRun: (await autopilot.status()).dryRun, approvalChannels: AUTOPILOT.approvalChannels };
  }));
  // Cloud Scheduler hits this every few minutes; awaiting keeps the request (and CPU) alive while work runs
  r.post('/autopilot/tick', handle(async () => ({ ran: await scheduler.tick({ awaitWorkers: true }) })));

  // ---- Trends ----
  r.get('/trends', handle(req => q.trends(req.query)));
  r.get('/trends/:id', handle(req => q.trendDetail(String(req.params.id))));
  r.post('/trends/:id/create-content', sensitive, handle(async req => {
    const channel = req.body?.channel as ChannelType | undefined;
    return autopilot.createContentFromTrend(String(req.params.id), req.actor!, channel);
  }));
  r.get('/content/ideas', handle(req => autopilot.ideas(Number(req.query.limit) || 50)));

  // ---- Studio & drafts ----
  r.get('/studio/jobs', handle(req => q.studioJobs(req.query)));
  r.get('/studio/jobs/:id', handle(req => q.jobDetail(String(req.params.id))));
  r.get('/production/jobs', handle(req => q.studioJobs(req.query))); // kept for API clients of the first autopilot release
  r.get('/drafts', handle(req => q.drafts(req.query)));
  r.get('/drafts/:id', handle(req => q.jobDetail(String(req.params.id))));
  r.post('/drafts/:id/approve', handle(async req => (await drafts.approve(String(req.params.id), req.actor!), { ok: true })));
  r.post('/drafts/:id/reject', handle(async req => (await drafts.reject(String(req.params.id), req.actor!, String(req.body?.reason || '').slice(0, 500)), { ok: true })));
  r.patch('/drafts/:id', handle(async req => (await drafts.edit(String(req.params.id), req.body || {}, req.actor!), q.jobDetail(String(req.params.id)))));
  r.post('/drafts/:id/schedule', sensitive, handle(async req => {
    const at = req.body?.at === null ? null : new Date(String(req.body?.at));
    await drafts.schedule(String(req.params.id), at, req.actor!);
    return { ok: true };
  }));
  r.post('/drafts/:id/publish', sensitive, handle(req => drafts.publishNow(String(req.params.id), req.actor!)));
  r.post('/drafts/:id/regenerate', sensitive, handle(async req => {
    await drafts.regenerate(String(req.params.id), req.actor!, { mode: req.body?.mode, channel: req.body?.channel });
    return { ok: true };
  }));
  r.delete('/drafts/:id', handle(async req => (await drafts.remove(String(req.params.id), req.actor!), { ok: true })));
  r.get('/schedule/check', handle(async (req, res) => {
    const at = new Date(String(req.query.at));
    if (isNaN(at.getTime()) || !req.query.channel) return void res.status(400).json({ error: 'at and channel are required' });
    return { conflict: await drafts.scheduleConflict(String(req.query.jobId || '0'), req.query.channel as ChannelType, at) };
  }));

  // Video bytes for the player, streamed from private storage (supports Range for seeking)
  r.get('/media/jobs/:id/video', async (req, res) => {
    try {
      const [row] = /^\d+$/.test(req.params.id) ? await query<{ video_ref: string | null }>('SELECT video_ref FROM production_jobs WHERE id = $1', [req.params.id]) : [];
      if (!row?.video_ref) return void res.status(404).json({ error: 'no video for this job' });
      await streamVideo(row.video_ref, req, res);
    } catch (err: any) {
      console.error('[Autopilot API] media', err);
      if (!res.headersSent) res.status(502).json({ error: 'video storage unavailable' });
    }
  });

  // ---- Published, calendar, activity ----
  r.get('/published', handle(req => q.published(req.query)));
  r.get('/published/:id', handle(req => q.publishedDetail(String(req.params.id))));
  r.get('/calendar', handle(async (req, res) => {
    const from = new Date(String(req.query.from));
    const to = new Date(String(req.query.to));
    if (isNaN(from.getTime()) || isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 100 * 24 * 3600_000) {
      return void res.status(400).json({ error: 'from/to must be ISO dates, at most 100 days apart' });
    }
    return { timezone: AUTOPILOT.timezone, items: await q.calendar(from, to, req.query.channel as string) };
  }));
  r.get('/activity', handle(req => q.activity(req.query)));

  // ---- Analytics & reports ----
  r.get('/analytics/overview', handle(req => q.analyticsOverview(Math.min(Math.max(Number(req.query.days) || 30, 1), 365))));
  r.get('/analytics/content', handle(async req => ({
    top: Object.fromEntries(await Promise.all(['views', 'engagement', 'shares', 'saves'].map(async m => [m, await q.topContent(m, req.query.channel as string)]))),
    insights: await Promise.all((['TECH_MEME_CHANNEL', 'STORY_CHANNEL'] as ChannelType[]).map(c => autopilot.learning.analyze(c))),
  })));
  r.get('/analytics', handle(() => autopilot.analytics()));
  r.get('/reports', handle(async (req, res) => {
    const type = String(req.query.type || 'daily') as ReportType;
    if (!['daily', 'weekly', 'monthly', 'production'].includes(type)) return void res.status(400).json({ error: 'type must be daily, weekly, monthly or production' });
    const date = req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date)) ? String(req.query.date) : undefined;
    const report = await buildReport(type, date);
    if (req.query.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="reelsmith-${type}-${date || 'latest'}.csv"`);
      return void res.send(reportToCsv(report));
    }
    if (req.query.format === 'json') res.setHeader('Content-Disposition', `attachment; filename="reelsmith-${type}-${date || 'latest'}.json"`);
    return report;
  }));

  // ---- Settings ----
  r.get('/settings', handle(() => describeSettings()));
  r.put('/settings', sensitive, handle(async req => {
    await updateSettings(req.body || {});
    await logActivity('audit', `Settings changed by ${req.actor}: ${Object.keys(req.body || {}).join(', ')}`, { actor: req.actor });
    return describeSettings();
  }));

  return r;
}

/** Per-engine health for the Autopilot page, from leases, discovery runs and the queue. */
async function engines() {
  const leases = Object.fromEntries(
    (await query<{ key: string; value: any }>(`SELECT key, value FROM autopilot_state WHERE key LIKE 'lease:%'`)).map(r => [r.key.slice(6), r.value.lastRun || null])
  );
  const [disc] = await query(
    `SELECT COUNT(*) FILTER (WHERE status = 'success')::int AS ok_runs, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_runs,
            COALESCE(SUM(items_new), 0)::int AS new_items, ARRAY_AGG(DISTINCT source) AS sources,
            (ARRAY_AGG(source || ': ' || error ORDER BY started_at DESC) FILTER (WHERE error IS NOT NULL))[1:5] AS recent_errors
     FROM discovery_runs WHERE started_at >= now() - interval '24 hours'`
  );
  const [ana] = await query(
    `SELECT COUNT(*)::int AS analyzed, (SELECT COUNT(*) FROM content_ideas WHERE status = 'selected' AND created_at >= now() - interval '24 hours')::int AS selected,
            (SELECT COUNT(*) FROM discovered_videos WHERE status = 'failed' AND updated_at >= now() - interval '24 hours')::int AS failures,
            ARRAY_AGG(DISTINCT model) AS models
     FROM trend_analysis WHERE updated_at >= now() - interval '24 hours'`
  );
  const [jobs] = await query(
    `SELECT COUNT(*) FILTER (WHERE kind = 'produce' AND status = 'running')::int AS producing,
            COUNT(*) FILTER (WHERE kind = 'produce' AND status = 'queued')::int AS production_queue,
            COUNT(*) FILTER (WHERE kind = 'publish' AND status = 'running')::int AS publishing,
            COUNT(*) FILTER (WHERE kind = 'publish' AND status = 'queued')::int AS publish_queue
     FROM job_queue`
  );
  const [prod] = await query(
    `SELECT COUNT(*) FILTER (WHERE video_ref IS NOT NULL)::int AS generated, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
            (SELECT COUNT(DISTINCT production_job_id) FROM published_content WHERE dry_run = false AND published_at >= now() - interval '24 hours')::int AS published,
            COUNT(*) FILTER (WHERE status = 'publish_failed')::int AS publish_failed,
            COUNT(*) FILTER (WHERE status = 'ready' AND scheduled_at IS NOT NULL)::int AS scheduled
     FROM production_jobs WHERE updated_at >= now() - interval '24 hours'`
  );
  const [learn] = await query(
    `SELECT MAX(collected_at) AS last_sync, COUNT(DISTINCT published_id)::int AS posts FROM content_performance WHERE collected_at >= now() - interval '7 days'`
  );
  const providers = await query(`SELECT payload->>'videoProvider' AS provider, COUNT(*)::int AS n FROM production_jobs WHERE payload ? 'videoProvider' GROUP BY 1`);
  const settings = await describeSettings();
  return {
    scout: { lastRun: leases.discovery, intervalMin: AUTOPILOT.discoveryIntervalMin, last24h: disc, configuredSources: settings.discoverySources },
    intelligence: { lastRun: leases.analysis, intervalMin: AUTOPILOT.analysisIntervalMin, last24h: ana, model: settings.ai.analysisModel },
    studio: { producing: jobs.producing, queue: jobs.production_queue, last24h: { generated: prod.generated, failed: prod.failed }, providers, configuredProviders: settings.ai.videoProviders },
    publishing: {
      publishing: jobs.publishing, queue: jobs.publish_queue, scheduled: prod.scheduled,
      last24h: { published: prod.published, failed: prod.publish_failed },
      connections: settings.channels.map(c => ({ channel: c.id, handle: c.handle, ...c.connections })),
    },
    learning: { lastRun: leases.metrics, lastSync: learn.last_sync, postsMeasured7d: learn.posts, dailyAuditLastRun: leases.daily_audit },
  };
}
