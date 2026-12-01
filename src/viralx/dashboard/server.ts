import express from 'express';
import * as path from 'path';
import * as fs from 'fs';
import { CONFIG } from '../config.js';
import { runPerformanceAudit } from '../analyzer/performance.js';
import { TrendScout } from '../research/trend-scout.js';
import { DraftQueue } from '../engine/draft-queue.js';
import { RepoImprover } from '../devops/repo-improver.js';
import { LearningMatrix } from '../growth/learning-matrix.js';
import { VideoStudio } from '../engine/video-studio.js';

export function createDashboardServer(): express.Express {
  const app = express();
  app.use(express.json());

  const publicDir = path.resolve('src/viralx/dashboard/public');
  app.use(express.static(publicDir));

  // 1. Overview API
  app.get('/api/overview', async (_req, res) => {
    try {
      let report: any = null;
      if (fs.existsSync(CONFIG.paths.performanceFile)) {
        report = JSON.parse(fs.readFileSync(CONFIG.paths.performanceFile, 'utf-8'));
      } else {
        report = await runPerformanceAudit();
      }
      res.json({ ok: true, data: report });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 2. Trends API
  app.get('/api/trends', async (_req, res) => {
    try {
      let trends: any = null;
      if (fs.existsSync(CONFIG.paths.trendsFile)) {
        trends = JSON.parse(fs.readFileSync(CONFIG.paths.trendsFile, 'utf-8'));
      } else {
        const scout = new TrendScout();
        const opps = await scout.discoverOpportunities('TECH_MEME_CHANNEL');
        trends = { lastUpdated: new Date().toISOString(), opportunities: opps };
      }
      res.json({ ok: true, data: trends });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 3. Drafts API
  app.get('/api/drafts', (_req, res) => {
    const queue = new DraftQueue();
    res.json({ ok: true, data: queue.getDrafts() });
  });

  // 4. Learning Matrix API
  app.get('/api/learning', (_req, res) => {
    const matrix = new LearningMatrix();
    res.json({ ok: true, data: matrix.getKnowledge() });
  });

  // 5. DevOps Improvements API
  app.get('/api/improvements', (_req, res) => {
    const improver = new RepoImprover();
    res.json({
      ok: true,
      audit: improver.runAudit(),
      history: improver.getHistory(),
    });
  });

  // 6. Action Triggers
  app.post('/api/action/audit', async (_req, res) => {
    try {
      const report = await runPerformanceAudit();
      res.json({ ok: true, message: 'Performance audit completed', data: report });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/action/scout', async (req, res) => {
    try {
      const channel = req.body?.channel || 'TECH_MEME_CHANNEL';
      const scout = new TrendScout();
      const opps = await scout.discoverOpportunities(channel);
      res.json({ ok: true, message: 'Trend scouting completed', data: opps });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/action/draft', async (_req, res) => {
    try {
      const scout = new TrendScout();
      const opps = await scout.discoverOpportunities('TECH_MEME_CHANNEL');
      const topOpp = opps[0] || {
        topic: 'AI Autonomous Systems',
        targetChannel: 'TECH_MEME_CHANNEL',
        suggestedFormat: 'REEL',
        hookVariations: {
          hookA_Curiosity: 'Nobody realized what just happened in AI.',
          hookB_Shock: 'This AI model is replacing full teams.',
          hookC_DirectValue: 'How to automate your daily work.',
        },
        whyItCouldGoViral: 'High fear & fascination trigger',
        estimatedViralityScore: 92,
      };

      const studio = new VideoStudio();
      const script = `${topOpp.hookVariations.hookA_Curiosity} ${topOpp.whyItCouldGoViral} Stay tuned for what happens next!`;
      const draft = await studio.generateDraftReel(topOpp, script);

      res.json({ ok: true, message: 'Draft generated successfully', data: draft });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  return app;
}

export function startDashboardServer(port: number = CONFIG.server.port): void {
  const app = createDashboardServer();
  app.listen(port, () => {
    console.log(`\n============================================================`);
    console.log(`   🌐 ViralX Web Dashboard Live: http://localhost:${port}`);
    console.log(`============================================================\n`);
  });
}

// Standalone execution
if (process.argv[1] && process.argv[1].includes('dashboard')) {
  startDashboardServer();
}
