import axios from 'axios';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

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
  // For Meme
  memeSetup?: string;
  memePunchline?: string;
  caption: string;
  hashtags: string;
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
  "memeSetup": "If IMAGE_MEME: relatable setup (e.g., 'When your manager asks if AI can finish the sprint by Friday:')",
  "memePunchline": "If IMAGE_MEME: witty punchline or response",
  "caption": "High-engagement caption with hook for Instagram & Facebook",
  "hashtags": "#OfficeSeGharTak #TechNews #CorporateHumor #AI #TechLife"
}`;

  const response = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${GEMINI_API_KEY}`,
    {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    }
  );

  const text = response.data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Failed to generate content plan from Gemini.");

  const p = JSON.parse(text);
  const contentType = p.contentType === 'IMAGE_MEME' ? 'IMAGE_MEME' : 'REEL_NEWS';

  return {
    contentType,
    headline: p.headline || "Today's Top Tech Update",
    summary: p.summary || "",
    script: p.script || p.summary,
    bulletPoints: Array.isArray(p.bulletPoints) ? p.bulletPoints.slice(0, 3) : [],
    memeSetup: p.memeSetup,
    memePunchline: p.memePunchline,
    caption: p.caption || `${p.headline}\n\n${p.summary}`,
    hashtags: p.hashtags || "#OfficeSeGharTak #DailyTech #AI"
  };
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
// 2. Render Vertical News Reel Card (1080x1920)
// ---------------------------------------------------------
function renderReelCard(plan: ContentPlan, outputPath: string) {
  console.log("Rendering 1080x1920 vertical Reel card...");
  const width = 1080;
  const height = 1920;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // Background gradient: Deep futuristic slate/navy
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#090d16');
  bgGrad.addColorStop(0.4, '#0e1626');
  bgGrad.addColorStop(1, '#05070d');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Ambient glow effects
  const glow1 = ctx.createRadialGradient(250, 400, 50, 250, 400, 450);
  glow1.addColorStop(0, 'rgba(99, 102, 241, 0.22)');
  glow1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(850, 1400, 50, 850, 1400, 500);
  glow2.addColorStop(0, 'rgba(14, 165, 233, 0.18)');
  glow2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Top Badge
  const badgeY = 160;
  ctx.fillStyle = '#6366f1';
  ctx.beginPath();
  ctx.roundRect(140, badgeY, 800, 76, 38);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 32px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('⚡ OFFICE SE GHAR TAK | DAILY TECH DIGEST', width / 2, badgeY + 50);

  // Main Card Container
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

  // Category & Date
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('BREAKING TECH NEWS', cardX + 60, cardY + 90);

  const dateStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  ctx.fillStyle = '#94a3b8';
  ctx.font = '24px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(dateStr, cardX + cardWidth - 60, cardY + 90);

  // Headline
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 58px sans-serif';
  ctx.textAlign = 'left';
  const headlineLines = wrapText(ctx, plan.headline, cardWidth - 120);
  let textY = cardY + 180;
  for (const line of headlineLines.slice(0, 3)) {
    ctx.fillText(line, cardX + 60, textY);
    textY += 75;
  }

  // Divider Line
  textY += 15;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX + 60, textY);
  ctx.lineTo(cardX + cardWidth - 60, textY);
  ctx.stroke();
  textY += 55;

  // Bullet points
  if (plan.bulletPoints && plan.bulletPoints.length > 0) {
    const tags = ['01', '02', '03'];
    plan.bulletPoints.forEach((point, i) => {
      const bulletBoxY = textY;
      ctx.fillStyle = 'rgba(99, 102, 241, 0.25)';
      ctx.beginPath();
      ctx.roundRect(cardX + 60, bulletBoxY, 68, 68, 18);
      ctx.fill();

      ctx.fillStyle = '#a5b4fc';
      ctx.font = 'bold 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tags[i] || `${i + 1}`, cardX + 60 + 34, bulletBoxY + 45);

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '32px sans-serif';
      ctx.textAlign = 'left';
      const pointLines = wrapText(ctx, point, cardWidth - 230);
      let pointLineY = bulletBoxY + 46;
      for (const pline of pointLines.slice(0, 2)) {
        ctx.fillText(pline, cardX + 150, pointLineY);
        pointLineY += 44;
      }
      textY += Math.max(85, pointLines.length * 44 + 35);
    });
  }

  // Summary quote
  if (plan.summary) {
    const summaryBoxY = cardY + cardHeight - 340;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.beginPath();
    ctx.roundRect(cardX + 50, summaryBoxY, cardWidth - 100, 280, 28);
    ctx.fill();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'italic 28px sans-serif';
    ctx.textAlign = 'left';
    const sumLines = wrapText(ctx, `"${plan.summary}"`, cardWidth - 160);
    let sumY = summaryBoxY + 60;
    for (const sline of sumLines.slice(0, 5)) {
      ctx.fillText(sline, cardX + 80, sumY);
      sumY += 42;
    }
  }

  // Footer Branding & Unmute Indicator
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

  fs.writeFileSync(outputPath, canvas.toBuffer('image/png'));
  console.log(`Reel card rendered at: ${outputPath}`);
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

// ---------------------------------------------------------
// 5. Render Video with FFmpeg
// ---------------------------------------------------------
async function renderReelVideo(cardPath: string, audioPath: string, videoPath: string): Promise<void> {
  console.log("Encoding 1080x1920 Reel video via FFmpeg (44.1kHz stereo AAC + FastStart)...");
  const cmd = `ffmpeg -y -loop 1 -i "${cardPath}" -i "${audioPath}" -c:v libx264 -tune stillimage -pix_fmt yuv420p -r 30 -g 60 -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart -shortest "${videoPath}"`;
  execSync(cmd, { stdio: 'inherit' });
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
    const pubRes = await axios.post(`https://graph.facebook.com/v22.0/${IG_USER_ID}/media_publish`, {
      creation_id: creationId,
      access_token: IG_ACCESS_TOKEN
    });
    console.log(`Successfully published Image Meme to Instagram! Post ID: ${pubRes.data.id}`);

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

    try {
      const pRes = await axios.get(`https://graph.facebook.com/v22.0/${pubRes.data.id}`, {
        params: { fields: 'permalink', access_token: IG_ACCESS_TOKEN }
      });
      if (pRes.data?.permalink) console.log(`Live Reel URL: ${pRes.data.permalink}`);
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
  }
}

// ---------------------------------------------------------
// Main Pipeline
// ---------------------------------------------------------
async function main() {
  const tmpDir = '/tmp';
  const cardPath = path.join(tmpDir, `card-${Date.now()}.png`);
  const videoPath = path.join(tmpDir, `reel-${Date.now()}.mp4`);

  try {
    const plan = await planDailyContent();
    console.log(`\nDecision: ${plan.contentType}`);
    console.log(`Headline: ${plan.headline}`);
    console.log(`Summary: ${plan.summary}\n`);

    if (plan.contentType === 'IMAGE_MEME') {
      renderMemeCard(plan, cardPath);
      const publicUrl = await hostAssetOnGitHub(cardPath, plan.headline);
      await publishToSocialMedia(plan, publicUrl);
    } else {
      renderReelCard(plan, cardPath);
      const audioPath = await generateVoiceover(plan.script || plan.summary, tmpDir);
      await renderReelVideo(cardPath, audioPath, videoPath);
      const publicUrl = await hostAssetOnGitHub(videoPath, plan.headline);
      await publishToSocialMedia(plan, publicUrl);
    }

    console.log("\nDaily agent run completed successfully!");
  } catch (err: any) {
    console.error("Error running agent:", err.response?.data || err.message);
    process.exit(1);
  } finally {
    try {
      if (fs.existsSync(cardPath)) fs.unlinkSync(cardPath);
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
    } catch (_) {}
  }
}

main();
