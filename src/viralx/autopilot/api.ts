import * as crypto from 'crypto';
import express from 'express';
import { autopilot } from './autopilot-orchestrator.js';
import { scheduler } from './autopilot-scheduler.js';
import { AUTOPILOT } from './config.js';

function authorized(header: string | undefined): boolean {
  if (!AUTOPILOT.apiToken || !header?.startsWith('Bearer ')) return false;
  const a = crypto.createHash('sha256').update(header.slice(7)).digest();
  const b = crypto.createHash('sha256').update(AUTOPILOT.apiToken).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * JSON API for the future dashboard and for Cloud Scheduler (POST /api/autopilot/tick).
 * Every route needs "Authorization: Bearer $AUTOPILOT_API_TOKEN"; without a configured token the API is off.
 * Responses carry content and status only, never tokens or credentials.
 */
export function createAutopilotRouter(): express.Router {
  const r = express.Router();
  r.use((req, res, next) => {
    if (!AUTOPILOT.apiToken) return void res.status(503).json({ error: 'AUTOPILOT_API_TOKEN not configured' });
    if (!AUTOPILOT.databaseUrl) return void res.status(503).json({ error: 'TREND_DATABASE_URL not configured' });
    if (!authorized(req.get('Authorization'))) return void res.sendStatus(401);
    next();
  });

  const handle = (fn: (req: express.Request) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req));
    } catch (err: any) {
      console.error('[Autopilot API]', err);
      res.status(500).json({ error: 'internal error' });
    }
  };
  const limit = (req: express.Request, fallback: number) => Math.max(1, Math.min(Number(req.query.limit) || fallback, 200));

  r.get('/autopilot/status', handle(() => autopilot.status()));
  r.get('/trends', handle(req => autopilot.trends({ limit: limit(req, 20), minScore: req.query.minScore ? Number(req.query.minScore) : 0, channel: req.query.channel as string | undefined })));
  r.get('/trends/:id', async (req, res, next) => {
    const row = await autopilot.trend(String(req.params.id)).catch(next);
    if (row) res.json(row);
    else if (row === null) res.status(404).json({ error: 'not found' });
  });
  r.get('/content/ideas', handle(req => autopilot.ideas(limit(req, 50))));
  r.get('/production/jobs', handle(req => autopilot.productionJobs(limit(req, 50))));
  r.get('/published', handle(req => autopilot.published(Math.min(Number(req.query.hours) || 168, 24 * 90))));
  r.get('/analytics', handle(() => autopilot.analytics()));
  r.post('/autopilot/pause', handle(async () => (await autopilot.setPaused(true), { paused: true })));
  r.post('/autopilot/resume', handle(async () => (await autopilot.setPaused(false), { paused: false })));
  r.post('/autopilot/mode', (req, res, next) => {
    if (typeof req.body?.dryRun !== 'boolean') return void res.status(400).json({ error: 'body must be {"dryRun": boolean}' });
    handle(async () => (await autopilot.setDryRun(req.body.dryRun), { dryRun: req.body.dryRun }))(req, res).catch(next);
  });
  r.post('/production/jobs/:id/approve', handle(async req => ({ approved: await autopilot.approve(String(req.params.id)) })));
  r.post('/production/jobs/:id/reject', handle(async req => ({ rejected: await autopilot.reject(String(req.params.id)) })));
  // Cloud Scheduler hits this every few minutes; awaiting keeps the request (and CPU) alive while work runs
  r.post('/autopilot/tick', handle(async () => ({ ran: await scheduler.tick({ awaitWorkers: true }) })));
  return r;
}
