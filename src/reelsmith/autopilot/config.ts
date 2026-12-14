import dotenv from 'dotenv';
import { ChannelType } from '../types.js';

dotenv.config();

export const CHANNELS: ChannelType[] = ['TECH_MEME_CHANNEL', 'STORY_CHANNEL', 'MYSTERY_CHANNEL'];

export type ScoreComponent = 'velocity' | 'engagement' | 'relevance' | 'quality' | 'feasibility' | 'freshness';

const DEFAULT_WEIGHTS: Record<ScoreComponent, number> = {
  velocity: 25,
  engagement: 20,
  relevance: 25,
  quality: 15,
  feasibility: 10,
  freshness: 5,
};

export interface AutopilotConfig {
  enabled: boolean;
  dryRun: boolean;
  databaseUrl: string;
  queueProvider: 'postgres';
  timezone: string;
  discoveryIntervalMin: number;
  analysisIntervalMin: number;
  metricsIntervalMin: number;
  dailyReportHour: number;
  maxDiscoveryResultsPerCycle: number;
  maxTrendsPerAnalysisCycle: number;
  maxDailyPosts: Record<ChannelType, number>;
  maxDailyProductions: Record<ChannelType, number>;
  dailyBudgetUsd: Record<ChannelType, number>;
  /** 0 = no monthly cap */
  monthlyBudgetUsd: number;
  minPostIntervalMin: number;
  trendMinimumScore: number;
  trendMinimumConfidence: number;
  scoreWeights: Record<ScoreComponent, number>;
  maxVideoGenerationAttempts: number;
  maxConcurrentProductions: number;
  costPerVideoUsd: number;
  costPerAnalysisUsd: number;
  approvalChannels: ChannelType[];
  referenceAccounts: Record<ChannelType, string[]>;
  hashtags: Record<ChannelType, string[]>;
  youtubeApiKey: string;
  apiToken: string;
}

function list(v: string | undefined, fallback: string[]): string[] {
  if (v === undefined || v.trim() === '') return fallback;
  return v.split(',').map(s => s.trim()).filter(Boolean);
}

/** Reads and validates every autopilot setting. Throws one error listing all invalid values. */
export function loadAutopilotConfig(env: NodeJS.ProcessEnv = process.env): AutopilotConfig {
  const errors: string[] = [];

  const num = (name: string, fallback: number, min: number, max: number): number => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) {
      errors.push(`${name}=${raw} must be a number between ${min} and ${max}`);
      return fallback;
    }
    return n;
  };
  const int = (name: string, fallback: number, min: number, max: number): number => {
    const n = num(name, fallback, min, max);
    if (!Number.isInteger(n)) errors.push(`${name}=${env[name]} must be a whole number`);
    return n;
  };
  const bool = (name: string, fallback: boolean): boolean => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    if (raw !== 'true' && raw !== 'false') errors.push(`${name}=${raw} must be true or false`);
    return raw === 'true';
  };

  const scoreWeights = { ...DEFAULT_WEIGHTS };
  // Format: TREND_SCORE_WEIGHTS="velocity=25,engagement=20,relevance=25,quality=15,feasibility=10,freshness=5"
  for (const pair of list(env.TREND_SCORE_WEIGHTS, [])) {
    const [k, v] = pair.split('=');
    if (!(k in scoreWeights) || !Number.isFinite(Number(v)) || Number(v) < 0) {
      errors.push(`TREND_SCORE_WEIGHTS entry "${pair}" is invalid`);
      continue;
    }
    scoreWeights[k as ScoreComponent] = Number(v);
  }
  if (Object.values(scoreWeights).reduce((a, b) => a + b, 0) <= 0) errors.push('TREND_SCORE_WEIGHTS must not all be zero');

  const approvalChannels = list(env.AUTOPILOT_APPROVAL_CHANNELS, []) as ChannelType[];
  for (const c of approvalChannels) {
    if (!CHANNELS.includes(c)) errors.push(`AUTOPILOT_APPROVAL_CHANNELS contains unknown channel "${c}"`);
  }

  const timezone = env.AUTOPILOT_TIMEZONE || 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
  } catch {
    errors.push(`AUTOPILOT_TIMEZONE=${timezone} is not a valid IANA timezone`);
  }

  const queueProvider = env.TREND_QUEUE_PROVIDER || 'postgres';
  if (queueProvider !== 'postgres') errors.push(`TREND_QUEUE_PROVIDER=${queueProvider} is not supported (only "postgres")`);

  const cfg: AutopilotConfig = {
    enabled: bool('AUTOPILOT_ENABLED', false),
    dryRun: bool('AUTOPILOT_DRY_RUN', true),
    databaseUrl: env.TREND_DATABASE_URL || '',
    queueProvider: 'postgres',
    timezone,
    discoveryIntervalMin: int('TREND_DISCOVERY_INTERVAL_MINUTES', 10, 1, 1440),
    analysisIntervalMin: int('TREND_ANALYSIS_INTERVAL_MINUTES', 60, 5, 1440),
    metricsIntervalMin: int('PERFORMANCE_COLLECTION_INTERVAL_MINUTES', 360, 30, 10080),
    dailyReportHour: int('AUTOPILOT_DAILY_REPORT_HOUR', 8, 0, 23),
    maxDiscoveryResultsPerCycle: int('MAX_DISCOVERY_RESULTS_PER_CYCLE', 50, 1, 1000),
    maxTrendsPerAnalysisCycle: int('MAX_TRENDS_PER_ANALYSIS_CYCLE', 20, 1, 500),
    maxDailyPosts: {
      TECH_MEME_CHANNEL: int('MAX_DAILY_POSTS_TECH', 2, 0, 25),
      STORY_CHANNEL: int('MAX_DAILY_POSTS_STORY', 2, 0, 25),
      MYSTERY_CHANNEL: int('MAX_DAILY_POSTS_MYSTERY', 1, 0, 25),
    },
    maxDailyProductions: {
      TECH_MEME_CHANNEL: int('MAX_DAILY_PRODUCTIONS_TECH', 3, 0, 50),
      STORY_CHANNEL: int('MAX_DAILY_PRODUCTIONS_STORY', 3, 0, 50),
      MYSTERY_CHANNEL: int('MAX_DAILY_PRODUCTIONS_MYSTERY', 2, 0, 50),
    },
    dailyBudgetUsd: {
      TECH_MEME_CHANNEL: num('DAILY_BUDGET_USD_TECH', 10, 0, 10000),
      STORY_CHANNEL: num('DAILY_BUDGET_USD_STORY', 10, 0, 10000),
      MYSTERY_CHANNEL: num('DAILY_BUDGET_USD_MYSTERY', 10, 0, 10000),
    },
    monthlyBudgetUsd: num('MONTHLY_BUDGET_USD', 0, 0, 100000),
    minPostIntervalMin: int('MIN_POST_INTERVAL_MINUTES', 180, 0, 10080),
    trendMinimumScore: int('TREND_MINIMUM_SCORE', 75, 0, 100),
    trendMinimumConfidence: int('TREND_MINIMUM_CONFIDENCE', 50, 0, 100) / 100,
    scoreWeights,
    maxVideoGenerationAttempts: int('MAX_VIDEO_GENERATION_ATTEMPTS', 2, 1, 10),
    maxConcurrentProductions: int('MAX_CONCURRENT_PRODUCTIONS', 1, 1, 10),
    costPerVideoUsd: num('COST_PER_VIDEO_USD', 3, 0, 1000),
    costPerAnalysisUsd: num('COST_PER_ANALYSIS_USD', 0.01, 0, 100),
    approvalChannels,
    referenceAccounts: {
      TECH_MEME_CHANNEL: list(env.REFERENCE_ACCOUNTS_TECH, []),
      STORY_CHANNEL: list(env.REFERENCE_ACCOUNTS_STORY, []),
      MYSTERY_CHANNEL: list(env.REFERENCE_ACCOUNTS_MYSTERY, []),
    },
    // Instagram allows 30 unique hashtag searches per account per 7 days, so keep these lists short and stable
    hashtags: {
      TECH_MEME_CHANNEL: list(env.TREND_HASHTAGS_TECH, ['aitools', 'artificialintelligence', 'programmerhumor', 'developermemes', 'technews', 'corporatehumor']),
      STORY_CHANNEL: list(env.TREND_HASHTAGS_STORY, ['ramayan', 'hindustories', 'moralstories', 'kahani', 'hindumythology', 'animatedstory']),
      MYSTERY_CHANNEL: list(env.TREND_HASHTAGS_MYSTERY, ['space', 'mystery', 'sciencefacts', 'unsolvedmysteries', 'hindifacts', 'ancienthistory']),
    },
    youtubeApiKey: env.YOUTUBE_API_KEY || '',
    apiToken: env.AUTOPILOT_API_TOKEN || '',
  };

  for (const c of CHANNELS) {
    if (cfg.hashtags[c].length > 30) errors.push(`Hashtag list for ${c} exceeds Instagram's 30-per-week search limit`);
  }
  if (cfg.enabled && !cfg.databaseUrl) errors.push('TREND_DATABASE_URL is required when AUTOPILOT_ENABLED=true');

  if (errors.length) throw new Error(`Invalid autopilot configuration:\n- ${errors.join('\n- ')}`);
  return cfg;
}

export const AUTOPILOT = loadAutopilotConfig();
