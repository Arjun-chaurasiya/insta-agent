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

    return {
      story: {
        id: d.id || state.inProgress.storyId,
        title: d.name || state.inProgress.title,
        slug: d.slug || state.inProgress.slug,
        description: d.description || state.inProgress.description,
        authors,
        illustrators,
        imageUrl,
        publisher: d.publisher?.name || 'Pratham Books'
      },
      targetPart: 2
    };
  }

  // Otherwise, fetch a brand new story from StoryWeaver API
  console.log("Fetching top-rated Hindi stories from StoryWeaver API...");
  let selectedSummary: any = null;
  let page = 1;

  while (!selectedSummary && page <= 20) {
    const searchRes = await axios.get('https://storyweaver.org.in/api/v1/books-search', {
      params: {
        'languages[]': 'Hindi',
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
      params: { 'languages[]': 'Hindi', sort: 'Most Liked', page: 1, per_page: 1 }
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

  return {
    story: {
      id: d.id || selectedSummary.id,
      title: d.name || selectedSummary.title,
      slug: d.slug || selectedSummary.slug,
      description: d.description || selectedSummary.title,
      authors,
      illustrators,
      imageUrl,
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
    prompt = `You are a viral Indian children's storyteller for Instagram Reels (@kahanikiduniya58).
Based on this illustrated story from StoryWeaver:
Title: ${story.title}
Synopsis: ${story.description}
Author: ${story.authors}

Decide the best structure:
1. If the story has a simple, sweet moral that can be 100% completed from start to finish with a satisfying resolution in 25-30 seconds: set isMultiPart=false (partLabel="पूर्ण कहानी / FULL STORY").
2. If the story has an exciting mystery, adventure, or conflict that works best as a 2-part cliffhanger: set isMultiPart=true (partLabel="भाग १ / PART 1"). End the narration with a suspenseful cliffhanger hook and ask viewers to follow to see Part 2!

Return strictly valid JSON:
{
  "isMultiPart": boolean,
  "partNumber": 1,
  "partLabel": "पूर्ण कहानी / FULL STORY" OR "भाग १ / PART 1",
  "hindiTitle": "कहानी का आकर्षक हिंदी शीर्षक (max 5 words)",
  "fullNarration": "Continuous spoken storytelling narration in pure, emotional Hindi (50-60 words). If isMultiPart=true: build suspense and end with an exciting cliffhanger hook. If isMultiPart=false: complete the story from start to finish with a moral. No English words, no asterisks, no emojis.",
  "scenes": [
    {
      "badge": "✨ दृश्य १",
      "headline": "...",
      "captionText": "..."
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
  "moral": "कहानी की मुख्य सीख (या भाग १ का सस्पेंस सबक)",
  "ctaMessage": "If isMultiPart: 'भाग २ देखने के लिए अभी फॉलो करें: @kahanikiduniya58' If complete: 'रोज़ाना नई कहानी के लिए अभी फॉलो करें: @kahanikiduniya58'",
  "caption": "Instagram caption in Hindi with hooks and context",
  "hashtags": "#KahaniKiDuniya #HindiKahaniya #StoryWeaver #HindiStories #BalKahani #MoralStories"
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
// 4. Render Pre & Post (Audio-Synced Pop-In) Scene Images
// ---------------------------------------------------------
interface SceneFrames {
  prePath: string;  // Before sound: clean artwork
  postPath: string; // As sound plays: BIG BOLD TEXT POPPED IN
}

async function renderAllStorySceneFrames(story: StoryItem, script: StoryScript, outputDir: string): Promise<SceneFrames[]> {
  console.log(`Rendering 4 scene frames with BIG BOLD audio-synced text [${script.partLabel}]...`);
  const width = 1080;
  const height = 1920;
  const sceneFrames: SceneFrames[] = [];

  let bookImg: any = null;
  try {
    bookImg = await loadImage(story.imageUrl);
  } catch (err) {
    console.log("Illustration load note: Using gradient frame fallback.");
  }

  for (let i = 0; i < 4; i++) {
    const scene = script.scenes[i];

    // --- FRAME A: Base Frame (Illustration + Header, before text pops in) ---
    const baseCanvas = createCanvas(width, height);
    const bCtx = baseCanvas.getContext('2d');

    // Background gradient
    const bgGrad = bCtx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, '#1c1917');
    bgGrad.addColorStop(0.5, '#292524');
    bgGrad.addColorStop(1, '#0c0a09');
    bCtx.fillStyle = bgGrad;
    bCtx.fillRect(0, 0, width, height);

    // Glow accent
    const glow = bCtx.createRadialGradient(width / 2, 600, 50, width / 2, 600, 600);
    const glowColor = (script.isMultiPart && script.partNumber === 1 && i === 3)
      ? 'rgba(239, 68, 68, 0.3)'
      : i === 3
      ? 'rgba(245, 158, 11, 0.28)'
      : 'rgba(99, 102, 241, 0.2)';
    glow.addColorStop(0, glowColor);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    bCtx.fillStyle = glow;
    bCtx.fillRect(0, 0, width, height);

    // Top Pill Badge with Prominent Part Indicator
    bCtx.fillStyle = (script.isMultiPart && script.partNumber === 1) ? '#ef4444' : '#f59e0b';
    bCtx.beginPath();
    bCtx.roundRect(120, 110, 840, 76, 38);
    bCtx.fill();

    bCtx.fillStyle = '#000000';
    bCtx.font = 'bold 34px NotoSansDevanagari, sans-serif';
    bCtx.textAlign = 'center';
    bCtx.fillText(`✨ ${script.partLabel} | कहानी की दुनिया [${i + 1}/4]`, width / 2, 162);

    // Story Headline for Scene
    bCtx.fillStyle = '#fef3c7';
    bCtx.font = 'bold 50px NotoSansDevanagari, sans-serif';
    bCtx.fillText(i === 0 ? script.hindiTitle : scene.headline, width / 2, 245);

    // Illustration Frame (Generously sized upper frame)
    const imgX = 70;
    const imgY = 290;
    const imgW = 940;
    const imgH = 750;

    if (bookImg) {
      bCtx.save();
      bCtx.beginPath();
      bCtx.roundRect(imgX, imgY, imgW, imgH, 36);
      bCtx.clip();

      if (i === 1) {
        bCtx.drawImage(bookImg, imgX - 70, imgY - 40, imgW + 140, imgH + 80);
      } else if (i === 2) {
        bCtx.drawImage(bookImg, imgX + 40, imgY - 30, imgW + 90, imgH + 60);
      } else {
        bCtx.drawImage(bookImg, imgX, imgY, imgW, imgH);
      }
      bCtx.restore();

      bCtx.strokeStyle = (script.isMultiPart && script.partNumber === 1 && i === 3) ? '#ef4444' : '#f59e0b';
      bCtx.lineWidth = 4;
      bCtx.beginPath();
      bCtx.roundRect(imgX, imgY, imgW, imgH, 36);
      bCtx.stroke();
    }

    // Credits Line below illustration
    const credY = 1060;
    bCtx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    bCtx.beginPath();
    bCtx.roundRect(imgX, credY, imgW, 50, 16);
    bCtx.fill();

    bCtx.fillStyle = '#cbd5e1';
    bCtx.font = '22px NotoSansDevanagari, sans-serif';
    bCtx.textAlign = 'center';
    bCtx.fillText(`मूल पुस्तक: ${story.title} | ${story.authors} | Pratham Books (CC-BY 4.0)`.slice(0, 72), width / 2, credY + 34);

    // Footer Branding
    const footerY = 1760;
    bCtx.fillStyle = '#ffffff';
    bCtx.font = 'bold 36px NotoSansDevanagari, sans-serif';
    bCtx.textAlign = 'center';
    bCtx.fillText('@kahanikiduniya58', width / 2, footerY);

    bCtx.fillStyle = '#fbbf24';
    bCtx.font = 'bold 24px NotoSansDevanagari, sans-serif';
    bCtx.fillText('🔊 आवाज़ ऑन करें (TAP SCREEN FOR SOUND)', width / 2, footerY + 45);

    const prePath = path.join(outputDir, `scene-${i + 1}-pre-${Date.now()}.png`);
    fs.writeFileSync(prePath, baseCanvas.toBuffer('image/png'));

    // --- FRAME B: Popped-In Frame (With HUGE BOLD TEXT Banner) ---
    const postCanvas = createCanvas(width, height);
    const pCtx = postCanvas.getContext('2d');
    pCtx.drawImage(baseCanvas, 0, 0);

    const boxY = 1130;
    const boxH = 580;

    if (i === 3) {
      // Scene 4: Cliffhanger OR Moral
      if (script.isMultiPart && script.partNumber === 1) {
        // Red Cliffhanger Box
        pCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        pCtx.beginPath();
        pCtx.roundRect(imgX, boxY, imgW, boxH, 36);
        pCtx.fill();

        pCtx.strokeStyle = '#ef4444';
        pCtx.lineWidth = 4;
        pCtx.stroke();

        pCtx.fillStyle = '#fca5a5';
        pCtx.font = 'bold 38px NotoSansDevanagari, sans-serif';
        pCtx.textAlign = 'left';
        pCtx.fillText('⏳ क्या होगा आगे? (CLIFFHANGER):', imgX + 50, boxY + 70);

        pCtx.fillStyle = '#ffffff';
        pCtx.font = 'bold 54px NotoSansDevanagari, sans-serif';
        const lines = wrapText(pCtx, `कहानी का रोमांचक मोड़ आ गया है! आगे क्या हुआ?`, imgW - 100);
        let cy = boxY + 160;
        for (const line of lines.slice(0, 2)) {
          pCtx.fillText(line, imgX + 50, cy);
          cy += 75;
        }

        // Highlight Pill
        pCtx.fillStyle = '#ef4444';
        pCtx.beginPath();
        pCtx.roundRect(imgX + 40, boxY + 360, imgW - 80, 140, 28);
        pCtx.fill();

        pCtx.fillStyle = '#ffffff';
        pCtx.font = 'bold 44px NotoSansDevanagari, sans-serif';
        pCtx.textAlign = 'center';
        pCtx.fillText('👉 भाग २ देखने के लिए अभी फॉलो करें!', width / 2, boxY + 445);
      } else {
        // Golden Moral Box
        pCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        pCtx.beginPath();
        pCtx.roundRect(imgX, boxY, imgW, boxH, 36);
        pCtx.fill();

        pCtx.strokeStyle = '#f59e0b';
        pCtx.lineWidth = 4;
        pCtx.stroke();

        pCtx.fillStyle = '#f59e0b';
        pCtx.font = 'bold 38px NotoSansDevanagari, sans-serif';
        pCtx.textAlign = 'left';
        pCtx.fillText('💡 आज की सीख (MORAL):', imgX + 50, boxY + 70);

        pCtx.fillStyle = '#fef08a';
        pCtx.font = 'bold 52px NotoSansDevanagari, sans-serif';
        const moralLines = wrapText(pCtx, script.moral, imgW - 100);
        let my = boxY + 160;
        for (const ml of moralLines.slice(0, 3)) {
          pCtx.fillText(ml, imgX + 50, my);
          my += 75;
        }

        // CTA Pill
        pCtx.fillStyle = '#f59e0b';
        pCtx.beginPath();
        pCtx.roundRect(imgX + 40, boxY + 410, imgW - 80, 120, 26);
        pCtx.fill();

        pCtx.fillStyle = '#000000';
        pCtx.font = 'bold 40px NotoSansDevanagari, sans-serif';
        pCtx.textAlign = 'center';
        pCtx.fillText('👉 रोज़ाना नई कहानी के लिए फॉलो करें!', width / 2, boxY + 485);
      }
    } else {
      // Scenes 1, 2, 3: MASSIVE BOLD DIALOGUE CARD
      pCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      pCtx.beginPath();
      pCtx.roundRect(imgX, boxY, imgW, boxH, 36);
      pCtx.fill();

      pCtx.strokeStyle = '#f59e0b';
      pCtx.lineWidth = 4;
      pCtx.stroke();

      // Top Tag
      pCtx.fillStyle = '#f59e0b';
      pCtx.font = 'bold 36px NotoSansDevanagari, sans-serif';
      pCtx.textAlign = 'left';
      pCtx.fillText(`दृश्य ${i + 1}: ${scene.headline}`, imgX + 50, boxY + 65);

      // BIG 54px TEXT!
      pCtx.fillStyle = '#ffffff';
      pCtx.font = 'bold 54px NotoSansDevanagari, sans-serif';
      const captionLines = wrapText(pCtx, `"${scene.captionText}"`, imgW - 100);
      let cy = boxY + 160;
      for (const cl of captionLines.slice(0, 4)) {
        pCtx.fillText(cl, imgX + 50, cy);
        cy += 75;
      }

      // Progress cue
      pCtx.fillStyle = '#94a3b8';
      pCtx.font = 'italic 28px NotoSansDevanagari, sans-serif';
      pCtx.fillText('सुनिए आगे क्या हुआ... 🎧', imgX + 50, boxY + 520);
    }

    const postPath = path.join(outputDir, `scene-${i + 1}-post-${Date.now()}.png`);
    fs.writeFileSync(postPath, postCanvas.toBuffer('image/png'));

    sceneFrames.push({ prePath, postPath });
  }

  return sceneFrames;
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
// 5. Render Video with Audio-Synced Pop-In & Ken Burns Motion
// ---------------------------------------------------------
async function renderAnimatedStoryVideo(frames: SceneFrames[], audioPath: string, outputVideoPath: string): Promise<void> {
  console.log("Composing multi-scene Reel with audio-synced text pop-in & zoom motion...");
  const tmpDir = '/tmp';

  const totalDuration = getAudioDuration(audioPath, 24.0);
  const sceneDur = totalDuration / frames.length;
  const popDelay = 0.35; // Text pops in 0.35s after voice begins
  const postDur = Math.max(1.0, sceneDur - popDelay);
  const fps = 30;

  console.log(`Total duration: ${totalDuration.toFixed(1)}s (${sceneDur.toFixed(1)}s/scene, text pops at ${popDelay}s)`);

  const sceneClipPaths: string[] = [];

  for (let i = 0; i < frames.length; i++) {
    const preClip = path.join(tmpDir, `sc-${i}-pre-${Date.now()}.mp4`);
    const postClip = path.join(tmpDir, `sc-${i}-post-${Date.now()}.mp4`);
    const mergedSceneClip = path.join(tmpDir, `scene-merged-${i}-${Date.now()}.mp4`);

    // Part A: Pre-sound frame (0 to 0.35s)
    execSync(`ffmpeg -y -loop 1 -i "${frames[i].prePath}" -t ${popDelay} -c:v libx264 -pix_fmt yuv420p "${preClip}"`, { stdio: 'inherit' });

    // Part B: Post-sound frame with Ken Burns zoom motion (0.35s to end of scene)
    const framesPost = Math.ceil(postDur * fps);
    const motion = i % 2 === 0
      ? `zoompan=z='min(zoom+0.0012,1.2)':d=${framesPost}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps}`
      : `zoompan=z='max(1.15-0.0012*on,1.0)':d=${framesPost}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps}`;

    execSync(`ffmpeg -y -loop 1 -i "${frames[i].postPath}" -vf "${motion}" -t ${postDur} -c:v libx264 -pix_fmt yuv420p "${postClip}"`, { stdio: 'inherit' });

    // Concat pre and post for this scene
    const pairFile = path.join(tmpDir, `pair-${i}-${Date.now()}.txt`);
    fs.writeFileSync(pairFile, `file '${preClip}'\nfile '${postClip}'\n`);
    execSync(`ffmpeg -y -f concat -safe 0 -i "${pairFile}" -c copy "${mergedSceneClip}"`, { stdio: 'inherit' });

    sceneClipPaths.push(mergedSceneClip);

    try {
      fs.unlinkSync(preClip);
      fs.unlinkSync(postClip);
      fs.unlinkSync(pairFile);
    } catch (_) {}
  }

  // Concatenate all scenes into final video + mix audio + add gold progress bar
  const finalConcatFile = path.join(tmpDir, `final-concat-${Date.now()}.txt`);
  fs.writeFileSync(finalConcatFile, sceneClipPaths.map(p => `file '${p}'`).join('\n'));

  const finalCmd = `ffmpeg -y -f concat -safe 0 -i "${finalConcatFile}" -i "${audioPath}" -vf "drawbox=x=0:y=1908:w=iw*t/${totalDuration}:h=12:color=0xf59e0b@0.9:t=fill" -c:v libx264 -pix_fmt yuv420p -r 30 -g 60 -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart -shortest "${outputVideoPath}"`;
  execSync(finalCmd, { stdio: 'inherit' });

  try {
    sceneClipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
    if (fs.existsSync(finalConcatFile)) fs.unlinkSync(finalConcatFile);
  } catch (_) {}

  const stats = fs.statSync(outputVideoPath);
  console.log(`Animated multi-scene Reel produced (${(stats.size / 1024 / 1024).toFixed(2)} MB): ${outputVideoPath}`);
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
  let sceneFrames: SceneFrames[] = [];

  try {
    const { story, targetPart } = await getNextStoryToProcess();
    const script = await adaptStoryWithGemini(story, targetPart);

    console.log(`\n--- Story Script [${script.partLabel}] ---`);
    console.log(`Title: ${script.hindiTitle}`);
    console.log(`Narration: ${script.fullNarration}`);
    console.log(`Moral: ${script.moral}`);
    console.log(`CTA: ${script.ctaMessage}\n`);

    const fullCaption = `${script.hindiTitle} [${script.partLabel}]\n\n${script.moral}\n\n${script.ctaMessage}\n\n📖 मूल कहानी: StoryWeaver (Pratham Books)\nलेखक: ${story.authors}\nचित्रकार: ${story.illustrators} (CC-BY 4.0)\n\n${script.hashtags}`;

    sceneFrames = await renderAllStorySceneFrames(story, script, tmpDir);
    const audioPath = await generateHindiVoiceover(script.fullNarration, tmpDir);
    await renderAnimatedStoryVideo(sceneFrames, audioPath, videoPath);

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
      sceneFrames.forEach(f => {
        if (fs.existsSync(f.prePath)) fs.unlinkSync(f.prePath);
        if (fs.existsSync(f.postPath)) fs.unlinkSync(f.postPath);
      });
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
    } catch (_) {}
  }
}

runStoryAgent();
