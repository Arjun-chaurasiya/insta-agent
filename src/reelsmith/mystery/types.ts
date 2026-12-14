export type MysteryCategory =
  | 'SPACE'
  | 'HISTORICAL'
  | 'SCIENCE_PSYCHOLOGY'
  | 'OCEAN'
  | 'UNSOLVED'
  | 'DARK_FACTS';

export interface FactClassification {
  verifiedFacts: string[];
  scientificTheories: string[];
  historicalInterpretations: string[];
  unverifiedClaims: string[];
  speculation: string[];
}

export interface MysteryTopic {
  id: string;
  title: string;
  headline: string;
  category: MysteryCategory;
  curiosityScore: number; // 0 - 100
  audienceRelevanceScore: number; // 0 - 100
  uniquenessScore: number; // 0 - 100
  factualReliabilityScore: number; // 0 - 100
  storytellingPotentialScore: number; // 0 - 100
  visualGenerationScore: number; // 0 - 100
  trendRelevanceScore: number; // 0 - 100
  totalScore: number; // 0 - 100
  factCheck: FactClassification;
  citations: string[];
  hookConcept: string;
  whyItStopsTheScroll: string;
  status: 'PLANNED' | 'PRODUCED' | 'PUBLISHED' | 'REJECTED';
  scheduledDate?: string;
  discoveredAt: string;
}

export interface MysteryScene {
  sceneIndex: number;
  title: string;
  spokenHindiPart: string;
  visualPrompt: string;
  /** 2-3 distinct camera shots cut together for this scene (wide, medium, close detail); each is its own Veo clip. */
  shotPrompts: string[];
  durationSec: number;
  /** Narration emotion for this scene's voice (a SpeechEmotion key, e.g. rahasya, aashcharya, dar, prerna). */
  emotion: string;
  /** Short Hindi fact shown on screen during the scene (e.g. a number or name). */
  onScreenText: string;
  /** Ambient sound effects Veo should generate for this shot (English, no speech or music). */
  soundDesign: string;
}

export interface MysteryScript {
  topicId: string;
  headline: string;
  category: MysteryCategory;
  hook: string; // First 2-3 seconds opening hook
  mysteryIntro: string;
  contextBackground: string;
  interestingFacts: string[];
  suspenseDevelopment: string;
  scientificOrHistoricalExplanation: string;
  satisfyingConclusion: string;
  callToAction: string;
  fullNarration: string; // Pure conversational Hindi (45-60s)
  scenes: MysteryScene[];
  targetDurationSec: number;
}

export interface MysteryCostBreakdown {
  videoGenerationUsd: number;
  geminiTokensUsd: number;
  ttsSynthesisUsd: number;
  totalCostUsd: number;
  currency: string;
  timestamp: string;
}

export interface MysteryQualityReport {
  passed: boolean;
  videoScore: number; // 0 - 100
  audioScore: number; // 0 - 100
  contentScore: number; // 0 - 100
  subtitlesScore: number; // 0 - 100
  overallScore: number; // 0 - 100
  failingComponents: string[];
  recommendations: string[];
}

export interface MysteryProductionResult {
  success: boolean;
  topic: MysteryTopic;
  script?: MysteryScript;
  videoPath?: string;
  publicAssetUrl?: string;
  instagramUrl?: string;
  facebookPostId?: string;
  youtubeUrl?: string;
  cost: MysteryCostBreakdown;
  quality?: MysteryQualityReport;
  /** True only when Instagram or Facebook actually returned a post. */
  published: boolean;
  previewPending: boolean;
  /** Per-platform reasons a requested publish did not go through. */
  publishErrors?: string[];
  error?: string;
}

export interface CalendarDayPlan {
  dayOfWeek: string; // Monday, Tuesday, ...
  dateStr: string; // YYYY-MM-DD
  category: MysteryCategory;
  categoryLabel: string;
  exampleTheme: string;
  assignedTopic?: MysteryTopic;
}

export interface MysteryDatabaseData {
  lastUpdated: string;
  channelMode: 'APPROVAL' | 'AUTOPILOT';
  publishedTopics: {
    id: string;
    title: string;
    category: MysteryCategory;
    publishedAt: string;
    instagramUrl?: string;
    facebookPostId?: string;
    costUsd: number;
    qualityScore: number;
  }[];
  plannedTopics: MysteryTopic[];
  totalVideosPublished: number;
  totalExpenditureUsd: number;
}
