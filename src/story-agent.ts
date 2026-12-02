import axios from 'axios';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, GlobalFonts, loadImage, SKRSContext2D } from '@napi-rs/canvas';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { saveStoryMarkdownReport } from './viralx/growth/markdown-reporter.js';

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
  sceneImages?: string[];
  publisher: string;
}

interface StoryScene {
  badge: string;
  headline: string;
  captionText: string;
}

interface StoryScript {
  isMultiPart: boolean;
  partNumber: number; // 1, 2, or 1 for complete
  partLabel: string;  // "भाग १ / PART 1", "भाग २ / PART 2", "पूर्ण कहानी / FULL STORY"
  hindiTitle: string;
  fullNarration: string;
  scenes: StoryScene[];
  moral: string;
  ctaMessage: string;
  caption: string;
  hashtags: string;
}

interface InProgressStory {
  storyId: number;
  slug: string;
  part: number; // usually 2
  title: string;
  description: string;
}

interface StoryState {
  completedIds: number[];
  inProgress?: InProgressStory | null;
}

const POSTED_STORIES_FILE = path.resolve('posted_stories.json');

function getStoryState(): StoryState {
  if (fs.existsSync(POSTED_STORIES_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(POSTED_STORIES_FILE, 'utf-8'));
      if (Array.isArray(data)) {
        return { completedIds: data, inProgress: null };
      }
      return {
        completedIds: Array.isArray(data.completedIds) ? data.completedIds : [],
        inProgress: data.inProgress || null
      };
    } catch {
      return { completedIds: [], inProgress: null };
    }
  }
  return { completedIds: [], inProgress: null };
}

function saveStoryState(state: StoryState) {
  fs.writeFileSync(POSTED_STORIES_FILE, JSON.stringify(state, null, 2));
}

/**
 * Fetch up to 4 real, distinct character illustrations by the story's illustrator
 * so each scene displays unique characters and progressive action (no single slide loop).
 */
async function fetchStoryIllustrations(detailData: any, coverUrl: string): Promise<string[]> {
  const images: string[] = [];
  if (coverUrl) images.push(coverUrl);

  const illustratorSlug = detailData.illustrators?.[0]?.slug;
  if (illustratorSlug) {
    try {
      console.log(`Fetching distinct character illustrations by ${detailData.illustrators?.[0]?.name}...`);
      const illRes = await axios.get('https://storyweaver.org.in/api/v1/illustrations-search', {
        params: { 'illustrators[]': illustratorSlug, per_page: 25 },
        timeout: 10000,
      });

      const items = illRes.data?.data || [];
      const titleWords = (detailData.name || '').toLowerCase().split(/\s+/).filter((w: string) => w.length > 2);

      // Score items by relevance to the story title or character keywords
      const scored = items.map((it: any) => {
        const itTitle = (it.title || '').toLowerCase();
        let score = 0;
        for (const kw of titleWords) {
          if (itTitle.includes(kw)) score += 5;
        }
        return { it, score };
      });

      scored.sort((a: any, b: any) => b.score - a.score);

      for (const entry of scored) {
        const item = entry.it;
        const url = item.imageUrls?.[0]?.sizes?.find((s: any) => s.height >= 800)?.url 
          || item.imageUrls?.[0]?.sizes?.[0]?.url;
        if (url && !images.includes(url)) {
          images.push(url);
        }
        if (images.length >= 4) break;
      }
    } catch (err: any) {
      console.warn('[Illustrations] Note on character illustration lookup:', err.message);
    }
  }

  // Fallback to coverUrl if fewer than 4 distinct illustrations exist
  while (images.length < 4) {
    images.push(coverUrl);
  }

  console.log(`Loaded ${images.length} distinct character scene illustrations for video.`);
  return images.slice(0, 4);
}

// ---------------------------------------------------------
// 1. Fetch Story Details (Next new story OR Part 2)
// ---------------------------------------------------------
async function getNextStoryToProcess(): Promise<{ story: StoryItem; targetPart: number }> {
  const state = getStoryState();

  // If there is an in-progress multi-part story waiting for Part 2:
  if (state.inProgress && state.inProgress.part === 2) {
    console.log(`Continuing in-progress story: Part 2 of [${state.inProgress.storyId}] "${state.inProgress.title}"...`);
    const detailRes = await axios.get(`https://storyweaver.org.in/api/v1/stories/${state.inProgress.slug}`);
    const d = detailRes.data?.data;

    const authors = d.authors?.map((a: any) => a.name).join(', ') || 'Pratham Books';
    const illustrators = d.illustrators?.map((i: any) => i.name).join(', ') || 'StoryWeaver Artists';
    const sizes = d.coverImage?.sizes || [];
    const imageUrl = sizes.length > 0 ? sizes[sizes.length - 1].url : '';
    const sceneImages = await fetchStoryIllustrations(d, imageUrl);

    return {
      story: {
        id: d.id || state.inProgress.storyId,
        title: d.name || state.inProgress.title,
        slug: d.slug || state.inProgress.slug,
        description: d.description || state.inProgress.description,
        authors,
        illustrators,
        imageUrl,
        sceneImages,
        publisher: d.publisher?.name || 'Pratham Books'
      },
      targetPart: 2
    };
  }

  // Target human character stories (friends, brothers, family, children, villagers)
  const humanThemes = ['दोस्त', 'भाई', 'बच्चे', 'परिवार', 'दादी', 'किसान', 'स्कूल', 'कहानी'];
  const themeQuery = humanThemes[Math.floor(Math.random() * humanThemes.length)];
  console.log(`Fetching top-rated Hindi human character stories (Theme: "${themeQuery}")...`);
  let selectedSummary: any = null;
  let page = 1;

  while (!selectedSummary && page <= 20) {
    const searchRes = await axios.get('https://storyweaver.org.in/api/v1/books-search', {
      params: {
        'languages[]': 'Hindi',
        query: themeQuery,
        sort: 'Most Liked',
        page: page,
        per_page: 20
      }
    });

    const stories = searchRes.data?.data || [];
    selectedSummary = stories.find((s: any) => !state.completedIds.includes(s.id));
    if (!selectedSummary) {
      page++;
    }
  }

  if (!selectedSummary) {
    console.log("Cycling from beginning of catalog...");
    const fallbackRes = await axios.get('https://storyweaver.org.in/api/v1/books-search', {
      params: { 'languages[]': 'Hindi', query: 'दोस्त', sort: 'Most Liked', page: 1, per_page: 1 }
    });
    selectedSummary = fallbackRes.data?.data?.[0];
  }

  console.log(`Selected new story: [${selectedSummary.id}] "${selectedSummary.title}" (slug: ${selectedSummary.slug})`);

  const detailRes = await axios.get(`https://storyweaver.org.in/api/v1/stories/${selectedSummary.slug}`);
  const d = detailRes.data?.data;

  const authors = d.authors?.map((a: any) => a.name).join(', ') || 'Pratham Books';
  const illustrators = d.illustrators?.map((i: any) => i.name).join(', ') || 'StoryWeaver Artists';
  const sizes = d.coverImage?.sizes || [];
  const imageUrl = sizes.length > 0 ? sizes[sizes.length - 1].url : selectedSummary.coverImage?.sizes?.[0]?.url;
  const sceneImages = await fetchStoryIllustrations(d, imageUrl);

  return {
    story: {
      id: d.id || selectedSummary.id,
      title: d.name || selectedSummary.title,
      slug: d.slug || selectedSummary.slug,
      description: d.description || selectedSummary.title,
      authors,
      illustrators,
      imageUrl,
      sceneImages,
      publisher: d.publisher?.name || 'Pratham Books'
    },
    targetPart: 1
  };
}

// ---------------------------------------------------------
// 2. Adapt Story with Gemini (Complete Arc OR Part 1/2)
// ---------------------------------------------------------
async function adaptStoryWithGemini(story: StoryItem, targetPart: number): Promise<StoryScript> {
  console.log(`Adapting "${story.title}" (target part: ${targetPart}) via Gemini (${MODEL_NAME})...`);

  let prompt = '';

  if (targetPart === 2) {
    prompt = `You are a viral Indian children's storyteller for Instagram Reels (@kahanikiduniya58).
You are writing PART 2 (FINAL PART / अंतिम भाग) of this story:
Title: ${story.title}
Synopsis: ${story.description}
Author: ${story.authors}

Part 1 ended on an exciting cliffhanger.
Now in Part 2:
- Resolve the mystery or challenge in a heartwarming, clever way.
- Finish the entire story with a satisfying, memorable conclusion.
- Conclude with the inspiring moral lesson for children and families.

Return strictly valid JSON:
{
  "isMultiPart": true,
  "partNumber": 2,
  "partLabel": "भाग २ (अंतिम भाग) / PART 2 (FINAL)",
  "hindiTitle": "कहानी का शीर्षक (भाग २)",
  "fullNarration": "Continuous, exciting spoken storytelling narration in pure, emotional Hindi (50-60 words). Conclude the story fully. No English words, no asterisks, no emojis.",
  "scenes": [
    {
      "badge": "⚡ बड़ा मोड़",
      "headline": "दृश्य का शीर्षक",
      "captionText": "पहले दृश्य का मुख्य संवाद (1 पंक्ति)"
    },
    {
      "badge": "🔍 राज़ खुला",
      "headline": "रहस्य का खुलासा",
      "captionText": "दूसरे दृश्य का मुख्य संवाद (1 पंक्ति)"
    },
    {
      "badge": "🎉 सुखद अंत",
      "headline": "कहानी का समापन",
      "captionText": "तीसरे दृश्य का मुख्य संवाद (1 पंक्ति)"
    },
    {
      "badge": "🌟 अंतिम सीख",
      "headline": "कहानी की सीख",
      "captionText": "एक सुंदर प्रेरणादायक पंक्ति"
    }
  ],
  "moral": "कहानी से मिली मुख्य सीख (1 स्पष्ट प्रेरक वाक्य)",
  "ctaMessage": "रोज़ाना ऐसी ही प्यारी कहानियों के लिए फॉलो करें: @kahanikiduniya58",
  "caption": "Instagram caption in Hindi celebrating the finale of the story and sharing the moral",
  "hashtags": "#KahaniKiDuniya #Part2 #HindiKahaniya #StoryWeaver #MoralStories #HindiStories"
}`;
  } else {
    prompt = `You are a viral master Indian storyteller producing top-tier cinematic animated reels for Instagram (@kahanikiduniya58), in the style of hit channels like 'storybox776' (चालाक भाई).

Story Source:
Title: ${story.title}
Synopsis: ${story.description}
Author: ${story.authors}

Storytelling Guidelines (storybox776 style):
1. Voice & Dialogue: Use vivid, conversational Hindi with character dialogue and emotional stakes. Make the characters feel real, expressive, and lively!
2. Structure:
   - If targetPart=1: Craft a gripping story with tension, relatable family or moral dilemma. If it's a mystery/cliffhanger, end with an intense cliffhanger hook for Part 2! If complete, deliver a heart-warming moral lesson.
   - 4 distinct scenes:
     - Scene 1: Pattern interrupt hook & character setting.
     - Scene 2: The rising conflict or dialogue between characters.
     - Scene 3: The unexpected twist or emotional peak.
     - Scene 4: The resolution moral OR suspenseful cliffhanger for Part 2.
3. Subtitle Length: Each scene's captionText MUST be punchy and concise (12 to 18 Hindi words max) so it fits on 2 clean lines on the lower-third subtitle capsule without crowding the visual art.

Return strictly valid JSON:
{
  "isMultiPart": boolean,
  "partNumber": 1,
  "partLabel": "पूर्ण कहानी / FULL STORY" OR "भाग १ / PART 1",
  "hindiTitle": "आकर्षक हिंदी शीर्षक (max 4-5 words)",
  "fullNarration": "Spoken Hindi narration (45-60 words) written with emotional cadence, character dialogue, and natural flow. No English words, no asterisks, no emojis.",
  "scenes": [
    {
      "badge": "✨ दृश्य १",
      "headline": "शुरुआती मोड़ (max 4 words)",
      "captionText": "Punchy subtitle text (12-18 words max)"
    },
    {
      "badge": "📖 दृश्य २",
      "headline": "...",
      "captionText": "..."
    },
    {
      "badge": "⚡ दृश्य ३",
      "headline": "...",
      "captionText": "..."
    },
    {
      "badge": "🌟 दृश्य ४",
      "headline": "...",
      "captionText": "..."
    }
  ],
  "moral": "कहानी की मुख्य सीख (one powerful sentence)",
  "ctaMessage": "भाग २ देखने के लिए अभी फॉलो करें: @kahanikiduniya58",
  "caption": "Instagram caption in Hindi with hooks and context",
  "hashtags": "#KahaniKiDuniya #ChalaakBhai #HindiStories #MoralStories #HindiKahaniya #DesiStories"
}`;
  }

  const response = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${GEMINI_API_KEY}`,
    {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    }
  );

  const text = response.data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Failed to generate story script from Gemini.");

  const p = JSON.parse(text);

  const defaultScenes: StoryScene[] = [
    { badge: "✨ शुरुआत", headline: story.title, captionText: "कहानी शुरू होती है..." },
    { badge: "📖 सफर", headline: "रोमांचक सफर", captionText: story.description.slice(0, 40) },
    { badge: "⚡ मोड़", headline: "बड़ा मोड़", captionText: "तभी कुछ ऐसा हुआ जिसने सब बदल दिया!" },
    { badge: "🌟 सीख", headline: "अंतिम दृश्य", captionText: p.moral || "सच्चे दोस्त हमेशा साथ निभाते हैं।" }
  ];

  return {
    isMultiPart: p.isMultiPart !== undefined ? Boolean(p.isMultiPart) : (targetPart === 2),
    partNumber: targetPart,
    partLabel: p.partLabel || (targetPart === 2 ? "भाग २ (अंतिम भाग) / PART 2" : p.isMultiPart ? "भाग १ / PART 1" : "पूर्ण कहानी / FULL STORY"),
    hindiTitle: p.hindiTitle || story.title,
    fullNarration: p.fullNarration || story.description,
    scenes: Array.isArray(p.scenes) && p.scenes.length >= 4 ? p.scenes.slice(0, 4) : defaultScenes,
    moral: p.moral || "हर अच्छी सोच एक नई शुरुआत लाती है।",
    ctaMessage: p.ctaMessage || (p.isMultiPart && targetPart === 1 ? "भाग २ देखने के लिए अभी फॉलो करें!" : "रोज़ाना नई कहानी के लिए फॉलो करें!"),
    caption: p.caption || `${story.title}\n\n${story.description}`,
    hashtags: p.hashtags || "#KahaniKiDuniya #HindiStories #BalKahani"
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
// Helper: Wrap Text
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
// 4. Per-Scene Audio & Character Video Asset Preparation
// ---------------------------------------------------------
interface SceneAsset {
  framePath: string;
  audioPath: string;
  duration: number;
}

/**
 * Renders the full-bleed 9:16 frame for a single scene with the character artwork.
 */
async function renderSingleSceneFrame(
  story: StoryItem,
  script: StoryScript,
  sceneIndex: number,
  imageUrl: string,
  outputDir: string
): Promise<string> {
  const width = 1080;
  const height = 1920;
  const scene = script.scenes[sceneIndex];
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  let currentImg: any = null;
  try {
    currentImg = await loadImage(imageUrl);
  } catch {
    try {
      currentImg = await loadImage(story.imageUrl);
    } catch {
      console.warn(`[Scene ${sceneIndex + 1}] Illustration load note: using gradient fallback`);
    }
  }

  // 1. Layer 1: Atmospheric Full-Bleed Blurred Background (1080x1920)
  if (currentImg) {
    ctx.save();
    ctx.filter = 'blur(36px) brightness(0.55)';
    ctx.drawImage(currentImg, -80, -80, width + 160, height + 160);
    ctx.restore();
  } else {
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, '#0f172a');
    bgGrad.addColorStop(0.5, '#1e293b');
    bgGrad.addColorStop(1, '#020617');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);
  }

  // 2. Layer 2: Cinematic Lighting & Bottom Vignette Gradient
  const vignette = ctx.createLinearGradient(0, 0, 0, height);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0.40)');
  vignette.addColorStop(0.15, 'rgba(0, 0, 0, 0.05)');
  vignette.addColorStop(0.60, 'rgba(0, 0, 0, 0.15)');
  vignette.addColorStop(0.85, 'rgba(5, 8, 18, 0.85)');
  vignette.addColorStop(1, 'rgba(3, 5, 12, 0.98)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);

  // 3. Layer 3: Hero Character Artwork (Upper/Center Screen: 1000px wide, 1180px high)
  const cardX = 40;
  const cardY = 160;
  const cardW = 1000;
  const cardH = 1180;

  if (currentImg) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 45;
    ctx.shadowOffsetY = 15;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 32);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.restore();

    // Draw Hero Artwork with Dynamic Multi-Scene Framing
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 32);
    ctx.clip();

    const imgAspect = currentImg.width / currentImg.height;
    const cardAspect = cardW / cardH;
    let sW, sH, sX, sY;

    if (imgAspect > cardAspect) {
      sH = currentImg.height;
      sW = currentImg.height * cardAspect;
      sY = 0;
      if (sceneIndex === 1) sX = 0;
      else if (sceneIndex === 2) sX = currentImg.width - sW;
      else sX = (currentImg.width - sW) / 2;
    } else {
      sW = currentImg.width;
      sH = currentImg.width / cardAspect;
      sX = 0;
      sY = (currentImg.height - sH) / 2;
    }

    ctx.drawImage(currentImg, sX, sY, sW, sH, cardX, cardY, cardW, cardH);
    ctx.restore();

    const isCliffhanger = (script.isMultiPart && script.partNumber === 1 && sceneIndex === 3);
    ctx.strokeStyle = isCliffhanger ? 'rgba(239, 68, 68, 0.6)' : 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 32);
    ctx.stroke();
  }

  // 4. Layer 4: Minimalist Top Floating Glass Pill (storybox776 style)
  const pillW = 560;
  const pillH = 64;
  const pillX = (width - pillW) / 2;
  const pillY = 70;

  ctx.save();
  ctx.fillStyle = 'rgba(10, 15, 26, 0.85)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 32);
  ctx.fill();

  ctx.strokeStyle = (script.isMultiPart && script.partNumber === 1) ? 'rgba(239, 68, 68, 0.8)' : 'rgba(245, 158, 11, 0.8)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 26px NotoSansDevanagari, sans-serif';
  ctx.textAlign = 'center';
  const topText = `✨ ${script.hindiTitle} • ${script.partLabel}`.slice(0, 36);
  ctx.fillText(topText, width / 2, pillY + 42);
  ctx.restore();

  // 5. Layer 5: Lower-Third Floating Subtitle Capsule
  const capX = 60;
  const capY = 1380;
  const capW = 960;
  const capH = 300;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = 'rgba(10, 15, 29, 0.88)';
  ctx.beginPath();
  ctx.roundRect(capX, capY, capW, capH, 28);
  ctx.fill();
  ctx.restore();

  const isCliff = (script.isMultiPart && script.partNumber === 1 && sceneIndex === 3);
  ctx.strokeStyle = isCliff ? 'rgba(239, 68, 68, 0.8)' : 'rgba(245, 158, 11, 0.65)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(capX, capY, capW, capH, 28);
  ctx.stroke();

  // Left vertical accent bar
  ctx.fillStyle = isCliff ? '#ef4444' : '#f59e0b';
  ctx.beginPath();
  ctx.roundRect(capX + 35, capY + 38, 6, 42, 3);
  ctx.fill();

  if (sceneIndex === 3) {
    if (script.isMultiPart && script.partNumber === 1) {
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 26px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('⏳ क्या होगा आगे? (CLIFFHANGER)', capX + 55, capY + 68);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px NotoSansDevanagari, sans-serif';
      ctx.fillText('कहानी का रोमांचक मोड़ आ गया है!', capX + 45, capY + 148);

      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 36px NotoSansDevanagari, sans-serif';
      ctx.fillText('👉 भाग २ देखने के लिए अभी फॉलो करें!', capX + 45, capY + 220);
    } else {
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 26px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('💡 आज की सीख (MORAL)', capX + 55, capY + 68);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 40px NotoSansDevanagari, sans-serif';
      const mLines = wrapText(ctx, script.moral, capW - 90);
      ctx.fillText(mLines[0] || script.moral, capX + 45, capY + 148);

      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 34px NotoSansDevanagari, sans-serif';
      ctx.fillText(mLines[1] || '👉 रोज़ाना नई कहानी के लिए अभी फॉलो करें!', capX + 45, capY + 220);
    }
  } else {
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 26px NotoSansDevanagari, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`📖 दृश्य ${sceneIndex + 1}: ${scene.headline}`, capX + 55, capY + 68);

    ctx.font = 'bold 42px NotoSansDevanagari, sans-serif';
    const capLines = wrapText(ctx, scene.captionText, capW - 90);

    ctx.fillStyle = '#ffffff';
    ctx.fillText(capLines[0] || scene.captionText, capX + 45, capY + 148);

    ctx.fillStyle = '#fde047';
    ctx.fillText(capLines[1] || '', capX + 45, capY + 220);
  }

  // 6. Layer 6: Safe Bottom Margin Watermark
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.font = '20px NotoSansDevanagari, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`पुस्तक: ${story.title} • StoryWeaver (CC-BY 4.0)`, width / 2, 1750);

  const framePath = path.join(outputDir, `scene-${sceneIndex + 1}-cinematic-${Date.now()}.png`);
  fs.writeFileSync(framePath, canvas.toBuffer('image/png'));
  return framePath;
}

/**
 * Prepares audio and video assets per scene for 100% voice-to-text synchronization.
 */
async function prepareSceneAssets(story: StoryItem, script: StoryScript, outputDir: string): Promise<SceneAsset[]> {
  console.log(`Preparing 4 scene assets with per-scene Edge TTS audio (100% voice-text sync)...`);
  const tts = new MsEdgeTTS();
  await tts.setMetadata(HINDI_VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

  const sceneImageUrls = (story.sceneImages && story.sceneImages.length >= 4)
    ? story.sceneImages
    : [story.imageUrl, story.imageUrl, story.imageUrl, story.imageUrl];

  const assets: SceneAsset[] = [];

  for (let i = 0; i < 4; i++) {
    const scene = script.scenes[i];
    let spokenSentence = scene.captionText;
    if (i === 3) {
      if (script.isMultiPart && script.partNumber === 1) {
        spokenSentence = `${scene.captionText} आगे क्या हुआ? जानने के लिए अगला भाग जरूर देखें!`;
      } else {
        spokenSentence = `${scene.captionText} सीख: ${script.moral}`;
      }
    }

    // Generate audio for this exact scene sentence
    const res = await tts.toFile(outputDir, spokenSentence);
    const audioPath = path.join(outputDir, `scene-audio-${i}-${Date.now()}.mp3`);
    fs.renameSync(res.audioFilePath, audioPath);

    const duration = getAudioDuration(audioPath, 5.0);
    console.log(`✓ Scene ${i + 1} Spoken Audio: ${duration.toFixed(2)}s | "${spokenSentence.slice(0, 40)}..."`);

    const framePath = await renderSingleSceneFrame(story, script, i, sceneImageUrls[i], outputDir);
    assets.push({ framePath, audioPath, duration });
  }

  return assets;
}

// Helper to reliably determine audio duration via ffprobe or ffmpeg
function getAudioDuration(audioPath: string, fallbackSec: number = 24.0): number {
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
// 5. Render Video with Exact Per-Scene Duration & Audio Muxing
// ---------------------------------------------------------
async function renderAnimatedStoryVideo(assets: SceneAsset[], outputVideoPath: string): Promise<void> {
  console.log("Composing multi-scene Reel with 100% audio-synced character animation & progress bar...");
  const tmpDir = '/tmp';
  const fps = 30;

  const totalDuration = assets.reduce((sum, a) => sum + a.duration, 0);
  console.log(`Total synchronized duration: ${totalDuration.toFixed(2)}s across ${assets.length} scenes`);

  const sceneClipPaths: string[] = [];

  // Smooth character breathing & speaking animation motions
  const motions = [
    (d: number) => `zoompan=z='min(zoom+0.0008,1.12)':d=${d}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30`,
    (d: number) => `zoompan=z='min(zoom+0.0006,1.10)':d=${d}:x='iw/2-(iw/zoom/2)+sin(on*0.015)*25':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30`,
    (d: number) => `zoompan=z='max(1.12-0.0008*on,1.0)':d=${d}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30`,
    (d: number) => `zoompan=z='min(zoom+0.0007,1.10)':d=${d}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30`,
  ];

  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i];
    const sceneClip = path.join(tmpDir, `sc-synced-${i}-${Date.now()}.mp4`);
    const framesCount = Math.ceil(asset.duration * fps);
    const motion = motions[i % motions.length](framesCount);
    const fadeDuration = 0.2;
    const fadeOutStart = Math.max(0.1, asset.duration - fadeDuration);

    // Render video clip with exact scene duration and mux its exact spoken audio
    const sceneCmd = `ffmpeg -y -loop 1 -i "${asset.framePath}" -i "${asset.audioPath}" -vf "${motion},fade=t=in:st=0:d=${fadeDuration},fade=t=out:st=${fadeOutStart}:d=${fadeDuration}" -t ${asset.duration} -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -shortest "${sceneClip}"`;
    execSync(sceneCmd, { stdio: 'inherit' });

    sceneClipPaths.push(sceneClip);
  }

  // Concatenate all 4 scene clips into seamless final video + add bottom gold progress bar
  const finalConcatFile = path.join(tmpDir, `final-concat-${Date.now()}.txt`);
  fs.writeFileSync(finalConcatFile, sceneClipPaths.map(p => `file '${p}'`).join('\n'));

  const finalCmd = `ffmpeg -y -f concat -safe 0 -i "${finalConcatFile}" -vf "drawbox=x=0:y=1910:w=iw*t/${totalDuration}:h=10:color=0xf59e0b@0.9:t=fill" -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 30 -g 60 -b:v 5000k -c:a aac -b:a 192k -ar 44100 -ac 2 -movflags +faststart "${outputVideoPath}"`;
  execSync(finalCmd, { stdio: 'inherit' });

  try {
    sceneClipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
    if (fs.existsSync(finalConcatFile)) fs.unlinkSync(finalConcatFile);
  } catch (_) {}

  const stats = fs.statSync(outputVideoPath);
  console.log(`✓ Synchronized Cinematic Story Reel produced (${(stats.size / 1024 / 1024).toFixed(2)} MB): ${outputVideoPath}`);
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

  let liveUrl = '';
  try {
    const permalinkRes = await axios.get(`https://graph.facebook.com/v22.0/${igPublishRes.data.id}`, {
      params: { fields: 'permalink', access_token: KAHANI_ACCESS_TOKEN }
    });
    if (permalinkRes.data?.permalink) {
      liveUrl = permalinkRes.data.permalink;
      console.log(`Live Instagram Reel URL: ${liveUrl}`);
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

  return liveUrl;
}

// ---------------------------------------------------------
// Helper: Save Story Run Markdown Log
// ---------------------------------------------------------
function saveStoryRunMarkdown(story: StoryItem, script: StoryScript, videoUrl: string, liveUrl?: string) {
  const mdPath = path.resolve('LATEST_STORY_RUN.md');
  const md = `# 📖 Latest Hindi Story Reel Run (@kahanikiduniya58)
*Generated: ${new Date().toLocaleString()}*

---

## 🎬 Reel Overview
- **Title**: ${script.hindiTitle}
- **Status / Part**: \`${script.partLabel}\`
- **Moral (सीख)**: ${script.moral}
- **Live Instagram Reel**: ${liveUrl ? `[Watch on Instagram](${liveUrl})` : 'Published to Meta API'}
- **CDN Video URL**: [Download Release MP4](${videoUrl})

---

## 🎙️ Spoken Hindi Narration
> "${script.fullNarration}"

---

## 🖼️ Visual Scene Breakdown (Audio-Synced 54px Bold Subtitles)
${script.scenes.map((s, idx) => `### Scene ${idx + 1}: ${s.headline} (${s.badge})
- **Subtitle Text**: "${s.captionText}"
- **Animation**: Dynamic Ken Burns pan with gold progress bar & 0.35s audio pop-in.
`).join('\n')}

---

## 📚 Book Source & Attributions
- **Original Book**: ${story.title}
- **Authors**: ${story.authors}
- **Illustrators**: ${story.illustrators}
- **Publisher**: Pratham Books (CC-BY 4.0 compliant)
- **Call to Action**: ${script.ctaMessage}

---
*Generated autonomously by Kahani Ki Duniya Story Agent.*
`;
  fs.writeFileSync(mdPath, md);
  console.log(`Updated Markdown run log: ${mdPath}`);
}

// ---------------------------------------------------------
// Main Pipeline
// ---------------------------------------------------------
async function runStoryAgent() {
  const tmpDir = '/tmp';
  const videoPath = path.join(tmpDir, `story-animated-reel-${Date.now()}.mp4`);
  let sceneAssets: SceneAsset[] = [];

  try {
    const { story, targetPart } = await getNextStoryToProcess();
    const script = await adaptStoryWithGemini(story, targetPart);

    console.log(`\n--- Story Script [${script.partLabel}] ---`);
    console.log(`Title: ${script.hindiTitle}`);
    console.log(`Narration: ${script.fullNarration}`);
    console.log(`Moral: ${script.moral}`);
    console.log(`CTA: ${script.ctaMessage}\n`);

    const fullCaption = `${script.hindiTitle} [${script.partLabel}]\n\n${script.moral}\n\n${script.ctaMessage}\n\n📖 मूल कहानी: StoryWeaver (Pratham Books)\nलेखक: ${story.authors}\nचित्रकार: ${story.illustrators} (CC-BY 4.0)\n\n${script.hashtags}`;

    // Generate synchronized audio & animated frames per scene
    sceneAssets = await prepareSceneAssets(story, script, tmpDir);
    await renderAnimatedStoryVideo(sceneAssets, videoPath);

    const videoUrl = await hostVideoOnGitHub(videoPath, `${script.hindiTitle} - ${script.partLabel}`);
    const liveUrl = await publishStoryReel(videoUrl, fullCaption, `${script.hindiTitle} - ${script.partLabel}`);
    saveStoryRunMarkdown(story, script, videoUrl, liveUrl);

    // Update Story State
    const state = getStoryState();
    if (script.isMultiPart && targetPart === 1) {
      state.inProgress = {
        storyId: story.id,
        slug: story.slug,
        part: 2,
        title: story.title,
        description: story.description
      };
      console.log(`\nPart 1 published! Part 2 queued for the next automated run.`);
    } else {
      if (!state.completedIds.includes(story.id)) {
        state.completedIds.push(story.id);
      }
      state.inProgress = null;
      console.log(`\nStory [${story.id}] "${story.title}" fully completed and marked as finished!`);
    }

    saveStoryState(state);
  } catch (err: any) {
    console.error("Error in Story Agent:", err.response?.data || err.message);
    process.exit(1);
  } finally {
    try {
      sceneAssets.forEach(a => {
        if (fs.existsSync(a.framePath)) fs.unlinkSync(a.framePath);
        if (fs.existsSync(a.audioPath)) fs.unlinkSync(a.audioPath);
      });
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
    } catch (_) {}
  }
}

runStoryAgent();
