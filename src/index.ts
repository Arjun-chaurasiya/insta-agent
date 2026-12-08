import axios from 'axios';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { AIVideoProviderRegistry, VideoGenerationRequest } from './story/ai-video-provider.js';
import { YouTubeShortsPublisher } from './viralx/syndication/youtube-publisher.js';
import { FacebookPagePublisher } from './viralx/syndication/facebook-publisher.js';
import { MonetizationTracker } from './viralx/growth/monetization-tracker.js';
import { WhisperAligner, WhisperWordTiming } from './story/whisper-aligner.js';
import { RemotionReelRenderer } from './remotion/renderer.js';

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const IG_ACCESS_TOKEN = process.env.IG_ACCESS_TOKEN;
const IG_USER_ID = process.env.IG_USER_ID;
const FB_PAGE_ID = process.env.FB_PAGE_ID || '1412124595323481';
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const VOICE_NAME = process.env.VOICE_NAME || 'en-US-ChristopherNeural';

if (!GEMINI_API_KEY) {
  console.error("Error: GEMINI_API_KEY is not set in environment variables.");
  process.exit(1);
}

interface ContentPlan {
  contentType: 'REEL_NEWS' | 'IMAGE_MEME';
  headline: string;
  summary: string;
  // For Reel
  script?: string;
  bulletPoints?: string[];
  scenePrompts?: string[];
  // For Meme (Reddit Style)
  memeFlair?: string;
  memeSetup?: string;
  memePunchline?: string;
  memeStat?: string;
  caption: string;
  hashtags: string;
}

async function callGeminiWithFallback(prompt: string, preferredModel = MODEL_NAME): Promise<string> {
  const candidateModels = [
    preferredModel,
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-1.5-flash',
    'gemini-1.5-pro',
  ];
  const uniqueModels = Array.from(new Set(candidateModels));
  let lastError: any = null;

  for (const model of uniqueModels) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        console.log(`[Gemini Client] Requesting content plan via model: ${model} (attempt ${attempt})...`);
        const response = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`,
          {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          },
          { timeout: 35000 }
        );
        const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text;
      } catch (err: any) {
        lastError = err;
        const status = err.response?.status;
        const msg = err.response?.data?.error?.message || err.message;
        console.warn(`[Gemini Client] Model ${model} failed (status: ${status || 'unknown'}): ${msg}`);
        if (attempt === 1 && (status === 503 || status === 429)) {
          await new Promise(r => setTimeout(r, 2000));
        }
      }
    }
  }

  throw new Error(`All Gemini candidate models failed. Last error: ${lastError?.message}`);
}

// ---------------------------------------------------------
// Helper: Live Trend & Meme Scraper (Reddit, Google Search, Hacker News)
// ---------------------------------------------------------
async function fetchLiveMemeAndTechTrends(): Promise<string[]> {
  const trends: string[] = [];

  // 1. Live Reddit Memes & Discussions via Google Search RSS (r/ProgrammerHumor, r/me_irl, developer memes)
  try {
    const res = await axios.get(
      'https://news.google.com/rss/search?q=site:reddit.com/r/ProgrammerHumor+OR+site:reddit.com/r/me_irl+developer+office&hl=en-US&gl=US&ceid=US:en',
      { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 6000 }
    );
    const matches = (res.data.match(/<title>([^<]+)<\/title>/g) || []).slice(1, 8);
    for (const m of matches) {
      const clean = m
        .replace(/<\/?title>/g, '')
        .replace(/\s*-\s*Reddit$/, '')
        .trim();
      if (clean && clean !== 'Google News') {
        trends.push(`[Reddit Viral Meme]: ${clean}`);
      }
    }
  } catch (_) {}

  // 2. Live Tech & AI Developments via Google News RSS
  try {
    const res = await axios.get(
      'https://news.google.com/rss/search?q=AI+agents+OR+developer+tools+office+workplace&hl=en-US&gl=US&ceid=US:en',
      { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 6000 }
    );
    const matches = (res.data.match(/<title>([^<]+)<\/title>/g) || []).slice(1, 8);
    for (const m of matches) {
      const clean = m
        .replace(/<\/?title>/g, '')
        .replace(/\s*-\s*[^-\n]+$/, '')
        .trim();
      if (clean && clean !== 'Google News') {
        trends.push(`[Google Tech News]: ${clean}`);
      }
    }
  } catch (_) {}

  // 3. Hacker News Top Tech Discussions
  try {
    const res = await axios.get(
      'https://hacker-news.firebaseio.com/v0/topstories.json?limitToFirst=5',
      { timeout: 5000 }
    );
    const ids = res.data.slice(0, 5);
    for (const id of ids) {
      try {
        const itemRes = await axios.get(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, {
          timeout: 3000,
        });
        if (itemRes.data?.title) {
          trends.push(`[Hacker News Trend]: ${itemRes.data.title}`);
        }
      } catch (_) {}
    }
  } catch (_) {}

  return trends;
}

function createFallbackContentPlan(): ContentPlan {
  return {
    contentType: 'IMAGE_MEME',
    headline: 'When You Let AI Attend Your Morning Standup Meeting 😴',
    summary: 'Developers are using AI agents to attend daily status meetings, but corporate reality always finds a way to be awkward.',
    memeFlair: '🏷️ Standup Reality',
    memeSetup: '🧑‍💻 Me (The Plan): Letting AI attend my 9:00 AM standup so I can sleep in and drink coffee in peace ☕😴',
    memePunchline: '💀 The AI: Reviewed my PR, announced 42 unmerged bugs to the manager, and volunteered me for the weekend release 🤡🔥',
    memeStat: '📊 89% of devs agree: This meeting could have been a silent git commit 💬',
    caption:
      'When you let AI attend your morning standup meeting... 💀\n\n' +
      '🧑‍💻 The Plan: Sleep in while AI says "No blockers"\n' +
      '💀 The Reality: AI volunteers you for weekend prod deployment\n\n' +
      '💬 Has your team tried AI in meetings yet? Tell us your funniest story below 👇\n\n' +
      '📌 Share this with your developer coworker who hates morning standups!\n\n' +
      'Follow @officeseghartak97 for daily tech humor & developer reality 🚇',
    hashtags: '#OfficeSeGharTak #ProgrammerHumor #DeveloperMemes #CorporateLife #DailyStandup #TechHumor #CodingMemes #AI',
  };
}

// ---------------------------------------------------------
// 1. Analyze Top 5 News & Decide Format (Meme vs Reel)
// ---------------------------------------------------------
async function planDailyContent(forcedType?: 'IMAGE_MEME' | 'REEL_NEWS'): Promise<ContentPlan> {
  console.log(`Scraping live Reddit memes, Google News, and Hacker News...`);
  const liveTrends = await fetchLiveMemeAndTechTrends();
  console.log(`Discovered ${liveTrends.length} live trend signals from Reddit, Google Search, and Hacker News.`);

  const requestedFormatText = forcedType
    ? `Target Format Requirement: You MUST output contentType "${forcedType}".`
    : `Format Selection: Choose "IMAGE_MEME" if there is a hilarious meme angle; choose "REEL_NEWS" if there is an important tech breakthrough.`;

  console.log(`Synthesizing content with Gemini (${MODEL_NAME}) [Target: ${forcedType || 'AUTO'}]...`);

  const prompt = `You are the lead content director for the viral social media channel 'Office Se Ghar Tak' (@officeseghartak97).
Your target audience: software engineers, IT professionals, startup employees, and daily office commuters.

${requestedFormatText}

Live Trending Topics & Real Memes Scraped Right Now (Reddit, Google Search, Hacker News):
${liveTrends.map(t => `- ${t}`).join('\n') || '- Next-Gen AI agent automation and daily productivity'}

Mandatory Rules:
1. Category Constraint: Content must be strictly related to:
   - "OFFICE": meetings, daily standups, managers, Jira, sprint reviews, corporate buzzwords, appraisals
   - "AI_TECH": AI coding agents, LLMs, developer tools, debugging, production outages, tech breakthroughs
   - "HOME_COMMUTE": commute struggles, metro/cab rides, work-from-home vs return-to-office, weekend expectations
2. If IMAGE_MEME: Pick an actual real meme/discussion from the live Reddit signals above.
   TWEAK it slightly to make it sharply relatable, hilarious, and tailored to daily tech/corporate life.
   Format it as a viral Reddit post card with emojis!
3. If REEL_NEWS: Pick a major technological breakthrough from the Google Tech News / Hacker News signals above.
   Provide 3 cinematic 3D prompts for AI video generation (Google Veo 3.1 Lite).

Return strictly valid JSON with these keys:
{
  "contentType": "${forcedType || 'REEL_NEWS or IMAGE_MEME'}",
  "headline": "Punchy relatable title with emojis (e.g. 'When AI Attends Your Standup Meeting 😴')",
  "summary": "2 sentences explaining the news or context",
  "script": "If REEL_NEWS: conversational 35-45 word voiceover script.",
  "bulletPoints": [
    "Key takeaway 1 (max 8 words)",
    "Key takeaway 2 (max 8 words)",
    "Key takeaway 3 (max 8 words)"
  ],
  "scenePrompts": [
    "Scene 1: 3D animated cinematic visual description for AI video generator (9:16 vertical, futuristic tech setting)",
    "Scene 2: 3D animated visual description showing the core technology / developers working",
    "Scene 3: 3D animated visual description showing smartphone or futuristic tech outcome with sleek neon lighting"
  ],
  "memeFlair": "If IMAGE_MEME: short Reddit flair tag (e.g. '🏷️ Standup Reality' or '🏷️ Corporate AI' or '🏷️ Friday Deploy')",
  "memeSetup": "If IMAGE_MEME: relatable expectation or setup with emojis (e.g. '🧑‍💻 Me (The Plan): Letting AI give my update so I can drink coffee ☕')",
  "memePunchline": "If IMAGE_MEME: hilarious twist/reality with emojis (e.g. '💀 The AI: Confessed to 42 bugs and volunteered me for weekend prod deploy 🤡🔥')",
  "memeStat": "If IMAGE_MEME: witty relatable community stat (e.g. '📊 89% of devs agree: This meeting could have been a silent git commit 💬')",
  "caption": "High-engagement caption with hook, debate question, and follow CTA for @officeseghartak97",
  "hashtags": "#OfficeSeGharTak #ProgrammerHumor #DeveloperMemes #CorporateLife #TechNews #AI #CodingLife"
}`;

  try {
    const text = await callGeminiWithFallback(prompt);
    const p = JSON.parse(text);
    const contentType = p.contentType === 'IMAGE_MEME' ? 'IMAGE_MEME' : 'REEL_NEWS';

    return {
      contentType,
      headline: p.headline || "When Technology Meets Office Reality 🧑‍💻",
      summary: p.summary || '',
      script: p.script || p.summary,
      bulletPoints: Array.isArray(p.bulletPoints) ? p.bulletPoints.slice(0, 3) : [],
      scenePrompts: Array.isArray(p.scenePrompts) ? p.scenePrompts.slice(0, 3) : [],
      memeFlair: p.memeFlair || '🏷️ Developer Reality',
      memeSetup: p.memeSetup,
      memePunchline: p.memePunchline,
      memeStat: p.memeStat,
      caption:
        p.caption ||
        `${p.headline}\n\n${p.summary}\n\n💬 What are your thoughts on this? Drop a comment below 👇\n\n📌 Save & share with your developer friends!\n\nFollow @officeseghartak97 for daily tech humor & AI updates 🚇`,
      hashtags: p.hashtags || '#OfficeSeGharTak #ProgrammerHumor #TechMemes #AI',
    };
  } catch (err: any) {
    console.warn('[Gemini Client] Falling back to default high-engagement tech content plan:', err.message);
    return createFallbackContentPlan();
  }
}

// ---------------------------------------------------------
// Helper: Wrap Text for Canvas
// ---------------------------------------------------------
function wrapText(ctx: SKRSContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

// ---------------------------------------------------------
// 2. Render 3 Distinct Animated Scenes for Tech Reel
// ---------------------------------------------------------
function renderTechReelScenes(plan: ContentPlan, outputDir: string): string[] {
  console.log("Rendering 3 animated visual scenes for Tech Reel...");
  const width = 1080;
  const height = 1920;
  const scenePaths: string[] = [];

  for (let i = 0; i < 3; i++) {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    // Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, '#090d16');
    bgGrad.addColorStop(0.4, '#0e1626');
    bgGrad.addColorStop(1, '#05070d');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Dynamic glow per scene
    const glowColor = i === 0 ? 'rgba(99, 102, 241, 0.28)' : i === 1 ? 'rgba(14, 165, 233, 0.25)' : 'rgba(168, 85, 247, 0.25)';
    const glow = ctx.createRadialGradient(width / 2, 800, 50, width / 2, 800, 600);
    glow.addColorStop(0, glowColor);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    // Top Pill Badge
    const badgeY = 160;
    const badges = [
      '🚨 BREAKING TECH NEWS [1/3]',
      '🔍 WHAT YOU NEED TO KNOW [2/3]',
      '⚡ 3 KEY TAKEAWAYS [3/3]'
    ];
    ctx.fillStyle = i === 0 ? '#ef4444' : i === 1 ? '#0ea5e9' : '#8b5cf6';
    ctx.beginPath();
    ctx.roundRect(140, badgeY, 800, 76, 38);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(badges[i], width / 2, badgeY + 50);

    // Main Card Box
    const cardX = 80;
    const cardY = 280;
    const cardWidth = 920;
    const cardHeight = 1360;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardWidth, cardHeight, 44);
    ctx.fill();

    ctx.strokeStyle = 'rgba(99, 102, 241, 0.35)';
    ctx.lineWidth = 3;
    ctx.stroke();

    if (i === 0) {
      // SCENE 1: THE HOOK
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('TODAY\'S BIGGEST BREAKTHROUGH', cardX + 60, cardY + 120);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 64px sans-serif';
      const lines = wrapText(ctx, plan.headline, cardWidth - 120);
      let ty = cardY + 230;
      for (const line of lines.slice(0, 4)) {
        ctx.fillText(line, cardX + 60, ty);
        ty += 80;
      }

      // Hook graphic box
      const hookBoxY = cardY + 680;
      ctx.fillStyle = 'rgba(99, 102, 241, 0.15)';
      ctx.beginPath();
      ctx.roundRect(cardX + 60, hookBoxY, cardWidth - 120, 360, 32);
      ctx.fill();

      ctx.strokeStyle = 'rgba(99, 102, 241, 0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#a5b4fc';
      ctx.font = 'bold 36px sans-serif';
      ctx.fillText('⚡ WHY EVERYONE IS TALKING ABOUT THIS:', cardX + 90, hookBoxY + 80);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '34px sans-serif';
      const hookLines = wrapText(ctx, plan.summary, cardWidth - 180);
      let hy = hookBoxY + 160;
      for (const hl of hookLines.slice(0, 3)) {
        ctx.fillText(hl, cardX + 90, hy);
        hy += 50;
      }

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText('👇 Listen to the full breakdown below...', cardX + 90, hookBoxY + 310);
    } else if (i === 1) {
      // SCENE 2: THE DEEP DIVE
      ctx.fillStyle = '#0ea5e9';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('THE DETAILS EXPLAINED', cardX + 60, cardY + 120);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 50px sans-serif';
      ctx.fillText(plan.headline, cardX + 60, cardY + 200);

      // Deep dive container
      const diveY = cardY + 280;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.beginPath();
      ctx.roundRect(cardX + 60, diveY, cardWidth - 120, 850, 36);
      ctx.fill();

      ctx.strokeStyle = 'rgba(14, 165, 233, 0.4)';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '36px sans-serif';
      const sumLines = wrapText(ctx, plan.summary, cardWidth - 200);
      let sy = diveY + 100;
      for (const sl of sumLines) {
        ctx.fillText(sl, cardX + 100, sy);
        sy += 55;
      }

      if (plan.script) {
        sy += 40;
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 32px sans-serif';
        ctx.fillText('VOICEOVER INSIGHT:', cardX + 100, sy);
        sy += 60;

        ctx.fillStyle = '#94a3b8';
        ctx.font = 'italic 30px sans-serif';
        const scLines = wrapText(ctx, `"${plan.script}"`, cardWidth - 200);
        for (const scl of scLines.slice(0, 5)) {
          ctx.fillText(scl, cardX + 100, sy);
          sy += 48;
        }
      }
    } else {
      // SCENE 3: KEY TAKEAWAYS & CTA
      ctx.fillStyle = '#a855f7';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('CRITICAL TAKEAWAYS', cardX + 60, cardY + 120);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 52px sans-serif';
      ctx.fillText('What This Means For You', cardX + 60, cardY + 200);

      let textY = cardY + 280;
      const tags = ['01', '02', '03'];
      (plan.bulletPoints || []).forEach((point, idx) => {
        const boxY = textY;
        ctx.fillStyle = 'rgba(168, 85, 247, 0.25)';
        ctx.beginPath();
        ctx.roundRect(cardX + 60, boxY, 74, 74, 20);
        ctx.fill();

        ctx.fillStyle = '#d8b4fe';
        ctx.font = 'bold 32px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(tags[idx] || `${idx + 1}`, cardX + 60 + 37, boxY + 50);

        ctx.fillStyle = '#f8fafc';
        ctx.font = '34px sans-serif';
        ctx.textAlign = 'left';
        const pLines = wrapText(ctx, point, cardWidth - 240);
        let py = boxY + 50;
        for (const pl of pLines.slice(0, 2)) {
          ctx.fillText(pl, cardX + 160, py);
          py += 46;
        }
        textY += Math.max(100, pLines.length * 46 + 45);
      });

      // Follow Call To Action Box
      const ctaY = cardY + cardHeight - 340;
      ctx.fillStyle = 'rgba(99, 102, 241, 0.25)';
      ctx.beginPath();
      ctx.roundRect(cardX + 60, ctaY, cardWidth - 120, 260, 32);
      ctx.fill();

      ctx.strokeStyle = '#6366f1';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🚀 STAY AHEAD IN TECH', width / 2, ctaY + 70);

      ctx.fillStyle = '#ffffff';
      ctx.font = '30px sans-serif';
      ctx.fillText('Follow @officeseghartak97 for daily AI updates', width / 2, ctaY + 130);
      ctx.fillText('on your commute home!', width / 2, ctaY + 180);
    }

    // Bottom Branding & Unmute Indicator
    const footerY = 1680;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('@officeseghartak97', width / 2, footerY);

    ctx.fillStyle = 'rgba(99, 102, 241, 0.3)';
    ctx.beginPath();
    ctx.roundRect(width / 2 - 190, footerY + 25, 380, 48, 24);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('🔊 TAP SCREEN FOR SOUND', width / 2, footerY + 57);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '24px sans-serif';
    ctx.fillText('Follow for Daily AI & Tech Briefings on Your Commute', width / 2, footerY + 110);

    const sceneFile = path.join(outputDir, `tech-scene-${i + 1}-${Date.now()}.png`);
    fs.writeFileSync(sceneFile, canvas.toBuffer('image/png'));
    scenePaths.push(sceneFile);
  }

  console.log("3 Tech scenes rendered successfully.");
  return scenePaths;
}

// ---------------------------------------------------------
// 3. Render Image Meme Card (1080x1350 Portrait Feed)
// ---------------------------------------------------------
function renderMemeCard(plan: ContentPlan, outputPath: string) {
  console.log("Rendering 1080x1350 portrait Reddit-style Meme card...");
  const width = 1080;
  const height = 1350;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // 1. Background: Deep Dark Slate (Reddit Dark Mode)
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width / 2, 500, 50, width / 2, 500, 650);
  glow.addColorStop(0, 'rgba(56, 189, 248, 0.09)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // 2. Main Reddit Card Container
  const cardX = 60;
  const cardY = 60;
  const cardW = 960;
  const cardH = 1230;

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 32);
  ctx.fill();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 3. Subreddit Header Bar
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('r/OfficeSeGharTak', cardX + 45, cardY + 55);

  ctx.fillStyle = '#64748b';
  ctx.font = '22px sans-serif';
  ctx.fillText('• Posted by u/DevLife • 2h ago', cardX + 310, cardY + 55);

  // Flair Pill
  const flair = plan.memeFlair || '🏷️ Standup Reality';
  ctx.fillStyle = 'rgba(244, 63, 94, 0.18)';
  ctx.beginPath();
  ctx.roundRect(cardX + cardW - 270, cardY + 28, 225, 40, 20);
  ctx.fill();
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#fb7185';
  ctx.font = 'bold 19px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(flair, cardX + cardW - 158, cardY + 54);
  ctx.textAlign = 'left';

  // 4. Headline
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 36px sans-serif';
  const hLines = wrapText(ctx, plan.headline, cardW - 90);
  let curY = cardY + 120;
  for (const hl of hLines.slice(0, 2)) {
    ctx.fillText(hl, cardX + 45, curY);
    curY += 46;
  }

  // 5. Box 1: The Expectation / Setup (Cyan Accent)
  curY += 20;
  const box1Y = curY;
  const box1H = 240;
  ctx.fillStyle = 'rgba(14, 165, 233, 0.08)';
  ctx.beginPath();
  ctx.roundRect(cardX + 40, box1Y, cardW - 80, box1H, 20);
  ctx.fill();

  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.roundRect(cardX + 40, box1Y, 8, box1H, [20, 0, 0, 20]);
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('🧑‍💻 Me (The Plan):', cardX + 65, box1Y + 45);

  ctx.fillStyle = '#f1f5f9';
  ctx.font = '28px sans-serif';
  const setupText =
    plan.memeSetup ||
    `When you try using AI to speed up your workday: "No blockers, everything is on track!" ☕😴`;
  const sLines = wrapText(ctx, setupText, cardW - 150);
  let sy = box1Y + 95;
  for (const sl of sLines.slice(0, 3)) {
    ctx.fillText(sl, cardX + 65, sy);
    sy += 40;
  }

  // 6. Box 2: The Reality / Twist (Rose/Crimson Accent)
  curY = box1Y + box1H + 25;
  const box2Y = curY;
  const box2H = 260;
  ctx.fillStyle = 'rgba(244, 63, 94, 0.08)';
  ctx.beginPath();
  ctx.roundRect(cardX + 40, box2Y, cardW - 80, box2H, 20);
  ctx.fill();

  ctx.strokeStyle = '#e11d48';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#f43f5e';
  ctx.beginPath();
  ctx.roundRect(cardX + 40, box2Y, 8, box2H, [20, 0, 0, 20]);
  ctx.fill();

  ctx.fillStyle = '#f43f5e';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('💀 The Reality:', cardX + 65, box2Y + 45);

  ctx.fillStyle = '#f1f5f9';
  ctx.font = 'bold 28px sans-serif';
  const punchText = plan.memePunchline || plan.summary;
  const pLines = wrapText(ctx, `"${punchText}"`, cardW - 150);
  let py = box2Y + 95;
  for (const pl of pLines.slice(0, 3)) {
    ctx.fillText(pl, cardX + 65, py);
    py += 40;
  }

  // 7. Stat Banner (Indigo Accent)
  curY = box2Y + box2H + 25;
  ctx.fillStyle = 'rgba(99, 102, 241, 0.12)';
  ctx.beginPath();
  ctx.roundRect(cardX + 40, curY, cardW - 80, 60, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(99, 102, 241, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#a5b4fc';
  ctx.font = 'bold 20px sans-serif';
  const statText =
    plan.memeStat || '📊 89% of devs agree: This meeting could have been a silent git commit 💬';
  ctx.fillText(statText.slice(0, 64), cardX + 65, curY + 38);

  // 8. Reddit Interaction Bar
  curY += 90;
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.roundRect(cardX + 40, curY, 190, 48, 24);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('▲ 24.8k ▼', cardX + 75, curY + 31);

  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.roundRect(cardX + 250, curY, 210, 48, 24);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('💬 842 comments', cardX + 275, curY + 31);

  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.roundRect(cardX + 480, curY, 150, 48, 24);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('↗️ Share', cardX + 515, curY + 31);

  // 9. Footer
  curY += 95;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('@officeseghartak97', width / 2, curY);

  ctx.fillStyle = '#64748b';
  ctx.font = '19px sans-serif';
  ctx.fillText('Daily Tech Humor & AI News For Your Commute 🚇', width / 2, curY + 28);

  fs.writeFileSync(outputPath, canvas.toBuffer('image/png'));
  console.log(`Meme card rendered at: ${outputPath}`);
}

// ---------------------------------------------------------
// 4. Generate Voiceover Audio
// ---------------------------------------------------------
async function generateVoiceover(script: string, outputDir: string): Promise<string> {
  console.log(`Generating AI voiceover via ${VOICE_NAME}...`);
  const tts = new MsEdgeTTS();
  await tts.setMetadata(VOICE_NAME, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  const res = await tts.toFile(outputDir, script);
  return res.audioFilePath;
}

// Helper to reliably determine audio duration via ffprobe or ffmpeg
function getAudioDuration(audioPath: string, fallbackSec: number = 20.0): number {
  try {
    const durOut = execSync(`ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${audioPath}"`, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const parsed = parseFloat(durOut.trim());
    if (!isNaN(parsed) && parsed > 0) return parsed;
  } catch {}

  try {
    const ffmpegOut = execSync(`ffmpeg -i "${audioPath}" 2>&1 || true`, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const match = ffmpegOut.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
    if (match) {
      const hours = parseFloat(match[1]);
      const minutes = parseFloat(match[2]);
      const seconds = parseFloat(match[3]);
      const dur = hours * 3600 + minutes * 60 + seconds;
      if (!isNaN(dur) && dur > 0) return dur;
    }
  } catch {}

  console.warn(`[Audio] Warning: Could not detect exact duration via ffprobe/ffmpeg for ${audioPath}. Using fallback ${fallbackSec}s.`);
  return fallbackSec;
}

// ---------------------------------------------------------
// 5. Render Multi-Scene Animated Video with FFmpeg
// ---------------------------------------------------------
async function renderAnimatedTechVideo(sceneImages: string[], audioPath: string, outputVideoPath: string): Promise<void> {
  console.log("Composing multi-scene animated Tech Reel with Ken Burns motion & progress bar...");
  const tmpDir = '/tmp';

  const totalDuration = getAudioDuration(audioPath, 20.0);
  const sceneDur = totalDuration / sceneImages.length;
  const fps = 30;
  const framesPerScene = Math.ceil(sceneDur * fps);

  console.log(`Total duration: ${totalDuration.toFixed(1)}s (${sceneDur.toFixed(1)}s per scene)`);

  const clipPaths: string[] = [];
  const motions = [
    `zoompan=z='min(zoom+0.0012,1.2)':d=${framesPerScene}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps}`,
    `zoompan=z='max(1.15-0.0012*on,1.0)':d=${framesPerScene}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps}`,
    `zoompan=z='min(zoom+0.001,1.15)':d=${framesPerScene}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps}`
  ];

  for (let i = 0; i < sceneImages.length; i++) {
    const clipFile = path.join(tmpDir, `tech-clip-${i}-${Date.now()}.mp4`);
    const cmd = `ffmpeg -y -loop 1 -i "${sceneImages[i]}" -vf "${motions[i]}" -t ${sceneDur} -c:v libx264 -pix_fmt yuv420p "${clipFile}"`;
    execSync(cmd, { stdio: 'inherit' });
    clipPaths.push(clipFile);
  }

  const concatFile = path.join(tmpDir, `tech-concat-${Date.now()}.txt`);
  fs.writeFileSync(concatFile, clipPaths.map(p => `file '${p}'`).join('\n'));

  // Stitch clips + merge audio + add animated cyan progress bar
  const concatCmd = `ffmpeg -y -f concat -safe 0 -i "${concatFile}" -i "${audioPath}" -vf "drawbox=x=0:y=1908:w=iw*t/${totalDuration}:h=12:color=0x38bdf8@0.9:t=fill" -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 30 -g 60 -b:v 5000k -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart -shortest "${outputVideoPath}"`;
  execSync(concatCmd, { stdio: 'inherit' });

  try {
    clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
    if (fs.existsSync(concatFile)) fs.unlinkSync(concatFile);
  } catch (_) {}

  const stats = fs.statSync(outputVideoPath);
  console.log(`Animated Tech Reel produced (${(stats.size / 1024 / 1024).toFixed(2)} MB): ${outputVideoPath}`);
}

// ---------------------------------------------------------
// 5b. Render 100% Prompt-based AI Video (Google Veo 3.1 Lite)
// ---------------------------------------------------------
async function renderPromptBasedAITechVideo(
  plan: ContentPlan,
  audioPath: string,
  outputVideoPath: string,
  tmpDir: string
): Promise<boolean> {
  const registry = new AIVideoProviderRegistry();
  const available = registry.getAvailableProviders();

  if (available.length === 0) {
    console.log('[Tech Reel] No external AI video provider configured. Using fallback canvas renderer.');
    return false;
  }

  const primary = available[0];
  console.log(`\n============================================================`);
  console.log(`   🎬 100% PROMPT-BASED AI TECH REEL: ${primary.name}`);
  console.log(`   Model: Google Veo 3.1 Lite (veo-3.1-lite-generate-001)`);
  console.log(`============================================================\n`);

  const totalDuration = getAudioDuration(audioPath, 24.0);
  const sceneDur = Math.ceil(totalDuration / 3);

  const defaultPrompts = [
    `Cinematic 3D animation of a futuristic holographic AI neural network glowing in cyan and neon blue, modern glass tech headquarters at night, 9:16 vertical smartphone format, 4K ray-traced lighting, smooth forward camera pan, ${plan.headline}`,
    `Cinematic 3D animation of modern software developers collaborating in an illuminated Silicon Valley office with floating code algorithms and holographic data streams, depth of field, neon accents, ${plan.summary.slice(0, 80)}`,
    `Cinematic 3D animation of an illuminated futuristic smartphone floating in a glowing modern city skyline, displaying AI notifications, cinematic depth of field, sleek lighting, 9:16 vertical format`,
  ];

  const prompts = plan.scenePrompts && plan.scenePrompts.length >= 3 ? plan.scenePrompts : defaultPrompts;
  const clipPaths: string[] = [];
  const dummyBible: any = {
    consistentPromptPrefix: 'Cinematic 3D modern tech visualization, futuristic neon lighting, ray-traced reflections, 9:16 vertical smartphone format',
    storyTheme: 'Modern Technology & AI News',
    artStyle: '3D Pixar and Unreal Engine 5 tech style',
    characters: [],
  };

  try {
    for (let i = 0; i < 3; i++) {
      console.log(`[Tech Reel - AI Video] Generating Scene ${i + 1}/3 via ${primary.name}...`);
      console.log(`Prompt: "${prompts[i]}"`);

      const req: VideoGenerationRequest = {
        sceneIndex: i,
        prompt: prompts[i],
        negativePrompt: 'photorealistic human face, distorted, blurry, low quality, shaky camera, 2D flat, watermark',
        characterBible: dummyBible,
        durationSec: sceneDur,
        aspectRatio: '9:16',
      };

      const result = await primary.generateSceneVideo(req, tmpDir);
      clipPaths.push(result.localPath);
    }

    // Transcribe with Whisper for exact word-level kinetic subtitles
    const whisper = new WhisperAligner();
    let words: WhisperWordTiming[] = [];
    try {
      const wRes = await whisper.transcribeAudio(audioPath);
      words = wRes.words;
    } catch (e: any) {
      console.warn('[Tech Reel - Whisper] Note:', e.message);
    }

    console.log('[Tech Reel] Assembling final 100% AI video Reel with Remotion Kinetic Subtitles & Progress Bar...');
    try {
      const remotion = new RemotionReelRenderer();
      await remotion.renderReel({
        videoClips: clipPaths,
        audioPath,
        words,
        headline: plan.headline,
        channelName: '@officeseghartak97',
        accentColor: '#38BDF8',
      }, outputVideoPath, totalDuration);
    } catch (remotionErr: any) {
      console.warn('[Tech Reel - Remotion] Fallback to FFmpeg:', remotionErr.message);
      const concatFile = path.join(tmpDir, `tech-ai-concat-${Date.now()}.txt`);
      fs.writeFileSync(concatFile, clipPaths.map(p => `file '${p}'`).join('\n'));

      const concatCmd = `ffmpeg -y -f concat -safe 0 -i "${concatFile}" -i "${audioPath}" -map 0:v:0 -map 1:a:0 -vf "drawbox=x=0:y=1908:w='max(1,min(iw,iw*t/${totalDuration.toFixed(2)}))':h=12:color=0x38bdf8@0.9:t=fill" -c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p -r 30 -g 60 -b:v 5000k -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart -shortest "${outputVideoPath}"`;
      execSync(concatCmd, { stdio: 'inherit' });
      if (fs.existsSync(concatFile)) fs.unlinkSync(concatFile);
    }

    try {
      clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
    } catch (_) {}

    return true;
  } catch (err: any) {
    console.warn(`[Tech Reel] Prompt-based AI video generation failed: ${err.message}. Falling back to animated canvas.`);
    clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
    return false;
  }
}

// ---------------------------------------------------------
// 6. Host Asset via GitHub Releases
// ---------------------------------------------------------
async function hostAssetOnGitHub(filePath: string, title: string): Promise<string> {
  console.log("Hosting asset on GitHub Releases...");
  const tag = `post-${Date.now()}`;
  const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';
  const fileName = path.basename(filePath);

  const cmd = `gh release create "${tag}" "${filePath}" --title "${title}" --notes "Automated daily content asset" -R "${repo}"`;
  execSync(cmd, { stdio: 'inherit' });

  return `https://github.com/${repo}/releases/download/${tag}/${fileName}`;
}

// ---------------------------------------------------------
// 7. Publish to Instagram & Facebook Page
// ---------------------------------------------------------
async function publishToSocialMedia(plan: ContentPlan, mediaUrl: string) {
  if (!IG_ACCESS_TOKEN || !IG_USER_ID) {
    console.log("Instagram credentials not set. Running in dry run mode.");
    return;
  }

  const fullCaption = `${plan.headline}\n\n${plan.caption}\n\n${plan.hashtags}`;

  if (plan.contentType === 'IMAGE_MEME') {
    // ----------------- IMAGE MEME POSTING -----------------
    console.log("Publishing Image Meme to Instagram...");
    const containerRes = await axios.post(`https://graph.facebook.com/v22.0/${IG_USER_ID}/media`, {
      image_url: mediaUrl,
      caption: fullCaption,
      access_token: IG_ACCESS_TOKEN
    });

    const creationId = containerRes.data.id;
    console.log(`Image container created: ${creationId}. Waiting for Meta crawler to finish ingest...`);

    let published = false;
    let pubRes: any = null;
    let attempts = 0;

    while (!published && attempts < 15) {
      attempts++;
      await new Promise(r => setTimeout(r, 4000));
      try {
        pubRes = await axios.post(`https://graph.facebook.com/v22.0/${IG_USER_ID}/media_publish`, {
          creation_id: creationId,
          access_token: IG_ACCESS_TOKEN
        });
        published = true;
        console.log(`Successfully published Image Meme to Instagram! Post ID: ${pubRes.data.id}`);
      } catch (pubErr: any) {
        const subcode = pubErr.response?.data?.error?.error_subcode;
        const msg = pubErr.response?.data?.error?.message;
        if (subcode === 2207027 || msg?.includes('not ready')) {
          console.log(`Media container ${creationId} still being processed by Meta crawler (attempt ${attempts}/15). Waiting...`);
        } else {
          throw pubErr;
        }
      }
    }

    if (!published || !pubRes) {
      throw new Error(`Failed to publish image container ${creationId} after multiple attempts.`);
    }

    let liveUrl = '';
    try {
      const pRes = await axios.get(`https://graph.facebook.com/v22.0/${pubRes.data.id}`, {
        params: { fields: 'permalink', access_token: IG_ACCESS_TOKEN }
      });
      if (pRes.data?.permalink) {
        liveUrl = pRes.data.permalink;
        console.log(`Live Post URL: ${liveUrl}`);
      }
    } catch (_) {}

    // Facebook Cross-post (Photos)
    if (FB_PAGE_ID && IG_ACCESS_TOKEN) {
      await FacebookPagePublisher.publishPhoto(FB_PAGE_ID, IG_ACCESS_TOKEN, mediaUrl, fullCaption);
    }
    return liveUrl;
  } else {
    // ----------------- VIDEO REEL POSTING -----------------
    console.log("Publishing Reel to Instagram...");
    const containerRes = await axios.post(`https://graph.facebook.com/v22.0/${IG_USER_ID}/media`, {
      media_type: 'REELS',
      video_url: mediaUrl,
      caption: fullCaption,
      share_to_feed: true,
      access_token: IG_ACCESS_TOKEN
    });

    const creationId = containerRes.data.id;
    console.log("Reel Container created:", creationId);

    let isReady = false;
    let attempts = 0;
    while (!isReady && attempts < 30) {
      attempts++;
      await new Promise(r => setTimeout(r, 5000));
      const statusRes = await axios.get(`https://graph.facebook.com/v22.0/${creationId}`, {
        params: { fields: 'status_code,status', access_token: IG_ACCESS_TOKEN }
      });
      const st = statusRes.data.status_code;
      console.log(`Processing Reel (attempt ${attempts}): ${st}`);
      if (st === 'FINISHED') isReady = true;
      else if (st === 'ERROR') throw new Error("Reel processing failed on Meta.");
    }

    const pubRes = await axios.post(`https://graph.facebook.com/v22.0/${IG_USER_ID}/media_publish`, {
      creation_id: creationId,
      access_token: IG_ACCESS_TOKEN
    });
    console.log(`Successfully published Reel to Instagram! Post ID: ${pubRes.data.id}`);

    let liveUrl = '';
    try {
      const pRes = await axios.get(`https://graph.facebook.com/v22.0/${pubRes.data.id}`, {
        params: { fields: 'permalink', access_token: IG_ACCESS_TOKEN }
      });
      if (pRes.data?.permalink) {
        liveUrl = pRes.data.permalink;
        console.log(`Live Reel URL: ${liveUrl}`);
      }
    } catch (_) {}

    // Facebook Cross-post (Videos)
    if (FB_PAGE_ID && IG_ACCESS_TOKEN) {
      await FacebookPagePublisher.publishVideo(
        FB_PAGE_ID,
        IG_ACCESS_TOKEN,
        mediaUrl,
        plan.headline,
        fullCaption
      );
    }
    return liveUrl;
  }
}

// ---------------------------------------------------------
// Helper: Save Tech Run Markdown Log
// ---------------------------------------------------------
function saveTechRunMarkdown(plan: ContentPlan, mediaUrl: string, liveUrl?: string, engineMode?: string) {
  const mdPath = path.resolve('reports/LATEST_TECH_RUN.md');
  const bulletLines = (plan.bulletPoints || []).map((bp: string, i: number) => `${i + 1}. ${bp}`).join('\n');
  const bulletBullets = (plan.bulletPoints || []).map((b: string) => `• ${b}`).join('\n');

  const md = `# ⚡ Latest Tech & Meme Run (@officeseghartak97)
*Generated: ${new Date().toLocaleString()}*

---

## 🚀 Post Overview
- **Headline**: ${plan.headline}
- **Format**: \`${plan.contentType}\`
- **Engine Mode**: ${engineMode || (plan.contentType === 'IMAGE_MEME' ? 'High-Res Portrait Meme Card (1080x1350)' : 'AI Video')}
- **Summary**: ${plan.summary}
- **Live Instagram Post**: ${liveUrl ? `[Watch on Instagram](${liveUrl})` : 'Published to Meta API'}
- **Media CDN Link**: [Download Asset](${mediaUrl})

---

## 📝 Script / Narration
> "${plan.script || plan.summary}"

---

${plan.contentType === 'IMAGE_MEME' ? `## 🎭 Meme Details
- **Setup**: "${plan.memeSetup || ''}"
- **Punchline**: "${plan.memePunchline || ''}"
` : `## 💡 Key Bullet Points & Scene Takeaways
${bulletLines}
`}

---

## 🏷️ Caption & Hashtags
\`\`\`
${plan.headline}

${bulletBullets}

${plan.hashtags}
\`\`\`

---
*Generated autonomously by Office Se Ghar Tak Tech Agent.*
`;
  fs.writeFileSync(mdPath, md);
  console.log(`Updated Markdown run log: ${mdPath}`);
}

// ---------------------------------------------------------
// Sub-Pipelines: Meme & Video Post Processors
// ---------------------------------------------------------
async function processMemePost(forcedPlan?: ContentPlan, tmpDir = '/tmp'): Promise<void> {
  const memeCardPath = path.join(tmpDir, `meme-${Date.now()}.png`);
  try {
    const plan = forcedPlan || (await planDailyContent('IMAGE_MEME'));
    console.log(`\n[Meme Engine] Headline: ${plan.headline}`);
    renderMemeCard(plan, memeCardPath);
    const publicUrl = await hostAssetOnGitHub(memeCardPath, plan.headline);
    const liveUrl = await publishToSocialMedia(plan, publicUrl);
    saveTechRunMarkdown(plan, publicUrl, liveUrl);

    // Update Live Revenue & Monetization Dashboard
    const tracker = new MonetizationTracker();
    tracker.generateRevenueDashboard();

    console.log('[Meme Engine] ✓ Tech Image Meme published successfully!\n');
  } finally {
    try {
      if (fs.existsSync(memeCardPath)) fs.unlinkSync(memeCardPath);
    } catch (_) {}
  }
}

async function processVideoPost(forcedPlan?: ContentPlan, tmpDir = '/tmp'): Promise<void> {
  const videoPath = path.join(tmpDir, `tech-animated-reel-${Date.now()}.mp4`);
  let sceneImages: string[] = [];
  try {
    const plan = forcedPlan || (await planDailyContent('REEL_NEWS'));
    console.log(`\n[Video Engine] Headline: ${plan.headline}`);
    const audioPath = await generateVoiceover(plan.script || plan.summary, tmpDir);
    const aiVideoSuccess = await renderPromptBasedAITechVideo(plan, audioPath, videoPath, tmpDir);
    let engineMode = '100% Prompt-based Google Veo 3.1 Lite AI Video';

    if (!aiVideoSuccess) {
      engineMode = 'Animated Dynamic 2D Canvas with Ken Burns motion';
      sceneImages = renderTechReelScenes(plan, tmpDir);
      await renderAnimatedTechVideo(sceneImages, audioPath, videoPath);
    }

    const publicUrl = await hostAssetOnGitHub(videoPath, plan.headline);
    const liveUrl = await publishToSocialMedia(plan, publicUrl);
    saveTechRunMarkdown(plan, publicUrl, liveUrl, engineMode);

    // Multi-Platform Syndication: YouTube Shorts
    const ytPublisher = new YouTubeShortsPublisher();
    await ytPublisher.uploadShort({
      videoPath,
      title: plan.headline,
      description: `${plan.headline}\n\n${plan.summary}\n\n${plan.hashtags}`,
      tags: ['TechNews', 'AI', 'DeveloperHumor', 'Shorts'],
      channelType: 'TECH',
    });

    // Update Live Revenue & Monetization Dashboard
    const tracker = new MonetizationTracker();
    tracker.generateRevenueDashboard();

    console.log('[Video Engine] ✓ AI Tech Video Reel published successfully!\n');
  } finally {
    try {
      sceneImages.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
    } catch (_) {}
  }
}

// ---------------------------------------------------------
// Main Pipeline
// ---------------------------------------------------------
async function main() {
  const tmpDir = '/tmp';
  const args = process.argv.slice(2);
  const formatArg = args.find(a => a.startsWith('--format='))?.split('=')[1]?.toUpperCase();
  const envFormat = process.env.POST_FORMAT?.toUpperCase();
  const requestedFormat = formatArg || envFormat || 'AUTO';

  console.log(`\n============================================================`);
  console.log(`   🚇 OFFICE SE GHAR TAK: AUTOMATED CONTENT PIPELINE`);
  console.log(`   Format Mode: ${requestedFormat}`);
  console.log(`============================================================\n`);

  try {
    if (requestedFormat === 'BOTH') {
      console.log('>>> [Step 1/2] Generating & Publishing Reddit Tech Image Meme...');
      await processMemePost(undefined, tmpDir);

      console.log('>>> [Step 2/2] Generating & Publishing 100% AI Tech Video Reel...');
      await processVideoPost(undefined, tmpDir);
    } else if (requestedFormat === 'MEME' || requestedFormat === 'IMAGE') {
      await processMemePost(undefined, tmpDir);
    } else if (requestedFormat === 'VIDEO' || requestedFormat === 'REEL') {
      await processVideoPost(undefined, tmpDir);
    } else {
      // AUTO mode based on daily commute time:
      // If UTC hour < 10 (Morning Commute: ~9:00 AM IST) -> Tech Image Meme
      // If UTC hour >= 10 (Evening Commute: ~6:30 PM IST) -> AI Tech Video Reel
      const utcHour = new Date().getUTCHours();
      if (utcHour < 10) {
        console.log(`[Commute Schedule] Morning Commute detected (${utcHour}:00 UTC). Posting Tech Image Meme.`);
        await processMemePost(undefined, tmpDir);
      } else {
        console.log(`[Commute Schedule] Evening Commute detected (${utcHour}:00 UTC). Posting AI Tech Video Reel.`);
        await processVideoPost(undefined, tmpDir);
      }
    }

    console.log('\nDaily agent run completed successfully!');
  } catch (err: any) {
    console.error('Error running agent:', err.response?.data || err.message);
    process.exit(1);
  }
}

main();
