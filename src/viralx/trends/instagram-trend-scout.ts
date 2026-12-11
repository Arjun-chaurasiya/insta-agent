import axios from 'axios';
import { CONFIG } from '../config.js';
import { AUTOPILOT } from '../autopilot/config.js';
import { ChannelType } from '../types.js';
import { getState, query, setState } from './trend-database.js';
import type { DiscoveredItem, TrendSource } from './trend-discovery-engine.js';

const GRAPH = `https://graph.facebook.com/${CONFIG.meta.apiVersion}`;
const MEDIA_FIELDS = 'id,caption,media_type,permalink,timestamp,like_count,comments_count,media_url';
// Graph API allows ~200 calls/hour per account: 2-3 hashtag calls + this many refreshes per 10-min cycle stays well under
const REFRESH_PER_CYCLE = 15;

function account(channel: ChannelType) {
  return channel === 'TECH_MEME_CHANNEL' ? CONFIG.accounts.tech : CONFIG.accounts.story;
}

function hashtagsOf(caption: string | undefined): string[] {
  return [...(caption || '').matchAll(/#([\p{L}\p{N}_]+)/gu)].map(m => m[1].toLowerCase());
}

function num(v: unknown): number | null {
  return typeof v === 'number' ? v : null;
}

/**
 * Instagram discovery through the official Graph API only, using our own Business accounts:
 *  - Hashtag Search (ig_hashtag_search -> top_media): needs the "Instagram Public Content Access" feature;
 *    Meta caps it at 30 unique hashtags per account per 7 days and hides the creator of hashtag media.
 *  - Business Discovery: public media of the Business/Creator reference accounts in REFERENCE_ACCOUNTS_*.
 *  - Metric refresh: re-reads like/comment counts of reels found in the last 24h. top_media rarely contains
 *    reels and recent_media is mostly brand-new posts, so traction is measured by watching them grow.
 * Fields Meta does not return (views, audio, duration, creator for hashtag media) are stored as null, never guessed.
 */
export class InstagramTrendScout implements TrendSource {
  readonly name = 'instagram';
  readonly minIntervalMin = 10;

  supports(channel: ChannelType): boolean {
    const acc = account(channel);
    return Boolean(acc.igUserId && acc.accessToken);
  }

  async discover(channel: ChannelType, limit: number): Promise<DiscoveredItem[]> {
    const items: DiscoveredItem[] = [];
    const errors: string[] = [];

    // One hashtag per cycle, rotating, so every tag is revisited regularly without hammering the API
    const tags = AUTOPILOT.hashtags[channel];
    const cursor = await getState<number>(`ig_hashtag_cursor:${channel}`, 0);
    await setState(`ig_hashtag_cursor:${channel}`, cursor + 1);
    const tag = tags[cursor % tags.length];
    for (const edge of ['top_media', 'recent_media'] as const) {
      try {
        items.push(...(await this.hashtagMedia(channel, tag, edge)));
      } catch (err: any) {
        errors.push(`#${tag} ${edge}: ${err.response?.data?.error?.message || err.message}`);
      }
    }
    for (const username of AUTOPILOT.referenceAccounts[channel]) {
      try {
        items.push(...(await this.businessDiscovery(channel, username)));
      } catch (err: any) {
        errors.push(`@${username}: ${err.response?.data?.error?.message || err.message}`);
      }
    }

    await this.refreshTracked(channel).catch(err => errors.push(`refresh: ${err.response?.data?.error?.message || err.message}`));

    // Surface a hard failure (e.g. missing permission) instead of silently reporting zero trends
    if (items.length === 0 && errors.length) throw new Error(errors.join('; '));
    if (errors.length) console.warn(`[Instagram Scout] Partial errors for ${channel}: ${errors.join('; ')}`);
    return items.slice(0, limit);
  }

  private async hashtagId(channel: ChannelType, tag: string): Promise<string> {
    const cacheKey = `ig_hashtag_id:${account(channel).igUserId}:${tag}`;
    const cached = await getState<string | null>(cacheKey, null);
    if (cached) return cached;
    const acc = account(channel);
    const res = await axios.get(`${GRAPH}/ig_hashtag_search`, {
      params: { user_id: acc.igUserId, q: tag, access_token: acc.accessToken },
      timeout: 15000,
    });
    const id = res.data?.data?.[0]?.id;
    if (!id) throw new Error(`hashtag #${tag} not found`);
    await setState(cacheKey, id);
    return id;
  }

  private async hashtagMedia(channel: ChannelType, tag: string, edge: 'top_media' | 'recent_media'): Promise<DiscoveredItem[]> {
    const acc = account(channel);
    const id = await this.hashtagId(channel, tag);
    const res = await axios.get(`${GRAPH}/${id}/${edge}`, {
      params: { user_id: acc.igUserId, fields: MEDIA_FIELDS, limit: 25, access_token: acc.accessToken },
      timeout: 20000,
    });
    return (res.data?.data || [])
      .filter((m: any) => m.media_type === 'VIDEO' && m.permalink)
      .map((m: any) => this.toItem(channel, m, `instagram:hashtag:${tag}:${edge}`, null));
  }

  /** Appends a fresh like/comment snapshot to recently found reels, most promising first. */
  private async refreshTracked(channel: ChannelType): Promise<void> {
    const acc = account(channel);
    const rows = await query<{ id: string; external_id: string }>(
      `SELECT id, external_id FROM discovered_videos
       WHERE source = 'instagram' AND channel = $1 AND status = 'new' AND discovered_at >= now() - interval '24 hours'
         AND updated_at < now() - interval '9 minutes'
       ORDER BY like_count DESC NULLS LAST, updated_at LIMIT $2`,
      [channel, REFRESH_PER_CYCLE]
    );
    for (const r of rows) {
      // Stop at the first error (usually rate limiting) rather than burning the rest of the hourly quota
      const res = await axios.get(`${GRAPH}/${r.external_id}`, { params: { fields: 'like_count,comments_count', access_token: acc.accessToken }, timeout: 10000 });
      const point = [{ t: new Date().toISOString(), views: null, likes: num(res.data?.like_count), comments: num(res.data?.comments_count) }];
      await query(
        `UPDATE discovered_videos SET like_count = COALESCE($2, like_count), comment_count = COALESCE($3, comment_count),
           metrics_history = metrics_history || $4::jsonb, updated_at = now() WHERE id = $1`,
        [r.id, point[0].likes, point[0].comments, JSON.stringify(point)]
      );
    }
  }

  private async businessDiscovery(channel: ChannelType, username: string): Promise<DiscoveredItem[]> {
    const acc = account(channel);
    const res = await axios.get(`${GRAPH}/${acc.igUserId}`, {
      params: {
        fields: `business_discovery.username(${username}){username,media.limit(12){${MEDIA_FIELDS},media_product_type,thumbnail_url}}`,
        access_token: acc.accessToken,
      },
      timeout: 20000,
    });
    const bd = res.data?.business_discovery;
    return (bd?.media?.data || [])
      .filter((m: any) => m.media_product_type === 'REELS' || m.media_type === 'VIDEO')
      .map((m: any) => this.toItem(channel, m, `instagram:account:${username}`, bd.username));
  }

  private toItem(channel: ChannelType, m: any, category: string, username: string | null): DiscoveredItem {
    return {
      source: 'instagram',
      externalId: String(m.id),
      channel,
      category,
      mediaKind: 'video',
      url: m.permalink,
      creatorUsername: username,
      creatorProfileUrl: username ? `https://www.instagram.com/${username}/` : null,
      title: null,
      caption: m.caption || null,
      hashtags: hashtagsOf(m.caption),
      publishedAt: m.timestamp ? new Date(m.timestamp) : null,
      viewCount: null, // not exposed for third-party media
      likeCount: num(m.like_count),
      commentCount: num(m.comments_count),
      audioInfo: null,
      durationSec: null,
      thumbnailUrl: m.thumbnail_url || null,
      mediaUrl: m.media_url || null,
    };
  }
}
