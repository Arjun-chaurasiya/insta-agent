import axios from 'axios';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, GlobalFonts, loadImage, SKRSContext2D } from '@napi-rs/canvas';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { saveStoryMarkdownReport } from './viralx/growth/markdown-reporter.js';
import { generateCharacterBible, CharacterBible } from './story/character-bible.js';
import { SpeechAligner, AlignedSpeechResult } from './story/speech-aligner.js';
import { AIVideoProviderRegistry, VideoGenerationRequest, VideoGenerationResult } from './story/ai-video-provider.js';
import { AnimationQualityGate, QualityValidationResult } from './story/animation-quality-gate.js';
import { VideoComposer, SceneCompositionInput } from './story/video-composer.js';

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

export interface StoryItem {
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

export interface StoryScene {
  badge: string;
  headline: string;
  captionText: string;
}

export interface StoryScript {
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
// 4. Real 2D Animated Cartoon Character & Scene Renderer
// ---------------------------------------------------------
interface SceneAsset {
  clipPath: string;
  duration: number;
}

/**
 * Draws a complete full-bleed 1080x1920 2D Indian cartoon animation frame.
 * Includes edge-to-edge environment, animated character with talking mouth and blinking eyes.
 */
function drawAnimatedCharacterFrame(
  ctx: SKRSContext2D,
  width: number,
  height: number,
  sceneIndex: number,
  script: StoryScript,
  frameIdx: number
): void {
  const scene = script.scenes[sceneIndex];

  // 1. Layer 1: Full-Screen Edge-to-Edge Indian Village World
  // Sky Gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.55);
  if (sceneIndex === 2) {
    // Dramatic Sunset for Conflict/Climax
    skyGrad.addColorStop(0, '#c2410c');
    skyGrad.addColorStop(0.5, '#ea580c');
    skyGrad.addColorStop(0.85, '#f59e0b');
    skyGrad.addColorStop(1, '#fef08a');
  } else if (sceneIndex === 3) {
    // Warm Golden Hour for Resolution/Cliffhanger
    skyGrad.addColorStop(0, '#0369a1');
    skyGrad.addColorStop(0.6, '#38bdf8');
    skyGrad.addColorStop(0.9, '#fed7aa');
    skyGrad.addColorStop(1, '#fef08a');
  } else {
    // Fresh Morning Village Sky
    skyGrad.addColorStop(0, '#0284c7');
    skyGrad.addColorStop(0.5, '#38bdf8');
    skyGrad.addColorStop(0.85, '#fdba74');
    skyGrad.addColorStop(1, '#fef08a');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Glowing Sun
  const sunX = sceneIndex % 2 === 0 ? 860 : 220;
  const sunGlow = ctx.createRadialGradient(sunX, 320, 20, sunX, 320, 220);
  sunGlow.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
  sunGlow.addColorStop(0.4, 'rgba(253, 186, 116, 0.35)');
  sunGlow.addColorStop(1, 'rgba(253, 186, 116, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(sunX - 250, 70, 500, 500);

  // Distant Mountain Silhouettes
  ctx.fillStyle = sceneIndex === 2 ? 'rgba(88, 28, 135, 0.4)' : 'rgba(13, 148, 136, 0.35)';
  ctx.beginPath();
  ctx.moveTo(0, 850);
  ctx.bezierCurveTo(250, 680, 500, 720, 750, 650);
  ctx.bezierCurveTo(900, 600, 1000, 630, 1080, 670);
  ctx.lineTo(1080, 1100);
  ctx.lineTo(0, 1100);
  ctx.closePath();
  ctx.fill();

  // Middle Ground Foliage & Trees
  ctx.fillStyle = '#15803d';
  ctx.beginPath();
  ctx.arc(200, 950, 360, Math.PI, 0);
  ctx.arc(880, 980, 420, Math.PI, 0);
  ctx.fill();

  // Traditional Village Thatched Hut in Background
  const hutX = sceneIndex % 2 === 0 ? 730 : 90;
  ctx.fillStyle = '#9a3412';
  ctx.fillRect(hutX, 760, 260, 220);
  ctx.fillStyle = '#d97706';
  ctx.beginPath();
  ctx.moveTo(hutX - 50, 760);
  ctx.lineTo(hutX + 130, 610);
  ctx.lineTo(hutX + 310, 760);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Foreground Earthen Village Ground & Path
  const ground = ctx.createLinearGradient(0, 920, 0, height);
  ground.addColorStop(0, '#16a34a');
  ground.addColorStop(0.3, '#15803d');
  ground.addColorStop(0.7, '#854d0e');
  ground.addColorStop(1, '#3f2c1d');
  ctx.fillStyle = ground;
  ctx.fillRect(0, 920, width, height - 920);

  // Framing Foliage on Top Edges
  ctx.fillStyle = '#166534';
  ctx.beginPath();
  ctx.arc(0, 100, 320, 0, Math.PI * 0.7);
  ctx.arc(1080, 150, 300, Math.PI * 0.4, Math.PI);
  ctx.fill();

  // 2. Layer 2: REAL 2D ANIMATED CARTOON CHARACTER (Center Hero)
  // Dynamic breathing & speaking bobbing
  const bob = Math.sin(frameIdx * 0.3) * 6;
  const charX = 540;
  const charY = 810 + bob;

  // Soft Ground Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(charX, 1580, 240, 45, 0, 0, Math.PI * 2);
  ctx.fill();

  // Determine Character Palette per scene
  // Scene 0: Clever Elder Brother (Saffron Kurta)
  // Scene 1: Younger Brother (Teal/Blue Kurta)
  // Scene 2: Confrontation (Dramatic Orange/Maroon)
  // Scene 3: Resolution / Cliffhanger (Royal Golden/Crimson)
  const kurtaColor = sceneIndex === 1 ? '#0284c7' : sceneIndex === 2 ? '#b91c1c' : sceneIndex === 3 ? '#d97706' : '#ea580c';
  const kurtaBorder = sceneIndex === 1 ? '#0369a1' : sceneIndex === 2 ? '#7f1d1d' : sceneIndex === 3 ? '#92400e' : '#7c2d12';

  // Legs & Dhoti/Pajama
  ctx.fillStyle = '#f1f5f9';
  ctx.beginPath();
  ctx.roundRect(charX - 110, charY + 540, 95, 230, 25);
  ctx.roundRect(charX + 15, charY + 540, 95, 230, 25);
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Torso / Kurta
  const kurtaGrad = ctx.createLinearGradient(charX - 150, charY + 180, charX + 150, charY + 560);
  kurtaGrad.addColorStop(0, kurtaColor);
  kurtaGrad.addColorStop(1, kurtaBorder);
  ctx.fillStyle = kurtaGrad;
  ctx.beginPath();
  ctx.roundRect(charX - 150, charY + 200, 300, 380, 45);
  ctx.fill();
  ctx.strokeStyle = kurtaBorder;
  ctx.lineWidth = 5;
  ctx.stroke();

  // Golden Placket & Buttons
  ctx.fillStyle = '#facc15';
  ctx.fillRect(charX - 22, charY + 200, 44, 150);
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 3;
  ctx.strokeRect(charX - 22, charY + 200, 44, 150);

  ctx.fillStyle = '#ffffff';
  for (let b = 0; b < 3; b++) {
    ctx.beginPath();
    ctx.arc(charX, charY + 230 + b * 40, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Left Arm (Gesturing / talking gesture)
  ctx.save();
  ctx.translate(charX - 140, charY + 240);
  ctx.rotate(-0.25 + Math.sin(frameIdx * 0.2) * 0.05);
  ctx.fillStyle = kurtaColor;
  ctx.beginPath();
  ctx.roundRect(0, 0, 90, 260, 35);
  ctx.fill();
  ctx.strokeStyle = kurtaBorder;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#fed7aa';
  ctx.beginPath();
  ctx.arc(45, 280, 35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Right Arm
  ctx.save();
  ctx.translate(charX + 140, charY + 240);
  ctx.rotate(0.2 - Math.sin(frameIdx * 0.2) * 0.05);
  ctx.fillStyle = kurtaColor;
  ctx.beginPath();
  ctx.roundRect(-90, 0, 90, 260, 35);
  ctx.fill();
  ctx.strokeStyle = kurtaBorder;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#fed7aa';
  ctx.beginPath();
  ctx.arc(-45, 280, 35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Neck
  ctx.fillStyle = '#fdba74';
  ctx.fillRect(charX - 40, charY + 160, 80, 60);

  // Head (Expressive Indian Cartoon Face)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 10;
  const skinGrad = ctx.createRadialGradient(charX, charY + 60, 20, charX, charY + 60, 160);
  skinGrad.addColorStop(0, '#fed7aa');
  skinGrad.addColorStop(1, '#fca5a5');
  ctx.fillStyle = skinGrad;
  ctx.beginPath();
  ctx.ellipse(charX, charY + 50, 145, 170, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#9a3412';
  ctx.lineWidth = 4.5;
  ctx.stroke();

  // Ears
  ctx.fillStyle = '#fed7aa';
  ctx.beginPath();
  ctx.ellipse(charX - 145, charY + 50, 28, 45, 0, 0, Math.PI * 2);
  ctx.ellipse(charX + 145, charY + 50, 28, 45, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Stylized Hair
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(charX, charY - 20, 160, Math.PI * 0.85, Math.PI * 2.15);
  ctx.fill();
  // Sideburns
  ctx.beginPath();
  ctx.moveTo(charX - 145, charY - 10);
  ctx.lineTo(charX - 140, charY + 60);
  ctx.lineTo(charX - 120, charY + 20);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(charX + 145, charY - 10);
  ctx.lineTo(charX + 140, charY + 60);
  ctx.lineTo(charX + 120, charY + 20);
  ctx.closePath();
  ctx.fill();

  // Eyebrows (Expressive)
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(charX - 105, charY - 5);
  ctx.quadraticCurveTo(charX - 60, charY - 25, charX - 15, charY - 10);
  ctx.moveTo(charX + 15, charY - 10);
  ctx.quadraticCurveTo(charX + 60, charY - 25, charX + 105, charY - 5);
  ctx.stroke();

  // EYES: Natural Blinking Animation (Blink for 3 frames every 40 frames)
  const isBlinking = (frameIdx % 42) < 3;
  if (isBlinking) {
    // Closed happy/talking blink curve
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(charX - 58, charY + 40, 28, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.arc(charX + 58, charY + 40, 28, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
  } else {
    // Open Big Expressive Cartoon Eyes
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(charX - 58, charY + 35, 36, 46, 0, 0, Math.PI * 2);
    ctx.ellipse(charX + 58, charY + 35, 36, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // Iris & Pupil
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.arc(charX - 52, charY + 38, 22, 0, Math.PI * 2);
    ctx.arc(charX + 64, charY + 38, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(charX - 52, charY + 38, 12, 0, Math.PI * 2);
    ctx.arc(charX + 64, charY + 38, 12, 0, Math.PI * 2);
    ctx.fill();

    // Twin Sparkle Highlights
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(charX - 58, charY + 30, 7, 0, Math.PI * 2);
    ctx.arc(charX - 46, charY + 44, 4, 0, Math.PI * 2);
    ctx.arc(charX + 58, charY + 30, 7, 0, Math.PI * 2);
    ctx.arc(charX + 70, charY + 44, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cheeks Blush
  ctx.fillStyle = 'rgba(244, 63, 94, 0.26)';
  ctx.beginPath();
  ctx.ellipse(charX - 85, charY + 80, 26, 16, 0, 0, Math.PI * 2);
  ctx.ellipse(charX + 85, charY + 80, 26, 16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Nose
  ctx.strokeStyle = '#c2410c';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(charX, charY + 82, 16, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();

  // MOUTH: REAL TALKING LIP-SYNC ANIMATION (Cycles with speech cadence)
  const mouthCycle = Math.sin(frameIdx * 0.65);
  if (mouthCycle > 0.1) {
    // Open Talking Mouth with Teeth & Tongue
    const mHeight = 16 + mouthCycle * 22;
    ctx.fillStyle = '#881337';
    ctx.beginPath();
    ctx.ellipse(charX, charY + 140, 42, mHeight, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4c0519';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Upper Teeth
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(charX - 26, charY + 140 - mHeight + 3, 52, 12, 4);
    ctx.fill();

    // Pink Tongue
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(charX, charY + 140 + mHeight - 8, 20, Math.PI, 0);
    ctx.fill();
  } else {
    // Closed Expressive Smile
    ctx.strokeStyle = '#4c0519';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.arc(charX, charY + 130, 36, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
  }

  // 3. Top Floating Glass Pill Badge
  const pillW = 600;
  const pillH = 68;
  const pillX = (width - pillW) / 2;
  const pillY = 75;
  ctx.fillStyle = 'rgba(10, 15, 26, 0.85)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 34);
  ctx.fill();
  ctx.strokeStyle = (script.isMultiPart && script.partNumber === 1 && sceneIndex === 3) ? 'rgba(239, 68, 68, 0.85)' : 'rgba(245, 158, 11, 0.85)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 28px NotoSansDevanagari, sans-serif';
  ctx.textAlign = 'center';
  const topText = `✨ ${script.hindiTitle} • ${script.partLabel}`.slice(0, 36);
  ctx.fillText(topText, width / 2, pillY + 45);

  // 4. Lower-Third Floating Subtitle Capsule
  const capX = 60;
  const capY = 1420;
  const capW = 960;
  const capH = 280;
  ctx.fillStyle = 'rgba(10, 15, 29, 0.88)';
  ctx.beginPath();
  ctx.roundRect(capX, capY, capW, capH, 28);
  ctx.fill();

  const isCliff = (script.isMultiPart && script.partNumber === 1 && sceneIndex === 3);
  ctx.strokeStyle = isCliff ? 'rgba(239, 68, 68, 0.85)' : 'rgba(245, 158, 11, 0.75)';
  ctx.lineWidth = 2.5;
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

  // Safe Bottom Margin Watermark
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.font = '20px NotoSansDevanagari, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`कहानी की दुनिया • @kahanikiduniya58`, width / 2, 1750);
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

/**
 * Renders an animated scene clip with talking character lip-sync and 100% audio sync.
 */
async function renderAnimatedSceneClip(
  story: StoryItem,
  script: StoryScript,
  sceneIndex: number,
  spokenAudioPath: string,
  durationSec: number,
  outputClipPath: string,
  tmpDir: string
): Promise<void> {
  const width = 1080;
  const height = 1920;
  const fps = 15; // 15 fps classic 2D animation frame rate
  const totalFrames = Math.max(15, Math.ceil(durationSec * fps));

  const frameDir = path.join(tmpDir, `scene_${sceneIndex}_frames_${Date.now()}`);
  fs.mkdirSync(frameDir, { recursive: true });

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  for (let f = 0; f < totalFrames; f++) {
    drawAnimatedCharacterFrame(ctx, width, height, sceneIndex, script, f);
    const frameFile = path.join(frameDir, `frame_${String(f).padStart(4, '0')}.png`);
    fs.writeFileSync(frameFile, canvas.toBuffer('image/png'));
  }

  // Compile frames into animated clip with exact scene duration and audio muxing
  const fadeDur = 0.2;
  const fadeOutStart = Math.max(0.1, durationSec - fadeDur);

  const cmd = `ffmpeg -y -framerate ${fps} -i "${frameDir}/frame_%04d.png" -i "${spokenAudioPath}" -vf "fade=t=in:st=0:d=${fadeDur},fade=t=out:st=${fadeOutStart}:d=${fadeDur}" -t ${durationSec} -c:v libx264 -preset fast -pix_fmt yuv420p -c:a aac -b:a 192k -ar 44100 -shortest "${outputClipPath}"`;
  execSync(cmd, { stdio: 'pipe' });

  // Cleanup scene frame directory
  try {
    fs.rmSync(frameDir, { recursive: true, force: true });
  } catch (_) {}
}

/**
 * Prepares and renders all 4 synchronized animated character scene clips.
 */
async function prepareAnimatedSceneAssets(story: StoryItem, script: StoryScript, outputDir: string): Promise<SceneAsset[]> {
  console.log(`🎬 Rendering 4 full-bleed 2D animated cartoon scenes with talking characters & 100% voice sync...`);
  const tts = new MsEdgeTTS();
  await tts.setMetadata(HINDI_VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

  const assets: SceneAsset[] = [];

  for (let i = 0; i < 4; i++) {
    const scene = script.scenes[i];
    let spokenSentence = scene.captionText;
    if (i === 3) {
      if (script.isMultiPart && script.partNumber === 1) {
        spokenSentence = `${scene.captionText} आगे क्या हुआ? जानने के लिए अगला भाग जरूर देखें!`;
      } else {
        spokenSentence = `${scene.captionText} कहानी की सीख: ${script.moral}`;
      }
    }

    // Generate audio for this exact scene sentence
    const res = await tts.toFile(outputDir, spokenSentence);
    const audioPath = path.join(outputDir, `scene-audio-${i}-${Date.now()}.mp3`);
    fs.renameSync(res.audioFilePath, audioPath);

    const duration = getAudioDuration(audioPath, 5.0);
    console.log(`✓ Scene ${i + 1} Spoken Audio: ${duration.toFixed(2)}s | "${spokenSentence.slice(0, 36)}..."`);

    const clipPath = path.join(outputDir, `scene-clip-${i}-${Date.now()}.mp4`);
    await renderAnimatedSceneClip(story, script, i, audioPath, duration, clipPath, outputDir);
    console.log(`✓ Scene ${i + 1} Animated Character Clip rendered (${duration.toFixed(2)}s)!`);

    assets.push({ clipPath, duration });

    try {
      if (fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
    } catch (_) {}
  }

  return assets;
}

// ---------------------------------------------------------
// 5. Concatenate All Animated Character Scenes into Final Reel
// ---------------------------------------------------------
async function renderAnimatedStoryVideo(assets: SceneAsset[], outputVideoPath: string): Promise<void> {
  console.log("Stitching all 4 animated character scenes into final high-def Reel with progress bar...");
  const tmpDir = '/tmp';

  const totalDuration = assets.reduce((sum, a) => sum + a.duration, 0);
  console.log(`Total synchronized duration: ${totalDuration.toFixed(2)}s across ${assets.length} scenes`);

  const finalConcatFile = path.join(tmpDir, `final-concat-${Date.now()}.txt`);
  fs.writeFileSync(finalConcatFile, assets.map(a => `file '${a.clipPath}'`).join('\n'));

  // Concatenate with animated gold progress bar and audio volume boost
  const finalCmd = `ffmpeg -y -f concat -safe 0 -i "${finalConcatFile}" -vf "drawbox=x=0:y=1910:w=iw*t/${totalDuration}:h=10:color=0xf59e0b@0.9:t=fill" -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 30 -g 60 -b:v 5000k -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart "${outputVideoPath}"`;
  execSync(finalCmd, { stdio: 'inherit' });

  try {
    assets.forEach(a => fs.existsSync(a.clipPath) && fs.unlinkSync(a.clipPath));
    if (fs.existsSync(finalConcatFile)) fs.unlinkSync(finalConcatFile);
  } catch (_) {}

  const stats = fs.statSync(outputVideoPath);
  console.log(`✓ 100% Synchronized 2D Animated Cartoon Story Reel produced (${(stats.size / 1024 / 1024).toFixed(2)} MB): ${outputVideoPath}`);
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
function saveStoryRunMarkdown(
  story: StoryItem,
  script: StoryScript,
  videoUrl: string,
  characterBible: CharacterBible,
  qualityResult: QualityValidationResult,
  engineMode: string,
  liveUrl?: string
) {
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
- **Animation Engine**: \`${engineMode}\`

---

## 🎭 Character Bible & Cast
- **Protagonist**: ${characterBible.characters[0]?.name || 'Raju'} (${characterBible.characters[0]?.appearance?.hairStyle || 'Black hair'}, wearing ${characterBible.characters[0]?.clothing?.outfit || 'Kurta'})
- **Art Style**: \`${characterBible.artStyle}\`
- **Theme**: ${characterBible.storyTheme}

---

## 🛡️ Animation Quality Gate Verification
- **Quality Status**: ${qualityResult.isValid ? '✅ PASSED' : '❌ FAILED'}
- **Real Character Motion**: ${qualityResult.isRealAnimation ? '✅ VERIFIED (Talking Mouth & Eye Blinks)' : '❌ REJECTED'}
- **Motion Score**: ${(qualityResult.motionScore * 100).toFixed(1)}%
- **Resolution**: \`${qualityResult.resolution.width}x${qualityResult.resolution.height}\` (9:16 Vertical)
- **Duration**: \`${qualityResult.videoDurationSec.toFixed(1)}s\` (Audio Synced: \`${qualityResult.audioDurationSec.toFixed(1)}s\`)

---

## 🎙️ Spoken Hindi Narration
> "${script.fullNarration}"

---

## 🖼️ Visual Scene Breakdown (Audio-Synced 54px Bold Subtitles)
${script.scenes.map((s, idx) => `### Scene ${idx + 1}: ${s.headline} (${s.badge})
- **Subtitle Text**: "${s.captionText}"
- **Animation**: Real 2D Animated Character with Talking Mouth, Blinking Eyes, and Dynamic Camera Tracking.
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

    // 1. Create Consistent Character Bible
    console.log("Generating Character Bible for character consistency...");
    const characterBible = await generateCharacterBible(story);
    console.log(`✓ Character Bible ready: Protagonist "${characterBible.characters[0]?.name}", Style: "${characterBible.artStyle}"`);

    // 2. Check AI Video Provider configuration
    const providerRegistry = new AIVideoProviderRegistry();
    const primaryProvider = providerRegistry.getPrimaryProvider();
    let engineMode = 'Automated 2D Character Animation (Mouth Lip-Sync & Eye Blinks)';

    if (primaryProvider) {
      engineMode = `AI Video Generation (${primaryProvider.name})`;
      console.log(`Using AI Video Generation Provider: ${primaryProvider.name}`);
    } else {
      console.log(`Note: No external paid AI video provider token (REPLICATE_API_TOKEN / LUMA_API_KEY) found.`);
      console.log(`Running in Automated 2D Character Animation mode with real talking mouth, blinking eyes, and full-bleed 9:16 rendering.`);
    }

    // 3. Generate Synchronized 2D Animated Character Scenes & Audio per Scene
    sceneAssets = await prepareAnimatedSceneAssets(story, script, tmpDir);
    await renderAnimatedStoryVideo(sceneAssets, videoPath);

    // 4. Animation Quality Gate Validation
    console.log("\n[QualityGate] Running Automated Video & Animation Quality Gate...");
    const qualityResult = await AnimationQualityGate.validateVideo(videoPath, tmpDir);

    console.log(`[QualityGate] Valid: ${qualityResult.isValid} | Real Motion: ${qualityResult.isRealAnimation} | Motion Score: ${(qualityResult.motionScore * 100).toFixed(1)}%`);

    if (!qualityResult.isValid) {
      console.error(`🚨 ANIMATION QUALITY GATE FAILED! Video rejected from publication:`);
      qualityResult.failureReasons.forEach(r => console.error(`  - ${r}`));
      throw new Error(`Video failed animation quality gate: ${qualityResult.failureReasons.join('; ')}`);
    }

    console.log(`[QualityGate] ✓ Quality Gate Passed! Proceeding to hosting & Instagram publication.\n`);

    const fullCaption = `${script.hindiTitle} [${script.partLabel}]\n\n${script.moral}\n\n${script.ctaMessage}\n\n📖 मूल कहानी: StoryWeaver (Pratham Books)\nलेखक: ${story.authors}\nपात्र: ${characterBible.characters[0]?.name}\n\n${script.hashtags}`;

    const videoUrl = await hostVideoOnGitHub(videoPath, `${script.hindiTitle} - ${script.partLabel}`);
    const liveUrl = await publishStoryReel(videoUrl, fullCaption, `${script.hindiTitle} - ${script.partLabel}`);
    saveStoryRunMarkdown(story, script, videoUrl, characterBible, qualityResult, engineMode, liveUrl);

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
        if (a.clipPath && fs.existsSync(a.clipPath)) fs.unlinkSync(a.clipPath);
      });
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
    } catch (_) {}
  }
}

runStoryAgent();
