import { AUTOPILOT, ScoreComponent } from '../autopilot/config.js';
import { ChannelType } from '../types.js';
import { NICHE_KEYWORDS } from './trend-sources/public-sources.js';

export interface ScoringInput {
  source: string;
  channel: ChannelType;
  title: string | null;
  caption: string | null;
  hashtags: string[];
  publishedAt: Date | null;
  viewCount: number | null;
  likeCount: number | null;
  commentCount: number | null;
  metricsHistory: { t: string; views: number | null; likes: number | null }[];
  /** From the Gemini analysis, 0-100; absent before analysis */
  ai?: { relevance: number; quality: number; feasibility: number };
}

export type TrendTier = 'EXCEPTIONAL' | 'HIGH' | 'CONSIDER' | 'LOW' | 'IGNORE';

export interface TrendScore {
  total: number;
  tier: TrendTier;
  /** Share (0-1) of the weighted model backed by real data instead of being left out or keyword-estimated */
  confidence: number;
  /** True only if velocity or engagement came from platform-reported metrics */
  metricsVerified: boolean;
  components: Partial<Record<ScoreComponent, number>>;
  notes: string[];
}

/** Per-hour rate that counts as a maxed-out velocity, by source (100 HN points/hour is huge; 100 IG likes/hour is not). */
const LIKE_RATE_TARGET: Record<string, number> = { instagram: 250, youtube: 250, hackernews: 30, reddit: 500 };
const VIEW_RATE_TARGET = 5000;
const ENGAGEMENT_TARGET = 0.08;

const logScore = (rate: number, target: number) => Math.max(0, Math.min(100, (100 * Math.log10(1 + rate)) / Math.log10(1 + target)));

export function tierFor(total: number): TrendTier {
  if (total >= 90) return 'EXCEPTIONAL';
  if (total >= 75) return 'HIGH';
  if (total >= 60) return 'CONSIDER';
  if (total >= 40) return 'LOW';
  return 'IGNORE';
}

function velocity(i: ScoringInput, now: Date): { score: number; note: string } | null {
  // Prefer observed growth between our own snapshots; fall back to lifetime average since publish
  const pts = i.metricsHistory.filter(p => p.views !== null || p.likes !== null);
  if (pts.length >= 2) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    const hours = (Date.parse(b.t) - Date.parse(a.t)) / 3600_000;
    if (hours >= 1 / 3) {
      if (a.views !== null && b.views !== null) return { score: logScore(Math.max(0, b.views - a.views) / hours, VIEW_RATE_TARGET), note: 'velocity from observed view growth' };
      if (a.likes !== null && b.likes !== null) return { score: logScore(Math.max(0, b.likes - a.likes) / hours, LIKE_RATE_TARGET[i.source] ?? 250), note: 'velocity from observed like growth' };
    }
  }
  if (!i.publishedAt) return null;
  const hours = Math.max(1, (now.getTime() - i.publishedAt.getTime()) / 3600_000);
  if (i.viewCount !== null) return { score: logScore(i.viewCount / hours, VIEW_RATE_TARGET), note: 'velocity from views since publish' };
  if (i.likeCount !== null) return { score: logScore(i.likeCount / hours, LIKE_RATE_TARGET[i.source] ?? 250), note: 'velocity from likes since publish' };
  return null;
}

export function scoreTrend(i: ScoringInput, weights = AUTOPILOT.scoreWeights, now = new Date()): TrendScore {
  const components: Partial<Record<ScoreComponent, number>> = {};
  const notes: string[] = [];
  let backed = 0; // weight backed by real data

  const v = velocity(i, now);
  if (v) {
    components.velocity = v.score;
    backed += weights.velocity;
    notes.push(v.note);
  } else notes.push('velocity unavailable (no metrics)');

  if (i.viewCount && i.likeCount !== null) {
    components.engagement = Math.min(100, (100 * ((i.likeCount + 2 * (i.commentCount || 0)) / i.viewCount)) / ENGAGEMENT_TARGET);
    backed += weights.engagement;
  } else notes.push('engagement rate unavailable (no view count)');

  if (i.ai) {
    components.relevance = i.ai.relevance;
    components.quality = i.ai.quality;
    components.feasibility = i.ai.feasibility;
    backed += weights.relevance + weights.quality + weights.feasibility;
  } else {
    // Pre-analysis estimate: keyword match only, counted as half-backed
    const text = `${i.title || ''} ${i.caption || ''} ${i.hashtags.join(' ')}`;
    components.relevance = NICHE_KEYWORDS[i.channel].test(text) ? 80 : 20;
    backed += weights.relevance / 2;
    notes.push('relevance is a keyword estimate (not yet analysed)');
  }

  if (i.publishedAt) {
    const ageH = (now.getTime() - i.publishedAt.getTime()) / 3600_000;
    components.freshness = Math.max(0, Math.min(100, ((72 - ageH) / 66) * 100));
    backed += weights.freshness;
  } else notes.push('publish date unavailable');

  let sum = 0;
  let w = 0;
  for (const [k, s] of Object.entries(components) as [ScoreComponent, number][]) {
    sum += s * weights[k];
    w += weights[k];
  }
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
  const total = w > 0 ? Math.round(sum / w) : 0;
  return {
    total,
    tier: tierFor(total),
    confidence: Math.round((backed / totalWeight) * 100) / 100,
    metricsVerified: components.velocity !== undefined || components.engagement !== undefined,
    components,
    notes,
  };
}
