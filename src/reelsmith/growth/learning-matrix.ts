import * as fs from 'fs';
import * as path from 'path';
import { ReelsmithKnowledge, ChannelAudit } from '../types.js';

const KNOWLEDGE_FILE = path.resolve('reelsmith_knowledge.json');

const DEFAULT_KNOWLEDGE: ReelsmithKnowledge = {
  lastAuditTimestamp: new Date().toISOString(),
  totalAuditsRun: 0,
  winningPatterns: {
    bestPerformingHookStyle: 'CURIOSITY',
    optimalCaptionLength: '2-3 sentences with clear CTA',
    topAudienceTriggerWords: ['Breakthrough', 'Secret', 'Never', 'How', 'Mistake', 'Finally'],
    bestPerformingFormat: 'REELS'
  },
  identifiedWeaknesses: [
    'Static thumbnails reduce tap-through rates on discovery feeds',
    'Opening 2 seconds must immediately pose a question or unexpected statement',
    'Voiceover needs to start within 0.3 seconds to prevent swipe-away'
  ],
  strategicRules: [
    'Rule 1: Always include an audio-synced visual hook within the first 0.4 seconds.',
    'Rule 2: Never exceed 30 seconds for daily news reels to maximize loop completion rate.',
    'Rule 3: Always provide a 100% complete story arc with satisfying moral resolution in every reel.',
    'Rule 4: Always keep typography size at 50px+ for seamless readability on mobile screens.'
  ]
};

export class LearningMatrix {
  private data: ReelsmithKnowledge;

  constructor() {
    this.data = this.load();
  }

  private load(): ReelsmithKnowledge {
    if (fs.existsSync(KNOWLEDGE_FILE)) {
      try {
        return JSON.parse(fs.readFileSync(KNOWLEDGE_FILE, 'utf-8'));
      } catch {
        return DEFAULT_KNOWLEDGE;
      }
    }
    return DEFAULT_KNOWLEDGE;
  }

  public save(): void {
    fs.writeFileSync(KNOWLEDGE_FILE, JSON.stringify(this.data, null, 2));
  }

  public getKnowledge(): ReelsmithKnowledge {
    return this.data;
  }

  public getStrategyDirectives(channel: string): string {
    return `
Reelsmith Learned Rules for ${channel}:
- Best Hook Style: ${this.data.winningPatterns.bestPerformingHookStyle}
- Preferred Format: ${this.data.winningPatterns.bestPerformingFormat}
- Key Trigger Words: ${this.data.winningPatterns.topAudienceTriggerWords.join(', ')}
- Core Standards:
  ${this.data.strategicRules.map(r => `* ${r}`).join('\n  ')}
`;
  }

  public updateFromAudit(audits: ChannelAudit[], aiCritique: string[]): void {
    this.data.totalAuditsRun += 1;
    this.data.lastAuditTimestamp = new Date().toISOString();

    // Aggregate best hook styles across sampled posts
    let topHook = this.data.winningPatterns.bestPerformingHookStyle;
    let maxAvgLikes = -1;

    for (const audit of audits) {
      for (const [hookType, stats] of Object.entries(audit.hookPerformance)) {
        if (stats.avgLikes > maxAvgLikes && stats.count >= 2) {
          maxAvgLikes = stats.avgLikes;
          topHook = hookType;
        }
      }
    }
    this.data.winningPatterns.bestPerformingHookStyle = topHook;

    // Add unique new insights
    for (const critique of aiCritique) {
      if (!this.data.identifiedWeaknesses.includes(critique)) {
        this.data.identifiedWeaknesses.unshift(critique);
      }
    }
    this.data.identifiedWeaknesses = this.data.identifiedWeaknesses.slice(0, 10);

    this.save();
    console.log("Reelsmith Learning Matrix updated with latest channel performance patterns.");
  }
}
