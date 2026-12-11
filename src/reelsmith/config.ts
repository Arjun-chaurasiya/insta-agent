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
      voice: process.env.HINDI_VOICE || 'hi-IN-MadhurNeural',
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
  },
  server: {
    port: parseInt(process.env.PORT || '3000', 10),
  },
  autoPublish: process.env.AUTOPUBLISH === 'true',
};
