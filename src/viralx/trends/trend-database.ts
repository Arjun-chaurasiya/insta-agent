import pg from 'pg';
import { AUTOPILOT } from '../autopilot/config.js';
import { ChannelType } from '../types.js';

/**
 * Persistent store for the autopilot (PostgreSQL). Every table carries timestamps and a status,
 * and every insert that could be repeated by a re-run scheduler is guarded by a unique key.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS discovery_runs (
  id BIGSERIAL PRIMARY KEY,
  channel TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  items_found INT NOT NULL DEFAULT 0,
  items_new INT NOT NULL DEFAULT 0,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS discovered_videos (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  category TEXT,
  media_kind TEXT NOT NULL DEFAULT 'video',
  url TEXT NOT NULL,
  creator_username TEXT,
  creator_profile_url TEXT,
  title TEXT,
  caption TEXT,
  hashtags TEXT[] NOT NULL DEFAULT '{}',
  published_at TIMESTAMPTZ,
  view_count BIGINT,
  like_count BIGINT,
  comment_count BIGINT,
  audio_info TEXT,
  duration_sec REAL,
  thumbnail_url TEXT,
  media_url TEXT,
  metrics_history JSONB NOT NULL DEFAULT '[]',
  analyzed_metrics JSONB,
  status TEXT NOT NULL DEFAULT 'new',
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS discovered_videos_status_idx ON discovered_videos (status, discovered_at);
CREATE TABLE IF NOT EXISTS trend_analysis (
  video_id TEXT PRIMARY KEY REFERENCES discovered_videos(id),
  basis TEXT NOT NULL,
  model TEXT NOT NULL,
  analysis JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'complete',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS trend_scores (
  video_id TEXT PRIMARY KEY REFERENCES discovered_videos(id),
  channel TEXT NOT NULL,
  total REAL NOT NULL,
  tier TEXT NOT NULL,
  confidence REAL NOT NULL,
  metrics_verified BOOLEAN NOT NULL,
  components JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'scored',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS content_ideas (
  id BIGSERIAL PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES discovered_videos(id),
  channel TEXT NOT NULL,
  decision JSONB NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (video_id, channel)
);
CREATE TABLE IF NOT EXISTS production_jobs (
  id BIGSERIAL PRIMARY KEY,
  idea_id BIGINT NOT NULL UNIQUE REFERENCES content_ideas(id),
  channel TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  video_ref TEXT,
  quality JSONB,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS published_content (
  id BIGSERIAL PRIMARY KEY,
  production_job_id BIGINT NOT NULL REFERENCES production_jobs(id),
  channel TEXT NOT NULL,
  platform TEXT NOT NULL,
  post_id TEXT,
  url TEXT,
  dry_run BOOLEAN NOT NULL,
  status TEXT NOT NULL DEFAULT 'published',
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (production_job_id, platform, dry_run)
);
CREATE TABLE IF NOT EXISTS content_performance (
  id BIGSERIAL PRIMARY KEY,
  published_id BIGINT REFERENCES published_content(id),
  channel TEXT NOT NULL,
  metrics JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'collected',
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS job_queue (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  priority INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 3,
  run_after TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_by TEXT,
  locked_until TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_queue_claim_idx ON job_queue (kind, status, run_after);
CREATE TABLE IF NOT EXISTS failed_jobs (
  id BIGSERIAL PRIMARY KEY,
  job_id BIGINT,
  kind TEXT NOT NULL,
  payload JSONB NOT NULL,
  error TEXT,
  attempts INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'dead',
  failed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cost_ledger (
  id BIGSERIAL PRIMARY KEY,
  channel TEXT NOT NULL,
  kind TEXT NOT NULL,
  usd REAL NOT NULL,
  ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS activity_events (
  id BIGSERIAL PRIMARY KEY,
  category TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'info',
  message TEXT NOT NULL,
  actor TEXT,
  ref_type TEXT,
  ref_id TEXT,
  status TEXT NOT NULL DEFAULT 'logged',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_events_created_idx ON activity_events (created_at DESC);
CREATE TABLE IF NOT EXISTS account_media (
  media_id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  permalink TEXT,
  caption TEXT,
  media_product_type TEXT,
  thumbnail_url TEXT,
  published_at TIMESTAMPTZ,
  metrics JSONB NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'synced',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE production_jobs ADD COLUMN IF NOT EXISTS stage TEXT;
ALTER TABLE production_jobs ADD COLUMN IF NOT EXISTS stage_history JSONB NOT NULL DEFAULT '[]';
ALTER TABLE production_jobs ADD COLUMN IF NOT EXISTS public_url TEXT;
ALTER TABLE production_jobs ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
ALTER TABLE production_jobs ADD COLUMN IF NOT EXISTS approved_by TEXT;
ALTER TABLE production_jobs ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE production_jobs ADD COLUMN IF NOT EXISTS regenerations INT NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS autopilot_state (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

let pool: pg.Pool | null = null;
let migrated: Promise<void> | null = null;

export function getPool(): pg.Pool {
  if (!AUTOPILOT.databaseUrl) throw new Error('TREND_DATABASE_URL is not configured');
  if (!pool) {
    pool = new pg.Pool({ connectionString: AUTOPILOT.databaseUrl, max: 5 });
    pool.on('error', err => console.warn('[Trend DB] Idle client error:', err.message));
  }
  return pool;
}

/** Runs the idempotent schema once per process before the first query. */
export async function db(): Promise<pg.Pool> {
  const p = getPool();
  if (!migrated) migrated = transaction(async c => {
    // Advisory lock: two Cloud Run instances booting together must not race on CREATE TABLE
    await c.query('SELECT pg_advisory_xact_lock(724001)');
    await c.query(SCHEMA);
  });
  try {
    await migrated;
  } catch (err) {
    migrated = null;
    throw err;
  }
  return p;
}

/** Runs fn inside BEGIN/COMMIT on one client, rolling back on error. */
export async function transaction<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await getPool().connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (err) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    c.release();
  }
}

export async function query<T extends pg.QueryResultRow = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await (await db()).query<T>(sql, params)).rows;
}

export async function closeDb(): Promise<void> {
  await pool?.end();
  pool = null;
  migrated = null;
}

export async function getState<T>(key: string, fallback: T): Promise<T> {
  const rows = await query<{ value: T }>('SELECT value FROM autopilot_state WHERE key = $1', [key]);
  return rows.length ? rows[0].value : fallback;
}

export async function setState(key: string, value: unknown): Promise<void> {
  await query(
    `INSERT INTO autopilot_state (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)]
  );
}

export async function recordCost(channel: ChannelType, kind: string, usd: number, ref?: string): Promise<void> {
  if (usd > 0) await query('INSERT INTO cost_ledger (channel, kind, usd, ref) VALUES ($1, $2, $3, $4)', [channel, kind, usd, ref || null]);
}

/** Start of "today" in the autopilot timezone, as an absolute timestamp. */
export function startOfLocalDay(now = new Date(), timeZone = AUTOPILOT.timezone): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(now)
      .map(p => [p.type, p.value])
  );
  const sinceMidnightMs = ((+parts.hour * 60 + +parts.minute) * 60 + +parts.second) * 1000 + now.getMilliseconds();
  return new Date(now.getTime() - sinceMidnightMs);
}

export async function spentToday(channel: ChannelType): Promise<number> {
  const rows = await query<{ total: number | null }>(
    'SELECT SUM(usd)::float AS total FROM cost_ledger WHERE channel = $1 AND created_at >= $2',
    [channel, startOfLocalDay()]
  );
  return rows[0]?.total || 0;
}

export async function spentThisMonth(now = new Date()): Promise<number> {
  const day = startOfLocalDay(now);
  const localDayOfMonth = Number(new Intl.DateTimeFormat('en-US', { timeZone: AUTOPILOT.timezone, day: 'numeric' }).format(now));
  const monthStart = new Date(day.getTime() - (localDayOfMonth - 1) * 24 * 3600_000);
  const rows = await query<{ total: number | null }>('SELECT SUM(usd)::float AS total FROM cost_ledger WHERE created_at >= $1', [monthStart]);
  return rows[0]?.total || 0;
}
