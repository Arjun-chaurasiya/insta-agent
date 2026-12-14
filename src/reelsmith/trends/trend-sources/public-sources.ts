import axios from 'axios';
import { AUTOPILOT } from '../../autopilot/config.js';
import { ChannelType } from '../../types.js';
import { getState, setState } from '../trend-database.js';
import type { DiscoveredItem, TrendSource } from '../trend-discovery-engine.js';

const UA = 'Reelsmith-TrendScout/1.0 (+https://github.com/Arjun-chaurasiya/insta-agent)';

/** Search terms per channel, one rotated in per YouTube cycle (each search costs 100 of the 10k daily quota units). */
export const NICHE_QUERIES: Record<ChannelType, string[]> = {
  TECH_MEME_CHANNEL: ['new AI tools', 'AI news', 'programmer humor', 'software engineer life', 'corporate office comedy', 'tech explained', 'startup news'],
  STORY_CHANNEL: ['रामायण कहानी', 'hindi moral story animation', 'hindu mythology story', 'hindi kahani cartoon', 'inspirational hindi story', 'panchatantra story'],
  MYSTERY_CHANNEL: ['space mysteries unexplained', 'historical mysteries ancient civilizations', 'science discoveries secrets', 'ocean mysteries deep sea', 'unsolved mysteries true stories', 'psychology dark facts', 'universe black hole mystery'],
};

/** Cheap keyword pre-filter used before any paid analysis. */
export const NICHE_KEYWORDS: Record<ChannelType, RegExp> = {
  TECH_MEME_CHANNEL: /\b(ai|gpt|llms?|claude|gemini|openai|agents?|chips?|robots?|tech\w*|software|develop\w*|programm\w*|coders?|coding|code|engineer\w*|startups?|apps?|google|apple|microsoft|nvidia|meta|office|boss|corporate|jobs?|layoffs?|salary|cyber\w*|data|cloud|linux|python|javascript)\b/i,
  STORY_CHANNEL: /\b(ram|ramayan\w*|sita|hanuman|ravan\w*|lakshman|krishna|shiv\w*|ganesh\w*|mahabharat\w*|mytholog\w*|hindu\w*|moral|kahani|stor(?:y|ies)|panchatantra|akbar|birbal|devotion\w*|bhakti|temple|diwali|festival)\b|कहानी|राम|सीता|हनुमान|कृष्ण|शिव/i,
  MYSTERY_CHANNEL: /\b(space|universe|galaxy|black\s*hole|alien\s*signal|planet|cosmos|nasa|isro|mysteri\w*|unsolved|disappear\w*|ancient|civiliz\w*|archaeolog\w*|pyramid|lost\s*city|ocean|abyss|deep\s*sea|psycholog\w*|brain|mind|scientific|secret|discovery|shocking\s*facts?)\b|रहस्य|अंतरिक्ष|ब्रह्मांड|ब्लैक\s*होल|इतिहास|सभ्यता|समुद्र|खोज/i,
};

function isoDurationToSec(d: string | undefined): number | null {
  const m = d?.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  return m ? (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : null;
}

function blank(channel: ChannelType, source: string): Omit<DiscoveredItem, 'externalId' | 'url' | 'mediaKind' | 'category'> {
  return {
    source,
    channel,
    creatorUsername: null,
    creatorProfileUrl: null,
    title: null,
    caption: null,
    hashtags: [],
    publishedAt: null,
    viewCount: null,
    likeCount: null,
    commentCount: null,
    audioInfo: null,
    durationSec: null,
    thumbnailUrl: null,
    mediaUrl: null,
  };
}

/** YouTube Data API v3 (needs YOUTUBE_API_KEY): recent Shorts-length videos for a rotating niche query. */
export class YouTubeTrendSource implements TrendSource {
  readonly name = 'youtube';
  readonly minIntervalMin = 60;

  supports(): boolean {
    return Boolean(AUTOPILOT.youtubeApiKey);
  }

  async discover(channel: ChannelType, limit: number): Promise<DiscoveredItem[]> {
    const queries = NICHE_QUERIES[channel];
    const cursor = await getState<number>(`yt_query_cursor:${channel}`, 0);
    await setState(`yt_query_cursor:${channel}`, cursor + 1);
    const q = queries[cursor % queries.length];

    const search = await axios.get('https://www.googleapis.com/youtube/v3/search', {
      params: {
        key: AUTOPILOT.youtubeApiKey,
        part: 'id',
        q,
        type: 'video',
        videoDuration: 'short',
        order: 'viewCount',
        regionCode: 'IN',
        relevanceLanguage: channel === 'STORY_CHANNEL' ? 'hi' : 'en',
        publishedAfter: new Date(Date.now() - 72 * 3600_000).toISOString(),
        maxResults: Math.min(limit, 15),
      },
      timeout: 15000,
    });
    const ids = (search.data?.items || []).map((i: any) => i.id?.videoId).filter(Boolean);
    if (!ids.length) return [];

    const videos = await axios.get('https://www.googleapis.com/youtube/v3/videos', {
      params: { key: AUTOPILOT.youtubeApiKey, part: 'snippet,statistics,contentDetails', id: ids.join(',') },
      timeout: 15000,
    });
    return (videos.data?.items || []).map((v: any): DiscoveredItem => {
      const s = v.statistics || {};
      const n = (x: unknown) => (x === undefined ? null : Number(x));
      return {
        ...blank(channel, 'youtube'),
        externalId: v.id,
        category: `youtube:search:${q}`,
        mediaKind: 'video',
        url: `https://www.youtube.com/shorts/${v.id}`,
        creatorUsername: v.snippet?.channelTitle || null,
        creatorProfileUrl: v.snippet?.channelId ? `https://www.youtube.com/channel/${v.snippet.channelId}` : null,
        title: v.snippet?.title || null,
        caption: v.snippet?.description || null,
        hashtags: v.snippet?.tags?.slice(0, 15) || [],
        publishedAt: v.snippet?.publishedAt ? new Date(v.snippet.publishedAt) : null,
        viewCount: n(s.viewCount),
        likeCount: n(s.likeCount),
        commentCount: n(s.commentCount),
        durationSec: isoDurationToSec(v.contentDetails?.duration),
        thumbnailUrl: v.snippet?.thumbnails?.high?.url || null,
      };
    });
  }
}

/** Hacker News official API: top stories as tech trend signals (text, not video). */
export class HackerNewsSource implements TrendSource {
  readonly name = 'hackernews';
  readonly minIntervalMin = 30;

  supports(channel: ChannelType): boolean {
    return channel === 'TECH_MEME_CHANNEL';
  }

  async discover(channel: ChannelType, limit: number): Promise<DiscoveredItem[]> {
    const top = await axios.get('https://hacker-news.firebaseio.com/v0/topstories.json', { timeout: 10000 });
    const ids: number[] = (top.data || []).slice(0, Math.min(limit, 15));
    const stories = await Promise.all(
      ids.map(id => axios.get(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, { timeout: 8000 }).then(r => r.data).catch(() => null))
    );
    return stories
      .filter(s => s?.title)
      .map((s): DiscoveredItem => ({
        ...blank(channel, 'hackernews'),
        externalId: String(s.id),
        category: 'hackernews:top',
        mediaKind: 'signal',
        url: `https://news.ycombinator.com/item?id=${s.id}`,
        creatorUsername: s.by || null,
        title: s.title,
        caption: s.url || null,
        publishedAt: s.time ? new Date(s.time * 1000) : null,
        likeCount: typeof s.score === 'number' ? s.score : null, // HN points
        commentCount: typeof s.descendants === 'number' ? s.descendants : null,
      }));
  }
}

/** Google Trends daily-search RSS for India: search-interest signals, kept only if they match the channel niche. */
export class GoogleTrendsSource implements TrendSource {
  readonly name = 'google_trends';
  readonly minIntervalMin = 60;

  supports(): boolean {
    return true;
  }

  async discover(channel: ChannelType, limit: number): Promise<DiscoveredItem[]> {
    const res = await axios.get('https://trends.google.com/trending/rss?geo=IN', { timeout: 25000, responseType: 'text' });
    const items = [...String(res.data).matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => m[1]);
    const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim();
    return items
      .map(xml => ({ title: tag(xml, 'title') || '', news: tag(xml, 'ht:news_item_title') || '', traffic: tag(xml, 'ht:approx_traffic'), date: tag(xml, 'pubDate') }))
      .filter(t => t.title && NICHE_KEYWORDS[channel].test(`${t.title} ${t.news}`))
      .slice(0, limit)
      .map((t): DiscoveredItem => ({
        ...blank(channel, 'google_trends'),
        externalId: `${t.title.toLowerCase()}:${t.date ? new Date(t.date).toISOString().slice(0, 10) : ''}`,
        category: `google_trends:IN:${t.traffic || 'traffic unavailable'}`,
        mediaKind: 'signal',
        url: `https://trends.google.com/trends/explore?geo=IN&q=${encodeURIComponent(t.title)}`,
        title: t.title,
        caption: t.news || null,
        publishedAt: t.date ? new Date(t.date) : null,
      }));
  }
}

const SUBREDDITS: Record<ChannelType, string[]> = {
  TECH_MEME_CHANNEL: ['ProgrammerHumor', 'artificial', 'technology'],
  STORY_CHANNEL: ['hinduism', 'IndianMythology'],
  MYSTERY_CHANNEL: ['UnsolvedMysteries', 'space', 'history', 'Damnthatsinteresting', 'science'],
};

/**
 * Reddit Data API with app-only OAuth (REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET from a "script" app);
 * Reddit answers 403 to unauthenticated listing requests from servers.
 */
export class RedditSource implements TrendSource {
  readonly name = 'reddit';
  readonly minIntervalMin = 60;
  private token: { value: string; expiresAt: number } | null = null;

  supports(): boolean {
    return Boolean(process.env.REDDIT_CLIENT_ID && process.env.REDDIT_CLIENT_SECRET);
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const res = await axios.post('https://www.reddit.com/api/v1/access_token', 'grant_type=client_credentials', {
      auth: { username: process.env.REDDIT_CLIENT_ID!, password: process.env.REDDIT_CLIENT_SECRET! },
      headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 10000,
    });
    this.token = { value: res.data.access_token, expiresAt: Date.now() + (res.data.expires_in || 3600) * 1000 };
    return this.token.value;
  }

  async discover(channel: ChannelType, limit: number): Promise<DiscoveredItem[]> {
    const out: DiscoveredItem[] = [];
    for (const sub of SUBREDDITS[channel]) {
      const res = await axios.get(`https://oauth.reddit.com/r/${sub}/top`, {
        params: { t: 'day', limit: 10 },
        headers: { 'User-Agent': UA, Authorization: `Bearer ${await this.accessToken()}` },
        timeout: 10000,
      });
      for (const { data: p } of res.data?.data?.children || []) {
        if (p.over_18) continue;
        out.push({
          ...blank(channel, 'reddit'),
          externalId: p.id,
          category: `reddit:r/${sub}`,
          mediaKind: p.is_video ? 'video' : 'signal',
          url: `https://www.reddit.com${p.permalink}`,
          creatorUsername: p.author || null,
          creatorProfileUrl: p.author ? `https://www.reddit.com/user/${p.author}` : null,
          title: p.title,
          caption: p.selftext?.slice(0, 1000) || null,
          publishedAt: p.created_utc ? new Date(p.created_utc * 1000) : null,
          likeCount: typeof p.score === 'number' ? p.score : null, // upvotes
          commentCount: typeof p.num_comments === 'number' ? p.num_comments : null,
          durationSec: p.media?.reddit_video?.duration ?? null,
          thumbnailUrl: /^https?:/.test(p.thumbnail || '') ? p.thumbnail : null,
        });
      }
    }
    return out.slice(0, limit);
  }
}
