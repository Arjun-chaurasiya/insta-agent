import axios from 'axios';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { AIVideoProviderRegistry, VideoGenerationRequest } from './story/ai-video-provider.js';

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
  // For Meme
  memeSetup?: string;
  memePunchline?: string;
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

function createFallbackContentPlan(): ContentPlan {
  return {
    contentType: 'REEL_NEWS',
    headline: 'AI Agents Transform Developer Workflows',
    summary: 'Autonomous AI coding systems and agentic workflows are accelerating software delivery across tech companies worldwide.',
    script: 'Autonomous AI coding systems are revolutionizing software engineering. From automated debugging to continuous deployment, AI agents are transforming how teams build software.',
    bulletPoints: [
      'Multi-agent coding loops',
      'Zero-human continuous deployment',
      'Next-gen developer productivity',
    ],
    scenePrompts: [
      'Cinematic 3D animation of a futuristic holographic AI neural network glowing in cyan and neon blue, modern glass tech headquarters at night, 9:16 vertical smartphone format, 4K ray-traced lighting, smooth forward camera pan, AI Agents Transform Developer Workflows',
      'Cinematic 3D animation of modern software developers collaborating in an illuminated Silicon Valley office with floating code algorithms and holographic data streams, depth of field, neon accents',
      'Cinematic 3D animation of an illuminated futuristic smartphone floating in a glowing modern city skyline, displaying AI notifications, cinematic depth of field, sleek lighting, 9:16 vertical format',
    ],
    caption: 'How autonomous AI coding agents are transforming developer workflows.\n\nFollow @officeseghartak97 for daily AI updates!',
    hashtags: '#OfficeSeGharTak #TechNews #AIAgents #Developers #TechLife',
  };
}

// ---------------------------------------------------------
// 1. Analyze Top 5 News & Decide Format (Meme vs Reel)
// ---------------------------------------------------------
async function planDailyContent(): Promise<ContentPlan> {
  console.log(`Analyzing today's top 5 tech news items with Gemini (${MODEL_NAME})...`);

  const prompt = `You are the lead content director for the viral social media channel 'Office Se Ghar Tak' (@officeseghartak97).
Your target audience: working professionals, tech workers, and commuters.

Step 1: Identify today's top 5 most important and buzzworthy tech & AI developments.
Step 2: Decide what format is best for today's post:
- If there is a relatable, funny, or ironical tech/workplace angle (e.g. AI replying to boss, corporate buzzwords, coder vs AI): choose "IMAGE_MEME".
- If there is a major technological breakthrough that needs an informative breakdown: choose "REEL_NEWS".

Return strictly valid JSON with these keys:
{
  "contentType": "REEL_NEWS" or "IMAGE_MEME",
  "headline": "Punchy title (max 7 words)",
  "summary": "2 sentences explaining the news or context",
  "script": "If REEL_NEWS: conversational 35-45 word voiceover script. If IMAGE_MEME: short 1-line voice commentary.",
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
  "memeSetup": "If IMAGE_MEME: relatable setup (e.g., 'When your manager asks if AI can finish the sprint by Friday:')",
  "memePunchline": "If IMAGE_MEME: witty punchline or response",
  "caption": "High-engagement caption with hook for Instagram & Facebook",
  "hashtags": "#OfficeSeGharTak #TechNews #CorporateHumor #AI #TechLife"
}`;

  try {
    const text = await callGeminiWithFallback(prompt);
    const p = JSON.parse(text);
    const contentType = p.contentType === 'IMAGE_MEME' ? 'IMAGE_MEME' : 'REEL_NEWS';

    return {
      contentType,
      headline: p.headline || "Today's Top Tech Update",
      summary: p.summary || '',
      script: p.script || p.summary,
      bulletPoints: Array.isArray(p.bulletPoints) ? p.bulletPoints.slice(0, 3) : [],
      scenePrompts: Array.isArray(p.scenePrompts) ? p.scenePrompts.slice(0, 3) : [],
      memeSetup: p.memeSetup,
      memePunchline: p.memePunchline,
      caption:
        p.caption ||
        `${p.headline}\n\n${p.summary}\n\n💬 What are your thoughts on this? Drop a comment below 👇\n\n📌 Save & share with your developer friends!\n\nFollow @officeseghartak97 for daily tech & AI updates.`,
      hashtags: p.hashtags || '#OfficeSeGharTak #DailyTech #AI',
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
  console.log("Rendering 1080x1350 portrait Meme card...");
  const width = 1080;
  const height = 1350;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // Background: Dark minimal slate
  ctx.fillStyle = '#0b0f19';
  ctx.fillRect(0, 0, width, height);

  // Top header pill
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.roundRect(140, 90, 800, 68, 34);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🔥 OFFICE SE GHAR TAK | TECH MEME OF THE DAY', width / 2, 136);

  // Meme Card Box
  const cardX = 80;
  const cardY = 200;
  const cardWidth = 920;
  const cardHeight = 980;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardWidth, cardHeight, 36);
  ctx.fill();

  ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Setup / Situation Box
  const setupY = cardY + 70;
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 32px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('POV:', width / 2, setupY);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 44px sans-serif';
  const setupLines = wrapText(ctx, plan.memeSetup || plan.headline, cardWidth - 140);
  let curY = setupY + 70;
  for (const sline of setupLines.slice(0, 3)) {
    ctx.fillText(sline, width / 2, curY);
    curY += 60;
  }

  // Divider
  curY += 30;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.beginPath();
  ctx.moveTo(cardX + 80, curY);
  ctx.lineTo(cardX + cardWidth - 80, curY);
  ctx.stroke();
  curY += 80;

  // Punchline Box
  ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
  ctx.beginPath();
  ctx.roundRect(cardX + 60, curY, cardWidth - 120, 320, 28);
  ctx.fill();

  ctx.strokeStyle = 'rgba(239, 68, 68, 0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#fca5a5';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText('THE REALITY:', width / 2, curY + 60);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic bold 40px sans-serif';
  const punchLines = wrapText(ctx, `"${plan.memePunchline || plan.summary}"`, cardWidth - 200);
  let pY = curY + 130;
  for (const pline of punchLines.slice(0, 3)) {
    ctx.fillText(pline, width / 2, pY);
    pY += 56;
  }

  // Footer branding
  const footerY = 1240;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('@officeseghartak97', width / 2, footerY);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '22px sans-serif';
  ctx.fillText('Daily Tech News & Office Humor For Your Commute', width / 2, footerY + 45);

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

    const concatFile = path.join(tmpDir, `tech-ai-concat-${Date.now()}.txt`);
    fs.writeFileSync(concatFile, clipPaths.map(p => `file '${p}'`).join('\n'));

    console.log('[Tech Reel] Assembling final 100% AI video Reel with audio & progress bar...');
    const concatCmd = `ffmpeg -y -f concat -safe 0 -i "${concatFile}" -i "${audioPath}" -vf "drawbox=x=0:y=1908:w=iw*t/${totalDuration}:h=12:color=0x38bdf8@0.9:t=fill" -c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p -r 30 -g 60 -b:v 5000k -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart -shortest "${outputVideoPath}"`;
    execSync(concatCmd, { stdio: 'inherit' });

    try {
      clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
      if (fs.existsSync(concatFile)) fs.unlinkSync(concatFile);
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

    // Facebook Cross-post
    if (FB_PAGE_ID) {
      console.log("Cross-posting Image Meme to Facebook Page...");
      try {
        const fbRes = await axios.post(`https://graph.facebook.com/v22.0/${FB_PAGE_ID}/photos`, {
          url: mediaUrl,
          caption: fullCaption,
          access_token: IG_ACCESS_TOKEN
        });
        console.log(`Cross-posted to Facebook Page! Photo ID: ${fbRes.data.id}`);
      } catch (fbErr: any) {
        console.log("Facebook cross-post note:", fbErr.response?.data?.error?.message || fbErr.message);
      }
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

    // Facebook Cross-post
    if (FB_PAGE_ID) {
      console.log("Cross-posting Video Reel to Facebook Page...");
      try {
        const fbRes = await axios.post(`https://graph.facebook.com/v22.0/${FB_PAGE_ID}/videos`, {
          file_url: mediaUrl,
          title: plan.headline,
          description: fullCaption,
          access_token: IG_ACCESS_TOKEN
        });
        console.log(`Cross-posted to Facebook Page! Video ID: ${fbRes.data.id}`);
      } catch (fbErr: any) {
        console.log("Facebook cross-post note:", fbErr.response?.data?.error?.message || fbErr.message);
      }
    }
    return liveUrl;
  }
}

// ---------------------------------------------------------
// Helper: Save Tech Run Markdown Log
// ---------------------------------------------------------
function saveTechRunMarkdown(plan: ContentPlan, mediaUrl: string, liveUrl?: string, engineMode?: string) {
  const mdPath = path.resolve('LATEST_TECH_RUN.md');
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
// Main Pipeline
// ---------------------------------------------------------
async function main() {
  const tmpDir = '/tmp';
  const memeCardPath = path.join(tmpDir, `meme-${Date.now()}.png`);
  const videoPath = path.join(tmpDir, `tech-animated-reel-${Date.now()}.mp4`);
  let sceneImages: string[] = [];

  try {
    const plan = await planDailyContent();
    console.log(`\nDecision: ${plan.contentType}`);
    console.log(`Headline: ${plan.headline}`);
    console.log(`Summary: ${plan.summary}\n`);

    if (plan.contentType === 'IMAGE_MEME') {
      renderMemeCard(plan, memeCardPath);
      const publicUrl = await hostAssetOnGitHub(memeCardPath, plan.headline);
      const liveUrl = await publishToSocialMedia(plan, publicUrl);
      saveTechRunMarkdown(plan, publicUrl, liveUrl);
    } else {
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
    }

    console.log("\nDaily agent run completed successfully!");
  } catch (err: any) {
    console.error("Error running agent:", err.response?.data || err.message);
    process.exit(1);
  } finally {
    try {
      sceneImages.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
      if (fs.existsSync(memeCardPath)) fs.unlinkSync(memeCardPath);
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
    } catch (_) {}
  }
}

main();
