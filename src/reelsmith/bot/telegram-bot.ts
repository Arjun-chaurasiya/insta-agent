import axios from 'axios';
import express from 'express';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { execSync } from 'child_process';
import dotenv from 'dotenv';
import { ReelDeconstructor, ReelDeconstruction } from '../research/reel-deconstructor.js';
import { TrendSynthesizer } from '../engine/trend-synthesizer.js';
import { ChannelType } from '../types.js';
import { CONFIG } from '../config.js';
import { CodeEngineer } from './code-engineer.js';
import { AIVideoProviderRegistry } from '../../story/ai-video-provider.js';
import { handleAutopilotCommand } from '../autopilot/telegram-commands.js';
import { hasCommandCenterBuild, mountCommandCenter } from '../dashboard/server.js';
import { scheduler } from '../autopilot/autopilot-scheduler.js';
import { MysteryDatabase } from '../mystery/mystery-database.js';
import { MysteryCalendar } from '../mystery/mystery-calendar.js';
import { MysteryResearcher } from '../mystery/mystery-researcher.js';
import { MysteryProducer } from '../mystery/mystery-producer.js';

const TELEGRAM_MAX_MESSAGE = 4000; // API hard limit is 4096
const PUBLIC_MEDIA_EXT = /\.(mp4|mov|jpe?g|png|webp)$/i;

export function escapeHtml(text: unknown): string {
  return String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Automatically detects the most fitting channel for a viral video.
 */
export function autoDetectChannel(deconstruction: ReelDeconstruction, userText = ''): ChannelType {
  // URLs are stripped first: "instagram.com" would otherwise match "ram"
  const text = `${userText} ${deconstruction.originalTitle || ''} ${deconstruction.originalAuthor || ''} ${deconstruction.hook?.firstSentenceSpoken || ''} ${deconstruction.viralPsychologyTrigger || ''}`
    .replace(/https?:\/\/\S+/gi, ' ')
    .toLowerCase();

  const techSignals = /\b(tech|code|coding|software|developer|programming|gadget|iphone|android|computer|gpu|cpu|chip|robot|robotics|ai|model|server|cloud|github|python|javascript|engineer|engineering|bridge|construction|megastructure|tunnel|infrastructure|dam|skyscraper|machine|bug|deploy|linux|docker)\b|तकनीक|सॉफ्टवेयर|इंजीनियर|कंप्यूटर|रोबोट|कोडिंग|मशीन/;

  const storySignals = /\b(cartoon|animation|animated|anime|pixar|disney|animal|animals|monkey|gadha|donkey|horse|tiger|lion|cat|dog|bird|kid|kids|child|children|funny|comedy|joke|chutkule|kahani|story|katha|moral|fable|tale|panchatantra|mythology|ram|ramayan|krishna|hanuman|shiva|mahadev|mandir|temple|dharma|bhagwan|sanatan|god|spiritual|maa|mother|father|parents|family|emotional|pyaar|seekh|sanskar|gyan|wisdom)\b|कहानी|कथा|किस्सा|कार्टून|एनिमेशन|जानवर|बंदर|गधा|घोड़ा|शेर|बच्चे|सीख|ज्ञान|मजाकिया|हंसी|भगवान|राम|कृष्ण|हनुमान|माँ|माता|पिता|संस्कार|प्यार/;

  const mysterySignals = /\b(space|universe|galaxy|black\s*hole|alien|planet|cosmos|nasa|isro|mysteri\w*|unsolved|disappear\w*|ancient|civiliz\w*|archaeolog\w*|pyramid|atlantis|ocean|abyss|deep\s*sea|psycholog\w*|brain|quantum|dark\s*matter|bermuda|voynich)\b|अंतरिक्ष|ब्रह्मांड|ब्लैक\s*होल|ग्रह|रहस्य|गायब|सभ्यता|पिरामिड|समुद्र|गहराई|मनोविज्ञान|वैज्ञानिक/;

  const hasTech = techSignals.test(text);
  const hasStory = storySignals.test(text);
  const hasMystery = mysterySignals.test(text);

  if (hasMystery && !hasTech && !hasStory) return 'MYSTERY_CHANNEL';
  if (hasStory && !hasTech && !hasMystery) return 'STORY_CHANNEL';
  if (hasTech && !hasStory && !hasMystery) return 'TECH_MEME_CHANNEL';

  // If multiple match, check match counts
  const techMatches = (text.match(new RegExp(techSignals, 'g')) || []).length;
  const storyMatches = (text.match(new RegExp(storySignals, 'g')) || []).length;
  const mysteryMatches = (text.match(new RegExp(mysterySignals, 'g')) || []).length;

  if (mysteryMatches > techMatches && mysteryMatches > storyMatches) return 'MYSTERY_CHANNEL';
  if (storyMatches > techMatches && storyMatches > mysteryMatches) return 'STORY_CHANNEL';
  if (techMatches > storyMatches && techMatches > mysteryMatches) return 'TECH_MEME_CHANNEL';

  // Default to story channel for animated content, tech for others
  return deconstruction.visualStyle?.artStyle === '3D_ANIMATION' ? 'STORY_CHANNEL' : 'TECH_MEME_CHANNEL';
}

dotenv.config();

export interface QueuedReelTask {
  id: string;
  chatId: number | string;
  reelUrl: string;
  userText: string;
  timestamp: number;
  /** Set for channel-switch re-runs: skip deconstruction and produce for this channel. */
  channel?: ChannelType;
  deconstruction?: ReelDeconstruction;
}

export class TelegramViralBot {
  private botToken: string;
  private allowedChatId: string;
  private deconstructor: ReelDeconstructor;
  private synthesizer: TrendSynthesizer;
  private codeEngineer: CodeEngineer;
  private isRunning = false;
  private lastUpdateId = 0;
  private deconstructions = new Map<string, { task: QueuedReelTask; deconstruction: ReelDeconstruction }>();
  private lastTaskByChat = new Map<string, string>();
  private reelQueue: QueuedReelTask[] = [];
  private isProcessingQueue = false;

  constructor() {
    this.botToken = process.env.TELEGRAM_BOT_TOKEN || '';
    this.allowedChatId = process.env.TELEGRAM_CHAT_ID || '';
    this.deconstructor = new ReelDeconstructor();
    this.synthesizer = new TrendSynthesizer();
    this.codeEngineer = new CodeEngineer();
  }

  private get apiUrl(): string {
    return `https://api.telegram.org/bot${this.botToken}`;
  }

  public isConfigured(): boolean {
    return Boolean(this.botToken);
  }

  /** Same allowlist as the /code engineer: only the owner's chats may trigger publishing. */
  public isAuthorizedChat(chatId: number | string | undefined): boolean {
    return chatId !== undefined && this.codeEngineer.isAuthorized(chatId);
  }

  /** Derived from the bot token so Cloud Run needs no extra secret; Telegram echoes it in a header. */
  private get webhookSecret(): string {
    return crypto.createHash('sha256').update(`viralx-webhook:${this.botToken}`).digest('hex');
  }

  /**
   * Sends a formatted markdown/HTML message to a Telegram chat.
   */
  public async sendMessage(chatId: number | string, text: string, replyMarkup?: any): Promise<void> {
    if (!this.botToken) {
      console.warn(`[Telegram Bot] Message not sent: TELEGRAM_BOT_TOKEN not configured.`);
      return;
    }

    if (text.length > TELEGRAM_MAX_MESSAGE) text = `${text.slice(0, TELEGRAM_MAX_MESSAGE)}…`;

    try {
      await axios.post(`${this.apiUrl}/sendMessage`, {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
    } catch (err: any) {
      try {
        await axios.post(`${this.apiUrl}/sendMessage`, {
          chat_id: chatId,
          text,
          reply_markup: replyMarkup,
        });
      } catch (e: any) {
        console.error(`[Telegram Bot] Failed to send message:`, e.message);
      }
    }
  }

  /**
   * Responds to an inline keyboard callback query.
   */
  public async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    if (!this.botToken) return;
    try {
      await axios.post(`${this.apiUrl}/answerCallbackQuery`, {
        callback_query_id: callbackQueryId,
        text,
      });
    } catch (_) {}
  }

  /**
   * Automatically detects the most fitting channel for a viral video.
   */
  public autoDetectChannel(deconstruction: ReelDeconstruction, userText = ''): ChannelType {
    return autoDetectChannel(deconstruction, userText);
  }

  /**
   * Retrieves the GitHub Personal Access Token or workflow token from the environment.
   */
  private githubToken(): string {
    if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
    if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
    try {
      return execSync('gh auth token 2>/dev/null', { encoding: 'utf-8' }).trim();
    } catch {
      return '';
    }
  }

  /**
   * Dispatches the viral-cloner workflow on GitHub Actions.
   * This offloads heavy yt-dlp, FFmpeg, and Remotion rendering to GitHub Actions' 16GB runner,
   * keeping the Cloud Run server lightweight and preventing OOM crashes.
   */
  public async dispatchToGitHubActions(
    chatId: number | string,
    reelUrl: string,
    channel: string = 'auto',
    notes: string = ''
  ): Promise<{ success: boolean; error?: string }> {
    const token = this.githubToken();
    const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';

    if (!token) {
      console.warn('[Telegram Bot] GH_TOKEN not configured for GitHub Actions offload.');
      return { success: false, error: 'GH_TOKEN not configured.' };
    }

    try {
      console.log(`[Telegram Bot] Offloading Reel to GitHub Actions (${repo}): ${reelUrl} (channel: ${channel})`);
      const res = await axios.post(
        `https://api.github.com/repos/${repo}/actions/workflows/viral-cloner.yml/dispatches`,
        {
          ref: 'master',
          inputs: {
            reel_url: reelUrl,
            channel,
            notes,
            chat_id: String(chatId),
          },
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github.v3+json',
          },
          timeout: 15000,
        }
      );

      if (res.status === 204 || res.status === 200 || res.status === 201) {
        return { success: true };
      }
      return { success: false, error: `GitHub API returned status ${res.status}` };
    } catch (err: any) {
      const errMsg = err.response?.data?.message || err.message;
      console.error('[Telegram Bot] Failed to dispatch workflow:', errMsg);
      return { success: false, error: errMsg };
    }
  }

  /**
   * Starts long-polling for updates from Telegram.
   */
  public async startPolling(): Promise<void> {
    if (!this.botToken) {
      console.log(`[Telegram Bot] Notice: TELEGRAM_BOT_TOKEN is not set.`);
      console.log(`[Telegram Bot] Create a bot via @BotFather and add TELEGRAM_BOT_TOKEN to .env or GitHub Secrets.`);
      return;
    }

    console.log(`[Telegram Bot] 🚀 Reelsmith Telegram Brain Bot started in autonomous long-polling mode...`);
    this.isRunning = true;

    // Clear any previous webhook to ensure polling never receives 409 Conflict
    try {
      await axios.post(`${this.apiUrl}/deleteWebhook`, { drop_pending_updates: false });
      console.log(`[Telegram Bot] ✓ Active webhook cleared for clean long-polling.`);
    } catch (delErr: any) {
      console.warn(`[Telegram Bot] deleteWebhook note:`, delErr.message);
    }

    // Send boot-up ping if TELEGRAM_CHAT_ID is present
    if (this.allowedChatId) {
      await this.sendMessage(
        this.allowedChatId,
        `🤖 <b>Reelsmith Studio Bot Online!</b>\nShare any viral Instagram Reel here from your phone. The bot will automatically deconstruct, generate, and publish the video with zero typing required.`
      );
    }

    while (this.isRunning) {
      try {
        const res = await axios.get(`${this.apiUrl}/getUpdates`, {
          params: {
            offset: this.lastUpdateId + 1,
            timeout: 25,
          },
          timeout: 30000,
        });

        const updates = res.data?.result || [];
        for (const update of updates) {
          this.lastUpdateId = update.update_id;
          await this.handleUpdate(update);
        }
      } catch (err: any) {
        if (err.code !== 'ECONNABORTED' && !err.message?.includes('timeout')) {
          console.warn(`[Telegram Bot] Polling warning:`, err.message);
        }
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  }

  public stop(): void {
    this.isRunning = false;
  }

  private async handleUpdate(update: any): Promise<void> {
    // 1. Handle Inline Button Clicks (Callback Queries)
    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = cb.message?.chat?.id;
      if (!this.isAuthorizedChat(chatId)) {
        await this.answerCallbackQuery(cb.id, 'Not authorized.');
        return;
      }

      await this.answerCallbackQuery(cb.id, 'Processing choice...');
      const [action, taskId] = String(cb.data || '').split(':');
      const offloadEnabled = process.env.OFFLOAD_TO_GITHUB !== 'false' && Boolean(this.githubToken());
      const entry = this.deconstructions.get(taskId || '');

      if (action === 'clone_tech') {
        if (offloadEnabled && entry) {
          const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';
          await this.sendMessage(
            chatId,
            `🚀 <b>Queued Tech version on GitHub Actions Cloud Runner (16 GB RAM)!</b>\n\n` +
            `📊 <a href="https://github.com/${repo}/actions/workflows/viral-cloner.yml">Track Live Runner</a>`
          );
          await this.dispatchToGitHubActions(chatId, entry.task.reelUrl, 'tech', entry.task.userText);
          return;
        }
        await this.requestChannelRun(chatId, 'TECH_MEME_CHANNEL', taskId);
      } else if (action === 'clone_story') {
        if (offloadEnabled && entry) {
          const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';
          await this.sendMessage(
            chatId,
            `🚀 <b>Queued Story version on GitHub Actions Cloud Runner (16 GB RAM)!</b>\n\n` +
            `📊 <a href="https://github.com/${repo}/actions/workflows/viral-cloner.yml">Track Live Runner</a>`
          );
          await this.dispatchToGitHubActions(chatId, entry.task.reelUrl, 'story', entry.task.userText);
          return;
        }
        await this.requestChannelRun(chatId, 'STORY_CHANNEL', taskId);
      }
      return;
    }

    const msg = update.message || update.channel_post;
    if (!msg) return;

    const chatId = msg.chat?.id;
    if (!this.isAuthorizedChat(chatId)) {
      console.warn(`[Telegram Bot] Ignoring update from unauthorized chat ${chatId}.`);
      return;
    }
    const text: string = (msg.text || msg.caption || '').trim();

    if (!text && !msg.video) return;

    console.log(`[Telegram Bot] Received from chat ${chatId}: "${text.slice(0, 50)}..."`);

    // Check commands
    if (text.startsWith('/')) {
      try {
        const reply = await handleAutopilotCommand(text);
        if (reply !== null) {
          await this.sendMessage(chatId, reply);
          return;
        }
      } catch (err: any) {
        await this.sendMessage(chatId, `❌ <b>Autopilot error:</b> ${escapeHtml(err.message)}`);
        return;
      }
    }

    if (text === '/start' || text === '/help') {
      await this.sendWelcomeMessage(chatId);
      return;
    }

    if (text === '/status') {
      await this.sendStatusMessage(chatId);
      return;
    }

    if (text === '/report') {
      const stats = await import('../growth/telegram-report.js');
      const outcome = 'Daily production summary requested';
      await this.sendMessage(chatId, stats.formatImproverReport(outcome, await stats.collectChannelStats()));
      return;
    }

    // Check AI Coding Engineer command (/code, /dev, /edit)
    if (text.startsWith('/code') || text.startsWith('/dev') || text.startsWith('/edit')) {
      // Optional target repo: "/code @my-repo <instruction>"; defaults to this bot's own repo
      const rest = text.replace(/^\/(code|dev|edit)(@\w+)?\s*/i, '').trim();
      const repoArg = rest.match(/^@([\w.\/-]+)\s+/)?.[1];
      let taskText = repoArg ? rest.slice(repoArg.length + 1).trim() : rest;

      // Optional target branch: "#branch-name" or "branch:branch-name"
      const branchMatch = taskText.match(/^(?:#|branch:)([\w.\/-]+)\s+/i);
      const branchArg = branchMatch ? branchMatch[1] : undefined;
      const instruction = branchMatch ? taskText.slice(branchMatch[0].length).trim() : taskText;

      if (!instruction) {
        await this.sendMessage(
          chatId,
          `💡 <b>Usage:</b> <code>/code [@repo] [#branch] &lt;your instruction&gt;</code>\n\nExamples:\n• <code>/code change subtitle accent color to cyan in remotion</code> (pushes to master)\n• <code>/code #feat/my-branch add test assertion for audio</code> (pushes to that branch)\n• <code>/code @my-portfolio fix the broken contact link</code>`
        );
        return;
      }
      const repo = this.codeEngineer.resolveRepo(repoArg);
      if (!repo) {
        await this.sendMessage(chatId, `⛔ <b>Repo not allowed:</b> <code>${escapeHtml(repoArg)}</code>\nOnly your own repos (${escapeHtml(this.codeEngineer.homeRepo.split('/')[0])}/…) can be changed.`);
        return;
      }
      // Runs in the background (clone + install + tests take minutes) so the bot keeps answering
      this.handleCodeDirective(chatId, instruction, repo, branchArg).catch(err => console.error('[Telegram Bot] Code directive error:', err.message));
      return;
    }

    // Check manual override commands
    const lower = text.toLowerCase();
    if (lower === 'tech' || lower === '1' || lower === '/clone_tech') {
      await this.requestChannelRun(chatId, 'TECH_MEME_CHANNEL');
      return;
    }

    if (lower === 'story' || lower === '2' || lower === '/clone_story') {
      await this.requestChannelRun(chatId, 'STORY_CHANNEL');
      return;
    }

    if (lower === 'mystery' || lower === '3' || lower === '/clone_mystery') {
      await this.requestChannelRun(chatId, 'MYSTERY_CHANNEL');
      return;
    }

    // MysteryVerse Hindi Commands
    if (text === '/mystery_status' || text === '/mystery') {
      await this.sendMysteryStatus(chatId);
      return;
    }

    if (text === '/mystery_next') {
      await this.sendMysteryNextTopic(chatId);
      return;
    }

    if (text === '/mystery_calendar') {
      await this.sendMysteryCalendar(chatId);
      return;
    }

    if (text.startsWith('/mystery_generate')) {
      const customTopic = text.replace(/^\/mystery_generate\s*/i, '').trim() || undefined;
      await this.triggerMysteryGeneration(chatId, customTopic);
      return;
    }

    if (text === '/mystery_mode') {
      await this.toggleMysteryMode(chatId);
      return;
    }

    // Check for Instagram / Video URL
    const urlMatch = text.match(/https?:\/\/(www\.)?(instagram\.com|youtube\.com|tiktok\.com)\S+/i);
    if (urlMatch) {
      const reelUrl = urlMatch[0];
      const lower = text.toLowerCase();
      let targetChannel = 'auto';
      if (lower.includes('tech') || lower.includes('meme')) {
        targetChannel = 'tech';
      } else if (lower.includes('story') || lower.includes('kahani') || lower.includes('ramayan')) {
        targetChannel = 'story';
      } else if (lower.includes('mystery') || lower.includes('space') || lower.includes('universe') || lower.includes('history')) {
        targetChannel = 'mystery';
      }

      // Offload to GitHub Actions (16 GB RAM runner) to keep Cloud Run light and prevent OOM
      const offloadEnabled = process.env.OFFLOAD_TO_GITHUB !== 'false' && Boolean(this.githubToken());
      if (offloadEnabled) {
        const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';
        await this.sendMessage(
          chatId,
          `🚀 <b>Reel Received! Offloaded to GitHub Actions Cloud Runner</b>\n\n` +
          `🔗 <b>Source:</b> <code>${escapeHtml(reelUrl)}</code>\n` +
          `💻 <b>Environment:</b> 16 GB RAM Dedicated Runner (Zero Cloud Run load)\n` +
          `⚡ <b>Channel:</b> <code>${targetChannel === 'auto' ? 'Auto-Detect' : targetChannel}</code>\n\n` +
          `⏳ <i>Booting runner, downloading video, extracting viral hook DNA, generating 3D AI video scenes, and syndicating to Instagram & Facebook. Live updates will follow here!</i>\n\n` +
          `📊 <a href="https://github.com/${repo}/actions/workflows/viral-cloner.yml">View Runner Progress on GitHub</a>`
        );

        const dispatchRes = await this.dispatchToGitHubActions(chatId, reelUrl, targetChannel, text);
        if (!dispatchRes.success) {
          console.warn('[Telegram Bot] GitHub dispatch failed, falling back to local queue:', dispatchRes.error);
          await this.sendMessage(
            chatId,
            `⚠️ <i>GitHub Actions dispatch note: ${escapeHtml(dispatchRes.error)}. Falling back to local queue...</i>`
          );
          await this.queueIncomingReel(chatId, reelUrl, text);
        }
        return;
      }

      // Fallback: local in-process queue
      await this.queueIncomingReel(chatId, reelUrl, text);
      return;
    }

    // Default guidance
    await this.sendMessage(
      chatId,
      `💡 <b>How to clone:</b> Send or share an Instagram Reel link directly into this chat.\n\nExample:\n<code>https://www.instagram.com/reel/...</code>`
    );
  }

  private async sendWelcomeMessage(chatId: number | string): Promise<void> {
    const msg = `👋 <b>Welcome to Reelsmith Autonomous Brain!</b>

📱 <b>100% Autonomous Mode Active:</b>
1. Scroll Instagram on your Android phone.
2. Tap <b>Share ➔ Telegram ➔ Reelsmith Studio Bot</b>.
3. <b>Multi-Reel Queue Active:</b> Share as many Reels as you like back-to-back! The AI queues them and automatically produces and publishes them one by one.
4. <b>Zero Typing Required:</b> The bot automatically analyzes each video, selects the best channel (@officeseghartak97 or @kahanikiduniya58), generates the 3D video, and publishes it live to Instagram & Facebook!

<b>Commands:</b>
• Send any Reel link directly to queue for auto-production
• <code>/code [@repo] &lt;instruction&gt;</code> - Mobile AI Engineer: edits any of your repos, runs its build &amp; tests; insta-agent pushes to master (auto-deploys), other repos get a pull request
• <code>/status</code> - Studio health & queue status
• <code>/help</code> - Display instructions

<b>🌌 MysteryVerse Hindi:</b>
• <code>/mystery_status</code> - Channel status, published count & cost ROI
• <code>/mystery_next</code> - Preview next researched topic & fact check
• <code>/mystery_calendar</code> - View 7-day category rotation schedule
• <code>/mystery_generate [topic]</code> - Trigger autonomous documentary creation
• <code>/mystery_mode</code> - Toggle between APPROVAL & AUTOPILOT

<b>Autopilot:</b>
• <code>/autopilot_status</code> · <code>/autopilot_report</code> · <code>/trends</code> · <code>/top_trends</code>
• <code>/production_queue</code> · <code>/published_today</code>
• <code>/autopilot_pause</code> · <code>/autopilot_resume</code> · <code>/autopilot_dry_run</code> · <code>/autopilot_live</code>
• <code>/approve &lt;id&gt;</code> · <code>/reject &lt;id&gt;</code>`;

    await this.sendMessage(chatId, msg);
  }

  private async sendStatusMessage(chatId: number | string): Promise<void> {
    const queueStatus = this.reelQueue.length > 0
      ? `${this.reelQueue.length} Reel(s) queued (Currently Processing: ${this.isProcessingQueue ? 'Yes' : 'No'})`
      : 'Idle (0 queued)';

    const db = new MysteryDatabase();
    const mysteryStats = db.getDatabase();

    const status = `📊 <b>Reelsmith Studio Status</b>
• <b>Production Queue:</b> ${queueStatus}
• <b>Tech Channel:</b> @officeseghartak97 (Active)
• <b>Story Channel:</b> @kahanikiduniya58 (Active)
• <b>Mystery Channel:</b> @mysteryversehindi (${mysteryStats.channelMode} mode, ${mysteryStats.totalVideosPublished} reels)
• <b>Facebook Pages:</b> Connected (Permanent Access Token)
• <b>Autonomous Mode:</b> Enabled (Zero typing needed)
• <b>AI Video Provider:</b> ${escapeHtml(new AIVideoProviderRegistry().getPrimaryProvider()?.name || 'None configured')}
• <b>AI Engines:</b> Gemini / Whisper / Remotion
• <b>Cloud Host:</b> Google Cloud Run 24/7 (us-central1)`;

    await this.sendMessage(chatId, status);
  }

  private async sendMysteryStatus(chatId: number | string): Promise<void> {
    const db = new MysteryDatabase();
    const data = db.getDatabase();
    const calendar = new MysteryCalendar();
    const todayCategory = calendar.getCategoryForDate(new Date());

    const msg = `🌌 <b>MysteryVerse Hindi: Channel Status</b>

📍 <b>Channel:</b> <code>${escapeHtml(CONFIG.accounts.mystery.handle)}</code>
⚙️ <b>Operating Mode:</b> <code>${data.channelMode}</code>
🎯 <b>Today's Category:</b> ${calendar.getCategoryLabel(todayCategory)}
🎬 <b>Total Published:</b> <b>${data.totalVideosPublished}</b>
💰 <b>Total Expenditure:</b> <b>$${data.totalExpenditureUsd.toFixed(2)} USD</b>

<b>Recent Topic:</b>
${data.publishedTopics.length > 0 ? `• "${escapeHtml(data.publishedTopics[data.publishedTopics.length - 1].title)}"` : '• No videos produced yet'}

<b>Commands:</b>
• <code>/mystery_next</code> - View next planned topic
• <code>/mystery_calendar</code> - 7-day category rotation schedule
• <code>/mystery_generate</code> - Trigger autonomous documentary creation
• <code>/mystery_mode</code> - Toggle between APPROVAL & AUTOPILOT`;

    await this.sendMessage(chatId, msg);
  }

  private async sendMysteryNextTopic(chatId: number | string): Promise<void> {
    const calendar = new MysteryCalendar();
    const category = calendar.getCategoryForDate(new Date());
    await this.sendMessage(
      chatId,
      `⏳ <i>Researching and scoring next optimal mystery topic for ${calendar.getCategoryLabel(category)}...</i>`
    );

    try {
      const researcher = new MysteryResearcher();
      const topic = await researcher.selectBestTopicForToday(category);
      if (!topic) {
        await this.sendMessage(chatId, `⚠️ No planned topics found for today.`);
        return;
      }

      const msg = `🌌 <b>Next Planned Mystery Topic:</b>

📌 <b>Title:</b> <b>${escapeHtml(topic.title)}</b>
🏷️ <b>Category:</b> <code>${topic.category}</code> (${calendar.getCategoryLabel(topic.category)})
🎯 <b>Curiosity Score:</b> <b>${topic.totalScore}/100</b>
🎣 <b>Hook Concept:</b> "${escapeHtml(topic.hookConcept)}"

🔬 <b>Key Facts:</b>
${topic.factCheck.verifiedFacts.slice(0, 2).map(f => `• ✓ ${escapeHtml(f)}`).join('\n')}

🚀 <i>Type <code>/mystery_generate</code> to start producing this video now!</i>`;

      await this.sendMessage(chatId, msg);
    } catch (err: any) {
      await this.sendMessage(chatId, `❌ Research error: ${escapeHtml(err.message)}`);
    }
  }

  private async sendMysteryCalendar(chatId: number | string): Promise<void> {
    const calendar = new MysteryCalendar();
    const db = new MysteryDatabase();
    const plans = calendar.generateSevenDayPlan(db.getDatabase().plannedTopics);

    const scheduleLines = plans
      .map(p => `• <b>${p.dayOfWeek} (${p.dateStr.slice(5)}):</b> ${p.categoryLabel}\n  ↳ <i>${p.assignedTopic ? escapeHtml(p.assignedTopic.title) : escapeHtml(p.exampleTheme)}</i>`)
      .join('\n\n');

    const msg = `📅 <b>MysteryVerse Hindi: 7-Day Content Calendar</b>

${scheduleLines}

⏰ <b>Daily Schedule (Asia/Kolkata):</b>
• <b>07:30 PM IST</b> (14:00 UTC) - Prime-time Documentary Reel`;

    await this.sendMessage(chatId, msg);
  }

  private async triggerMysteryGeneration(chatId: number | string, customTopic?: string): Promise<void> {
    await this.sendMessage(
      chatId,
      `🚀 <b>MysteryVerse Production Initiated!</b>\n` +
      `Topic: ${customTopic ? `"${escapeHtml(customTopic)}"` : '<i>Selecting best daily calendar topic...</i>'}\n` +
      `<i>Researching facts, writing 8-part script, generating 3D AI video & Remotion composition (3-5 minutes)...</i>`
    );

    const producer = new MysteryProducer();
    producer
      .produceReel({
        topic: customTopic,
        onProgress: async (stage, percent) => {
          if (percent === 40 || percent === 80) {
            await this.sendMessage(chatId, `⚙️ [MysteryVerse] Progress: ${stage} (${percent}%)...`);
          }
        },
      })
      .then(async res => {
        const costStr = `$${res.cost.totalCostUsd.toFixed(2)}`;
        const qScore = `${res.quality?.overallScore || 0}/100`;

        if (res.published && res.instagramUrl) {
          await this.sendMessage(
            chatId,
            `🎉 <b>MYSTERY REEL PUBLISHED LIVE!</b>\n\n` +
            `📌 <b>Headline:</b> ${escapeHtml(res.topic.headline)}\n` +
            `🎯 <b>Category:</b> <code>${res.topic.category}</code>\n` +
            `💰 <b>Cost:</b> ${costStr} USD\n` +
            `🛡️ <b>Quality Score:</b> ${qScore}\n\n` +
            `🔗 <a href="${res.instagramUrl}">Watch on Instagram (@mysteryversehindi)</a>\n` +
            (res.publicAssetUrl ? `📹 <a href="${res.publicAssetUrl}">Download Video MP4</a>` : '')
          );
        } else {
          await this.sendMessage(
            chatId,
            `🎬 <b>MYSTERY REEL PRODUCED & READY FOR REVIEW!</b>\n\n` +
            `📌 <b>Headline:</b> ${escapeHtml(res.topic.headline)}\n` +
            `🏷️ <b>Category:</b> <code>${res.topic.category}</code>\n` +
            `💰 <b>Cost:</b> ${costStr} USD\n` +
            `🛡️ <b>Quality Score:</b> ${qScore} (Passed: ${res.quality?.passed})\n\n` +
            // Rejected reels are not uploaded, so there is only a link when the gate passed
            (res.publicAssetUrl
              ? `📹 <b>Preview Video CDN:</b>\n<a href="${res.publicAssetUrl}">Watch Generated Video MP4</a>\n\n<i>Not published yet. Ready for review!</i>`
              : `⛔ <b>Not uploaded:</b> the quality gate failed.\n<i>${escapeHtml((res.error || res.publishErrors?.join(' | ') || 'See the run report for the failing checks.').slice(0, 300))}</i>`)
          );
        }
      })
      .catch(async err => {
        await this.sendMessage(chatId, `❌ <b>MysteryVerse Production Error:</b> ${escapeHtml(err.message)}`);
      });
  }

  private async toggleMysteryMode(chatId: number | string): Promise<void> {
    const db = new MysteryDatabase();
    const current = db.getChannelMode();
    const next = current === 'APPROVAL' ? 'AUTOPILOT' : 'APPROVAL';
    db.setChannelMode(next);

    await this.sendMessage(
      chatId,
      `⚙️ <b>MysteryVerse Mode Updated:</b> <code>${next}</code>\n\n` +
      (next === 'AUTOPILOT'
        ? `🟢 <b>Full Autopilot Active:</b> Daily videos will publish automatically at 7:30 PM IST without requiring manual approval.`
        : `🟡 <b>Approval Mode Active:</b> Videos will be generated and sent here as previews for verification before publishing.`)
    );
  }

  /**
   * Pushes incoming Reel to FIFO queue and immediately notifies user of queue position.
   */
  public async queueIncomingReel(chatId: number | string, reelUrl: string, fullText: string): Promise<void> {
    const taskId = `reel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const task: QueuedReelTask = {
      id: taskId,
      chatId,
      reelUrl,
      userText: fullText,
      timestamp: Date.now(),
    };

    const isBusy = this.isProcessingQueue;
    this.reelQueue.push(task);
    const position = this.reelQueue.length;

    if (isBusy && position > 1) {
      await this.sendMessage(
        chatId,
        `📥 <b>Added to Production Queue! (Position: #${position})</b>\n<code>${escapeHtml(reelUrl)}</code>\n\n⏳ <i>Currently producing another video. This Reel will automatically begin processing as soon as the active one is live on Instagram & Facebook!</i>`
      );
    } else {
      await this.sendMessage(
        chatId,
        `📥 <b>Viral Reel Received! (Starting Now)</b>\n<code>${escapeHtml(reelUrl)}</code>\n\n⏳ <i>Downloading & reverse-engineering hook, pacing, and retention DNA via Gemini Multimodal AI...</i>`
      );
    }

    // Trigger queue processing worker asynchronously
    this.processQueue().catch((err) => {
      console.error('[Telegram Bot] Queue worker error:', err.message);
    });
  }

  /**
   * Sequential FIFO queue worker processing one Reel at a time.
   */
  private async processQueue(): Promise<void> {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    try {
      while (this.reelQueue.length > 0) {
        const currentTask = this.reelQueue[0];
        console.log(`[Queue Worker] Processing task ${currentTask.id} (${this.reelQueue.length} items in queue)...`);

        try {
          await this.processSingleReel(currentTask);
        } catch (taskErr: any) {
          console.error(`[Queue Worker] Task ${currentTask.id} failed:`, taskErr.message);
          await this.sendMessage(
            currentTask.chatId,
            `❌ <b>Production Error on Queued Reel:</b> ${escapeHtml(taskErr.message)}`
          );
        }

        // Remove completed task
        this.reelQueue.shift();

        if (this.reelQueue.length > 0) {
          const nextTask = this.reelQueue[0];
          await this.sendMessage(
            nextTask.chatId,
            `🚀 <b>Now Starting Next Reel in Queue (${this.reelQueue.length} remaining)...</b>\n<code>${escapeHtml(nextTask.reelUrl)}</code>`
          );
        }
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  private async processSingleReel(task: QueuedReelTask): Promise<void> {
    const { chatId, reelUrl, userText } = task;
    if (task.deconstruction && task.channel) {
      await this.executeClone(chatId, task.deconstruction, task.channel);
      return;
    }

    const deconstruction = await this.deconstructor.deconstructVideo(reelUrl);
    this.deconstructions.set(task.id, { task, deconstruction });
    this.lastTaskByChat.set(String(chatId), task.id);
    if (this.deconstructions.size > 50) this.deconstructions.delete(this.deconstructions.keys().next().value!);

    const hook = deconstruction.hook || {
      hookCategory: 'CURIOSITY_GAP',
      predictedRetentionScore: 85,
      whyItStopsTheScroll: 'Creates cognitive curiosity gap.',
      first3SecondsVisual: 'High-contrast visual pattern interrupt.',
      firstSentenceSpoken: 'Engaging opening question.',
      patternInterruptType: 'Visual anomaly',
    };
    const pacing = deconstruction.pacing || {
      sceneCutFrequencySec: 2.8,
      speakingRateWPM: 150,
      estimatedDurationSec: 30,
      narrativeArc: {
        hook: 'Hook',
        risingAction: 'Rising action',
        turningPoint: 'Turning point',
        resolutionOrPayoff: 'Payoff',
        callToAction: 'Follow',
      },
    };
    const detectedChannel = this.autoDetectChannel(deconstruction, userText);
    const isTech = detectedChannel === 'TECH_MEME_CHANNEL';
    const channelLabel = isTech ? 'Office Se Ghar Tak (@officeseghartak97)' : 'Kahani Ki Duniya (@kahanikiduniya58)';
    const chosenAdaptation = isTech
      ? (deconstruction.adaptations?.tech || { conceptHeadline: 'Engineering Breakthrough', hookFormulaToReplicate: 'Mystery' })
      : (deconstruction.adaptations?.story || { conceptHeadline: 'Sacred Wisdom Story', hookFormulaToReplicate: 'Mystery' });

    const inlineKeyboard = {
      inline_keyboard: [
        [
          { text: isTech ? '✓ Tech (@officeseghartak97)' : 'Also make for Tech', callback_data: `clone_tech:${task.id}` },
          { text: !isTech ? '✓ Story (@kahanikiduniya58)' : 'Also make for Story', callback_data: `clone_story:${task.id}` },
        ],
      ],
    };

    const report = `🧬 <b>VIRAL BLUEPRINT EXTRACTED!</b>

🎯 <b>Hook DNA (0–3s):</b>
• <b>Category:</b> <code>${escapeHtml(hook.hookCategory)}</code>
• <b>Retention Score:</b> <b>${escapeHtml(hook.predictedRetentionScore)}/100</b>
• <b>Why it stops scroll:</b> ${escapeHtml(hook.whyItStopsTheScroll)}

⏱️ <b>Pacing:</b>
• Cuts every <b>${pacing.sceneCutFrequencySec}s</b> (${pacing.speakingRateWPM} WPM)

---

🤖 <b>AUTO-DETECTED CHANNEL:</b>
<b>${channelLabel}</b>

📌 <b>Original Adapted Headline:</b>
<b>${escapeHtml(chosenAdaptation.conceptHeadline)}</b>
<i>${escapeHtml(chosenAdaptation.adaptedScriptPremise.slice(0, 150))}...</i>

---
🚀 <b>100% AUTOMATED: Generating & Publishing Video Now...</b>
<i>(No typing needed! Tap the other channel below only if you also want a version for it.)</i>`;

    await this.sendMessage(chatId, report, inlineKeyboard);

    // Execute Autonomous End-to-End Production Immediately
    await this.executeClone(chatId, deconstruction, detectedChannel);
  }

  /**
   * Queues a production of an already-deconstructed reel for a specific channel.
   * Goes through the FIFO queue so two renders never run at once.
   */
  public async requestChannelRun(chatId: number | string, channel: ChannelType, taskId?: string): Promise<void> {
    const entry = this.deconstructions.get(taskId || this.lastTaskByChat.get(String(chatId)) || '');
    if (!entry) {
      await this.sendMessage(chatId, `⚠️ No analysed reel found. Please share an Instagram Reel link first!`);
      return;
    }

    this.reelQueue.push({
      id: `reel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      chatId,
      reelUrl: entry.task.reelUrl,
      userText: entry.task.userText,
      timestamp: Date.now(),
      channel,
      deconstruction: entry.deconstruction,
    });
    await this.sendMessage(chatId, `📥 <b>Queued a ${channel === 'TECH_MEME_CHANNEL' ? 'Tech' : 'Story'} version</b> (position #${this.reelQueue.length}).`);
    this.processQueue().catch((err) => {
      console.error('[Telegram Bot] Queue worker error:', err.message);
    });
  }

  private async executeClone(chatId: number | string, deconstruction: ReelDeconstruction, channel: ChannelType): Promise<void> {
    const channelName = channel === 'TECH_MEME_CHANNEL' ? 'Office Se Ghar Tak (@officeseghartak97)' : 'Kahani Ki Duniya (@kahanikiduniya58)';

    await this.sendMessage(
      chatId,
      `⚙️ <b>Autonomously Producing Reel for ${channelName}...</b>\n• Synthesizing high-retention script\n• Generating Edge TTS audio\n• Generating AI video scenes (1080x1920)\n• Publishing to Instagram & Facebook Pages...\n\n<i>ETA: a few minutes per reel (AI video generation).</i>`
    );

    try {
      const result = await this.synthesizer.produceAndSyndicateClone(deconstruction, channel);

      const completionMsg = `🎉 <b>REEL PRODUCED & SYNDICATED!</b>

📌 <b>Headline:</b> ${escapeHtml(result.headline)}
📱 <b>Target:</b> ${channelName}

🔗 <b>Live Instagram Reel:</b>
${result.instagramLiveUrl ? `<a href="${result.instagramLiveUrl}">Watch on Instagram</a>` : 'Published to Feed'}

📘 <b>Facebook Page:</b>
${result.facebookVideoId ? `Cross-posted (ID: <code>${result.facebookVideoId}</code>)` : 'Processed'}

▶️ <b>YouTube Shorts:</b>
${result.youtubeShortUrl ? `<a href="${result.youtubeShortUrl}">Watch on YouTube</a>` : 'Queued'}

📹 <b>Download MP4:</b>
<a href="${result.publicAssetUrl}">Direct Video CDN Link</a>`;

      await this.sendMessage(chatId, completionMsg);
    } catch (err: any) {
      console.error(`[Telegram Bot] Production error:`, err.message);
      await this.sendMessage(
        chatId,
        `❌ <b>Production Error:</b> ${escapeHtml(err.message)}`
      );
    }
  }

  private async handleCodeDirective(chatId: number | string, instruction: string, repo: string, branch?: string): Promise<void> {
    const branchLine = branch ? `🌿 <b>Branch:</b> <code>${escapeHtml(branch)}</code>\n` : '';
    await this.sendMessage(
      chatId,
      `🧑‍💻 <b>AI Coding Engineer Activated!</b>\n📦 <b>Repo:</b> <code>${escapeHtml(repo)}</code>\n${branchLine}<i>Cloning, planning edits, running build &amp; tests (a few minutes)...</i>\n\n🎯 <b>Task:</b> "${escapeHtml(instruction)}"`
    );

    try {
      const res = await this.codeEngineer.executeInstruction(instruction, chatId, repo, branch);

      if (res.success) {
        const commitText = res.commitHash ? `<code>${escapeHtml(res.commitHash)}</code>` : 'n/a';
        const targetBranch = res.targetBranch || branch || 'master';
        const destinationText = res.prUrl ? 'PULL REQUEST OPENED' : `CODE PUSHED TO ${escapeHtml(targetBranch.toUpperCase())} (auto-deploy started)`;
        const msg = `🎉 <b>${destinationText}</b>
📦 <b>Repo:</b> <code>${escapeHtml(repo)}</code>
🌿 <b>Branch:</b> <code>${escapeHtml(targetBranch)}</code>

📌 <b>Commit:</b> ${commitText}
💬 <b>Summary:</b> ${escapeHtml(res.summary)}

📁 <b>Files Modified:</b>
${res.modifiedFiles.map(f => `• <code>${escapeHtml(f)}</code>`).join('\n')}

🧪 <b>Quality Gate:</b> ${escapeHtml(res.testOutput)}
${res.gitCommitUrl ? `🔗 <a href="${escapeHtml(res.gitCommitUrl)}">${res.prUrl ? 'Review the PR' : 'View on GitHub'}</a>` : ''}`;

        await this.sendMessage(chatId, msg);
      } else {
        const errorDetails = res.errorMessage || 'Unknown error occurred.';
        const gateOutput = res.testOutput ? res.testOutput.slice(0, 300) : (res.errorMessage ? 'N/A (Blocked before test execution)' : 'Test check failed');
        const msg = `❌ <b>Code Deployment Blocked:</b>
${escapeHtml(errorDetails)}

🧪 <b>Quality Gate Output:</b>
<code>${escapeHtml(gateOutput)}</code>

<i>🛡️ Nothing was pushed: the change ran in a throwaway clone.</i>`;

        await this.sendMessage(chatId, msg);
      }
    } catch (fatalErr: any) {
      console.error(`[Telegram Bot] Code Directive fatal error:`, fatalErr.message);
      await this.sendMessage(
        chatId,
        `❌ <b>Fatal AI Error:</b> ${escapeHtml(fatalErr.message)}`
      );
    }
  }

  /**
   * Starts an HTTP Express server to listen for Telegram webhooks (Cloud Run / Serverless).
   */
  public async startWebhookServer(port: number): Promise<void> {
    const app = express();
    app.use(express.json());

    // Serve static media files for crawler ingestion and direct CDN fallback (media files only, never JSON/state)
    app.use('/media', (req, res, next) => (PUBLIC_MEDIA_EXT.test(req.path) ? next() : res.sendStatus(404)));
    app.use('/media', express.static(path.resolve('data/clones/workspace')));
    app.use('/media', express.static(path.resolve('data')));
    app.use('/media', express.static('/tmp'));

    if (!hasCommandCenterBuild()) {
      app.get('/', (req, res) => {
        res.send('Reelsmith Studio Autonomous Cloud Bot is Live!');
      });
    }

    app.get('/health', (req, res) => {
      res.json({ status: 'healthy', uptime: process.uptime() });
    });

    app.post('/webhook', async (req, res) => {
      if (req.get('X-Telegram-Bot-Api-Secret-Token') !== this.webhookSecret) {
        res.sendStatus(401);
        return;
      }
      res.sendStatus(200);
      try {
        if (req.body) {
          await this.handleUpdate(req.body);
        }
      } catch (err: any) {
        console.error('[Telegram Bot Webhook] Update error:', err.message);
      }
    });

    mountCommandCenter(app);

    const server = app.listen(port, '0.0.0.0', () => {
      console.log(`[Telegram Bot] 🚀 Cloud Server listening on http://0.0.0.0:${port}...`);
    });

    scheduler.start(); // no-op unless AUTOPILOT_ENABLED=true

    const webhookUrl = process.env.WEBHOOK_URL;
    if (webhookUrl && this.botToken) {
      try {
        const fullHook = `${webhookUrl.replace(/\/+$/, '')}/webhook`;
        const setRes = await axios.post(`${this.apiUrl}/setWebhook`, { url: fullHook, secret_token: this.webhookSecret });
        console.log(`[Telegram Bot] ✓ Registered Cloud Webhook: ${fullHook} (${setRes.data?.description || 'OK'})`);
      } catch (wErr: any) {
        console.warn('[Telegram Bot] setWebhook warning:', wErr.message);
      }
    } else {
      console.log('[Telegram Bot] Starting autonomous background polling under Cloud Run...');
      this.startPolling().catch((err) => {
        console.warn('[Telegram Bot] Background polling note:', err.message);
      });
    }
  }
}

// Standalone execution when run directly: node dist/src/reelsmith/bot/telegram-bot.js
if (process.argv[1]?.includes('telegram-bot')) {
  const bot = new TelegramViralBot();
  const port = process.env.PORT;
  if (port) {
    bot.startWebhookServer(Number(port));
  } else {
    bot.startPolling().catch((err) => {
      console.error('Fatal Telegram Bot error:', err);
      process.exit(1);
    });
  }
}
