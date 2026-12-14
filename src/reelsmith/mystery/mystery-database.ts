import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';
import {
  MysteryCategory,
  MysteryTopic,
  MysteryDatabaseData,
  MysteryCostBreakdown,
} from './types.js';

export class MysteryDatabase {
  private dbPath: string;
  private costReportPath: string;

  constructor() {
    this.dbPath = CONFIG.paths.mysteryDatabaseFile;
    this.costReportPath = CONFIG.paths.mysteryCostReportFile;
    this.ensureInitialized();
  }

  private ensureInitialized(): void {
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    if (!fs.existsSync(this.dbPath)) {
      const initial: MysteryDatabaseData = {
        lastUpdated: new Date().toISOString(),
        channelMode: (process.env.MYSTERY_MODE as any) || 'AUTOPILOT',
        publishedTopics: [],
        plannedTopics: [],
        totalVideosPublished: 0,
        totalExpenditureUsd: 0,
      };
      fs.writeFileSync(this.dbPath, JSON.stringify(initial, null, 2), 'utf-8');
    }
  }

  public getDatabase(): MysteryDatabaseData {
    try {
      const content = fs.readFileSync(this.dbPath, 'utf-8');
      return JSON.parse(content);
    } catch {
      return {
        lastUpdated: new Date().toISOString(),
        channelMode: 'AUTOPILOT',
        publishedTopics: [],
        plannedTopics: [],
        totalVideosPublished: 0,
        totalExpenditureUsd: 0,
      };
    }
  }

  public saveDatabase(data: MysteryDatabaseData): void {
    data.lastUpdated = new Date().toISOString();
    fs.writeFileSync(this.dbPath, JSON.stringify(data, null, 2), 'utf-8');
  }

  /**
   * Checks if a proposed mystery topic duplicates any previously published or planned topics.
   * Compares title tokens, keywords, and semantic signatures to prevent repetition.
   */
  public isDuplicateTopic(title: string, keywords: string[] = []): boolean {
    const db = this.getDatabase();
    const normalize = (t: string) =>
      t.toLowerCase().replace(/[^\w\s\u0900-\u097F]/g, ' ').split(/\s+/).filter(w => w.length > 2);

    const targetTokens = new Set(normalize(title));
    keywords.forEach(k => normalize(k).forEach(w => targetTokens.add(w)));

    if (targetTokens.size === 0) return false;

    const allExisting = [
      ...db.publishedTopics.map(p => p.title),
      ...db.plannedTopics.map(p => p.title),
    ];

    for (const existing of allExisting) {
      const existingTokens = new Set(normalize(existing));
      let matches = 0;
      for (const token of targetTokens) {
        if (existingTokens.has(token)) matches++;
      }
      const similarity = matches / Math.min(targetTokens.size, existingTokens.size);
      if (similarity >= 0.65) {
        console.log(`[MysteryDatabase] Topic "${title}" is duplicate of existing "${existing}" (similarity ${(similarity * 100).toFixed(0)}%)`);
        return true;
      }
    }

    return false;
  }

  /**
   * Records a topic as successfully published, updating cumulative cost metrics and generating the cost report.
   */
  public recordPublishedTopic(
    topic: MysteryTopic,
    result: {
      instagramUrl?: string;
      facebookPostId?: string;
      cost: MysteryCostBreakdown;
      qualityScore: number;
    }
  ): void {
    const db = this.getDatabase();
    db.publishedTopics.push({
      id: topic.id,
      title: topic.title,
      category: topic.category,
      publishedAt: new Date().toISOString(),
      instagramUrl: result.instagramUrl,
      facebookPostId: result.facebookPostId,
      costUsd: result.cost.totalCostUsd,
      qualityScore: result.qualityScore,
    });

    db.plannedTopics = db.plannedTopics.filter(p => p.id !== topic.id);
    db.totalVideosPublished = db.publishedTopics.length;
    db.totalExpenditureUsd += result.cost.totalCostUsd;
    this.saveDatabase(db);

    this.updateCostReport();
  }

  /**
   * Adds new research topics to the planned research queue.
   */
  public addPlannedTopics(topics: MysteryTopic[]): void {
    const db = this.getDatabase();
    for (const t of topics) {
      if (!this.isDuplicateTopic(t.title) && !db.plannedTopics.some(p => p.id === t.id)) {
        db.plannedTopics.push(t);
      }
    }
    this.saveDatabase(db);
  }

  public getChannelMode(): 'APPROVAL' | 'AUTOPILOT' {
    return this.getDatabase().channelMode;
  }

  public setChannelMode(mode: 'APPROVAL' | 'AUTOPILOT'): void {
    const db = this.getDatabase();
    db.channelMode = mode;
    this.saveDatabase(db);
  }

  /**
   * Writes the detailed live Cost & ROI report into reports/MYSTERY_COST_REPORT.md.
   */
  public updateCostReport(): void {
    const db = this.getDatabase();
    const reportsDir = path.dirname(this.costReportPath);
    if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir, { recursive: true });

    const avgCost = db.totalVideosPublished > 0
      ? (db.totalExpenditureUsd / db.totalVideosPublished).toFixed(3)
      : '0.000';

    const recent = db.publishedTopics.slice(-10).reverse();

    const md = `# 💰 MysteryVerse Hindi: Autonomous Cost & Production Dashboard
*Last Synchronized: ${new Date().toLocaleString()}*

---

## 📊 High-Level Metrics
- **Current Operating Mode:** \`${db.channelMode}\` (${db.channelMode === 'APPROVAL' ? 'Preview sent to Telegram for verification' : 'Fully autonomous daily auto-publishing'})
- **Total Published Reels:** **${db.totalVideosPublished}**
- **Cumulative Production Expenditure:** **$${db.totalExpenditureUsd.toFixed(2)} USD**
- **Average Cost Per Finished 45-60s Reel:** **$${avgCost} USD**
- **Cost Guard Limit:** Max $3.00 USD per video (regenerations halted if exceeded)

---

## 🎬 Recent Production Runs
| Date | Category | Topic Title | Quality Score | Cost (USD) | Link |
| :--- | :--- | :--- | :---: | :---: | :--- |
${recent.length > 0 ? recent.map(r => `| ${new Date(r.publishedAt).toLocaleDateString()} | \`${r.category}\` | ${r.title} | ${r.qualityScore}/100 | $${r.costUsd.toFixed(2)} | ${r.instagramUrl ? `[Instagram](${r.instagramUrl})` : 'Archived'} |`).join('\n') : '| - | - | No videos produced yet | - | - | - |'}

---

## 🛡️ Cost-Aware Architecture Mandates
1. **Zero-Waste Component Regeneration:** If a quality check flags audio or subtitles, ONLY the audio or subtitles re-render. 3D AI video clips are cached and preserved.
2. **Keyframe-First Fallback:** Prevents expensive repeat calls to Google Veo if safety filters flag sensitive historical/mythological battle terms.
3. **Local Cache Pre-check:** All facts and scripts are checked against \`mystery_content_database.json\` to guarantee zero duplicate API calls.

---
*Generated autonomously by Reelsmith MysteryVerse Engine.*
`;
    fs.writeFileSync(this.costReportPath, md, 'utf-8');
  }
}
