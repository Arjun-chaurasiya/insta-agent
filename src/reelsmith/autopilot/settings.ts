import { AIVideoProviderRegistry } from '../../story/ai-video-provider.js';
import { CONFIG } from '../config.js';
import { getState, setState } from '../trends/trend-database.js';
import { YouTubeShortsPublisher } from '../syndication/youtube-publisher.js';
import { AUTOPILOT, CHANNELS, loadAutopilotConfig } from './config.js';
import { storageMode } from './video-store.js';

/**
 * Settings the dashboard may change at runtime. They are stored as env-style strings and validated by the
 * same loadAutopilotConfig() as the environment, so there is one validation path. Secrets, the database URL
 * and AUTOPILOT_ENABLED stay environment-only.
 */
export const EDITABLE_SETTINGS = [
  'TREND_DISCOVERY_INTERVAL_MINUTES', 'TREND_ANALYSIS_INTERVAL_MINUTES', 'PERFORMANCE_COLLECTION_INTERVAL_MINUTES', 'AUTOPILOT_DAILY_REPORT_HOUR',
  'MAX_DISCOVERY_RESULTS_PER_CYCLE', 'MAX_TRENDS_PER_ANALYSIS_CYCLE', 'TREND_MINIMUM_SCORE', 'TREND_MINIMUM_CONFIDENCE', 'TREND_SCORE_WEIGHTS',
  'MAX_DAILY_POSTS_TECH', 'MAX_DAILY_POSTS_STORY', 'MIN_POST_INTERVAL_MINUTES', 'AUTOPILOT_APPROVAL_CHANNELS',
  'MAX_DAILY_PRODUCTIONS_TECH', 'MAX_DAILY_PRODUCTIONS_STORY', 'DAILY_BUDGET_USD_TECH', 'DAILY_BUDGET_USD_STORY', 'MONTHLY_BUDGET_USD',
  'COST_PER_VIDEO_USD', 'COST_PER_ANALYSIS_USD', 'MAX_VIDEO_GENERATION_ATTEMPTS', 'MAX_CONCURRENT_PRODUCTIONS',
  'REFERENCE_ACCOUNTS_TECH', 'REFERENCE_ACCOUNTS_STORY', 'TREND_HASHTAGS_TECH', 'TREND_HASHTAGS_STORY',
] as const;

type Overrides = Partial<Record<(typeof EDITABLE_SETTINGS)[number], string>>;

/** Re-reads stored overrides and applies them to the shared AUTOPILOT object (called every tick and before API reads). */
export async function refreshSettings(): Promise<void> {
  const overrides = await getState<Overrides>('settings', {});
  try {
    Object.assign(AUTOPILOT, loadAutopilotConfig({ ...process.env, ...overrides }));
  } catch (err: any) {
    // Stored values were valid when saved; if env changed underneath them, keep running on the env config
    console.warn('[Autopilot] Ignoring stored settings:', err.message);
  }
}

/** Validates and saves changes. Throws with every invalid field listed. Empty string = back to the env default. */
export async function updateSettings(changes: Record<string, unknown>): Promise<void> {
  const unknown = Object.keys(changes).filter(k => !(EDITABLE_SETTINGS as readonly string[]).includes(k));
  if (unknown.length) throw new Error(`Not editable: ${unknown.join(', ')}`);
  const current = await getState<Overrides>('settings', {});
  const next: Overrides = { ...current };
  for (const [k, v] of Object.entries(changes)) {
    const value = Array.isArray(v) ? v.join(',') : v === null || v === undefined ? '' : String(v);
    if (value === '') delete next[k as keyof Overrides];
    else next[k as keyof Overrides] = value;
  }
  loadAutopilotConfig({ ...process.env, ...next }); // throws on invalid values before anything is stored
  await setState('settings', next);
  await refreshSettings();
}

/** Everything the settings page shows. Credentials are reported as configured/missing, never returned. */
export async function describeSettings() {
  await refreshSettings();
  const overrides = await getState<Overrides>('settings', {});
  const a = AUTOPILOT;
  const yt = new YouTubeShortsPublisher();
  const has = (v: string | undefined) => Boolean(v && v.length > 0);
  return {
    overridden: Object.keys(overrides),
    autopilot: {
      enabled: a.enabled,
      timezone: a.timezone,
      TREND_DISCOVERY_INTERVAL_MINUTES: a.discoveryIntervalMin,
      TREND_ANALYSIS_INTERVAL_MINUTES: a.analysisIntervalMin,
      PERFORMANCE_COLLECTION_INTERVAL_MINUTES: a.metricsIntervalMin,
      AUTOPILOT_DAILY_REPORT_HOUR: a.dailyReportHour,
      MAX_DISCOVERY_RESULTS_PER_CYCLE: a.maxDiscoveryResultsPerCycle,
      MAX_TRENDS_PER_ANALYSIS_CYCLE: a.maxTrendsPerAnalysisCycle,
      TREND_MINIMUM_SCORE: a.trendMinimumScore,
      TREND_MINIMUM_CONFIDENCE: Math.round(a.trendMinimumConfidence * 100),
      TREND_SCORE_WEIGHTS: Object.entries(a.scoreWeights).map(([k, v]) => `${k}=${v}`).join(','),
      MIN_POST_INTERVAL_MINUTES: a.minPostIntervalMin,
      AUTOPILOT_APPROVAL_CHANNELS: a.approvalChannels,
    },
    budget: {
      DAILY_BUDGET_USD_TECH: a.dailyBudgetUsd.TECH_MEME_CHANNEL,
      DAILY_BUDGET_USD_STORY: a.dailyBudgetUsd.STORY_CHANNEL,
      MONTHLY_BUDGET_USD: a.monthlyBudgetUsd,
      COST_PER_VIDEO_USD: a.costPerVideoUsd,
      COST_PER_ANALYSIS_USD: a.costPerAnalysisUsd,
      MAX_VIDEO_GENERATION_ATTEMPTS: a.maxVideoGenerationAttempts,
      MAX_CONCURRENT_PRODUCTIONS: a.maxConcurrentProductions,
    },
    channels: CHANNELS.map(c => {
      const acc = c === 'TECH_MEME_CHANNEL' ? CONFIG.accounts.tech : CONFIG.accounts.story;
      const short = c === 'TECH_MEME_CHANNEL' ? 'TECH' : 'STORY';
      return {
        id: c,
        name: acc.name,
        handle: acc.handle,
        language: c === 'TECH_MEME_CHANNEL' ? 'Hindi / Hinglish' : 'Hindi',
        niche: c === 'TECH_MEME_CHANNEL' ? 'AI, tech news, developer and office humor' : 'Ramayana, mythology, moral and inspirational stories',
        [`MAX_DAILY_POSTS_${short}`]: a.maxDailyPosts[c],
        [`MAX_DAILY_PRODUCTIONS_${short}`]: a.maxDailyProductions[c],
        [`REFERENCE_ACCOUNTS_${short}`]: a.referenceAccounts[c],
        [`TREND_HASHTAGS_${short}`]: a.hashtags[c],
        approvalRequired: a.approvalChannels.includes(c),
        connections: {
          instagram: has(acc.igUserId) && has(acc.accessToken),
          facebook: has(acc.fbPageId) && has(acc.accessToken),
          youtube: yt.isConfigured(),
        },
      };
    }),
    ai: {
      analysisModel: CONFIG.gemini.model,
      gemini: has(CONFIG.gemini.apiKey),
      // Order = fallback order used by the production pipeline
      videoProviders: new AIVideoProviderRegistry().getAvailableProviders().map(p => p.name),
    },
    discoverySources: {
      instagram: CHANNELS.some(c => has((c === 'TECH_MEME_CHANNEL' ? CONFIG.accounts.tech : CONFIG.accounts.story).accessToken)),
      youtube: has(a.youtubeApiKey),
      hackernews: true,
      google_trends: true,
      reddit: has(process.env.REDDIT_CLIENT_ID) && has(process.env.REDDIT_CLIENT_SECRET),
    },
    storage: { mode: storageMode(), privateDrafts: storageMode() === 'gcs' },
  };
}
