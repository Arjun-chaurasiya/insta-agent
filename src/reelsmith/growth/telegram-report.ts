import axios from 'axios';
import { CONFIG } from '../config.js';
import { fetchAccountOverview } from '../analyzer/performance.js';
import { FacebookPagePublisher } from '../syndication/facebook-publisher.js';
import { TelegramViralBot, escapeHtml } from '../bot/telegram-bot.js';

export interface PlatformStats {
  followers: number;
  videosThisWeek: number;
  likes: number;
  comments: number;
  sampled: number; // how many recent posts the like/comment totals cover
}

export interface ChannelStats {
  name: string;
  handle: string;
  instagram: PlatformStats | null;
  facebook: PlatformStats | null;
}

const WEEK_MS = 7 * 24 * 3600 * 1000;
const isThisWeek = (iso: string) => Date.now() - new Date(iso).getTime() < WEEK_MS;

async function instagramStats(key: 'tech' | 'story'): Promise<PlatformStats | null> {
  if (!CONFIG.accounts[key].accessToken) return null;
  const o = await fetchAccountOverview(key);
  if (!o.followersCount && o.recentPosts.length === 0) return null; // fetch failed
  return {
    followers: o.followersCount,
    videosThisWeek: o.recentPosts.filter(p => /REELS|VIDEO/i.test(p.mediaType) && isThisWeek(p.timestamp)).length,
    likes: o.recentPosts.reduce((s, p) => s + p.likeCount, 0),
    comments: o.recentPosts.reduce((s, p) => s + p.commentsCount, 0),
    sampled: o.recentPosts.length,
  };
}

async function facebookStats(key: 'tech' | 'story'): Promise<PlatformStats | null> {
  const acc = CONFIG.accounts[key];
  if (!acc.fbPageId || !acc.accessToken) return null;
  try {
    const token = await FacebookPagePublisher.getPageAccessToken(acc.fbPageId, acc.accessToken);
    const base = `https://graph.facebook.com/${CONFIG.meta.apiVersion}/${acc.fbPageId}`;
    const page = await axios.get(base, { params: { fields: 'followers_count,fan_count', access_token: token }, timeout: 20000 });
    const vids = await axios.get(`${base}/videos`, {
      params: { fields: 'created_time,likes.summary(true).limit(0),comments.summary(true).limit(0)', limit: 25, access_token: token },
      timeout: 20000,
    });
    const items: any[] = vids.data?.data || [];
    return {
      followers: page.data?.followers_count ?? page.data?.fan_count ?? 0,
      videosThisWeek: items.filter(v => isThisWeek(v.created_time)).length,
      likes: items.reduce((s, v) => s + (v.likes?.summary?.total_count || 0), 0),
      comments: items.reduce((s, v) => s + (v.comments?.summary?.total_count || 0), 0),
      sampled: items.length,
    };
  } catch (err: any) {
    console.warn(`[Telegram Report] Facebook stats note for ${acc.handle}:`, err.response?.data?.error?.message || err.message);
    return null;
  }
}

export async function collectChannelStats(): Promise<ChannelStats[]> {
  return Promise.all((['tech', 'story'] as const).map(async key => ({
    name: CONFIG.accounts[key].name,
    handle: CONFIG.accounts[key].handle,
    instagram: await instagramStats(key),
    facebook: await facebookStats(key),
  })));
}

function platformLine(label: string, s: PlatformStats | null): string {
  if (!s) return `  ${label}: <i>unavailable (token or permission missing)</i>`;
  return `  ${label}: 👥 ${s.followers.toLocaleString('en-IN')} · 🎬 ${s.videosThisWeek} videos this week · ❤️ ${s.likes.toLocaleString('en-IN')} · 💬 ${s.comments.toLocaleString('en-IN')} <i>(last ${s.sampled} posts)</i>`;
}

/** Pure formatter so the message layout is testable without network. */
export function formatImproverReport(outcome: string, channels: ChannelStats[], now = new Date()): string {
  const lines = [
    `🛠️ <b>Reelsmith Improver Report</b> — ${escapeHtml(now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST`,
    '',
    `<b>This run:</b> ${escapeHtml(outcome)}`,
    '',
    '📊 <b>Channels</b>',
  ];
  for (const c of channels) {
    lines.push(`<b>${escapeHtml(c.name)}</b> (${escapeHtml(c.handle)})`, platformLine('Instagram', c.instagram), platformLine('Facebook', c.facebook), '');
  }
  return lines.join('\n').trim();
}

/** Sends the report to the owner chat. Never throws: a reporting failure must not fail the improver run. */
export async function sendImproverReport(outcome: string): Promise<void> {
  try {
    const chatId = process.env.TELEGRAM_CHAT_ID || '813927849'; // owner chat, same default as CodeEngineer
    const bot = new TelegramViralBot();
    if (!bot.isConfigured()) {
      console.log('[Telegram Report] TELEGRAM_BOT_TOKEN not set; skipping report.');
      return;
    }
    await bot.sendMessage(chatId, formatImproverReport(outcome, await collectChannelStats()));
    console.log('[Telegram Report] ✓ Improver report sent to Telegram.');
  } catch (err: any) {
    console.warn('[Telegram Report] Could not send report:', err.message);
  }
}
