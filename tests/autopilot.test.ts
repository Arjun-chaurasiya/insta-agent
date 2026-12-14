/**
 * Autopilot tests. Pure logic always runs; the persistence tests run only when TREND_DATABASE_URL points
 * at a disposable PostgreSQL database (they drop and recreate the autopilot tables).
 */
async function main() {
  // Never message the real owner chat or hit paid APIs from tests
  process.env.TELEGRAM_BOT_TOKEN = '';
  process.env.AUTOPILOT_ENABLED = 'true';
  process.env.AUTOPILOT_DRY_RUN = 'true';
  const hasDb = Boolean(process.env.TREND_DATABASE_URL);
  if (!hasDb) process.env.TREND_DATABASE_URL = 'postgres://unused';

  const { loadAutopilotConfig } = await import('../src/reelsmith/autopilot/config.js');
  const { scoreTrend, tierFor } = await import('../src/reelsmith/trends/trend-scoring-engine.js');
  const { metricsMateriallyChanged } = await import('../src/reelsmith/trends/trend-discovery-engine.js');
  const { engagementScore, groupStats } = await import('../src/reelsmith/learning/performance-learning-engine.js');
  const { validateAnalysis } = await import('../src/reelsmith/trends/trend-intelligence-engine.js');
  const { dailyAt } = await import('../src/reelsmith/autopilot/autopilot-scheduler.js');
  const { startOfLocalDay } = await import('../src/reelsmith/trends/trend-database.js');

  let passed = 0;
  let failed = 0;
  const assert = (cond: boolean, name: string) => {
    if (cond) passed++;
    else failed++;
    console[cond ? 'log' : 'error'](`  ${cond ? '✓ PASS' : '✗ FAIL'}: ${name}`);
  };

  console.log('\n[Autopilot] Configuration validation');
  const cfg = loadAutopilotConfig({ AUTOPILOT_ENABLED: 'true', TREND_DATABASE_URL: 'postgres://x' } as any);
  assert(cfg.discoveryIntervalMin === 10 && cfg.analysisIntervalMin === 60 && cfg.trendMinimumScore === 75, 'defaults match the spec');
  assert(cfg.dryRun === true, 'dry run is the default');
  let threw = '';
  try {
    loadAutopilotConfig({ AUTOPILOT_ENABLED: 'true', TREND_DISCOVERY_INTERVAL_MINUTES: 'abc', AUTOPILOT_TIMEZONE: 'Mars/Base', TREND_SCORE_WEIGHTS: 'bogus=3' } as any);
  } catch (e: any) {
    threw = e.message;
  }
  assert(/TREND_DISCOVERY_INTERVAL_MINUTES/.test(threw) && /AUTOPILOT_TIMEZONE/.test(threw) && /TREND_DATABASE_URL/.test(threw) && /bogus/.test(threw), 'invalid values are all reported at startup');
  const w = loadAutopilotConfig({ TREND_SCORE_WEIGHTS: 'velocity=50' } as any).scoreWeights;
  assert(w.velocity === 50 && w.relevance === 25, 'score weights are configurable');

  console.log('\n[Autopilot] Trend scoring');
  const now = new Date('2026-12-11T12:00:00Z');
  const base = { source: 'youtube', channel: 'TECH_MEME_CHANNEL' as const, title: 'New AI agent tool', caption: null, hashtags: [], metricsHistory: [] };
  const viral = scoreTrend({ ...base, publishedAt: new Date('2026-12-11T08:00:00Z'), viewCount: 400000, likeCount: 30000, commentCount: 2000, ai: { relevance: 95, quality: 90, feasibility: 85 } }, undefined, now);
  assert(viral.total >= 90 && viral.tier === 'EXCEPTIONAL' && viral.metricsVerified && viral.confidence === 1, `fresh, relevant, fast-growing reel is exceptional (${viral.total})`);
  const offNiche = scoreTrend({ ...base, publishedAt: new Date('2026-12-11T08:00:00Z'), viewCount: 4000000, likeCount: 300000, commentCount: 20000, ai: { relevance: 5, quality: 60, feasibility: 30 } }, undefined, now);
  assert(offNiche.total < 75, `huge views alone do not make a good trend (${offNiche.total})`);
  const stale = scoreTrend({ ...base, publishedAt: new Date('2026-12-01T08:00:00Z'), viewCount: 400000, likeCount: 30000, commentCount: 2000, ai: { relevance: 95, quality: 90, feasibility: 85 } }, undefined, now);
  assert(stale.total < viral.total && stale.components.freshness === 0, 'old content loses velocity and freshness');
  const noMetrics = scoreTrend({ ...base, source: 'google_trends', publishedAt: null, viewCount: null, likeCount: null, commentCount: null, ai: { relevance: 90, quality: 80, feasibility: 80 } }, undefined, now);
  assert(!noMetrics.metricsVerified && noMetrics.confidence < 0.6 && noMetrics.components.velocity === undefined, 'missing metrics lower confidence instead of being invented');
  const growth = scoreTrend({ ...base, publishedAt: null, viewCount: null, likeCount: 900, commentCount: 10, source: 'instagram',
    metricsHistory: [{ t: '2026-12-11T10:00:00Z', views: null, likes: 100 }, { t: '2026-12-11T11:00:00Z', views: null, likes: 900 }] }, undefined, now);
  assert(growth.components.velocity! > 90, 'velocity uses observed growth between snapshots');
  const pre = scoreTrend({ ...base, publishedAt: null, viewCount: null, likeCount: null, commentCount: null }, undefined, now);
  assert(pre.components.relevance === 80 && pre.notes.some(n => n.includes('keyword estimate')), 'pre-analysis relevance is a labelled keyword estimate');
  assert(tierFor(90) === 'EXCEPTIONAL' && tierFor(75) === 'HIGH' && tierFor(60) === 'CONSIDER' && tierFor(40) === 'LOW' && tierFor(39) === 'IGNORE', 'tier boundaries');

  console.log('\n[Autopilot] Re-analysis on material change');
  assert(!metricsMateriallyChanged({ views: 10000, likes: 500 }, { views: 12000, likes: 550 }), 'small growth does not trigger re-analysis');
  assert(metricsMateriallyChanged({ views: 10000, likes: 500 }, { views: 30000, likes: 550 }), '3x views triggers re-analysis');
  assert(!metricsMateriallyChanged(null, { views: 30000, likes: 550 }), 'never-analysed item is not "changed"');

  console.log('\n[Autopilot] Learning maths');
  assert(engagementScore({ reach: 1000, likes: 50, comments: 10, shares: 5, saved: 5 }) === 10, 'engagement score weights shares/saves');
  assert(engagementScore({}) === 0, 'no reach means no score');
  const g = groupStats([{ s: 'A', v: 10 }, { s: 'A', v: 20 }, { s: 'B', v: 30 }], r => r.s, r => r.v);
  assert(g[0].group === 'B' && g[1].avgScore === 15, 'groups are averaged and ranked');

  console.log('\n[Autopilot] Analysis validation and schedule');
  let rejected = false;
  try {
    validateAnalysis({ whyItPerforms: 'x', scores: { relevance: { TECH_MEME_CHANNEL: 101 } } });
  } catch {
    rejected = true;
  }
  assert(rejected, 'incomplete Gemini analysis is rejected, not stored');
  const day = startOfLocalDay(new Date('2026-12-11T10:00:00Z'), 'Asia/Kolkata');
  assert(day.toISOString() === '2026-12-10T18:30:00.000Z', 'local midnight in Asia/Kolkata');
  const due = dailyAt(8);
  assert(!due(null, new Date('2026-12-11T01:00:00Z')), 'daily audit not due before 08:00 IST');
  assert(due(new Date('2026-12-10T03:00:00Z'), new Date('2026-12-11T03:00:00Z')), 'daily audit due after 08:00 IST when last run was yesterday');
  assert(!due(new Date('2026-12-11T02:45:00Z'), new Date('2026-12-11T05:00:00Z')), 'daily audit runs once per day');

  if (hasDb) await dbTests(assert);
  else console.log('\n[Autopilot] Skipping persistence tests (TREND_DATABASE_URL not set)');

  console.log(`\n[Autopilot] ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

async function dbTests(assert: (c: boolean, n: string) => void) {
  const { query, closeDb, db } = await import('../src/reelsmith/trends/trend-database.js');
  await db();
  await query(`DROP TABLE IF EXISTS discovery_runs, content_performance, published_content, production_jobs, content_ideas, trend_scores,
    trend_analysis, discovered_videos, job_queue, failed_jobs, cost_ledger, autopilot_state CASCADE`);
  await closeDb();
  await db();

  const { jobQueue } = await import('../src/reelsmith/autopilot/job-queue.js');
  const { claimTask } = await import('../src/reelsmith/autopilot/autopilot-scheduler.js');
  const { TrendDiscoveryEngine } = await import('../src/reelsmith/trends/trend-discovery-engine.js');
  const { ContentStrategist } = await import('../src/reelsmith/trends/content-strategist.js');
  const { PublishingWorker, nextAllowedPublishTime } = await import('../src/reelsmith/autopilot/publishing-worker.js');
  const { autopilot } = await import('../src/reelsmith/autopilot/autopilot-orchestrator.js');

  console.log('\n[Autopilot DB] Job queue');
  assert(await jobQueue.enqueue('produce', 'produce:t1', { n: 1 }, { maxAttempts: 2 }), 'first enqueue creates the job');
  assert(!(await jobQueue.enqueue('produce', 'produce:t1', { n: 1 })), 'same dedupe key never creates a second job');
  const [a, b] = await Promise.all([jobQueue.claim('produce', 30), jobQueue.claim('produce', 30)]);
  assert(Boolean(a) !== Boolean(b), 'two concurrent workers cannot claim the same job');
  const job = (a || b)!;
  await jobQueue.release(job);
  const again = await jobQueue.claim('produce', 30);
  assert(again?.attempts === 1, 'released job is reclaimable without spending an attempt');
  assert((await jobQueue.fail(again!, 'boom')) === 'retry', 'first failure is retried');
  const [{ run_after }] = await query(`SELECT run_after FROM job_queue WHERE dedupe_key = 'produce:t1'`);
  assert(new Date(run_after).getTime() > Date.now() + 60_000, 'retry is delayed with backoff');
  await query(`UPDATE job_queue SET run_after = now() WHERE dedupe_key = 'produce:t1'`);
  const last = await jobQueue.claim('produce', 30);
  assert((await jobQueue.fail(last!, 'boom again')) === 'dead', 'job is dead after max attempts');
  const dl = await query(`SELECT * FROM failed_jobs`);
  assert(dl.length === 1 && dl[0].attempts === 2, 'dead job lands in failed_jobs');

  await jobQueue.enqueue('produce', 'produce:t2', {});
  await jobQueue.claim('produce', 0); // lock expires immediately: simulates a crashed instance
  const recovered = await jobQueue.claim('produce', 30);
  assert(recovered?.dedupe_key === 'produce:t2', 'job held by a crashed worker is recovered after its lock expires');
  await jobQueue.complete(recovered!);

  console.log('\n[Autopilot DB] Scheduler leases');
  const every10 = (last: Date | null, now: Date) => !last || now.getTime() - last.getTime() >= 10 * 60_000;
  const leases = await Promise.all([1, 2, 3, 4, 5].map(() => claimTask('discovery', every10)));
  assert(leases.filter(Boolean).length === 1, 'five overlapping ticks run a task once');

  console.log('\n[Autopilot DB] Discovery dedupe');
  const engine = new TrendDiscoveryEngine([]);
  const item = {
    source: 'youtube', externalId: 'abc', channel: 'TECH_MEME_CHANNEL' as const, category: 'test', mediaKind: 'video' as const,
    url: 'https://www.youtube.com/shorts/abc', creatorUsername: 'c', creatorProfileUrl: null, title: 'AI agent does your Monday', caption: null,
    hashtags: [], publishedAt: new Date(), viewCount: 1000, likeCount: 100, commentCount: 5, audioInfo: null, durationSec: 30, thumbnailUrl: null, mediaUrl: null,
  };
  assert((await engine.store(item)) === 'inserted', 'new item is inserted');
  assert((await engine.store({ ...item, viewCount: 1200 })) === 'updated', 'rediscovery only refreshes metrics');
  const [row] = await query(`SELECT view_count, jsonb_array_length(metrics_history) AS n FROM discovered_videos WHERE id = 'youtube:abc'`);
  assert(Number(row.view_count) === 1200 && row.n === 2, 'metric history is kept for velocity');
  await query(`UPDATE discovered_videos SET status = 'analyzed', analyzed_metrics = '{"views":1200,"likes":100}' WHERE id = 'youtube:abc'`);
  assert((await engine.store({ ...item, viewCount: 1300 })) === 'updated', 'analysed item is not re-analysed for small growth');
  assert((await engine.store({ ...item, viewCount: 9000 })) === 'requeued', 'analysed item is re-queued when it takes off');

  console.log('\n[Autopilot DB] Strategist idempotency');
  const analysis: any = { avoidCopying: ['their characters'], durationSec: 30, deconstruction: { hook: {}, pacing: {}, adaptations: { tech: {}, story: {} } } };
  const candidate: any = { videoId: 'youtube:abc', url: item.url, title: item.title, analysis, channel: 'TECH_MEME_CHANNEL', score: { total: 88, tier: 'HIGH', confidence: 1, metricsVerified: true, components: {}, notes: [] } };
  const decision: any = { relevant: true, worthPublishing: true, reason: 'fits', format: 'REEL', style: 'MEME_REEL', originalConcept: 'POV: your AI agent finishes Monday before coffee', hook: 'POV', storytellingApproach: 'relatable', captionAngle: 'x', estimatedCostUsd: 3 };
  const strategist = new ContentStrategist();
  const ids = await Promise.all([1, 2, 3, 4, 5].map(() => strategist.commit(candidate, decision, true).catch(() => null)));
  const [{ jobs }] = await query(`SELECT COUNT(*)::int AS jobs FROM production_jobs`);
  const [{ q }] = await query(`SELECT COUNT(*)::int AS q FROM job_queue WHERE kind = 'produce' AND dedupe_key LIKE 'produce:%' AND dedupe_key NOT LIKE 'produce:t%'`);
  assert(ids.filter(Boolean).length === 1 && jobs === 1 && q === 1, 'one trend committed five times yields exactly one production job');

  console.log('\n[Autopilot DB] Production worker quality gate');
  const { ProductionWorker } = await import('../src/reelsmith/autopilot/production-worker.js');
  const [{ id: ideaId2 }] = await query(`INSERT INTO content_ideas (video_id, channel, decision, status) VALUES ('youtube:abc', 'STORY_CHANNEL', '{}', 'selected') RETURNING id`);
  const [{ id: badJob }] = await query(
    `INSERT INTO production_jobs (idea_id, channel, payload) VALUES ($1, 'STORY_CHANNEL', $2) RETURNING id`,
    [ideaId2, JSON.stringify({ ...candidate, concept: 'c', hook: 'h', approach: 'a', style: 'FOUR_SCENE_STORY', avoidCopying: [], deconstruction: analysis.deconstruction, sourceUrl: item.url })]
  );
  await jobQueue.enqueue('produce', `produce:${badJob}`, { productionJobId: badJob }, { maxAttempts: 1, priority: 1000 });
  // Renderer stub returns a file that does not exist, so the real AnimationQualityGate must reject it
  const fakeSynth: any = { produceClone: async () => ({ plan: { headline: 'x' }, videoPath: '/nonexistent.mp4', engineUsed: 'stub' }) };
  await new ProductionWorker(fakeSynth).runOnce();
  const [bad] = await query(`SELECT status, video_ref, quality FROM production_jobs WHERE id = $1`, [badJob]);
  const publishQueued = await query(`SELECT 1 FROM job_queue WHERE dedupe_key = $1`, [`publish:${badJob}`]);
  assert(bad.status === 'failed' && !bad.video_ref && bad.quality?.isValid === false && !publishQueued.length, 'video failing the quality gate is never queued for publishing');

  console.log('\n[Autopilot DB] Publishing (dry run) and guards');
  const prodId = ids.find(Boolean)!;
  await query(`UPDATE production_jobs SET status = 'ready', video_ref = 'https://example.com/v.mp4', quality = '{"isValid": true}',
    payload = payload || '{"plan": {"headline": "Monday AI", "voiceoverScript": "", "scenes": [], "caption": "c", "hashtags": "#ai", "engagementQuestion": "?"}}' WHERE id = $1`, [prodId]);
  await jobQueue.enqueue('publish', `publish:${prodId}`, { productionJobId: prodId });
  const worker = new PublishingWorker();
  assert(await worker.runOnce(), 'publish job processed');
  const pubs = await query(`SELECT * FROM published_content WHERE production_job_id = $1`, [prodId]);
  const [pj] = await query(`SELECT status FROM production_jobs WHERE id = $1`, [prodId]);
  assert(pubs.length === 1 && pubs[0].dry_run === true && pj.status === 'published_dry_run', 'dry run simulates instead of posting');

  await query(`UPDATE production_jobs SET status = 'quality_failed', quality = '{"isValid": false}' WHERE id = $1`, [prodId]);
  await query(`DELETE FROM job_queue WHERE dedupe_key = $1`, [`publish:${prodId}`]);
  await jobQueue.enqueue('publish', `publish:${prodId}`, { productionJobId: prodId }, { maxAttempts: 1 });
  await worker.runOnce();
  assert((await query(`SELECT 1 FROM published_content WHERE production_job_id = $1 AND dry_run = false`, [prodId])).length === 0, 'a failed quality-gate video is never published');

  await query(`INSERT INTO published_content (production_job_id, channel, platform, dry_run, published_at) VALUES ($1, 'TECH_MEME_CHANNEL', 'instagram', false, now() - interval '10 minutes')`, [prodId]);
  const wait = await nextAllowedPublishTime('TECH_MEME_CHANNEL');
  assert(Boolean(wait) && wait!.until.getTime() > Date.now(), 'minimum interval between posts is enforced');

  console.log('\n[Autopilot DB] Read models');
  const st = await autopilot.status();
  assert(st.dryRun === true && typeof st.today.discovered === 'number', 'status is readable');
  assert((await autopilot.report(24)).includes('Reelsmith Autopilot report'), 'morning report renders');

  await commandCenterTests(assert, query);
  await closeDb();
}

/** Command Center: auth, draft workflow, video streaming, settings, reports, emergency stop, over real HTTP. */
async function commandCenterTests(assert: (c: boolean, n: string) => void, query: (sql: string, p?: unknown[]) => Promise<any[]>) {
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const { execSync } = await import('child_process');
  const auth = await import('../src/reelsmith/autopilot/auth.js');
  const { createDashboardServer } = await import('../src/reelsmith/dashboard/server.js');
  const { AUTOPILOT } = await import('../src/reelsmith/autopilot/config.js');
  const { scheduler } = await import('../src/reelsmith/autopilot/autopilot-scheduler.js');

  console.log('\n[Command Center] Auth');
  const hash = auth.hashPassword('correct horse battery staple');
  process.env.ADMIN_PASSWORD_HASH = hash;
  process.env.ADMIN_USERNAME = 'owner';
  assert(auth.verifyPassword('correct horse battery staple', hash) && !auth.verifyPassword('wrong', hash), 'password hash verifies only the right password');
  const token = auth.createSession('owner');
  assert(auth.readSession(token) === 'owner', 'session round-trips');
  assert(auth.readSession(token.slice(0, -2) + 'xx') === null, 'tampered session is rejected');
  assert(auth.readSession(auth.createSession('owner', Date.now() - 8 * 24 * 3600_000)) === null, 'expired session is rejected');

  const server = createDashboardServer().listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api`;
  try {
    const call = (p: string, init: RequestInit = {}) => fetch(base + p, init);
    assert((await call('/dashboard/overview')).status === 401, 'API refuses requests without a session');
    assert((await call('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'nope' }) })).status === 401, 'wrong password is refused');
    const login = await call('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'correct horse battery staple' }) });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    assert(login.status === 200 && /HttpOnly/i.test(login.headers.get('set-cookie') || '') && /SameSite=Strict/i.test(login.headers.get('set-cookie') || ''), 'login sets an httpOnly SameSite=Strict cookie');
    const get = (p: string) => call(p, { headers: { cookie } });
    const post = (p: string, body: unknown = {}, csrf = true) =>
      call(p, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json', ...(csrf ? { 'X-Reelsmith-CSRF': '1' } : {}) }, body: JSON.stringify(body) });
    const ov = await get('/dashboard/overview');
    assert(ov.status === 200 && Array.isArray((await ov.json()).channels), 'overview loads with a session');
    assert((await post('/autopilot/pause', {}, false)).status === 403, 'write without the CSRF header is refused');

    console.log('\n[Command Center] Draft workflow');
    const video = path.join(os.tmpdir(), `rs-test-${Date.now()}.mp4`);
    execSync(`ffmpeg -y -f lavfi -i color=c=blue:s=360x640:d=2 -f lavfi -i sine=d=2 -shortest -pix_fmt yuv420p "${video}"`, { stdio: 'ignore' });
    const [{ id: idea }] = await query(`INSERT INTO content_ideas (video_id, channel, decision, status) VALUES ('youtube:abc', 'TECH_MEME_CHANNEL', '{}', 'selected')
      ON CONFLICT (video_id, channel) DO UPDATE SET status = 'selected' RETURNING id`);
    await query(`DELETE FROM published_content WHERE production_job_id IN (SELECT id FROM production_jobs WHERE idea_id = $1)`, [idea]);
    await query(`DELETE FROM production_jobs WHERE idea_id = $1`, [idea]);
    const plan = { headline: 'Test draft', voiceoverScript: 'x', scenes: [{ title: 'one' }], caption: 'caption', hashtags: '#ai', engagementQuestion: '?' };
    const [{ id: draft }] = await query(
      `INSERT INTO production_jobs (idea_id, channel, payload, status, video_ref, quality) VALUES ($1, 'TECH_MEME_CHANNEL', $2, 'awaiting_approval', $3, '{"isValid": true}') RETURNING id`,
      [idea, JSON.stringify({ concept: 'c', hook: 'h', approach: 'a', style: 'MEME_REEL', avoidCopying: [], deconstruction: {}, sourceUrl: 'x', plan }), `file:${video}`]
    );

    const media = await call(`/media/jobs/${draft}/video`, { headers: { cookie, Range: 'bytes=0-99' } });
    assert(media.status === 206 && media.headers.get('content-length') === '100', 'video streams from storage with Range support');
    assert((await fetch(`${base}/media/jobs/${draft}/video`)).status === 401, 'video is not reachable without a session');

    const long = await call(`/drafts/${draft}`, { method: 'PATCH', headers: { cookie, 'Content-Type': 'application/json', 'X-Reelsmith-CSRF': '1' }, body: JSON.stringify({ caption: 'x'.repeat(2300) }) });
    assert(long.status === 400, 'caption over Instagram’s limit is refused');
    const edit = await call(`/drafts/${draft}`, { method: 'PATCH', headers: { cookie, 'Content-Type': 'application/json', 'X-Reelsmith-CSRF': '1' }, body: JSON.stringify({ caption: 'Edited caption', hashtags: '#ai #tech' }) });
    assert(edit.status === 200 && (await edit.json()).payload.plan.caption === 'Edited caption', 'caption edit is saved');

    assert((await post(`/drafts/${draft}/regenerate`, { mode: 'scene' })).status === 501, 'partial regeneration is reported as unsupported');

    await query(`DELETE FROM published_content WHERE channel = 'TECH_MEME_CHANNEL'`);
    const at = new Date(Date.now() + 2 * 3600_000);
    await query(`INSERT INTO published_content (production_job_id, channel, platform, dry_run, published_at) VALUES ($1, 'TECH_MEME_CHANNEL', 'instagram', false, $2)`, [draft, new Date(at.getTime() - 30 * 60_000)]);
    const clash = await post(`/drafts/${draft}/schedule`, { at: at.toISOString() });
    assert(clash.status === 409, 'schedule within the minimum post interval is refused');
    await query(`DELETE FROM published_content WHERE production_job_id = $1`, [draft]);
    const sched = await post(`/drafts/${draft}/schedule`, { at: at.toISOString() });
    const [afterSched] = await query(`SELECT status, scheduled_at, approved_by FROM production_jobs WHERE id = $1`, [draft]);
    const [pubJob] = await query(`SELECT run_after FROM job_queue WHERE dedupe_key = $1`, [`publish:${draft}`]);
    assert(sched.status === 200 && afterSched.status === 'ready' && afterSched.approved_by === 'owner' && Math.abs(new Date(pubJob.run_after).getTime() - at.getTime()) < 1000, 'scheduling approves the draft and queues publishing at that time');

    assert((await post(`/drafts/${draft}/schedule`, { at: null })).status === 200, 'schedule can be cancelled');
    const [cancelled] = await query(`SELECT status FROM production_jobs WHERE id = $1`, [draft]);
    const leftover = await query(`SELECT 1 FROM job_queue WHERE dedupe_key = $1`, [`publish:${draft}`]);
    assert(cancelled.status === 'awaiting_approval' && leftover.length === 0, 'cancelled schedule goes back to review and drops the publish job');

    assert((await post(`/drafts/${draft}/approve`)).status === 200, 'draft can be approved');
    assert((await post(`/drafts/${draft}/approve`)).status === 409, 'an approved draft cannot be approved twice');
    assert((await post(`/drafts/${draft}/regenerate`, { mode: 'full', channel: 'STORY_CHANNEL' })).status === 200, 'full regeneration is accepted');
    const [regen] = await query(`SELECT status, channel, video_ref, payload->>'style' AS style, regenerations FROM production_jobs WHERE id = $1`, [draft]);
    const regenQueued = await query(`SELECT 1 FROM job_queue WHERE dedupe_key = $1`, [`produce:${draft}:r1`]);
    assert(regen.status === 'queued' && regen.channel === 'STORY_CHANNEL' && regen.style === 'FOUR_SCENE_STORY' && !regen.video_ref && regenQueued.length === 1, 'channel change re-queues production with the story format');
    const audit = await query(`SELECT COUNT(*)::int AS n FROM activity_events WHERE category = 'audit' AND actor = 'owner'`);
    assert(audit[0].n >= 4, 'approvals, schedules and regenerations are audit-logged with the actor');

    console.log('\n[Command Center] Settings, reports, emergency stop');
    const bad = await call('/settings', { method: 'PUT', headers: { cookie, 'Content-Type': 'application/json', 'X-Reelsmith-CSRF': '1' }, body: JSON.stringify({ MIN_POST_INTERVAL_MINUTES: 'abc' }) });
    assert(bad.status === 400, 'invalid setting is refused');
    const notEditable = await call('/settings', { method: 'PUT', headers: { cookie, 'Content-Type': 'application/json', 'X-Reelsmith-CSRF': '1' }, body: JSON.stringify({ TREND_DATABASE_URL: 'x' }) });
    assert(notEditable.status === 400, 'secrets and connection settings are not editable');
    const ok = await call('/settings', { method: 'PUT', headers: { cookie, 'Content-Type': 'application/json', 'X-Reelsmith-CSRF': '1' }, body: JSON.stringify({ MIN_POST_INTERVAL_MINUTES: 45 }) });
    const settingsBody = await ok.json();
    assert(ok.status === 200 && AUTOPILOT.minPostIntervalMin === 45 && !JSON.stringify(settingsBody).includes(process.env.IG_ACCESS_TOKEN || 'no-token-set-xyz'), 'valid setting applies at runtime and no token is returned');

    const daily = await (await get('/reports?type=daily')).json();
    assert(typeof daily.summary?.discovered === 'number', 'daily report is built from stored records');
    const weekly = await (await get('/reports?type=weekly')).json();
    assert(weekly.production && 'avgCostPerVideoUsd' in weekly.production, 'weekly report includes production stats');
    const csv = await (await get('/reports?type=daily&format=csv')).text();
    assert(csv.startsWith('section,key,value'), 'report exports as CSV');

    assert((await post('/autopilot/emergency-stop')).status === 200, 'emergency stop accepted');
    assert((await scheduler.tick()).length === 0, 'nothing runs during an emergency stop');
    await post('/autopilot/resume');
    const [{ value: stopped }] = await query(`SELECT value FROM autopilot_state WHERE key = 'emergency_stop'`);
    assert(stopped === false, 'resume clears the emergency stop');

    const paused = await post('/autopilot/pause');
    assert(paused.status === 200 && (await paused.json()).paused === true && (await (await get('/autopilot/status')).json()).paused === true, 'pause really pauses');
    const resumed = await post('/autopilot/resume');
    assert(resumed.status === 200 && (await (await get('/autopilot/status')).json()).paused === false, 'resume un-pauses');
    fs.rmSync(video, { force: true });
  } finally {
    server.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
