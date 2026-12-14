import { escapeHtml } from '../bot/telegram-bot.js';
import { ContentStrategist, TrendCandidate } from '../trends/content-strategist.js';
import { TrendDiscoveryEngine } from '../trends/trend-discovery-engine.js';
import { TrendIntelligenceEngine, TrendAnalysis } from '../trends/trend-intelligence-engine.js';
import { scoreTrend, ScoringInput, TrendScore } from '../trends/trend-scoring-engine.js';
import { getState, query, recordCost, setState, spentToday, startOfLocalDay } from '../trends/trend-database.js';
import { PerformanceLearningEngine } from '../learning/performance-learning-engine.js';
import { ChannelType } from '../types.js';
import { AUTOPILOT, CHANNELS } from './config.js';
import { jobQueue } from './job-queue.js';
import { logActivity, notify } from './notifier.js';
import { isDryRun } from './publishing-worker.js';

interface VideoRow {
  id: string;
  source: string;
  channel: ChannelType;
  media_kind: 'video' | 'signal';
  url: string;
  title: string | null;
  caption: string | null;
  hashtags: string[];
  creator_username: string | null;
  media_url: string | null;
  duration_sec: number | null;
  published_at: Date | null;
  view_count: string | null;
  like_count: string | null;
  comment_count: string | null;
  metrics_history: { t: string; views: number | null; likes: number | null }[];
}

const toNum = (v: string | number | null) => (v === null ? null : Number(v));

function scoringInput(v: VideoRow, channel: ChannelType, ai?: ScoringInput['ai']): ScoringInput {
  return {
    source: v.source,
    channel,
    title: v.title,
    caption: v.caption,
    hashtags: v.hashtags,
    publishedAt: v.published_at,
    viewCount: toNum(v.view_count),
    likeCount: toNum(v.like_count),
    commentCount: toNum(v.comment_count),
    metricsHistory: v.metrics_history,
    ai,
  };
}

const CHANNEL_LABEL: Record<ChannelType, string> = {
  TECH_MEME_CHANNEL: '@officeseghartak97',
  STORY_CHANNEL: '@kahanikiduniya58',
  MYSTERY_CHANNEL: '@mysteryversehindi',
};

export class AutopilotOrchestrator {
  readonly discovery = new TrendDiscoveryEngine();
  readonly intelligence = new TrendIntelligenceEngine();
  readonly strategist = new ContentStrategist();
  readonly learning = new PerformanceLearningEngine();

  /** Every 10 minutes: discover, dedupe and store. */
  async runDiscovery() {
    const summaries = await this.discovery.runCycle();
    await setState('last_discovery', { at: new Date().toISOString(), summaries });
    for (const s of summaries) {
      await logActivity(
        'discovery',
        s.error
          ? `${s.source} discovery for ${CHANNEL_LABEL[s.channel]} failed: ${s.error}`
          : `${s.source} found ${s.found} items for ${CHANNEL_LABEL[s.channel]} (${s.inserted} new${s.requeued ? `, ${s.requeued} gaining traction again` : ''})`,
        { level: s.error ? 'error' : 'info' }
      );
    }
    return summaries;
  }

  /** Every hour: filter -> analyse -> score -> decide -> queue production. */
  async runAnalysisCycle(): Promise<{ analyzed: number; failed: number; selected: number }> {
    await query(`UPDATE discovered_videos SET status = 'expired', updated_at = now() WHERE status = 'new' AND discovered_at < now() - interval '72 hours'`);
    // Rows a crashed run left mid-analysis go back to the pool
    await query(`UPDATE discovered_videos SET status = 'new' WHERE status = 'analyzing' AND updated_at < now() - interval '1 hour'`);

    // Cheap pre-score on metrics + keywords decides which few items are worth a paid Gemini analysis
    const pool = await query<VideoRow>(`SELECT * FROM discovered_videos WHERE status = 'new' ORDER BY discovered_at DESC LIMIT 1000`);
    const ranked = pool
      .map(v => ({ v, pre: scoreTrend(scoringInput(v, v.channel)) }))
      // 50 drops brand-new posts with no traction yet (velocity 0) while keeping niche-matching text signals
      .filter(x => x.pre.total >= 50)
      .sort((a, b) => b.pre.total - a.pre.total)
      .slice(0, AUTOPILOT.maxTrendsPerAnalysisCycle);

    let analyzed = 0;
    let failed = 0;
    const exceptional: string[] = [];
    for (const { v } of ranked) {
      if ((await spentToday(v.channel)) + AUTOPILOT.costPerAnalysisUsd > AUTOPILOT.dailyBudgetUsd[v.channel]) continue;
      const claimed = await query(`UPDATE discovered_videos SET status = 'analyzing', updated_at = now() WHERE id = $1 AND status = 'new' RETURNING id`, [v.id]);
      if (!claimed.length) continue; // another instance took it

      try {
        const { analysis, basis, model } = await this.intelligence.analyze(
          {
            id: v.id, source: v.source, mediaKind: v.media_kind, url: v.url, title: v.title, caption: v.caption,
            hashtags: v.hashtags, creatorUsername: v.creator_username, mediaUrl: v.media_url, durationSec: v.duration_sec,
            metrics: { views: toNum(v.view_count), likes: toNum(v.like_count), comments: toNum(v.comment_count) },
          },
          await this.learning.learningsFor(v.channel)
        );
        await recordCost(v.channel, 'analysis', AUTOPILOT.costPerAnalysisUsd, v.id);
        await query(
          `INSERT INTO trend_analysis (video_id, basis, model, analysis) VALUES ($1, $2, $3, $4)
           ON CONFLICT (video_id) DO UPDATE SET basis = EXCLUDED.basis, model = EXCLUDED.model, analysis = EXCLUDED.analysis, updated_at = now()`,
          [v.id, basis, model, JSON.stringify(analysis)]
        );

        // Route to whichever channel the trend fits best, not only the one whose search found it
        const rel = analysis.scores.relevance;
        const mysteryRel = rel.MYSTERY_CHANNEL || 0;
        const storyRel = rel.STORY_CHANNEL || 0;
        const techRel = rel.TECH_MEME_CHANNEL || 0;
        let channel: ChannelType = 'TECH_MEME_CHANNEL';
        if (mysteryRel > storyRel && mysteryRel > techRel) {
          channel = 'MYSTERY_CHANNEL';
        } else if (storyRel > techRel) {
          channel = 'STORY_CHANNEL';
        }

        const score = scoreTrend(scoringInput(v, channel, {
          relevance: rel[channel] || 0,
          quality: analysis.scores.contentQuality,
          feasibility: analysis.scores.productionFeasibility,
        }));
        if (basis === 'metadata') score.notes.push('analysis from metadata only (video not accessible)');
        await query(
          `INSERT INTO trend_scores (video_id, channel, total, tier, confidence, metrics_verified, components)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (video_id) DO UPDATE SET channel = EXCLUDED.channel, total = EXCLUDED.total, tier = EXCLUDED.tier,
             confidence = EXCLUDED.confidence, metrics_verified = EXCLUDED.metrics_verified, components = EXCLUDED.components, updated_at = now()`,
          [v.id, channel, score.total, score.tier, score.confidence, score.metricsVerified, JSON.stringify({ ...score.components, notes: score.notes })]
        );
        await query(
          `UPDATE discovered_videos SET status = $2, analyzed_metrics = $3, updated_at = now() WHERE id = $1`,
          [v.id, score.total >= AUTOPILOT.trendMinimumScore ? 'analyzed' : 'skipped', JSON.stringify({ views: toNum(v.view_count), likes: toNum(v.like_count) })]
        );
        if (score.tier === 'EXCEPTIONAL') exceptional.push(`${score.total} · ${CHANNEL_LABEL[channel]} · <a href="${escapeHtml(v.url)}">${escapeHtml((v.title || v.caption || v.url).slice(0, 80))}</a>`);
        analyzed++;
      } catch (err: any) {
        failed++;
        // Rate limits and overloaded models are temporary: leave the item for the next cycle
        const transient = !err.response || err.response.status === 429 || err.response.status >= 500;
        await query(`UPDATE discovered_videos SET status = $2, updated_at = now() WHERE id = $1`, [v.id, transient ? 'new' : 'failed']);
        console.warn(`[Autopilot] Analysis failed for ${v.id}:`, err.response?.data?.error?.message || err.message);
      }
    }
    if (exceptional.length) await notify(`🔥 <b>Exceptional trend${exceptional.length > 1 ? 's' : ''} found</b>\n${exceptional.join('\n')}`, 'analysis', { level: 'success' });

    if (ranked.length) await logActivity('analysis', `Gemini analysed ${analyzed} of ${ranked.length} shortlisted trends${failed ? ` (${failed} failed)` : ''}`, { level: failed ? 'warning' : 'info' });
    const selected = await this.selectOpportunities();
    await setState('last_analysis', { at: new Date().toISOString(), analyzed, failed, selected, candidates: ranked.length });
    return { analyzed, failed, selected };
  }

  /** Content strategist pass over qualified, not-yet-decided trends, within each channel's daily capacity. */
  async selectOpportunities(): Promise<number> {
    let selected = 0;
    for (const channel of CHANNELS) {
      let capacity = await this.strategist.remainingCapacity(channel);
      if (capacity <= 0) continue;
      const rows = await query<{ video_id: string; url: string; title: string | null; caption: string | null; analysis: TrendAnalysis; total: number; tier: string; confidence: number; metrics_verified: boolean; components: any }>(
        `SELECT ts.video_id, dv.url, dv.title, dv.caption, ta.analysis, ts.total, ts.tier, ts.confidence, ts.metrics_verified, ts.components
         FROM trend_scores ts
         JOIN trend_analysis ta ON ta.video_id = ts.video_id
         JOIN discovered_videos dv ON dv.id = ts.video_id
         WHERE ts.channel = $1 AND ts.total >= $2 AND ts.confidence >= $3 AND ts.updated_at >= now() - interval '48 hours'
           AND NOT EXISTS (SELECT 1 FROM content_ideas ci WHERE ci.video_id = ts.video_id AND ci.channel = ts.channel)
         ORDER BY ts.total DESC LIMIT 10`,
        [channel, AUTOPILOT.trendMinimumScore, AUTOPILOT.trendMinimumConfidence]
      );
      const learnings = await this.learning.learningsFor(channel);
      for (const r of rows) {
        if (capacity <= 0) break;
        const { notes, ...components } = r.components;
        const score: TrendScore = { total: r.total, tier: r.tier as TrendScore['tier'], confidence: r.confidence, metricsVerified: r.metrics_verified, components, notes: notes || [] };
        const candidate: TrendCandidate = { videoId: r.video_id, url: r.url, title: r.title || r.caption, analysis: r.analysis, score, channel };
        try {
          const decision = await this.strategist.decide(candidate, learnings);
          const jobId = await this.strategist.commit(candidate, decision, decision.relevant && decision.worthPublishing);
          await logActivity(
            'analysis',
            jobId ? `Selected for ${CHANNEL_LABEL[channel]}: ${decision.originalConcept}` : `Passed on trend for ${CHANNEL_LABEL[channel]}: ${decision.reason}`,
            { level: jobId ? 'success' : 'info', refType: jobId ? 'job' : 'trend', refId: jobId || r.video_id }
          );
          if (jobId) {
            selected++;
            capacity--;
          }
        } catch (err: any) {
          console.warn(`[Autopilot] Strategist failed for ${r.video_id}:`, err.message);
        }
      }
    }
    return selected;
  }

  /** Daily: refresh performance learnings and send the morning report. */
  async runDailyAudit(): Promise<void> {
    await this.learning.collect();
    await this.learning.updateStrategy();
    await notify(await this.report(24), 'learning');
  }

  // ---- Controls shared by Telegram and the HTTP API ----

  async setPaused(paused: boolean): Promise<void> {
    await setState('paused', paused);
  }

  async setDryRun(dryRun: boolean): Promise<void> {
    await setState('dry_run', dryRun);
  }

  /** Emergency stop: halts every scheduled task and worker, discovery included. Stored jobs are untouched. */
  async setEmergencyStop(stopped: boolean): Promise<void> {
    await setState('emergency_stop', stopped);
    if (stopped) await setState('paused', true);
  }

  /** Dashboard "Generate original content from this trend": analyses on demand if needed, then runs the strategist. */
  async createContentFromTrend(videoId: string, actor: string, channelOverride?: ChannelType): Promise<{ jobId: string | null; decision: unknown; existing?: boolean }> {
    const [v] = await query<VideoRow>('SELECT * FROM discovered_videos WHERE id = $1', [videoId]);
    if (!v) throw new Error('trend not found');
    let [row] = await query<{ analysis: TrendAnalysis }>('SELECT analysis FROM trend_analysis WHERE video_id = $1', [videoId]);
    if (!row) {
      const { analysis, basis, model } = await this.intelligence.analyze(
        {
          id: v.id, source: v.source, mediaKind: v.media_kind, url: v.url, title: v.title, caption: v.caption, hashtags: v.hashtags,
          creatorUsername: v.creator_username, mediaUrl: v.media_url, durationSec: v.duration_sec,
          metrics: { views: toNum(v.view_count), likes: toNum(v.like_count), comments: toNum(v.comment_count) },
        },
        await this.learning.learningsFor(v.channel)
      );
      await recordCost(v.channel, 'analysis', AUTOPILOT.costPerAnalysisUsd, v.id);
      await query(`INSERT INTO trend_analysis (video_id, basis, model, analysis) VALUES ($1, $2, $3, $4) ON CONFLICT (video_id) DO NOTHING`, [v.id, basis, model, JSON.stringify(analysis)]);
      row = { analysis };
    }
    const analysis = row.analysis;
    const rel = analysis.scores.relevance;
    const mysteryRel = rel.MYSTERY_CHANNEL || 0;
    const storyRel = rel.STORY_CHANNEL || 0;
    const techRel = rel.TECH_MEME_CHANNEL || 0;
    let autoChannel: ChannelType = 'TECH_MEME_CHANNEL';
    if (mysteryRel > storyRel && mysteryRel > techRel) {
      autoChannel = 'MYSTERY_CHANNEL';
    } else if (storyRel > techRel) {
      autoChannel = 'STORY_CHANNEL';
    }
    const channel: ChannelType = channelOverride || autoChannel;

    const [existing] = await query<{ id: string; status: string; job_id: string | null }>(
      `SELECT ci.id, ci.status, pj.id AS job_id FROM content_ideas ci LEFT JOIN production_jobs pj ON pj.idea_id = ci.id WHERE ci.video_id = $1 AND ci.channel = $2`,
      [videoId, channel]
    );
    if (existing?.job_id) return { jobId: existing.job_id, decision: null, existing: true };
    if (existing) await query('DELETE FROM content_ideas WHERE id = $1', [existing.id]); // a passed-on idea, now explicitly requested

    const score = scoreTrend(scoringInput(v, channel, { relevance: rel[channel] || 0, quality: analysis.scores.contentQuality, feasibility: analysis.scores.productionFeasibility }));
    const candidate: TrendCandidate = { videoId, url: v.url, title: v.title || v.caption, analysis, score, channel };
    const decision = await this.strategist.decide(candidate, await this.learning.learningsFor(channel));
    // The owner asked for it explicitly, so the strategist shapes the concept but does not veto it
    const jobId = await this.strategist.commit(candidate, decision, true);
    await logActivity('audit', `${actor} requested original content from trend ${videoId}: ${decision.originalConcept}`, { actor, refType: 'job', refId: jobId || undefined, level: 'success' });
    return { jobId, decision };
  }

  // ---- Read models shared by Telegram and the HTTP API ----

  async status() {
    if (!AUTOPILOT.databaseUrl) {
      return {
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
      };
    }
    const since = startOfLocalDay();
    const [counts] = await query(
      `SELECT
        (SELECT COUNT(*) FROM discovered_videos WHERE discovered_at >= $1)::int AS discovered,
        (SELECT COUNT(*) FROM trend_analysis WHERE updated_at >= $1)::int AS analyzed,
        (SELECT COUNT(*) FROM content_ideas WHERE status = 'selected' AND created_at >= $1)::int AS selected,
        (SELECT COUNT(*) FROM production_jobs WHERE quality->>'isValid' = 'true' AND updated_at >= $1)::int AS generated,
        (SELECT COUNT(DISTINCT production_job_id) FROM published_content WHERE dry_run = false AND published_at >= $1)::int AS published,
        (SELECT COUNT(DISTINCT production_job_id) FROM published_content WHERE dry_run = true AND published_at >= $1)::int AS simulated,
        (SELECT COUNT(*) FROM failed_jobs WHERE failed_at >= $1)::int AS failed_jobs,
        (SELECT COUNT(*) FROM job_queue WHERE status IN ('queued', 'running'))::int AS queued_jobs`,
      [since]
    );
    const spend: Record<string, number> = {};
    for (const c of CHANNELS) spend[c] = Math.round((await spentToday(c)) * 100) / 100;
    const lastDiscovery = await getState<any>('last_discovery', null);
    const lastAnalysis = await getState<any>('last_analysis', null);
    const nextAt = (last: any, min: number) => (last ? new Date(Date.parse(last.at) + min * 60_000).toISOString() : 'on next tick');
    return {
      enabled: AUTOPILOT.enabled,
      paused: await getState<boolean>('paused', false),
      dryRun: await isDryRun(),
      approvalChannels: AUTOPILOT.approvalChannels,
      lastDiscoveryAt: lastDiscovery?.at || null,
      nextDiscoveryAt: nextAt(lastDiscovery, AUTOPILOT.discoveryIntervalMin),
      lastAnalysisAt: lastAnalysis?.at || null,
      nextAnalysisAt: nextAt(lastAnalysis, AUTOPILOT.analysisIntervalMin),
      today: counts,
      spendTodayUsd: spend,
      budgetUsd: AUTOPILOT.dailyBudgetUsd,
    };
  }

  async trends(opts: { limit?: number; minScore?: number; channel?: string } = {}) {
    return query(
      `SELECT dv.id, dv.source, dv.url, dv.title, dv.caption, dv.creator_username, dv.published_at, dv.view_count, dv.like_count,
              dv.comment_count, dv.discovered_at, dv.status, ts.channel, ts.total, ts.tier, ts.confidence, ts.metrics_verified
       FROM trend_scores ts JOIN discovered_videos dv ON dv.id = ts.video_id
       WHERE ts.total >= $1 AND ($3::text IS NULL OR ts.channel = $3)
       ORDER BY ts.updated_at DESC LIMIT $2`,
      [opts.minScore ?? AUTOPILOT.trendMinimumScore, Math.min(opts.limit ?? 10, 100), opts.channel || null]
    );
  }

  async topTrends(limit = 10) {
    return query(
      `SELECT dv.id, dv.url, dv.title, dv.caption, ts.channel, ts.total, ts.tier, ts.confidence, ts.metrics_verified
       FROM trend_scores ts JOIN discovered_videos dv ON dv.id = ts.video_id
       WHERE ts.updated_at >= now() - interval '48 hours' ORDER BY ts.total DESC LIMIT $1`,
      [Math.min(limit, 100)]
    );
  }

  async trend(id: string) {
    const [row] = await query(
      `SELECT dv.*, ta.analysis, ta.basis, ts.total, ts.tier, ts.confidence, ts.metrics_verified, ts.components
       FROM discovered_videos dv LEFT JOIN trend_analysis ta ON ta.video_id = dv.id LEFT JOIN trend_scores ts ON ts.video_id = dv.id
       WHERE dv.id = $1`,
      [id]
    );
    return row || null;
  }

  async ideas(limit = 50) {
    return query(`SELECT * FROM content_ideas ORDER BY created_at DESC LIMIT $1`, [Math.min(limit, 200)]);
  }

  async productionJobs(limit = 20) {
    return query(
      `SELECT pj.id, pj.channel, pj.status, pj.stage, pj.video_ref IS NOT NULL AS has_video, pj.scheduled_at, pj.error, pj.created_at, pj.updated_at,
              pj.payload->>'concept' AS concept, pj.payload->'plan'->>'headline' AS headline, (pj.quality->>'isValid')::boolean AS quality_passed
       FROM production_jobs pj ORDER BY pj.created_at DESC LIMIT $1`,
      [Math.min(limit, 200)]
    );
  }

  async published(sinceHours = 24) {
    return query(
      `SELECT pc.*, pj.payload->'plan'->>'headline' AS headline FROM published_content pc
       JOIN production_jobs pj ON pj.id = pc.production_job_id
       WHERE pc.published_at >= now() - make_interval(hours => $1) ORDER BY pc.published_at DESC`,
      [sinceHours]
    );
  }

  async analytics() {
    const insights = [];
    for (const c of CHANNELS) insights.push(await this.learning.analyze(c));
    const costs = await query(`SELECT channel, kind, ROUND(SUM(usd)::numeric, 2)::float AS usd FROM cost_ledger WHERE created_at >= now() - interval '7 days' GROUP BY 1, 2`);
    const sources = await query(
      `SELECT source, COUNT(*)::int AS runs, SUM(items_found)::int AS found, SUM(items_new)::int AS new_items,
              COUNT(*) FILTER (WHERE status = 'failed')::int AS failures
       FROM discovery_runs WHERE started_at >= now() - interval '24 hours' GROUP BY source`
    );
    return { insights, costsLast7Days: costs, discoveryLast24h: sources };
  }

  /** The morning report: what trended, what was picked, made, published and how it did. */
  async report(hours = 24): Promise<string> {
    const st = await this.status();
    const sources = await query<{ source: string; found: number; new_items: number; failures: number; last_error: string | null }>(
      `SELECT source, SUM(items_found)::int AS found, SUM(items_new)::int AS new_items, COUNT(*) FILTER (WHERE status = 'failed')::int AS failures,
              (ARRAY_AGG(error ORDER BY started_at DESC) FILTER (WHERE error IS NOT NULL))[1] AS last_error
       FROM discovery_runs WHERE started_at >= now() - make_interval(hours => $1) GROUP BY source ORDER BY source`,
      [hours]
    );
    const top = await query<{ url: string; title: string | null; caption: string | null; channel: ChannelType; total: number; metrics_verified: boolean }>(
      `SELECT dv.url, dv.title, dv.caption, ts.channel, ts.total, ts.metrics_verified FROM trend_scores ts JOIN discovered_videos dv ON dv.id = ts.video_id
       WHERE ts.updated_at >= now() - make_interval(hours => $1) ORDER BY ts.total DESC LIMIT 5`,
      [hours]
    );
    const ideas = await query<{ channel: ChannelType; status: string; concept: string }>(
      `SELECT channel, status, decision->>'originalConcept' AS concept FROM content_ideas
       WHERE created_at >= now() - make_interval(hours => $1) ORDER BY created_at DESC LIMIT 8`,
      [hours]
    );
    const jobs = await query<{ id: string; channel: ChannelType; status: string; headline: string | null; concept: string }>(
      `SELECT id, channel, status, payload->'plan'->>'headline' AS headline, payload->>'concept' AS concept FROM production_jobs
       WHERE updated_at >= now() - make_interval(hours => $1) ORDER BY updated_at DESC LIMIT 8`,
      [hours]
    );
    const published = await this.published(hours);
    const insights = [];
    for (const c of CHANNELS) insights.push(await this.learning.analyze(c));

    const label = (t: string | null) => escapeHtml((t || '').replace(/\s+/g, ' ').slice(0, 70));
    const lines = [
      `☀️ <b>Reelsmith Autopilot report</b> (last ${hours}h)`,
      `Mode: ${st.paused ? '⏸ paused' : '▶️ running'} · ${st.dryRun ? '🧪 dry run' : '🔴 live publishing'}`,
      '',
      '<b>🔎 Discovery</b>',
      ...(sources.length
        ? sources.map(s => `• ${s.source}: ${s.found} found, ${s.new_items} new${s.failures ? `, ${s.failures} failed runs (${label(s.last_error)})` : ''}`)
        : ['• no discovery runs']),
      '',
      '<b>📈 Top trends</b>',
      ...(top.length
        ? top.map(t => `• ${Math.round(t.total)} ${CHANNEL_LABEL[t.channel]}${t.metrics_verified ? '' : ' (unverified metrics)'} <a href="${escapeHtml(t.url)}">${label(t.title || t.caption || t.url)}</a>`)
        : ['• none scored yet']),
      '',
      '<b>🧠 Ideas</b>',
      ...(ideas.length ? ideas.map(i => `• ${i.status === 'selected' ? '✅' : '⏭'} ${CHANNEL_LABEL[i.channel]}: ${label(i.concept)}`) : ['• none']),
      '',
      '<b>🎬 Production</b>',
      ...(jobs.length ? jobs.map(j => `• #${j.id} ${j.status} — ${label(j.headline || j.concept)}`) : ['• none']),
      '',
      '<b>🚀 Published</b>',
      ...(published.length
        ? published.map((p: any) => `• ${p.dry_run ? '🧪 ' : ''}${p.platform} ${CHANNEL_LABEL[p.channel as ChannelType]}: ${label(p.headline)}${p.url ? ` <a href="${escapeHtml(p.url)}">link</a>` : ''}`)
        : ['• none']),
      '',
      '<b>📊 Performance</b>',
      ...insights.map(i =>
        `• ${CHANNEL_LABEL[i.channel]}: ${i.postsMeasured} posts measured` +
        (i.followers !== null ? `, ${i.followers} followers${i.followerChange24h !== null ? ` (${i.followerChange24h >= 0 ? '+' : ''}${i.followerChange24h}/24h)` : ''}` : '') +
        (i.topPosts[0] ? `, best: ${label(i.topPosts[0].headline)} (${i.topPosts[0].score})` : '')
      ),
      '',
      `💸 Spend today: ${CHANNELS.map(c => `${CHANNEL_LABEL[c]} $${st.spendTodayUsd[c]}/$${st.budgetUsd[c]}`).join(' · ')}`,
      `⚠️ Failed jobs today: ${st.today.failed_jobs}`,
    ];
    return lines.join('\n');
  }
}

export const autopilot = new AutopilotOrchestrator();
