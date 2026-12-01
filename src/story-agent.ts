import axios from 'axios';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, GlobalFonts, loadImage, SKRSContext2D } from '@napi-rs/canvas';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const KAHANI_IG_USER_ID = process.env.KAHANI_IG_USER_ID || '17841414057516503';
const KAHANI_FB_PAGE_ID = process.env.KAHANI_FB_PAGE_ID || '1449002648300034';
const KAHANI_ACCESS_TOKEN = process.env.KAHANI_ACCESS_TOKEN;
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const HINDI_VOICE = process.env.HINDI_VOICE || 'hi-IN-SwaraNeural'; // Natural Hindi Female Storyteller

if (!GEMINI_API_KEY) {
  console.error("Error: GEMINI_API_KEY is not set.");
  process.exit(1);
}

// Register Hindi Devanagari Font
const fontPath = path.resolve('assets/fonts/NotoSansDevanagari.ttf');
if (fs.existsSync(fontPath)) {
  GlobalFonts.registerFromPath(fontPath, 'NotoSansDevanagari');
}

interface StoryItem {
  id: number;
  title: string;
  slug: string;
  description: string;
  authors: string;
  illustrators: string;
  imageUrl: string;
  publisher: string;
}

interface StoryScript {
  hindiTitle: string;
  narration: string;
  moral: string;
  caption: string;
  hashtags: string;
}

const POSTED_STORIES_FILE = path.resolve('posted_stories.json');

function getPostedStoryIds(): number[] {
  if (fs.existsSync(POSTED_STORIES_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(POSTED_STORIES_FILE, 'utf-8'));
    } catch {
      return [];
    }
  }
  return [];
}

function markStoryAsPosted(storyId: number) {
  const ids = getPostedStoryIds();
  if (!ids.includes(storyId)) {
    ids.push(storyId);
    fs.writeFileSync(POSTED_STORIES_FILE, JSON.stringify(ids, null, 2));
  }
}

// ---------------------------------------------------------
// 1. Fetch Top Rated Hindi Story from StoryWeaver API
// ---------------------------------------------------------
async function fetchStoryWeaverStory(): Promise<StoryItem> {
  console.log("Fetching top-rated Hindi stories from StoryWeaver API...");
  const postedIds = getPostedStoryIds();

  let selectedSummary: any = null;
  let page = 1;

  // Search through pages to find the first unposted story
  while (!selectedSummary && page <= 15) {
    const searchRes = await axios.get('https://storyweaver.org.in/api/v1/books-search', {
      params: {
        'languages[]': 'Hindi',
        sort: 'Most Liked',
        page: page,
        per_page: 20
      }
    });

    const stories = searchRes.data?.data || [];
    selectedSummary = stories.find((s: any) => !postedIds.includes(s.id));
    if (!selectedSummary) {
      page++;
    }
  }

  if (!selectedSummary) {
    console.log("Cycling from first story...");
    const fallbackRes = await axios.get('https://storyweaver.org.in/api/v1/books-search', {
      params: { 'languages[]': 'Hindi', sort: 'Most Liked', page: 1, per_page: 1 }
    });
    selectedSummary = fallbackRes.data?.data?.[0];
  }

  console.log(`Selected story: [${selectedSummary.id}] "${selectedSummary.title}" (slug: ${selectedSummary.slug})`);

  // Fetch full details of selected story
  const detailRes = await axios.get(`https://storyweaver.org.in/api/v1/stories/${selectedSummary.slug}`);
  const d = detailRes.data?.data;

  const authors = d.authors?.map((a: any) => a.name).join(', ') || 'Pratham Books';
  const illustrators = d.illustrators?.map((i: any) => i.name).join(', ') || 'StoryWeaver Artists';
  const sizes = d.coverImage?.sizes || [];
  const imageUrl = sizes.length > 0 ? sizes[sizes.length - 1].url : selectedSummary.coverImage?.sizes?.[0]?.url;

  return {
    id: d.id || selectedSummary.id,
    title: d.name || selectedSummary.title,
    slug: d.slug || selectedSummary.slug,
    description: d.description || selectedSummary.title,
    authors,
    illustrators,
    imageUrl,
    publisher: d.publisher?.name || 'Pratham Books'
  };
}

// ---------------------------------------------------------
// 2. Adapt Story for Instagram Reel with Gemini
// ---------------------------------------------------------
async function adaptStoryWithGemini(story: StoryItem): Promise<StoryScript> {
  console.log(`Adapting "${story.title}" into Hindi video narration via Gemini (${MODEL_NAME})...`);

  const prompt = `You are an award-winning Indian storyteller for the Instagram channel 'Kahani Ki Duniya' (@kahanikiduniya58).
Based on this children's illustrated story from StoryWeaver:
Title: ${story.title}
Synopsis: ${story.description}
Author: ${story.authors}
Illustrator: ${story.illustrators}

Create a captivating, heartwarming 30-second Hindi spoken story narration for an Instagram Reel.
Start with a charming hook, narrate the key adventurous moments, and conclude with an inspiring moral lesson for kids and parents.

Return strictly valid JSON with these keys:
{
  "hindiTitle": "कहानी का आकर्षक हिंदी शीर्षक",
  "narration": "Spoken storytelling narration in pure, emotional Hindi (50-60 words). Smooth flow for voiceover. No English words, no asterisks, no emojis.",
  "moral": "कहानी से क्या सीख मिलती है (एक प्रेरणादायक पंक्ति)",
  "caption": "Instagram caption in Hindi summarizing the story and moral",
  "hashtags": "#KahaniKiDuniya #HindiKahaniya #StoryWeaver #HindiStories #BalKahani #MoralStories #HindiAudio"
}`;

  const response = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${GEMINI_API_KEY}`,
    {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    }
  );

  const text = response.data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Failed to generate story script from Gemini.");

  const parsed = JSON.parse(text);
  return {
    hindiTitle: parsed.hindiTitle || story.title,
    narration: parsed.narration,
    moral: parsed.moral || "हर अच्छी सोच एक नई शुरुआत लाती है।",
    caption: parsed.caption || `${story.title}\n\n${story.description}`,
    hashtags: parsed.hashtags || "#KahaniKiDuniya #HindiStories #BalKahani"
  };
}

// ---------------------------------------------------------
// 3. Generate Hindi AI Voiceover
// ---------------------------------------------------------
async function generateHindiVoiceover(narration: string, outputDir: string): Promise<string> {
  console.log(`Generating Hindi voiceover using ${HINDI_VOICE}...`);
  const tts = new MsEdgeTTS();
  await tts.setMetadata(HINDI_VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

  const result = await tts.toFile(outputDir, narration);
  console.log(`Voiceover saved: ${result.audioFilePath}`);
  return result.audioFilePath;
}

// ---------------------------------------------------------
// 4. Render 1080x1920 Story Card with Canvas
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

async function renderStoryCard(story: StoryItem, script: StoryScript, outputPath: string): Promise<void> {
  console.log("Rendering 1080x1920 vertical story card...");
  const width = 1080;
  const height = 1920;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // Background: Warm mystical storytelling gradient (Amber & Charcoal)
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#1c1917');
  bgGrad.addColorStop(0.5, '#292524');
  bgGrad.addColorStop(1, '#0c0a09');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Top Pill Badge
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.roundRect(140, 130, 800, 76, 38);
  ctx.fill();

  ctx.fillStyle = '#000000';
  ctx.font = 'bold 34px NotoSansDevanagari, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('✨ कहानी की दुनिया | आज की शिक्षाप्रद कहानी', width / 2, 182);

  // Story Title in Hindi
  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 54px NotoSansDevanagari, sans-serif';
  ctx.fillText(script.hindiTitle, width / 2, 280);

  // Central Illustration Frame
  const imgX = 80;
  const imgY = 330;
  const imgW = 920;
  const imgH = 820;

  try {
    const img = await loadImage(story.imageUrl);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(imgX, imgY, imgW, imgH, 36);
    ctx.clip();
    ctx.drawImage(img, imgX, imgY, imgW, imgH);
    ctx.restore();

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(imgX, imgY, imgW, imgH, 36);
    ctx.stroke();
  } catch (imgErr) {
    console.log("Could not load original image, using fallback frame.");
  }

  // Attribution Credits (CC-BY 4.0 compliant)
  const credY = 1180;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.roundRect(imgX, credY, imgW, 70, 20);
  ctx.fill();

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '24px NotoSansDevanagari, sans-serif';
  ctx.textAlign = 'center';
  const creditText = `लेखक: ${story.authors} | चित्रकार: ${story.illustrators} | ${story.publisher} (CC-BY 4.0)`;
  ctx.fillText(creditText.slice(0, 70), width / 2, credY + 44);

  // Moral / सीख Box
  const moralY = 1280;
  ctx.fillStyle = 'rgba(245, 158, 11, 0.15)';
  ctx.beginPath();
  ctx.roundRect(imgX, moralY, imgW, 280, 32);
  ctx.fill();

  ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 36px NotoSansDevanagari, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('💡 कहानी की सीख:', imgX + 50, moralY + 65);

  ctx.fillStyle = '#ffffff';
  ctx.font = '32px NotoSansDevanagari, sans-serif';
  const moralLines = wrapText(ctx, script.moral, imgW - 100);
  let moralLineY = moralY + 130;
  for (const mline of moralLines.slice(0, 3)) {
    ctx.fillText(mline, imgX + 50, moralLineY);
    moralLineY += 50;
  }

  // Bottom Branding & Unmute Indicator
  const footerY = 1680;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px NotoSansDevanagari, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('@kahanikiduniya58', width / 2, footerY);

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 24px NotoSansDevanagari, sans-serif';
  ctx.fillText('🔊 आवाज़ ऑन करें (TAP SCREEN FOR SOUND)', width / 2, footerY + 50);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '26px NotoSansDevanagari, sans-serif';
  ctx.fillText('हर रोज़ एक नई सीख और प्यारी कहानी के लिए फॉलो करें', width / 2, footerY + 100);

  fs.writeFileSync(outputPath, canvas.toBuffer('image/png'));
  console.log(`Story card created at: ${outputPath}`);
}

// ---------------------------------------------------------
// 5. Render Video with FFmpeg
// ---------------------------------------------------------
async function renderStoryVideo(cardPath: string, audioPath: string, videoPath: string): Promise<void> {
  console.log("Encoding 1080x1920 Story Reel via FFmpeg (44.1kHz stereo AAC)...");
  const ffmpegCmd = `ffmpeg -y -loop 1 -i "${cardPath}" -i "${audioPath}" -c:v libx264 -tune stillimage -pix_fmt yuv420p -r 30 -g 60 -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart -shortest "${videoPath}"`;
  execSync(ffmpegCmd, { stdio: 'inherit' });

  const stats = fs.statSync(videoPath);
  console.log(`Story video rendered (${(stats.size / 1024 / 1024).toFixed(2)} MB): ${videoPath}`);
}

// ---------------------------------------------------------
// 6. Host Video via GitHub Releases
// ---------------------------------------------------------
async function hostVideoOnGitHub(videoPath: string, storyTitle: string): Promise<string> {
  console.log("Hosting video on GitHub Releases for Meta API...");
  const tag = `kahani-${Date.now()}`;
  const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';
  const fileName = path.basename(videoPath);

  const releaseCmd = `gh release create "${tag}" "${videoPath}" --title "कहानी: ${storyTitle}" --notes "StoryWeaver Hindi story video" -R "${repo}"`;
  execSync(releaseCmd, { stdio: 'inherit' });

  const publicUrl = `https://github.com/${repo}/releases/download/${tag}/${fileName}`;
  console.log(`Public video URL ready: ${publicUrl}`);
  return publicUrl;
}

// ---------------------------------------------------------
// 7. Publish to Instagram & Facebook Page
// ---------------------------------------------------------
async function publishStoryReel(videoUrl: string, caption: string, title: string) {
  if (!KAHANI_ACCESS_TOKEN || !KAHANI_IG_USER_ID) {
    console.log("Kahani Ki Duniya credentials not set. Running in dry run mode.");
    console.log("Video URL:", videoUrl);
    console.log("Caption:\n", caption);
    return;
  }

  // A. Publish to Instagram (@kahanikiduniya58)
  console.log("Publishing Reel to Instagram (@kahanikiduniya58)...");
  const igContainerRes = await axios.post(`https://graph.facebook.com/v22.0/${KAHANI_IG_USER_ID}/media`, {
    media_type: 'REELS',
    video_url: videoUrl,
    caption: caption,
    share_to_feed: true,
    access_token: KAHANI_ACCESS_TOKEN
  });

  const creationId = igContainerRes.data.id;
  console.log("Instagram Reel container created:", creationId);

  // Poll for ready status
  let isReady = false;
  let attempts = 0;
  while (!isReady && attempts < 30) {
    attempts++;
    await new Promise(r => setTimeout(r, 5000));
    const statusRes = await axios.get(`https://graph.facebook.com/v22.0/${creationId}`, {
      params: { fields: 'status_code,status', access_token: KAHANI_ACCESS_TOKEN }
    });
    const status = statusRes.data.status_code;
    console.log(`Processing Instagram Reel (attempt ${attempts}): ${status}`);
    if (status === 'FINISHED') isReady = true;
    else if (status === 'ERROR') throw new Error("Instagram Reel processing failed.");
  }

  const igPublishRes = await axios.post(`https://graph.facebook.com/v22.0/${KAHANI_IG_USER_ID}/media_publish`, {
    creation_id: creationId,
    access_token: KAHANI_ACCESS_TOKEN
  });

  console.log(`Successfully published to Instagram! Post ID: ${igPublishRes.data.id}`);

  try {
    const permalinkRes = await axios.get(`https://graph.facebook.com/v22.0/${igPublishRes.data.id}`, {
      params: { fields: 'permalink', access_token: KAHANI_ACCESS_TOKEN }
    });
    if (permalinkRes.data?.permalink) {
      console.log(`Live Instagram Reel URL: ${permalinkRes.data.permalink}`);
    }
  } catch (_) {}

  // B. Cross-Post to Facebook Page (Kahani Ki Duniya)
  if (KAHANI_FB_PAGE_ID) {
    console.log("Cross-posting to Facebook Page (Kahani Ki Duniya)...");
    try {
      const fbRes = await axios.post(`https://graph.facebook.com/v22.0/${KAHANI_FB_PAGE_ID}/videos`, {
        file_url: videoUrl,
        title: title,
        description: caption,
        access_token: KAHANI_ACCESS_TOKEN
      });
      console.log(`Successfully cross-posted to Facebook Page! Video ID: ${fbRes.data.id}`);
    } catch (fbErr: any) {
      console.log("Facebook Page cross-posting note:", fbErr.response?.data?.error?.message || fbErr.message);
    }
  }
}

// ---------------------------------------------------------
// Main Pipeline
// ---------------------------------------------------------
async function runStoryAgent() {
  const tmpDir = '/tmp';
  const cardPath = path.join(tmpDir, `story-card-${Date.now()}.png`);
  const videoPath = path.join(tmpDir, `story-reel-${Date.now()}.mp4`);

  try {
    const story = await fetchStoryWeaverStory();
    const script = await adaptStoryWithGemini(story);

    console.log(`\n--- Story Script ---`);
    console.log(`Title: ${script.hindiTitle}`);
    console.log(`Narration: ${script.narration}`);
    console.log(`Moral: ${script.moral}\n`);

    const fullCaption = `${script.hindiTitle}\n\n${script.moral}\n\n📖 मूल कहानी: StoryWeaver (Pratham Books)\nलेखक: ${story.authors}\nचित्रकार: ${story.illustrators} (CC-BY 4.0)\n\n${script.hashtags}`;

    await renderStoryCard(story, script, cardPath);
    const audioPath = await generateHindiVoiceover(script.narration, tmpDir);
    await renderStoryVideo(cardPath, audioPath, videoPath);

    const videoUrl = await hostVideoOnGitHub(videoPath, script.hindiTitle);
    await publishStoryReel(videoUrl, fullCaption, script.hindiTitle);

    markStoryAsPosted(story.id);
    console.log(`\nStory [${story.id}] "${story.title}" successfully completed and marked as posted!`);
  } catch (err: any) {
    console.error("Error in Story Agent:", err.response?.data || err.message);
    process.exit(1);
  } finally {
    try {
      if (fs.existsSync(cardPath)) fs.unlinkSync(cardPath);
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
    } catch (_) {}
  }
}

runStoryAgent();
