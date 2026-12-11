import express from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';
import { createAutopilotRouter } from '../autopilot/api.js';

const WEB_DIST = path.resolve('web/dist');

export function hasCommandCenterBuild(): boolean {
  return fs.existsSync(path.join(WEB_DIST, 'index.html'));
}

/**
 * Mounts the Reelsmith Command Center on an Express app: the authenticated /api plus the built web/ UI
 * with a client-side routing fallback. Used by the Cloud Run bot server and by `npm run dashboard`.
 */
export function mountCommandCenter(app: express.Express): void {
  app.set('trust proxy', 1); // Cloud Run's front end: real client IP for rate limits, https for secure cookies
  app.use('/api', express.json({ limit: '100kb' }), createAutopilotRouter());
  if (!hasCommandCenterBuild()) return;
  app.use(express.static(WEB_DIST, { index: false, maxAge: '1h' }));
  // index.html must never be cached: it points at the current hashed bundle, so a stale copy shows an old UI
  app.get(/^\/(?!api\/|media\/|webhook|health).*/, (_req, res) => res.sendFile(path.join(WEB_DIST, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }));
}

export function createDashboardServer(): express.Express {
  const app = express();
  mountCommandCenter(app);
  if (!hasCommandCenterBuild()) app.get('/', (_req, res) => res.send('Command Center UI not built: run `npm run web:build`.'));
  return app;
}

export function startDashboardServer(port: number = CONFIG.server.port): void {
  createDashboardServer().listen(port, () => console.log(`[Reelsmith] Command Center: http://localhost:${port}`));
}

// Standalone execution: npm run dashboard
if (process.argv[1]?.endsWith('dashboard/server.js')) {
  startDashboardServer();
}
