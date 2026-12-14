import * as os from 'os';
import type pg from 'pg';
import { query } from '../trends/trend-database.js';

export type JobKind = 'produce' | 'publish';

export interface QueueJob<P = any> {
  id: string;
  kind: JobKind;
  dedupe_key: string;
  payload: P;
  priority: number;
  status: 'queued' | 'running' | 'done' | 'dead';
  attempts: number;
  max_attempts: number;
  run_after: Date;
  locked_until: Date | null;
  last_error: string | null;
}

/** Thrown by a handler to push a job back without spending an attempt (daily limit, budget, min interval). */
export class DeferJob extends Error {
  constructor(public readonly until: Date, reason: string) {
    super(reason);
  }
}

export const WORKER_ID = `${os.hostname()}:${process.pid}`;

/**
 * Persistent job queue on PostgreSQL. Claims use FOR UPDATE SKIP LOCKED so any number of workers
 * (or Cloud Run instances) can poll safely; a job whose lock expired (crash, redeploy) is reclaimed.
 */
export class JobQueue {
  /** Idempotent: the same dedupe_key never creates a second job. Returns false if it already existed. */
  async enqueue(kind: JobKind, dedupeKey: string, payload: unknown, opts: { priority?: number; maxAttempts?: number; runAfter?: Date } = {}, c?: pg.PoolClient): Promise<boolean> {
    const run = async (sql: string, params: unknown[]) => (c ? (await c.query(sql, params)).rows : query(sql, params));
    const rows = await run(
      `INSERT INTO job_queue (kind, dedupe_key, payload, priority, max_attempts, run_after)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
      [kind, dedupeKey, JSON.stringify(payload), opts.priority ?? 0, opts.maxAttempts ?? 3, opts.runAfter ?? new Date()]
    );
    return rows.length > 0;
  }

  async claim<P>(kind: JobKind, lockMinutes: number): Promise<QueueJob<P> | null> {
    const rows = await query<QueueJob<P>>(
      `UPDATE job_queue SET status = 'running', attempts = attempts + 1, locked_by = $2,
              locked_until = now() + make_interval(mins => $3), updated_at = now()
       WHERE id = (
         SELECT id FROM job_queue
         WHERE kind = $1 AND (
           (status = 'queued' AND run_after <= now()) OR (status = 'running' AND locked_until < now())
         )
         ORDER BY priority DESC, run_after, id
         LIMIT 1 FOR UPDATE SKIP LOCKED
       ) RETURNING *`,
      [kind, WORKER_ID, lockMinutes]
    );
    return rows[0] || null;
  }

  async countRunning(kind: JobKind): Promise<number> {
    const rows = await query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM job_queue WHERE kind = $1 AND status = 'running' AND locked_until >= now()`,
      [kind]
    );
    return rows[0].n;
  }

  /** Keeps a long-running job's lock alive so another worker does not reclaim it mid-render. */
  async extend(job: QueueJob, lockMinutes: number): Promise<void> {
    await query(
      `UPDATE job_queue SET locked_until = now() + make_interval(mins => $3), updated_at = now()
       WHERE id = $1 AND locked_by = $2 AND status = 'running'`,
      [job.id, WORKER_ID, lockMinutes]
    );
  }

  // complete/release/fail only touch a job this worker still holds: after a lock expiry another worker owns it
  async complete(job: QueueJob): Promise<void> {
    await query(`UPDATE job_queue SET status = 'done', locked_until = NULL, updated_at = now() WHERE id = $1 AND locked_by = $2`, [job.id, WORKER_ID]);
  }

  /** Puts the job back without counting this attempt (graceful shutdown, deferral). */
  async release(job: QueueJob, runAfter = new Date(), note?: string): Promise<void> {
    await query(
      `UPDATE job_queue SET status = 'queued', attempts = GREATEST(attempts - 1, 0), run_after = $2,
              locked_until = NULL, last_error = COALESCE($3, last_error), updated_at = now() WHERE id = $1 AND locked_by = $4`,
      [job.id, runAfter, note || null, WORKER_ID]
    );
  }

  /** Retries with exponential backoff (2, 4, 8… minutes, capped at 2h), or dead-letters after max_attempts. Returns true if dead. */
  /** 'dead' = out of attempts, 'retry' = queued again, 'lost' = another worker holds the lock, nothing changed. */
  async fail(job: QueueJob, error: string): Promise<'dead' | 'retry' | 'lost'> {
    if (job.attempts >= job.max_attempts) {
      const owned = await query(
        `UPDATE job_queue SET status = 'dead', locked_until = NULL, last_error = $2, updated_at = now() WHERE id = $1 AND locked_by = $3 RETURNING id`,
        [job.id, error, WORKER_ID]
      );
      if (!owned.length) return 'lost';
      await query(
        `INSERT INTO failed_jobs (job_id, kind, payload, error, attempts) VALUES ($1, $2, $3, $4, $5)`,
        [job.id, job.kind, JSON.stringify(job.payload), error, job.attempts]
      );
      return 'dead';
    }
    const backoffMin = Math.min(2 ** job.attempts, 120);
    const requeued = await query(
      `UPDATE job_queue SET status = 'queued', run_after = now() + make_interval(mins => $2),
              locked_until = NULL, last_error = $3, updated_at = now() WHERE id = $1 AND locked_by = $4 RETURNING id`,
      [job.id, backoffMin, error, WORKER_ID]
    );
    return requeued.length ? 'retry' : 'lost';
  }
}

export const jobQueue = new JobQueue();
