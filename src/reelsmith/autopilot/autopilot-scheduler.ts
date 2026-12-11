import { escapeHtml } from '../bot/telegram-bot.js';
import { closeDb, db, getState, startOfLocalDay, transaction } from '../trends/trend-database.js';
import { autopilot } from './autopilot-orchestrator.js';
import { AUTOPILOT } from './config.js';
import { jobQueue } from './job-queue.js';
import { notify } from './notifier.js';
import { activeJobs, ProductionWorker } from './production-worker.js';
import { PublishingWorker } from './publishing-worker.js';
import { refreshSettings } from './settings.js';

type TaskName = 'discovery' | 'analysis' | 'metrics' | 'daily_audit';

/**
 * Claims a scheduled task across every instance: the lease row is locked, checked and stamped in one
 * transaction, so five overlapping ticks still run the hourly analysis once.
 */
export async function claimTask(name: TaskName, isDue: (lastRun: Date | null, now: Date) => boolean, now = new Date()): Promise<boolean> {
  await db();
  return transaction(async c => {
    const key = `lease:${name}`;
    await c.query(`INSERT INTO autopilot_state (key, value) VALUES ($1, '{}'::jsonb) ON CONFLICT DO NOTHING`, [key]);
    const { rows } = await c.query(`SELECT value FROM autopilot_state WHERE key = $1 FOR UPDATE`, [key]);
    const last = rows[0].value.lastRun ? new Date(rows[0].value.lastRun) : null;
    if (!isDue(last, now)) return false;
    await c.query(`UPDATE autopilot_state SET value = $2, updated_at = now() WHERE key = $1`, [key, JSON.stringify({ lastRun: now.toISOString() })]);
    return true;
  });
}

const every = (minutes: number) => (last: Date | null, now: Date) => !last || now.getTime() - last.getTime() >= minutes * 60_000 - 30_000;

/** Due once per local day, at or after the configured report hour. */
export function dailyAt(hour: number) {
  return (last: Date | null, now: Date) => {
    const today = startOfLocalDay(now);
    return now.getTime() >= today.getTime() + hour * 3600_000 && (!last || last < today);
  };
}

export class AutopilotScheduler {
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private workersBusy = false;
  private production = new ProductionWorker();
  private publishing = new PublishingWorker();

  /** One pass: due scheduled tasks, then the workers. Safe to call from a timer and from Cloud Scheduler at once. */
  async tick(opts: { awaitWorkers?: boolean } = {}): Promise<string[]> {
    if (!AUTOPILOT.enabled || this.ticking) return [];
    this.ticking = true;
    const ran: string[] = [];
    try {
      await refreshSettings();
      if (await getState<boolean>('emergency_stop', false)) return ran;
      const paused = await getState<boolean>('paused', false);
      const run = async (name: TaskName, due: ReturnType<typeof every>, fn: () => Promise<unknown>) => {
        if (!(await claimTask(name, due))) return;
        ran.push(name);
        try {
          await fn();
        } catch (err: any) {
          console.error(`[Autopilot] ${name} failed:`, err);
          await notify(`🚨 <b>Autopilot ${name} failed</b>\n${escapeHtml(err.message)}`, 'system', { level: 'error' });
        }
      };
      // Discovery keeps running while paused so the morning report still shows what trended
      await run('discovery', every(AUTOPILOT.discoveryIntervalMin), () => autopilot.runDiscovery());
      if (!paused) await run('analysis', every(AUTOPILOT.analysisIntervalMin), () => autopilot.runAnalysisCycle());
      await run('metrics', every(AUTOPILOT.metricsIntervalMin), async () => {
        await autopilot.learning.collect();
        await autopilot.learning.updateStrategy();
      });
      await run('daily_audit', dailyAt(AUTOPILOT.dailyReportHour), () => autopilot.runDailyAudit());

      if (!paused) {
        const workers = this.drainWorkers();
        if (opts.awaitWorkers) await workers;
      }
    } finally {
      this.ticking = false;
    }
    return ran;
  }

  /** Publishing first (cheap, time-sensitive), then at most one production per instance at a time. */
  private async drainWorkers(): Promise<void> {
    if (this.workersBusy) return;
    this.workersBusy = true;
    try {
      while (await this.publishing.runOnce()) { /* drain ready posts; guards defer what can't go out yet */ }
      await this.production.runOnce();
    } catch (err: any) {
      console.error('[Autopilot] Worker error:', err);
    } finally {
      this.workersBusy = false;
    }
  }

  start(intervalMs = 60_000): void {
    if (!AUTOPILOT.enabled || this.timer) return;
    console.log(`[Autopilot] Scheduler started (${AUTOPILOT.dryRun ? 'dry run' : 'LIVE'} by default; discovery every ${AUTOPILOT.discoveryIntervalMin}m, analysis every ${AUTOPILOT.analysisIntervalMin}m).`);
    const loop = () => this.tick().catch(err => console.error('[Autopilot] Tick error:', err));
    this.timer = setInterval(loop, intervalMs);
    loop();
    // A SIGTERM listener replaces Node's default exit, so exit explicitly once jobs are handed back
    process.once('SIGTERM', () => void this.shutdown().finally(() => process.exit(0)));
  }

  /** Stops scheduling and hands in-flight jobs back to the queue without burning an attempt. */
  async shutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const job of activeJobs) {
      await jobQueue.release(job, new Date(), 'released on shutdown').catch(() => undefined);
    }
  }
}

export const scheduler = new AutopilotScheduler();

// Standalone worker: node dist/src/reelsmith/autopilot/autopilot-scheduler.js [--once]
if (process.argv[1]?.endsWith('autopilot-scheduler.js')) {
  if (process.argv.includes('--once')) {
    scheduler
      .tick({ awaitWorkers: true })
      .then(ran => console.log(`[Autopilot] Ran: ${ran.join(', ') || 'nothing due'}`))
      .finally(() => closeDb());
  } else {
    scheduler.start();
  }
}
