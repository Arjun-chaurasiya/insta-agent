import dotenv from 'dotenv';
import axios from 'axios';
import { ReelDeconstructor } from '../research/reel-deconstructor.js';
import { TrendSynthesizer } from '../engine/trend-synthesizer.js';
import { ChannelType } from '../types.js';
import { autoDetectChannel, escapeHtml } from '../bot/telegram-bot.js';

dotenv.config();

/**
 * Sends a real-time progress update to the user's Telegram chat.
 */
async function sendTelegramUpdate(chatId: string | number | undefined, text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const targetChat = chatId || process.env.TELEGRAM_CHAT_ID;
  if (!token || !targetChat) return;

  try {
    await axios.post(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        chat_id: targetChat,
        text,
        parse_mode: 'HTML',
      },
      { timeout: 10000 }
    );
  } catch (err: any) {
    console.warn('[CloneRunner] Failed to send Telegram update:', err.message);
  }
}

async function main() {
  const args = process.argv.slice(2);
  let url = '';
  let channelArg = 'auto';
  let notes = '';
  let chatId = '';

  for (const arg of args) {
    if (arg.startsWith('--url=')) {
      url = arg.split('=')[1].replace(/["']/g, '');
    } else if (arg.startsWith('--channel=')) {
      channelArg = arg.split('=')[1].toLowerCase().replace(/["']/g, '');
    } else if (arg.startsWith('--notes=')) {
      notes = arg.split('=')[1].replace(/["']/g, '');
    } else if (arg.startsWith('--chat-id=')) {
      chatId = arg.split('=')[1].replace(/["']/g, '');
    }
  }

  if (!url) {
    console.error('Usage: npm run reelsmith:clone -- --url="<reel_url>" [--channel="auto|tech|story"] [--notes="..."] [--chat-id="..."]');
    process.exit(1);
  }

  console.log('========================================================');
  console.log('      🧬 REELSMITH REEL DECONSTRUCTOR & CLONER');
  console.log('========================================================');
  console.log('Target Reel:', url);
  console.log('Target Channel Input:', channelArg);
  if (notes) console.log('Custom Notes:', notes);
  if (chatId) console.log('Target Telegram Chat:', chatId);

  // 1. Notify start of processing on GitHub Actions Runner
  await sendTelegramUpdate(
    chatId,
    `⚙️ <b>Deconstruction Started on GitHub Actions Runner (16 GB RAM)</b>\n\n` +
    `🔗 <code>${escapeHtml(url)}</code>\n` +
    `⏳ <i>Downloading media & reverse-engineering hook DNA, pacing & viral psychology...</i>`
  );

  try {
    // 2. Deconstruct Video
    const deconstructor = new ReelDeconstructor();
    const deconstruction = await deconstructor.deconstructVideo(url);

    // 3. Resolve Channel (Auto or User Selected)
    let resolvedChannel: ChannelType = 'TECH_MEME_CHANNEL';
    if (channelArg.includes('story') || channelArg.includes('kahani')) {
      resolvedChannel = 'STORY_CHANNEL';
    } else if (channelArg.includes('tech') || channelArg.includes('meme')) {
      resolvedChannel = 'TECH_MEME_CHANNEL';
    } else {
      resolvedChannel = autoDetectChannel(deconstruction, notes);
    }

    const isTech = resolvedChannel === 'TECH_MEME_CHANNEL';
    const channelLabel = isTech ? 'Office Se Ghar Tak (@officeseghartak97)' : 'Kahani Ki Duniya (@kahanikiduniya58)';
    const chosenAdaptation = isTech
      ? (deconstruction.adaptations?.tech || { conceptHeadline: 'Engineering Breakthrough', hookFormulaToReplicate: 'Mystery' })
      : (deconstruction.adaptations?.story || { conceptHeadline: 'Sacred Wisdom Story', hookFormulaToReplicate: 'Mystery' });

    console.log('\n--- DECONSTRUCTION SUMMARY ---');
    console.log('Hook:', deconstruction.hook?.hookCategory, `(${deconstruction.hook?.predictedRetentionScore}/100)`);
    console.log('Why it works:', deconstruction.hook?.whyItStopsTheScroll);
    console.log('Pacing:', `${deconstruction.pacing?.sceneCutFrequencySec}s cut rate | ${deconstruction.pacing?.speakingRateWPM} WPM`);
    console.log('Resolved Channel:', resolvedChannel, `(${channelLabel})`);

    // 4. Notify Blueprint Extracted & Rendering Started
    await sendTelegramUpdate(
      chatId,
      `🧬 <b>VIRAL BLUEPRINT EXTRACTED! (GitHub Actions)</b>\n\n` +
      `🎯 <b>Hook (${deconstruction.hook?.predictedRetentionScore || 85}/100):</b> <code>${escapeHtml(deconstruction.hook?.hookCategory || 'CURIOSITY_GAP')}</code>\n` +
      `⏱️ <b>Pacing:</b> ${deconstruction.pacing?.sceneCutFrequencySec || 2.8}s cuts | ${deconstruction.pacing?.speakingRateWPM || 150} WPM\n` +
      `🤖 <b>Selected Channel:</b> <b>${channelLabel}</b>\n` +
      `📌 <b>Adapted Concept:</b> <b>${escapeHtml(chosenAdaptation.conceptHeadline)}</b>\n\n` +
      `🚀 <i>Synthesizing script, generating Edge TTS audio, generating 3D AI video scenes, and rendering 1080x1920 video with Remotion...</i>`
    );

    // 5. Synthesize & Produce
    const synthesizer = new TrendSynthesizer();
    const result = await synthesizer.produceAndSyndicateClone(deconstruction, resolvedChannel, notes);

    console.log('\n========================================================');
    console.log('      🎉 CLONED REEL SUCCESSFULLY SYNDICATED!');
    console.log('========================================================');
    console.log('Headline:', result.headline);
    console.log('Public CDN Asset:', result.publicAssetUrl);
    if (result.instagramLiveUrl) console.log('Live Instagram:', result.instagramLiveUrl);
    if (result.facebookVideoId) console.log('Facebook Video ID:', result.facebookVideoId);
    if (result.youtubeShortUrl) console.log('YouTube Short:', result.youtubeShortUrl);
    console.log('Report saved to:', result.runReportPath);

    // 6. Notify Completion with Direct Links
    const completionMsg =
      `🎉 <b>REEL PRODUCED & SYNDICATED VIA GITHUB ACTIONS!</b>\n\n` +
      `📌 <b>Headline:</b> ${escapeHtml(result.headline)}\n` +
      `📱 <b>Target:</b> ${channelLabel}\n\n` +
      `🔗 <b>Live Instagram Reel:</b>\n` +
      `${result.instagramLiveUrl ? `<a href="${result.instagramLiveUrl}">Watch on Instagram</a>` : 'Published to Feed'}\n\n` +
      `📘 <b>Facebook Page:</b>\n` +
      `${result.facebookVideoId ? `Cross-posted (ID: <code>${result.facebookVideoId}</code>)` : 'Processed'}\n\n` +
      `▶️ <b>YouTube Shorts:</b>\n` +
      `${result.youtubeShortUrl ? `<a href="${result.youtubeShortUrl}">Watch on YouTube</a>` : 'Queued'}\n\n` +
      `📹 <b>Download MP4:</b>\n` +
      `<a href="${result.publicAssetUrl}">Direct Video CDN Link</a>`;

    await sendTelegramUpdate(chatId, completionMsg);
  } catch (err: any) {
    console.error('Fatal clone runner error:', err);
    await sendTelegramUpdate(
      chatId,
      `❌ <b>Production Error on GitHub Actions Runner:</b>\n<code>${escapeHtml(err.message)}</code>`
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal clone runner error:', err);
  process.exit(1);
});
