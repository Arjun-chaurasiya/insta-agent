export type ChannelType = 'TECH_MEME_CHANNEL' | 'STORY_CHANNEL' | 'MYSTERY_CHANNEL';

export interface PostPerformance {
  id: string;
  channel: ChannelType;
  caption: string;
  mediaType: string;
  mediaProductType: string;
  timestamp: string;
  permalink?: string;
  likeCount: number;
  commentsCount: number;
  hookLine: string;
  hookCategory: 'CURIOSITY' | 'SHOCK' | 'QUESTION' | 'STORY' | 'AUTHORITATIVE' | 'MEME';
  hashtags: string[];
}

export interface ChannelAudit {
  channel: ChannelType;
  handle: string;
  totalPostsSampled: number;
  totalLikes: number;
  totalComments: number;
  avgEngagementRate: number;
  topPost?: PostPerformance;
  weakestPost?: PostPerformance;
  hookPerformance: Record<string, { count: number; totalLikes: number; avgLikes: number }>;
  strategicRecommendations: string[];
}

export interface ContentOpportunity {
  topic: string;
  targetChannel: ChannelType;
  suggestedFormat: 'REEL' | 'IMAGE_MEME' | 'CAROUSEL';
  hookVariations: {
    hookA_Curiosity: string;
    hookB_Shock: string;
    hookC_DirectValue: string;
  };
  whyItCouldGoViral: string;
  estimatedViralityScore: number; // 0 - 100
}

export interface ReelsmithKnowledge {
  lastAuditTimestamp: string;
  totalAuditsRun: number;
  winningPatterns: {
    bestPerformingHookStyle: string;
    optimalCaptionLength: string;
    topAudienceTriggerWords: string[];
    bestPerformingFormat: string;
  };
  identifiedWeaknesses: string[];
  strategicRules: string[];
}
