import axios from 'axios';
import { CONFIG } from '../config.js';
import { AUTOPILOT } from '../autopilot/config.js';
import { jobQueue } from '../autopilot/job-queue.js';
import { ChannelType } from '../types.js';
import { query, recordCost, spentToday, startOfLocalDay, transaction } from './trend-database.js';
import type { TrendAnalysis } from './trend-intelligence-engine.js';
import type { TrendScore } from './trend-scoring-engine.js';

export type ReelStyle = 'EXPLAINER' | 'MEME_REEL' | 'MULTI_SCENE' | 'FOUR_SCENE_STORY';

export interface StrategyDecision {
  relevant: boolean;
  worthPublishing: boolean;
  reason: string;
  format: 'REEL';
  style: ReelStyle;
  originalConcept: string;
  hook: string;
  storytellingApproach: string;
  captionAngle: string;
  estimatedCostUsd: number;
}

/** What the production worker needs; filled with the script and scenes once produced. */
export interface ProductionPayload {
  sourceTrendIds: string[];
  sourceUrl: string;
  channel: ChannelType;
  concept: string;
  hook: string;
  approach: string;
  style: ReelStyle;
  avoidCopying: string[];
  deconstruction: TrendAnalysis['deconstruction'];
  expectedDurationSec: number;
  trendScore: number;
  plan?: { headline: string; voiceoverScript: string; scenes: unknown[]; caption: string; hashtags: string; engagementQuestion: string };
  engineUsed?: string;
  videoProvider?: string;
  /** Whisper word timings of the voiceover, for the subtitle preview */
  words?: { word: string; startMs: number; endMs: number }[];
  renderedDurationSec?: number;
  /** Set when the target channel was changed from the dashboard */
  channelChangedFrom?: ChannelType;
}

export interface TrendCandidate {
  videoId: string;
  url: string;
  title: string | null;
  analysis: TrendAnalysis;
  score: TrendScore;
  channel: ChannelType;
}

export class ContentStrategist {
  /** Asks Gemini whether and how to turn a qualified trend into an original reel for one channel. */
  async decide(c: TrendCandidate, learnings: string): Promise<StrategyDecision> {
    const isStory = c.channel === 'STORY_CHANNEL';
    const prompt = `You are Reelsmith's content strategist for ${isStory ? '"Kahani Ki Duniya" (@kahanikiduniya58): Ramayana, Hindu mythology, Indian moral and emotional Hindi animated stories' : '"Office Se Ghar Tak" (@officeseghartak97): AI tools, tech news, developer humor, office/corporate humor, tech explainers'}.

A trending reference scored ${c.score.total}/100 (${c.score.tier}, confidence ${c.score.confidence}${c.score.metricsVerified ? '' : ', engagement NOT verified'}).
Reference: ${c.url} — ${c.title || ''}
Why it performs: ${c.analysis.whyItPerforms}
Adaptable techniques: ${c.analysis.adaptableElements.join('; ')}
Do NOT copy: ${c.analysis.avoidCopying.join('; ')}
How to do better: ${c.analysis.betterOriginalVersion}
${learnings ? `\nOur own performance learnings:\n${learnings}\n` : ''}
Decide if we should make an ORIGINAL reel inspired by the technique (new characters, script, scenes and resolution; never the same content).
${isStory ? 'Story reels must be a complete four-scene Hindi narrative (style FOUR_SCENE_STORY).' : 'Pick EXPLAINER, MEME_REEL or MULTI_SCENE.'}

Return STRICT JSON:
{ "relevant": boolean, "worthPublishing": boolean, "reason": string, "style": "EXPLAINER"|"MEME_REEL"|"MULTI_SCENE"|"FOUR_SCENE_STORY",
  "originalConcept": string, "hook": string, "storytellingApproach": string, "captionAngle": string }`;

    const res = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.gemini.model}:generateContent?key=${CONFIG.gemini.apiKey}`,
      { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } },
      { timeout: 60000 }
    );
    await recordCost(c.channel, 'strategy', AUTOPILOT.costPerAnalysisUsd, c.videoId);
    const d = JSON.parse(String(res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}'));
    if (typeof d.relevant !== 'boolean' || typeof d.worthPublishing !== 'boolean' || !d.originalConcept || !d.hook) {
      throw new Error('Strategist response is missing required fields');
    }
    return {
      ...d,
      format: 'REEL',
      style: isStory ? 'FOUR_SCENE_STORY' : (['EXPLAINER', 'MEME_REEL', 'MULTI_SCENE'].includes(d.style) ? d.style : 'MULTI_SCENE'),
      estimatedCostUsd: AUTOPILOT.costPerVideoUsd,
    };
  }

  /** How many more productions this channel may start today under its count and budget caps. */
  async remainingCapacity(channel: ChannelType): Promise<number> {
    const [{ n }] = await query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM production_jobs WHERE channel = $1 AND created_at >= $2`,
      [channel, startOfLocalDay()]
    );
    const byCount = AUTOPILOT.maxDailyProductions[channel] - n;
    const byBudget = AUTOPILOT.costPerVideoUsd > 0
      ? Math.floor((AUTOPILOT.dailyBudgetUsd[channel] - (await spentToday(channel))) / AUTOPILOT.costPerVideoUsd)
      : byCount;
    return Math.max(0, Math.min(byCount, byBudget));
  }

  /**
   * Records the decision and, if selected, creates the production job and queues it.
   * Unique keys (video, channel) and (idea) make this safe to call again for the same trend.
   */
  async commit(c: TrendCandidate, d: StrategyDecision, selected: boolean): Promise<string | null> {
    // One transaction: a failure after the idea insert must not leave it stranded behind ON CONFLICT DO NOTHING
    return transaction(async tx => {
      const { rows: [idea] } = await tx.query<{ id: string }>(
        `INSERT INTO content_ideas (video_id, channel, decision, status) VALUES ($1, $2, $3, $4)
         ON CONFLICT (video_id, channel) DO NOTHING RETURNING id`,
        [c.videoId, c.channel, JSON.stringify(d), selected ? 'selected' : 'rejected']
      );
      if (!idea || !selected) return null;

      const payload: ProductionPayload = {
        sourceTrendIds: [c.videoId],
        sourceUrl: c.url,
        channel: c.channel,
        concept: d.originalConcept,
        hook: d.hook,
        approach: d.storytellingApproach,
        style: d.style,
        avoidCopying: c.analysis.avoidCopying,
        deconstruction: c.analysis.deconstruction,
        expectedDurationSec: Math.min(60, Math.max(24, c.analysis.durationSec || 35)),
        trendScore: c.score.total,
      };
      const { rows: [job] } = await tx.query<{ id: string }>(
        `INSERT INTO production_jobs (idea_id, channel, payload) VALUES ($1, $2, $3)
         ON CONFLICT (idea_id) DO NOTHING RETURNING id`,
        [idea.id, c.channel, JSON.stringify(payload)]
      );
      if (!job) return null;
      await jobQueue.enqueue('produce', `produce:${job.id}`, { productionJobId: job.id }, {
        priority: c.score.total,
        maxAttempts: AUTOPILOT.maxVideoGenerationAttempts,
      }, tx);
      return job.id;
    });
  }
}
