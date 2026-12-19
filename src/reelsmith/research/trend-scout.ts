import axios from 'axios';
import * as fs from 'fs';
import { CONFIG } from '../config.js';
import { ContentOpportunity, ChannelType } from '../types.js';

export interface TrendDatabase {
  lastUpdated: string;
  opportunities: ContentOpportunity[];
}

export class TrendScout {
  private async fetchExternalSignals(): Promise<string[]> {
    const signals: string[] = [];

    // 1. Hacker News Top Stories
    try {
      const hnRes = await axios.get('https://hacker-news.firebaseio.com/v0/topstories.json', { timeout: 4000 });
      const topIds = (hnRes.data || []).slice(0, 4);
      const storyPromises = topIds.map((id: number) =>
        axios.get(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, { timeout: 3000 }).catch(() => null)
      );
      const stories = await Promise.all(storyPromises);
      for (const s of stories) {
        if (s?.data?.title) signals.push(`[HackerNews] ${s.data.title}`);
      }
    } catch {}

    // 2. Google Trends RSS (Breakout Search Velocity)
    try {
      const gtRes = await axios.get('https://trends.google.com/trending/rss?geo=US', { timeout: 4000 });
      const trendMatches = [...gtRes.data.matchAll(/<item>[\s\S]*?<title>(.*?)<\/title>/g)].map(m => m[1]);
      for (const t of trendMatches.slice(0, 4)) {
        signals.push(`[GoogleTrends] ${t}`);
      }
    } catch {}

    // 3. Community Developer Discussions (Reddit / Dev.to discussions & workplace humor)
    try {
      const devRes = await axios.get('https://dev.to/api/articles?tag=ai&per_page=3&top=1', { timeout: 4000 });
      for (const a of devRes.data || []) {
        if (a?.title) signals.push(`[Community/Reddit] ${a.title}`);
      }
    } catch {}

    return signals;
  }

  public async discoverOpportunities(channel: ChannelType): Promise<ContentOpportunity[]> {
    console.log(`[Reelsmith Trend Scout] Scouting multi-platform viral opportunities (Google, Reddit, HN) for ${channel}...`);
    fs.mkdirSync(CONFIG.paths.dataDir, { recursive: true });

    if (!CONFIG.gemini.apiKey) {
      return [];
    }

    const externalSignals = channel === 'TECH_MEME_CHANNEL' ? await this.fetchExternalSignals() : [];
    const signalsText = externalSignals.length > 0
      ? `\nLive Multi-Platform Market Signals (Google Trends, Reddit Community, Hacker News):\n- ${externalSignals.join('\n- ')}`
      : '';

    const nicheDescription =
      channel === 'TECH_MEME_CHANNEL'
        ? `Tech breakthroughs, AI models, developer life, corporate commute humor, and productivity hacks for @officeseghartak97.${signalsText}`
        : `Indian children's storytelling, moral lessons, audiobooks, and folklore for @kahanikiduniya58.`;

    const prompt = `You are the Lead Viral Content Scout for Reelsmith.
Your mission: analyze these multi-platform signals (Google Trends search velocity, Reddit community discussions, Hacker News). 
PRIORITIZATION RULE: Heavily weight critical infrastructure security, zero-day vulnerabilities, and data breaches (e.g., Redis, database security) over generic "AI tool launch" news to address current developer "tech-fatigue". 
Identify 3 high-potential, investigative, and high-stakes content concepts for:
"${nicheDescription}".

For each concept, formulate 3 competing psychological hook variations:
- Hook A (Curiosity gap: withholding a piece of info)
- Hook B (Shock / Pattern interrupt: bold contrarian statement)
- Hook C (Direct practical value / Emotional pull)

Return strictly valid JSON:
{
  "opportunities": [
    {
      "topic": "Concise concept name",
      "targetChannel": "${channel}",
      "suggestedFormat": "REEL" or "IMAGE_MEME",
      "hookVariations": {
        "hookA_Curiosity": "...",
        "hookB_Shock": "...",
        "hookC_DirectValue": "..."
      },
      "whyItCouldGoViral": "1 sentence explanation of viral trigger",
      "estimatedViralityScore": 88
    }
  ]
}`;

    try {
      const res = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.gemini.model}:generateContent?key=${CONFIG.gemini.apiKey}`,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }
      );

      const parsed = JSON.parse(res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
      const opps: ContentOpportunity[] = Array.isArray(parsed.opportunities)
        ? parsed.opportunities.slice(0, 3)
        : [];

      // Save to trend database
      let db: TrendDatabase = { lastUpdated: new Date().toISOString(), opportunities: [] };
      if (fs.existsSync(CONFIG.paths.trendsFile)) {
        try {
          db = JSON.parse(fs.readFileSync(CONFIG.paths.trendsFile, 'utf-8'));
        } catch {}
      }
      db.lastUpdated = new Date().toISOString();
      db.opportunities = [...opps, ...db.opportunities.filter(o => o.targetChannel !== channel)].slice(0, 15);
      fs.writeFileSync(CONFIG.paths.trendsFile, JSON.stringify(db, null, 2));

      return opps;
    } catch (err: any) {
      console.warn(`[Reelsmith Trend Scout] Error scouting trends:`, err.message);
      return [];
    }
  }
}
