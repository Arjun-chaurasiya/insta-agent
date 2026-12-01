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
const POST_TYPE = (process.env.POST_TYPE || 'REEL').toUpperCase();
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const VOICE_NAME = process.env.VOICE_NAME || 'en-US-ChristopherNeural';

if (!GEMINI_API_KEY) {
  console.error("Error: GEMINI_API_KEY is not set in environment variables.");
  process.exit(1);
}

interface NewsData {
  headline: string;
  summary: string;
  script?: string;
  bulletPoints?: string[];
  caption: string;
  hashtags: string;
}

// ---------------------------------------------------------
// 1. Fetch AI News & Script using Gemini
// ---------------------------------------------------------
async function fetchNewsContent(): Promise<NewsData> {
  console.log(`Fetching today's top tech news from Gemini (${MODEL_NAME})...`);

  const prompt = `You are a viral social media tech journalist creating content for the Instagram account 'Office Se Ghar Tak' (@officeseghartak97).
Create today's most important and exciting AI / technology breakthrough story formatted for a 20-second vertical Instagram Reel.

Return valid JSON with exactly these keys:
{
  "headline": "Punchy, catchy title (max 7 words)",
  "summary": "2 clear sentences explaining the breakthrough and why it matters",
  "script": "Conversational spoken voiceover script (35 to 45 words). Enthusiastic, informative, and engaging. Avoid emojis in script.",
  "bulletPoints": [
    "Key takeaway 1 (max 8 words)",
    "Key takeaway 2 (max 8 words)",
    "Key takeaway 3 (max 8 words)"
  ],
  "caption": "Engaging caption hook and breakdown for Instagram",
  "hashtags": "#OfficeSeGharTak #DailyTech #AI #ArtificialIntelligence #TechNews"
}`;

  const response = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${GEMINI_API_KEY}`,
    {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    }
  );

  const text = response.data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Failed to generate news content from Gemini.");

  const parsed = JSON.parse(text);
  return {
    headline: parsed.headline || "Today's Top AI Breakthrough",
    summary: parsed.summary || "",
    script: parsed.script || parsed.summary,
    bulletPoints: Array.isArray(parsed.bulletPoints) ? parsed.bulletPoints.slice(0, 3) : [],
    caption: parsed.caption || `${parsed.headline}\n\n${parsed.summary}`,
    hashtags: parsed.hashtags || "#DailyNews #TechNews #AI"
  };
}

// ---------------------------------------------------------
// 2. Generate Voiceover Audio using Edge TTS
// ---------------------------------------------------------
async function generateVoiceover(script: string, outputDir: string): Promise<string> {
  console.log(`Generating AI voiceover using ${VOICE_NAME}...`);
  const tts = new MsEdgeTTS();
  await tts.setMetadata(VOICE_NAME, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  
  const result = await tts.toFile(outputDir, script);
  console.log(`Voiceover audio saved to: ${result.audioFilePath}`);
  return result.audioFilePath;
}

// ---------------------------------------------------------
// 3. Render 1080x1920 Vertical Graphic Card with Canvas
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

function renderVisualCard(news: NewsData, outputPath: string) {
  console.log("Rendering 1080x1920 vertical graphic card...");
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

  // Top Badge: "OFFICE SE GHAR TAK • DAILY AI"
  const badgeY = 160;
  ctx.fillStyle = '#6366f1';
  ctx.beginPath();
  ctx.roundRect(140, badgeY, 800, 76, 38);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 32px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('⚡ OFFICE SE GHAR TAK | DAILY AI UPDATE', width / 2, badgeY + 50);

  // Main Card Container (Glassmorphic look)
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

  // Category Tag inside card
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('BREAKING TECH NEWS', cardX + 60, cardY + 90);

  // Date Tag
  const dateStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  ctx.fillStyle = '#94a3b8';
  ctx.font = '24px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(dateStr, cardX + cardWidth - 60, cardY + 90);

  // Headline
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 60px sans-serif';
  ctx.textAlign = 'left';
  const headlineLines = wrapText(ctx, news.headline, cardWidth - 120);
  let textY = cardY + 180;
  for (const line of headlineLines.slice(0, 4)) {
    ctx.fillText(line, cardX + 60, textY);
    textY += 75;
  }

  // Divider Line
  textY += 20;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX + 60, textY);
  ctx.lineTo(cardX + cardWidth - 60, textY);
  ctx.stroke();
  textY += 60;

  // Key Bullet Points
  if (news.bulletPoints && news.bulletPoints.length > 0) {
    const icons = ['01', '02', '03'];
    news.bulletPoints.forEach((point, i) => {
      const bulletBoxY = textY;
      
      // Number Tag Box
      ctx.fillStyle = 'rgba(99, 102, 241, 0.25)';
      ctx.beginPath();
      ctx.roundRect(cardX + 60, bulletBoxY, 68, 68, 18);
      ctx.fill();

      ctx.fillStyle = '#a5b4fc';
      ctx.font = 'bold 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(icons[i] || `${i + 1}`, cardX + 60 + 34, bulletBoxY + 45);

      // Bullet Point Text
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '34px sans-serif';
      ctx.textAlign = 'left';
      const pointLines = wrapText(ctx, point, cardWidth - 230);
      let pointLineY = bulletBoxY + 46;
      for (const pline of pointLines.slice(0, 2)) {
        ctx.fillText(pline, cardX + 150, pointLineY);
        pointLineY += 46;
      }

      textY += Math.max(90, pointLines.length * 46 + 40);
    });
  }

  // Summary quote section at bottom of card
  if (news.summary) {
    const summaryBoxY = cardY + cardHeight - 340;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.beginPath();
    ctx.roundRect(cardX + 50, summaryBoxY, cardWidth - 100, 280, 28);
    ctx.fill();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'italic 30px sans-serif';
    ctx.textAlign = 'left';
    const sumLines = wrapText(ctx, `"${news.summary}"`, cardWidth - 160);
    let sumY = summaryBoxY + 60;
    for (const sline of sumLines.slice(0, 5)) {
      ctx.fillText(sline, cardX + 80, sumY);
      sumY += 44;
    }
  }

  // Bottom Branding Bar
  const footerY = 1680;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('@officeseghartak97', width / 2, footerY);

  // Sound reminder badge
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
  console.log(`Visual card generated at: ${outputPath}`);
}

// ---------------------------------------------------------
// 4. Render MP4 Reel Video with FFmpeg
// ---------------------------------------------------------
async function renderReelVideo(cardImagePath: string, audioPath: string, outputVideoPath: string): Promise<void> {
  console.log("Encoding 1080x1920 vertical Reel video via FFmpeg (44.1kHz stereo AAC + FastStart)...");
  
  const ffmpegCmd = `ffmpeg -y -loop 1 -i "${cardImagePath}" -i "${audioPath}" -c:v libx264 -tune stillimage -pix_fmt yuv420p -r 30 -g 60 -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart -shortest "${outputVideoPath}"`;
  execSync(ffmpegCmd, { stdio: 'inherit' });

  if (!fs.existsSync(outputVideoPath)) {
    throw new Error("FFmpeg failed to produce the video file.");
  }
  const stats = fs.statSync(outputVideoPath);
  console.log(`Reel video produced successfully (${(stats.size / 1024 / 1024).toFixed(2)} MB): ${outputVideoPath}`);
}

// ---------------------------------------------------------
// 5. Host Video via GitHub Releases for Meta API Access
// ---------------------------------------------------------
async function hostVideoOnGitHub(videoPath: string): Promise<string> {
  console.log("Hosting video on GitHub Releases for Meta Graph API access...");
  const tag = `reel-${Date.now()}`;
  const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';
  const fileName = path.basename(videoPath);

  const releaseCmd = `gh release create "${tag}" "${videoPath}" --title "Daily Reel - ${new Date().toISOString().split('T')[0]}" --notes "Autonomous daily Instagram Reel video asset" -R "${repo}"`;
  execSync(releaseCmd, { stdio: 'inherit' });

  const publicUrl = `https://github.com/${repo}/releases/download/${tag}/${fileName}`;
  console.log(`Public video URL ready: ${publicUrl}`);
  return publicUrl;
}

// ---------------------------------------------------------
// 6. Publish Reel to Instagram via Meta Graph API v22.0
// ---------------------------------------------------------
async function postReelToInstagram(videoUrl: string, caption: string) {
  if (!IG_ACCESS_TOKEN || !IG_USER_ID) {
    console.log("Instagram credentials not configured. Dry run mode:");
    console.log("Reel Video URL:", videoUrl);
    console.log("Caption:\n", caption);
    return;
  }

  console.log("Publishing Reel to Instagram Business Account...");

  // Step 1: Initialize Reel media container
  const containerRes = await axios.post(`https://graph.facebook.com/v22.0/${IG_USER_ID}/media`, {
    media_type: 'REELS',
    video_url: videoUrl,
    caption: caption,
    share_to_feed: true,
    access_token: IG_ACCESS_TOKEN
  });

  const creationId = containerRes.data.id;
  console.log("Reel Container created:", creationId);

  // Step 2: Poll status until processing is FINISHED
  console.log("Waiting for Meta to process Reel video...");
  let isReady = false;
  let attempts = 0;
  const maxAttempts = 30; // 2.5 minutes maximum

  while (!isReady && attempts < maxAttempts) {
    attempts++;
    await new Promise((resolve) => setTimeout(resolve, 5000));

    const statusRes = await axios.get(`https://graph.facebook.com/v22.0/${creationId}`, {
      params: {
        fields: 'status_code,status',
        access_token: IG_ACCESS_TOKEN
      }
    });

    const statusCode = statusRes.data.status_code;
    console.log(`Processing status (attempt ${attempts}): ${statusCode}`);

    if (statusCode === 'FINISHED') {
      isReady = true;
    } else if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
      throw new Error(`Meta media processing failed with status: ${statusCode}`);
    }
  }

  if (!isReady) {
    throw new Error("Timed out waiting for Instagram to process the video container.");
  }

  // Step 3: Publish media container
  const publishRes = await axios.post(`https://graph.facebook.com/v22.0/${IG_USER_ID}/media_publish`, {
    creation_id: creationId,
    access_token: IG_ACCESS_TOKEN
  });

  const postId = publishRes.data.id;
  console.log("Successfully published Reel to Instagram! Post ID:", postId);

  // Fetch permalink
  try {
    const permalinkRes = await axios.get(`https://graph.facebook.com/v22.0/${postId}`, {
      params: { fields: 'permalink', access_token: IG_ACCESS_TOKEN }
    });
    if (permalinkRes.data?.permalink) {
      console.log(`Live Reel URL: ${permalinkRes.data.permalink}`);
    }
  } catch (err) {
    // Non-critical if permalink fetch fails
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
    const news = await fetchNewsContent();
    console.log(`\nHeadline: ${news.headline}`);
    console.log(`Summary: ${news.summary}`);
    console.log(`Voice Script: ${news.script}\n`);

    const caption = `${news.headline}\n\n${news.summary}\n\n${news.hashtags}`;

    if (POST_TYPE === 'IMAGE') {
      // Image posting mode
      renderVisualCard(news, cardPath);
      console.log("Posting as static image not implemented for local files yet. Using Reel mode.");
    }

    // Default: Reel posting mode
    renderVisualCard(news, cardPath);
    const audioPath = await generateVoiceover(news.script!, tmpDir);
    await renderReelVideo(cardPath, audioPath, videoPath);

    const videoUrl = await hostVideoOnGitHub(videoPath);
    await postReelToInstagram(videoUrl, caption);

    console.log("\nDaily Instagram Reel agent run completed successfully!");
  } catch (error: any) {
    console.error("Error running Instagram news agent:", error.response?.data || error.message);
    process.exit(1);
  } finally {
    // Cleanup temporary local files
    try {
      if (fs.existsSync(cardPath)) fs.unlinkSync(cardPath);
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
    } catch (_) {}
  }
}

main();
