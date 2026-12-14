import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';
import { ChannelType } from '../types.js';

export interface DraftItem {
  id: string;
  topic: string;
  channel: ChannelType;
  format: 'REEL' | 'IMAGE_MEME';
  videoPath?: string;
  imagePath?: string;
  caption: string;
  hashtags: string;
  hookLine: string;
  confidenceScore: number;
  status: 'PENDING_APPROVAL' | 'PUBLISHED' | 'ARCHIVED';
  createdAt: string;
}

export class DraftQueue {
  private queueFile: string;

  constructor() {
    this.queueFile = path.join(CONFIG.paths.dataDir, 'draft_queue.json');
    fs.mkdirSync(CONFIG.paths.draftsDir, { recursive: true });
  }

  public getDrafts(): DraftItem[] {
    if (fs.existsSync(this.queueFile)) {
      try {
        return JSON.parse(fs.readFileSync(this.queueFile, 'utf-8'));
      } catch {
        return [];
      }
    }
    return [];
  }

  public saveDraft(draft: DraftItem): void {
    const list = this.getDrafts();
    list.unshift(draft);
    fs.writeFileSync(this.queueFile, JSON.stringify(list.slice(0, 30), null, 2));
  }

  public markAsPublished(id: string): void {
    const list = this.getDrafts();
    const item = list.find(d => d.id === id);
    if (item) {
      item.status = 'PUBLISHED';
      fs.writeFileSync(this.queueFile, JSON.stringify(list, null, 2));
    }
  }
}
