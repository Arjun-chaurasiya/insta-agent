import dotenv from 'dotenv';
import * as path from 'path';

dotenv.config();

export const CONFIG = {
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
  },
  accounts: {
    tech: {
      name: 'Office Se Ghar Tak',
      handle: '@officeseghartak97',
      igUserId: process.env.IG_USER_ID || '17841446389821054',
      fbPageId: process.env.FB_PAGE_ID || '1412124595323481',
      accessToken: process.env.IG_ACCESS_TOKEN || '',
      voice: process.env.VOICE_NAME || 'en-US-ChristopherNeural',
    },
    story: {
      name: 'Kahani Ki Duniya',
      handle: '@kahanikiduniya58',
      igUserId: process.env.KAHANI_IG_USER_ID || '17841414057516503',
      fbPageId: process.env.KAHANI_FB_PAGE_ID || '1449002648300034',
      accessToken: process.env.KAHANI_ACCESS_TOKEN || '',
      voice: process.env.HINDI_VOICE || 'hi-IN-SwaraNeural',
    },
    mystery: {
      name: 'MysteryVerse Hindi',
      handle: process.env.MYSTERY_HANDLE || '@mysteryversehindi',
      igUserId: process.env.MYSTERY_IG_USER_ID || '',
      fbPageId: process.env.MYSTERY_FB_PAGE_ID || '',
      accessToken: process.env.MYSTERY_ACCESS_TOKEN || '',
      voice: process.env.MYSTERY_VOICE_NAME || 'hi-IN-MadhurNeural', // Deep documentary narrator voice
      mode: (process.env.MYSTERY_MODE || 'APPROVAL') as 'APPROVAL' | 'AUTOPILOT',
    },
  },
  meta: {
    apiVersion: 'v22.0',
    appId: process.env.META_APP_ID || '',
    appSecret: process.env.META_APP_SECRET || '',
  },
  github: {
    repository: process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent',
    token: process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '',
  },
  paths: {
    dataDir: path.resolve('data/reelsmith'),
    draftsDir: path.resolve('data/reelsmith/drafts'),
    performanceFile: path.resolve('data/reelsmith/performance_history.json'),
    trendsFile: path.resolve('data/reelsmith/trend_database.json'),
    learningMatrixFile: path.resolve('data/reelsmith/learning_matrix.json'),
    improvementsFile: path.resolve('data/reelsmith/repo_improvements.json'),
    mysteryDatabaseFile: path.resolve('data/reelsmith/mystery_content_database.json'),
    mysteryCalendarFile: path.resolve('reports/MYSTERY_CONTENT_CALENDAR.md'),
    mysteryCostReportFile: path.resolve('reports/MYSTERY_COST_REPORT.md'),
    mysteryLatestReport: path.resolve('reports/LATEST_MYSTERY_RUN.md'),
  },
  server: {
    port: parseInt(process.env.PORT || '3000', 10),
  },
  autoPublish: process.env.AUTOPUBLISH === 'true',
};
