import axios from 'axios';
import express from 'express';
import * as fs from 'fs';
import * as path from 'path';
import dotenv from 'dotenv';
import { ReelDeconstructor, ReelDeconstruction } from '../research/reel-deconstructor.js';
import { TrendSynthesizer } from '../engine/trend-synthesizer.js';
import { ChannelType } from '../types.js';
import { CodeEngineer } from './code-engineer.js';

dotenv.config();

export interface QueuedReelTask {
  id: string;
  chatId: number | string;
  reelUrl: string;
  userText: string;
  timestamp: number;
}

export class TelegramViralBot {
  private botToken: string;
  private allowedChatId: string;
  private deconstructor: ReelDeconstructor;
  private synthesizer: TrendSynthesizer;
  private codeEngineer: CodeEngineer;
  private isRunning = false;
  private lastUpdateId = 0;
  private pendingDeconstructions = new Map<number | string, ReelDeconstruction>();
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

  /**
   * Sends a formatted markdown/HTML message to a Telegram chat.
   */
  public async sendMessage(chatId: number | string, text: string, replyMarkup?: any): Promise<void> {
    if (!this.botToken) {
      console.warn(`[Telegram Bot] Message not sent: TELEGRAM_BOT_TOKEN not configured.`);
      return;
    }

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
    const text = `${userText} ${deconstruction.originalTitle || ''} ${deconstruction.originalAuthor || ''} ${deconstruction.hook.firstSentenceSpoken || ''} ${deconstruction.viralPsychologyTrigger || ''}`.toLowerCase();

    const storyKeywords = [
      'ram', 'shri ram', 'krishna', 'hanuman', 'shiva', 'mahadev', 'mandir', 'kahani',
      'story', 'katha', 'moral', 'mythology', 'dharma', 'bhagwan', 'sanatan', 'valmiki',
      'purana', 'god', 'spiritual', 'temple', 'avatar'
    ];

    for (const kw of storyKeywords) {
      if (text.includes(kw)) {
        return 'STORY_CHANNEL';
      }
    }
    return 'TECH_MEME_CHANNEL';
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

    console.log(`[Telegram Bot] 🚀 ViralX Telegram Brain Bot started in autonomous long-polling mode...`);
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
        `🤖 <b>ViralX Studio Bot Online!</b>\nShare any viral Instagram Reel here from your phone. The bot will automatically deconstruct, generate, and publish the video with zero typing required.`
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
      const data = cb.data;

      await this.answerCallbackQuery(cb.id, 'Processing choice...');
      if (chatId && data === 'clone_tech') {
        await this.executeCloneForPending(chatId, 'TECH_MEME_CHANNEL');
      } else if (chatId && data === 'clone_story') {
        await this.executeCloneForPending(chatId, 'STORY_CHANNEL');
      }
      return;
    }

    const msg = update.message || update.channel_post;
    if (!msg) return;

    const chatId = msg.chat?.id;
    const text: string = (msg.text || msg.caption || '').trim();

    if (!text && !msg.video) return;

    console.log(`[Telegram Bot] Received from chat ${chatId}: "${text.slice(0, 50)}..."`);

    // Check commands
    if (text === '/start' || text === '/help') {
      await this.sendWelcomeMessage(chatId);
      return;
    }

    if (text === '/status') {
      await this.sendStatusMessage(chatId);
      return;
    }

    // Check AI Coding Engineer command (/code, /dev, /edit)
    if (text.startsWith('/code') || text.startsWith('/dev') || text.startsWith('/edit')) {
      const instruction = text.replace(/^\/(code|dev|edit)\s*/i, '').trim();
      if (!instruction) {
        await this.sendMessage(
          chatId,
          `💡 <b>Usage:</b> <code>/code &lt;your instruction&gt;</code>\n\nExample:\n<code>/code change subtitle accent color to cyan in remotion</code>`
        );
        return;
      }
      await this.handleCodeDirective(chatId, instruction);
      return;
    }

    // Check manual override commands
    const lower = text.toLowerCase();
    if (lower === 'tech' || lower === '1' || lower === '/clone_tech') {
      await this.executeCloneForPending(chatId, 'TECH_MEME_CHANNEL');
      return;
    }

    if (lower === 'story' || lower === '2' || lower === '/clone_story') {
      await this.executeCloneForPending(chatId, 'STORY_CHANNEL');
      return;
    }

    // Check for Instagram / Video URL
    const urlMatch = text.match(/https?:\/\/(www\.)?(instagram\.com|youtube\.com|tiktok\.com)\S+/i);
    if (urlMatch) {
      const reelUrl = urlMatch[0];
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
    const msg = `👋 <b>Welcome to ViralX Autonomous Brain!</b>

📱 <b>100% Autonomous Mode Active:</b>
1. Scroll Instagram on your Android phone.
2. Tap <b>Share ➔ Telegram ➔ ViralX Studio Bot</b>.
3. <b>Multi-Reel Queue Active:</b> Share as many Reels as you like back-to-back! The AI queues them and automatically produces and publishes them one by one.
4. <b>Zero Typing Required:</b> The bot automatically analyzes each video, selects the best channel (@officeseghartak97 or @kahanikiduniya58), generates the 3D video, and publishes it live to Instagram & Facebook!

<b>Commands:</b>
• Send any Reel link directly to queue for auto-production
• <code>/code &lt;instruction&gt;</code> - Mobile AI Engineer (modifies code, runs tests, commits & pushes to master!)
• <code>/status</code> - Studio health & queue status
• <code>/help</code> - Display instructions`;

    await this.sendMessage(chatId, msg);
  }

  private async sendStatusMessage(chatId: number | string): Promise<void> {
    const queueStatus = this.reelQueue.length > 0
      ? `${this.reelQueue.length} Reel(s) queued (Currently Processing: ${this.isProcessingQueue ? 'Yes' : 'No'})`
      : 'Idle (0 queued)';

    const status = `📊 <b>ViralX Studio Status</b>
• <b>Production Queue:</b> ${queueStatus}
• <b>Tech Channel:</b> @officeseghartak97 (Active)
• <b>Story Channel:</b> @kahanikiduniya58 (Active)
• <b>Facebook Pages:</b> Connected (Permanent Access Token)
• <b>Autonomous Mode:</b> Enabled (Zero typing needed)
• <b>AI Engines:</b> Gemini 3.1 Flash / Google Veo 3.1 / Whisper / Remotion
• <b>Cloud Host:</b> Google Cloud Run 24/7 (us-central1)`;

    await this.sendMessage(chatId, status);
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
        `📥 <b>Added to Production Queue! (Position: #${position})</b>\n<code>${reelUrl}</code>\n\n⏳ <i>Currently producing another video. This Reel will automatically begin processing as soon as the active one is live on Instagram & Facebook!</i>`
      );
    } else {
      await this.sendMessage(
        chatId,
        `📥 <b>Viral Reel Received! (Starting Now)</b>\n<code>${reelUrl}</code>\n\n⏳ <i>Downloading & reverse-engineering hook, pacing, and retention DNA via Gemini Multimodal AI...</i>`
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
            `❌ <b>Production Error on Queued Reel:</b> ${taskErr.message}`
          );
        }

        // Remove completed task
        this.reelQueue.shift();

        if (this.reelQueue.length > 0) {
          const nextTask = this.reelQueue[0];
          await this.sendMessage(
            nextTask.chatId,
            `🚀 <b>Now Starting Next Reel in Queue (${this.reelQueue.length} remaining)...</b>\n<code>${nextTask.reelUrl}</code>`
          );
        }
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  private async processSingleReel(task: QueuedReelTask): Promise<void> {
    const { chatId, reelUrl, userText } = task;
    const deconstruction = await this.deconstructor.deconstructVideo(reelUrl);
    this.pendingDeconstructions.set(chatId, deconstruction);

    const hook = deconstruction.hook;
    const pacing = deconstruction.pacing;
    const detectedChannel = this.autoDetectChannel(deconstruction, userText);
    const isTech = detectedChannel === 'TECH_MEME_CHANNEL';
    const channelLabel = isTech ? 'Office Se Ghar Tak (@officeseghartak97)' : 'Kahani Ki Duniya (@kahanikiduniya58)';
    const chosenAdaptation = isTech ? deconstruction.adaptations.tech : deconstruction.adaptations.story;

    const inlineKeyboard = {
      inline_keyboard: [
        [
          { text: isTech ? '✓ Tech (@officeseghartak97)' : 'Switch to Tech', callback_data: 'clone_tech' },
          { text: !isTech ? '✓ Story (@kahanikiduniya58)' : 'Switch to Story', callback_data: 'clone_story' },
        ],
      ],
    };

    const report = `🧬 <b>VIRAL BLUEPRINT EXTRACTED!</b>

🎯 <b>Hook DNA (0–3s):</b>
• <b>Category:</b> <code>${hook.hookCategory}</code>
• <b>Retention Score:</b> <b>${hook.predictedRetentionScore}/100</b>
• <b>Why it stops scroll:</b> ${hook.whyItStopsTheScroll}

⏱️ <b>Pacing:</b>
• Cuts every <b>${pacing.sceneCutFrequencySec}s</b> (${pacing.speakingRateWPM} WPM)

---

🤖 <b>AUTO-DETECTED CHANNEL:</b>
<b>${channelLabel}</b>

📌 <b>Original Adapted Headline:</b>
<b>${chosenAdaptation.conceptHeadline}</b>
<i>${chosenAdaptation.adaptedScriptPremise.slice(0, 150)}...</i>

---
🚀 <b>100% AUTOMATED: Generating & Publishing Video Now...</b>
<i>(No typing needed! You can tap buttons below only if you want to switch channels).</i>`;

    await this.sendMessage(chatId, report, inlineKeyboard);

    // Execute Autonomous End-to-End Production Immediately
    await this.executeCloneForPending(chatId, detectedChannel);
  }

  public async executeCloneForPending(chatId: number | string, channel: ChannelType): Promise<void> {
    const deconstruction = this.pendingDeconstructions.get(chatId);
    if (!deconstruction) {
      await this.sendMessage(
        chatId,
        `⚠️ No pending reel found. Please share an Instagram Reel link first!`
      );
      return;
    }

    const channelName = channel === 'TECH_MEME_CHANNEL' ? 'Office Se Ghar Tak (@officeseghartak97)' : 'Kahani Ki Duniya (@kahanikiduniya58)';

    await this.sendMessage(
      chatId,
      `⚙️ <b>Autonomously Producing Reel for ${channelName}...</b>\n• Synthesizing high-retention script\n• Generating Edge TTS audio\n• Rendering 1080x1920 video with dynamic motion\n• Publishing to Instagram & Facebook Pages...\n\n<i>ETA: ~45 seconds.</i>`
    );

    try {
      const result = await this.synthesizer.produceAndSyndicateClone(deconstruction, channel);

      const completionMsg = `🎉 <b>REEL PRODUCED & SYNDICATED!</b>

📌 <b>Headline:</b> ${result.headline}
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
      this.pendingDeconstructions.delete(chatId);
    } catch (err: any) {
      console.error(`[Telegram Bot] Production error:`, err.message);
      await this.sendMessage(
        chatId,
        `❌ <b>Production Error:</b> ${err.message}`
      );
    }
  }

  private async handleCodeDirective(chatId: number | string, instruction: string): Promise<void> {
    await this.sendMessage(
      chatId,
      `🧑‍💻 <b>AI Coding Engineer Activated!</b>\n<i>Analyzing instruction, formulating surgical edits, and checking tests...</i>\n\n🎯 <b>Task:</b> "${instruction}"`
    );

    try {
      const res = await this.codeEngineer.executeInstruction(instruction, chatId);

      if (res.success) {
        const commitText = res.commitHash ? `<code>${res.commitHash}</code>` : 'verified locally';
        const msg = `🎉 <b>CODE DEPLOYED TO MASTER!</b>

📌 <b>Commit:</b> ${commitText}
💬 <b>Summary:</b> ${res.summary}

📁 <b>Files Modified:</b>
${res.modifiedFiles.map(f => `• <code>${f}</code>`).join('\n')}

🧪 <b>Quality Gate:</b> ${res.testOutput}
${res.gitCommitUrl ? `🔗 <a href="${res.gitCommitUrl}">View on GitHub</a>` : ''}`;

        await this.sendMessage(chatId, msg);
      } else {
        const errorDetails = res.errorMessage || 'Unknown error occurred.';
        const gateOutput = res.testOutput ? res.testOutput.slice(0, 300) : (res.errorMessage ? 'N/A (Blocked before test execution)' : 'Test check failed');
        const msg = `❌ <b>Code Deployment Blocked:</b>
${errorDetails}

🧪 <b>Quality Gate Output:</b>
<code>${gateOutput}</code>

<i>🛡️ Safety Shield: Master branch protected. All files safely restored to original state.</i>`;

        await this.sendMessage(chatId, msg);
      }
    } catch (fatalErr: any) {
      console.error(`[Telegram Bot] Code Directive fatal error:`, fatalErr.message);
      await this.sendMessage(
        chatId,
        `❌ <b>Fatal AI Error:</b> ${fatalErr.message}`
      );
    }
  }

  /**
   * Starts an HTTP Express server to listen for Telegram webhooks (Cloud Run / Serverless).
   */
  public async startWebhookServer(port: number): Promise<void> {
    const app = express();
    app.use(express.json());

    // Serve static media files for crawler ingestion and direct CDN fallback
    app.use('/media', express.static(path.resolve('data/clones/workspace')));
    app.use('/media', express.static(path.resolve('data')));
    app.use('/media', express.static('/tmp'));

    app.get('/', (req, res) => {
      res.send('ViralX Studio Autonomous Cloud Bot is Live!');
    });

    app.get('/health', (req, res) => {
      res.json({ status: 'healthy', uptime: process.uptime() });
    });

    app.post('/webhook', async (req, res) => {
      res.sendStatus(200);
      try {
        if (req.body) {
          await this.handleUpdate(req.body);
        }
      } catch (err: any) {
        console.error('[Telegram Bot Webhook] Update error:', err.message);
      }
    });

    const server = app.listen(port, '0.0.0.0', () => {
      console.log(`[Telegram Bot] 🚀 Cloud Server listening on http://0.0.0.0:${port}...`);
    });

    const webhookUrl = process.env.WEBHOOK_URL;
    if (webhookUrl && this.botToken) {
      try {
        const fullHook = `${webhookUrl.replace(/\/+$/, '')}/webhook`;
        const setRes = await axios.post(`${this.apiUrl}/setWebhook`, { url: fullHook });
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

// Standalone execution when run directly: node dist/src/viralx/bot/telegram-bot.js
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
