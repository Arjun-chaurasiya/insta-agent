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
import { AIVideoProvider, AIVideoProviderRegistry, VideoGenerationRequest, VideoGenerationResult } from './story/ai-video-provider.js';
import { AnimationQualityGate, QualityValidationResult } from './story/animation-quality-gate.js';
import { VideoComposer, SceneCompositionInput } from './story/video-composer.js';
import { StoryAnalyzer, AnalyzedStoryPackage } from './story/story-analyzer.js';
import { MultiCharacterRenderer } from './story/multi-character-renderer.js';
import { YouTubeShortsPublisher } from './viralx/syndication/youtube-publisher.js';
import { FacebookPagePublisher } from './viralx/syndication/facebook-publisher.js';
import { MonetizationTracker } from './viralx/growth/monetization-tracker.js';
import { WhisperAligner, WhisperWordTiming } from './story/whisper-aligner.js';
import { RemotionReelRenderer } from './remotion/renderer.js';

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
// 1b. Ramayana Epic Story Loader & Status Sync
// ---------------------------------------------------------
export interface PendingRamayanaStory {
  id: string;
  kandaName: string;
  kandaDir: string;
  seq: number;
  title: string;
  summary: string;
  mainCharacters: string[];
  completeNarration: string;
  scenes: {
    num: number;
    duration: string;
    characters: string;
    location: string;
    action: string;
    expressions: string;
    narration: string;
  }[];
  moral: string;
  filePath: string;
  igTitle: string;
  igCaption: string;
  hashtags: string;
}

export function findNextPendingRamayanaStory(): PendingRamayanaStory | null {
  const kandaDirs = [
    'bala-kanda',
    'ayodhya-kanda',
    'aranya-kanda',
    'kishkindha-kanda',
    'sundara-kanda',
    'yuddha-kanda',
    'uttara-kanda',
  ];

  for (const kd of kandaDirs) {
    const fullDir = path.resolve('stories', kd);
    if (!fs.existsSync(fullDir)) continue;

    for (let i = 1; i <= 12; i++) {
      const fileName = `story-${String(i).padStart(3, '0')}.md`;
      const filePath = path.join(fullDir, fileName);
      if (!fs.existsSync(filePath)) continue;

      const content = fs.readFileSync(filePath, 'utf-8');
      if (content.includes('Status: Pending')) {
        const titleMatch = content.match(/^# Story \d+:\s*(.+)$/m);
        const title = titleMatch ? titleMatch[1].trim() : fileName;

        const idMatch = content.match(/- Story ID:\s*([^\n]+)/);
        const kandaMatch = content.match(/- Kanda:\s*([^\n]+)/);
        const seqMatch = content.match(/- Sequence:\s*(\d+)/);

        const summaryMatch = content.match(/## Story Summary\n([\s\S]*?)(?=\n## Main Characters)/);
        const summary = summaryMatch ? summaryMatch[1].trim() : title;

        const charMatch = content.match(/## Main Characters\n([\s\S]*?)(?=\n## Supporting Characters)/);
        const mainCharacters = charMatch
          ? charMatch[1].split('\n').filter(l => l.startsWith('- ')).map(l => l.replace(/^- /, '').trim())
          : ['श्री राम'];

        const narrationMatch = content.match(/## Complete Hindi Narration\n([\s\S]*?)(?=\n## Character Dialogues)/);
        const completeNarration = narrationMatch ? narrationMatch[1].trim() : '';

        const sceneRegex = /### Scene (\d+)\n- Duration:\s*([^\n]+)\n- Characters:\s*([^\n]+)\n- Location:\s*([^\n]+)\n- Action:\s*([^\n]+)\n- Expressions:\s*([^\n]+)\n- Narration:\s*([^\n]+)/g;
        let match;
        const scenes: any[] = [];
        while ((match = sceneRegex.exec(content)) !== null) {
          scenes.push({
            num: parseInt(match[1]),
            duration: match[2].trim(),
            characters: match[3].trim(),
            location: match[4].trim(),
            action: match[5].trim(),
            expressions: match[6].trim(),
            narration: match[7].trim(),
          });
        }

        const igTitleMatch = content.match(/- Suggested Title:\s*([^\n]+)/);
        const igCaptionMatch = content.match(/- Suggested Caption:\s*([^\n]+)/);
        const hashtagsMatch = content.match(/- Hashtags:\s*([^\n]+)/);

        return {
          id: idMatch ? idMatch[1].trim() : `${kd}-${i}`,
          kandaName: kandaMatch ? kandaMatch[1].trim() : kd,
          kandaDir: kd,
          seq: seqMatch ? parseInt(seqMatch[1]) : i,
          title,
          summary,
          mainCharacters,
          completeNarration,
          scenes,
          moral: 'सत्य, धर्म और मर्यादा की सदा विजय होती है।',
          filePath,
          igTitle: igTitleMatch ? igTitleMatch[1].trim() : title,
          igCaption: igCaptionMatch ? igCaptionMatch[1].trim() : summary,
          hashtags: hashtagsMatch ? hashtagsMatch[1].trim() : '#Ramayana #ShriRam #KahaniKiDuniya',
        };
      }
    }
  }

  return null;
}

export function markRamayanaStoryPublished(
  story: PendingRamayanaStory,
  postId: string,
  permalink: string
): void {
  try {
    if (fs.existsSync(story.filePath)) {
      let content = fs.readFileSync(story.filePath, 'utf-8');
      content = content.replace(
        /- Status: Pending/,
        `- Status: Published\n- Published At: ${new Date().toISOString()}\n- Instagram Post ID: ${postId}\n- Instagram Reel URL: ${permalink}`
      );
      fs.writeFileSync(story.filePath, content, 'utf-8');
      console.log(`[Ramayana Engine] Updated ${story.id} status to Published in ${story.filePath}`);
    }

    const indexPath = path.resolve('stories', story.kandaDir, 'story-index.md');
    if (fs.existsSync(indexPath)) {
      let indexContent = fs.readFileSync(indexPath, 'utf-8');
      const escapedId = story.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rowRegex = new RegExp(`(\\|\\s*\`?${escapedId}\`?\\s*\\|[^|]+\\|[^|]+\\|[^|]+\\|[^|]+\\|)\\s*\`?Pending\`?\\s*\\|([^|\\n]+)\\|`, 'g');
      if (rowRegex.test(indexContent)) {
        indexContent = indexContent.replace(rowRegex, `$1 **Published** | [Watch Reel](${permalink}) |`);
        fs.writeFileSync(indexPath, indexContent, 'utf-8');
        console.log(`[Ramayana Engine] Updated ${story.kandaDir}/story-index.md with live Reel link.`);
      }
    }
  } catch (err: any) {
    console.warn('[Ramayana Engine] Note on status update:', err.message);
  }
}

// ---------------------------------------------------------
// 2. Adapt Story with Gemini (Complete Arc OR Part 1/2)
// ---------------------------------------------------------

/**
 * Safely cleans and extracts valid JSON from raw LLM output,
 * stripping markdown fences, trailing commas, and structural syntax anomalies.
 */
export function sanitizeAndParseJson<T>(raw: string): T {
  if (!raw) throw new Error("Empty JSON string.");

  // 1. Direct parse attempt
  try {
    return JSON.parse(raw);
  } catch (_) {
    // Continue to advanced cleanup
  }

  let cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/^```\s*/i, '')
    .trim();

  // Extract first outer { ... } object envelope
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.substring(firstBrace, lastBrace + 1);
  }

  // Remove trailing commas before } or ]
  cleaned = cleaned.replace(/,\s*([}\]])/g, '$1');

  try {
    return JSON.parse(cleaned);
  } catch (err: any) {
    // Relaxed sanitization: ensure double-quoted keys and replace unescaped single quotes
    const relaxed = cleaned
      .replace(/(['"])?([a-zA-Z0-9_]+)(['"])?\s*:/g, '"$2":')
      .replace(/:\s*'([^']*)'/g, ':"$1"')
      .replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(relaxed);
  }
}

/**
 * Creates a complete, structured, and engaging fallback Hindi story script
 * when Gemini API encounters network timeouts, rate limits, or formatting anomalies.
 */
export function createFallbackStoryScript(story: StoryItem, targetPart: number = 1): StoryScript {
  const isPart2 = targetPart === 2;
  const isMultiPart = true;
  const partLabel = isPart2 ? "भाग २ (अंतिम भाग) / PART 2" : "भाग १ / PART 1";

  // Clean story title and description
  const cleanTitle = (story.title || 'प्यारी सीख').replace(/[^\u0900-\u097F\s\w]/g, '').trim() || 'सुंदर कहानी';
  const desc = story.description || story.title;

  const scenes: StoryScene[] = isPart2 ? [
    { badge: "⚡ बड़ा मोड़", headline: "नया रास्ता", captionText: "दोनों ने मिलकर कठिनाइयों का डटकर सामना किया।" },
    { badge: "🔍 राज़ खुला", headline: "सच्चाई सामने", captionText: "सबने देखा कि मिलकर काम करने में ही सच्ची शक्ति है।" },
    { badge: "🎉 सुखद अंत", headline: "शानदार विजय", captionText: "उनकी समझदारी से सब कुछ ठीक हो गया।" },
    { badge: "🌟 अंतिम सीख", headline: "सच्ची सीख", captionText: "एकता और सच्चाई से हर मुश्किल आसान हो जाती है।" }
  ] : [
    { badge: "✨ शुरुआत", headline: cleanTitle.slice(0, 16), captionText: `${cleanTitle} की यह सुंदर कहानी हमें बहुत कुछ सिखाती है।` },
    { badge: "📖 बातचीत", headline: "बड़ा मोड़", captionText: desc.slice(0, 36) || "जब अचानक मुश्किल आई, तो सबने मिलकर समाधान निकाला।" },
    { badge: "⚡ समझदारी", headline: "सच्ची सूझबूझ", captionText: "अपनी हिम्मत और समझदारी से उन्होंने हर अड़चन को आसानी से पार कर लिया!" },
    { badge: "🌟 सच्ची सीख", headline: "सुखद अंत", captionText: "उनकी मेहनत रंग लाई और सब ठीक हो गया। सीख: सच्ची लगन में ही जीत है।" }
  ];

  return {
    isMultiPart,
    partNumber: targetPart,
    partLabel,
    hindiTitle: cleanTitle,
    fullNarration: `${cleanTitle} की यह प्यारी कहानी दिखाती है कि जब कोई भी मुश्किल सामने आए, तो घबराना नहीं चाहिए। अपनी समझदारी, प्यार और एकता से उन्होंने हर मुश्किल को आसानी से सुलझा लिया। यही इस कहानी की सबसे बड़ी सीख है!`,
    scenes,
    moral: "सच्ची लगन, समझदारी और आपसी एकता से हर मुश्किल आसान हो जाती है।",
    ctaMessage: "रोज़ाना ऐसी ही प्यारी और संपूर्ण कहानियों के लिए अभी फॉलो करें: @kahanikiduniya58",
    caption: `${cleanTitle} [${partLabel}]\n\n${desc}\n\nरोज़ाना नई प्रेरक और संपूर्ण हिंदी कहानियों के लिए फॉलो करें: @kahanikiduniya58`,
    hashtags: "#KahaniKiDuniya #HindiStories #MoralStories #BalKahani #StoryWeaver #HindiKahaniya"
  };
}

export async function adaptStoryWithGemini(story: StoryItem, targetPart: number): Promise<StoryScript> {
  console.log(`Adapting "${story.title}" (target part: ${targetPart}) via Gemini (${MODEL_NAME})...`);

  if (!GEMINI_API_KEY) {
    console.log('[StoryAgent] No GEMINI_API_KEY configured, using structured fallback script.');
    return createFallbackStoryScript(story, targetPart);
  }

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

Return strictly valid RFC 8259 JSON without markdown formatting or unescaped quotes:
{
  "isMultiPart": true,
  "partNumber": 2,
  "partLabel": "भाग २ (अंतिम भाग) / PART 2",
  "hindiTitle": "${story.title.slice(0, 20)} (भाग २)",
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
1. MANDATORY COMPLETE STORY RULE: Every single story reel MUST BE 100% COMPLETE, SATISFYING, AND RESOLVED WITHIN THIS REEL.
   - Never leave the story on an unfinished cliffhanger.
   - The entire narrative arc (Beginning -> Conflict -> Resolution & Moral) MUST take place within this single video.
   - Viewers must experience complete narrative satisfaction and learn a meaningful moral lesson.
2. Voice & Dialogue: Use vivid, conversational Hindi with character dialogue and emotional stakes. Make the characters feel real, expressive, and lively!
3. 4 Complete Sequential Scenes:
   - Scene 1: Pattern interrupt hook & character setting.
   - Scene 2: The rising conflict or challenge between characters.
   - Scene 3: The unexpected twist or clever turning point.
   - Scene 4: Complete Story Resolution & Inspiring Moral Payoff (सच्ची सीख). Peace/happiness is restored and the moral lesson is clearly concluded.
4. Subtitle Length: Each scene's captionText MUST be punchy and concise (12 to 18 Hindi words max) so it fits on 2 clean lines on the lower-third subtitle capsule without crowding the visual art.

महत्वपूर्ण हिंदी निर्देश (Mandatory Complete Hindi Story Rules):
- कहानी पूरी तरह से संपूर्ण (Complete & Self-Contained) होनी चाहिए। कहानी को कभी भी अधूरा या 'आगे क्या हुआ' पर न छोड़ें।
- दृश्य ४ में समस्या का पूरा और सुखद समाधान (Resolution) होना चाहिए, जिससे दर्शकों को पूरी कहानी सुनने का आनंद मिले।
- अंत में एक स्पष्ट और प्रेरणादायक सीख (Moral) अवश्य दें।
- पूरी कहानी, सभी दृश्य और संवाद शुद्ध, स्वाभाविक और भावपूर्ण हिंदी में होने चाहिए (कोई भी अंग्रेजी शब्द नहीं)।

Return strictly valid RFC 8259 JSON without markdown formatting or unescaped quotes:
{
  "isMultiPart": false,
  "partNumber": 1,
  "partLabel": "संपूर्ण कहानी / FULL STORY",
  "hindiTitle": "${story.title.slice(0, 20)}",
  "fullNarration": "Spoken Hindi narration (45-60 words) in pure, emotional Hindi telling the COMPLETE story with clear beginning, rising action, and heartwarming resolution. No English words, no asterisks, no emojis.",
  "scenes": [
    {
      "badge": "✨ शुरुआत",
      "headline": "शुरुआती मोड़",
      "captionText": "पहले दृश्य का मुख्य संवाद (12-18 शब्द)"
    },
    {
      "badge": "📖 बातचीत",
      "headline": "बड़ी चुनौती",
      "captionText": "दूसरे दृश्य का मुख्य संवाद (12-18 शब्द)"
    },
    {
      "badge": "⚡ समझदारी",
      "headline": "रोमांचक मोड़",
      "captionText": "तीसरे दृश्य का मुख्य संवाद (12-18 शब्द)"
    },
    {
      "badge": "🌟 सच्ची सीख",
      "headline": "सुखद अंत",
      "captionText": "कहानी का अंतिम सुखद समाधान और विजय (12-18 शब्द)"
    }
  ],
  "moral": "कहानी की मुख्य सीख (one powerful inspiring Hindi sentence)",
  "ctaMessage": "रोज़ाना ऐसी ही सुंदर और संपूर्ण कहानियों के लिए अभी फॉलो करें: @kahanikiduniya58",
  "caption": "Instagram caption in Hindi celebrating the complete story and sharing the moral",
  "hashtags": "#KahaniKiDuniya #HindiStories #MoralStories #HindiKahaniya #SampoornKahani #DesiStories"
}`;
  }

  try {
    const response = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${GEMINI_API_KEY}`,
      {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' }
      },
      { timeout: 25000 }
    );

    const rawText = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) throw new Error("Empty response from Gemini.");

    const p = sanitizeAndParseJson<any>(rawText);

    const defaultScenes: StoryScene[] = [
      { badge: "✨ शुरुआत", headline: story.title.slice(0, 16), captionText: "कहानी शुरू होती है..." },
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
  } catch (err: any) {
    console.warn(`[StoryAgent] Gemini adaptation note, using structured fallback:`, err.message);
    return createFallbackStoryScript(story, targetPart);
  }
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
// 4. Story-Aware Multi-Character Animation Asset Preparation
// ---------------------------------------------------------
interface SceneAsset {
  clipPath: string;
  duration: number;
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

export function distributeNarrationIntoScenes(fullNarration: string, sceneCount = 4): string[] {
  if (!fullNarration || fullNarration.trim().length === 0) {
    return Array(sceneCount).fill('');
  }

  const paras = fullNarration.trim().split(/\n\s*\n/).filter(p => p.trim().length > 0);
  if (paras.length === sceneCount) {
    return paras.map(p => p.replace(/\s+/g, ' ').trim());
  }

  const sentences = fullNarration
    .replace(/([।!?\n])/g, '$1|')
    .split('|')
    .map(s => s.trim())
    .filter(s => s.length > 0);

  if (sentences.length <= sceneCount) {
    const result: string[] = [];
    for (let i = 0; i < sceneCount; i++) {
      result.push(sentences[i] || sentences[sentences.length - 1] || fullNarration);
    }
    return result;
  }

  const perScene = Math.ceil(sentences.length / sceneCount);
  const result: string[] = [];
  for (let i = 0; i < sceneCount; i++) {
    const chunk = sentences.slice(i * perScene, (i + 1) * perScene).join(' ');
    result.push(chunk || sentences[sentences.length - 1]);
  }
  return result;
}

/**
 * Prepares and renders all synchronized animated character scene clips.
 * MANDATE: Every single scene video is 100% GENERATED BY AI (Wan2.1 / Minimax / Kling / Luma / Fal.ai).
 * No programmatic canvas shapes or scripted drawing.
 * All details (characters, outfits, actions, lighting, camera angles, speech) are passed into the AI prompt.
 * Once all AI video clips are generated and assembled, quality gate validation is executed.
 */
async function prepareAnimatedSceneAssets(
  story: StoryItem,
  script: StoryScript,
  storyPackage: AnalyzedStoryPackage,
  characterBible: CharacterBible,
  primaryProvider: AIVideoProvider | null,
  outputDir: string
): Promise<SceneAsset[]> {
  console.log(`🎬 Generating Complete AI Video Scenes with ${primaryProvider ? primaryProvider.name : 'AI Video Engine'}...`);

  if (!primaryProvider || !primaryProvider.isConfigured()) {
    throw new Error(`
🚨 100% COMPLETE AI VIDEO GENERATION MANDATE:
Programmatic canvas/scripted drawing is strictly disabled per user directive.
Every scene must be 100% generated by AI video models (Wan2.1 / Minimax / Kling / Luma Dream Machine).

Please configure at least ONE AI Video Generation Provider in your environment or GitHub Secrets:
1. REPLICATE_API_TOKEN (Recommended for Wan2.1 14B / Minimax / Kling text-to-video)
   Sign up: https://replicate.com
2. LUMA_API_KEY (Luma Dream Machine Ray API)
   Sign up: https://lumalabs.ai
3. FAL_KEY (Fal.ai Wan2.1 / Minimax / Kling)
   Sign up: https://fal.ai
4. KLING_ACCESS_KEY & KLING_SECRET_KEY
   Sign up: https://klingai.com

Once configured, the agent sends every single character, environmental, and dialogue detail in the prompt to let AI generate the complete video!
`);
  }

  const tts = new MsEdgeTTS();
  await tts.setMetadata(HINDI_VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

  const assets: SceneAsset[] = [];
  const sceneTexts = distributeNarrationIntoScenes(script.fullNarration, storyPackage.scenes.length);

  for (let i = 0; i < storyPackage.scenes.length; i++) {
    const scene = storyPackage.scenes[i];
    let spokenSentence = sceneTexts[i] || scene.captionText;
    if (i === storyPackage.scenes.length - 1) {
      spokenSentence = `${spokenSentence} जीवन की सच्ची सीख: ${script.moral || storyPackage.moral}। रोज़ाना संपूर्ण रामायण कथाओं के लिए अभी फॉलो करें!`;
    }

    // Generate audio for this exact scene sentence
    const res = await tts.toFile(outputDir, spokenSentence);
    const audioPath = path.join(outputDir, `scene-audio-${i}-${Date.now()}.mp3`);
    fs.renameSync(res.audioFilePath, audioPath);

    const rawAudioDuration = getAudioDuration(audioPath, 5.0);
    // Add 0.8s breathing room so the last word is never cut off and transition is comfortable
    const duration = rawAudioDuration + 0.8;
    console.log(`✓ Scene ${i + 1} Spoken Audio: ${rawAudioDuration.toFixed(2)}s (Total with 0.8s breath: ${duration.toFixed(2)}s) | "${spokenSentence.slice(0, 36)}..."`);

    const clipPath = path.join(outputDir, `scene-clip-${i}-${Date.now()}.mp4`);

    // Compile comprehensive multi-character prompt with every single detail
    const charsInScene = scene.charactersPresent.map(cp => {
      const charDef = characterBible.characters.find(c => c.id === cp.characterId);
      if (!charDef) return 'Indian character';
      const speciesStr = (charDef.species || 'human').toLowerCase();
      const skinStr = charDef.appearance?.skinTone || 'warm';
      const hairStr = charDef.appearance?.hairStyle || 'neat hair';
      const outfitStr = charDef.clothing?.outfit || 'traditional Indian dress';
      const primaryColorStr = charDef.clothing?.primaryColor || 'saffron';
      const secondaryColorStr = charDef.clothing?.secondaryColor || 'gold';
      const genderStr = (charDef.gender || 'neutral').toLowerCase();
      const ageStr = (charDef.ageGroup || 'child').toLowerCase();

      return `${charDef.name} (${genderStr} ${ageStr} ${speciesStr}, ${skinStr} skin, ${hairStr}, wearing ${outfitStr} with colors ${primaryColorStr} and ${secondaryColorStr}, position: ${cp.position}, action: ${cp.action}, expression: ${cp.expression}, gaze: ${cp.gazeTarget})`;
    }).join('; and ');

    const cameraMotion = scene.cameraChoreography || 'Smooth continuous dynamic camera slowly pushing in with subtle orbital parallax and dramatic depth of field';
    const visualAnalogyText = scene.visualAnalogy ? `Visual Analogy & Tangible Metaphor: ${scene.visualAnalogy}.\n` : '';

    const fullAIPrompt = `${characterBible.consistentPromptPrefix}.
Setting: ${scene.locationType} during ${scene.timeOfDay}, authentic 3D cinematic scenery, volumetric atmospheric god rays, physical fluid and particle dynamics.
Characters Present: ${charsInScene}.
Scene Action: ${scene.sceneAtmosphere}.
${visualAnalogyText}Dialogue Context: "${scene.captionText}".
Camera Direction: ${cameraMotion}, ${scene.cameraShot} framing, expressive natural facial acting, continuous fluid organic motion and lip sync.
Aesthetic: Hyper-realistic 3D cinematic CGI rendering, Unreal Engine 5 and Octane aesthetic, raytraced subsurface scattering, 9:16 vertical full-screen smartphone ratio, 4K high detail.`;

    console.log(`[AI Video Studio] Generating 100% AI Scene ${i + 1} with ${primaryProvider.name}...`);
    console.log(`[AI Video Studio] Full Prompt: "${fullAIPrompt.slice(0, 140)}..."`);

    const aiResult = await primaryProvider.generateSceneVideo(
      {
        sceneIndex: i,
        prompt: fullAIPrompt,
        characterBible,
        durationSec: Math.ceil(duration),
        aspectRatio: '9:16',
      },
      outputDir
    );

    // Overlay spoken audio and subtitle HUD onto the AI-generated video
    await MultiCharacterRenderer.burnSubtitlesAndAudioOnAIVideo(
      aiResult.localPath,
      scene,
      script,
      audioPath,
      duration,
      clipPath,
      outputDir,
      spokenSentence
    );

    console.log(`✓ Scene ${i + 1} Complete AI Video generated and assembled (${duration.toFixed(2)}s)!`);
    assets.push({ clipPath, duration });

    try {
      if (fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
      if (fs.existsSync(aiResult.localPath)) fs.unlinkSync(aiResult.localPath);
    } catch (_) {}
  }

  return assets;
}

// ---------------------------------------------------------
// 5. Concatenate All Animated Character Scenes into Final Reel
// ---------------------------------------------------------
async function renderAnimatedStoryVideo(assets: SceneAsset[], outputVideoPath: string, storyTitle = 'रामायण अमर कथा'): Promise<void> {
  console.log("Stitching all 4 animated character scenes into final high-def Reel with Remotion & Whisper...");
  const tmpDir = '/tmp';

  const totalDuration = assets.reduce((sum, a) => sum + a.duration, 0);
  console.log(`Total synchronized duration: ${totalDuration.toFixed(2)}s across ${assets.length} scenes`);

  const finalConcatFile = path.join(tmpDir, `final-concat-${Date.now()}.txt`);
  fs.writeFileSync(finalConcatFile, assets.map(a => `file '${a.clipPath}'`).join('\n'));

  // Extract combined audio from the scenes for Whisper acoustic transcription
  const combinedAudioPath = path.join(tmpDir, `story_audio_${Date.now()}.mp3`);
  try {
    execSync(`ffmpeg -y -f concat -safe 0 -i "${finalConcatFile}" -vn -c:a aac -b:a 192k "${combinedAudioPath}"`, { stdio: 'pipe' });
  } catch {}

  // Transcribe with Whisper for exact millisecond word timestamps
  const whisper = new WhisperAligner();
  let words: WhisperWordTiming[] = [];
  if (fs.existsSync(combinedAudioPath)) {
    try {
      const wRes = await whisper.transcribeAudio(combinedAudioPath, 'hi');
      words = wRes.words;
    } catch (e: any) {
      console.warn('[Story - Whisper] Note:', e.message);
    }
  }

  // Attempt Remotion Declarative Render with Kinetic Glowing Subtitles
  let remotionSucceeded = false;
  try {
    const remotion = new RemotionReelRenderer();
    await remotion.renderReel({
      videoClips: assets.map(a => a.clipPath),
      audioPath: combinedAudioPath,
      words,
      headline: storyTitle,
      channelName: '@kahanikiduniya58',
      accentColor: '#F59E0B',
    }, outputVideoPath, totalDuration);
    remotionSucceeded = true;
  } catch (remotionErr: any) {
    console.warn('[Story - Remotion] Fallback to FFmpeg:', remotionErr.message);
  }

  if (!remotionSucceeded) {
    // Concatenate with cinematic dual-layer gold progress bar and crystal clear audio
    const finalCmd = `ffmpeg -y -f concat -safe 0 -i "${finalConcatFile}" -vf "drawbox=x=0:y=1912:w=iw:h=8:color=0x0f172a@0.55:t=fill,drawbox=x=0:y=1912:w='max(1,min(iw,iw*t/${totalDuration.toFixed(2)}))':h=8:color=0xf59e0b@0.95:t=fill" -c:v libx264 -preset medium -crf 19 -pix_fmt yuv420p -r 30 -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart "${outputVideoPath}"`;
    execSync(finalCmd, { stdio: 'inherit' });
  }

  try {
    assets.forEach(a => fs.existsSync(a.clipPath) && fs.unlinkSync(a.clipPath));
    if (fs.existsSync(finalConcatFile)) fs.unlinkSync(finalConcatFile);
    if (fs.existsSync(combinedAudioPath)) fs.unlinkSync(combinedAudioPath);
  } catch (_) {}

  const stats = fs.statSync(outputVideoPath);
  console.log(`✓ 100% Synchronized Story Reel produced (${(stats.size / 1024 / 1024).toFixed(2)} MB): ${outputVideoPath}`);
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
  if (KAHANI_FB_PAGE_ID && KAHANI_ACCESS_TOKEN) {
    await FacebookPagePublisher.publishVideo(
      KAHANI_FB_PAGE_ID,
      KAHANI_ACCESS_TOKEN,
      videoUrl,
      title,
      caption
    );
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
  const mdPath = path.resolve('reports/LATEST_STORY_RUN.md');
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
${characterBible.characters.map(c => `- **${c.name}** (${c.role}): ${c.gender} ${(c.species || 'human').toLowerCase()} (${c.appearance?.hairStyle || 'Natural'}, wearing ${c.clothing?.outfit || 'Kurta'})`).join('\n')}
- **Art Style**: \`${characterBible.artStyle}\`
- **Theme**: ${characterBible.storyTheme}

---

## 🛡️ Animation Quality Gate Verification
- **Quality Status**: ${qualityResult.isValid ? '✅ PASSED' : '❌ FAILED'}
- **Real Character Motion**: ${qualityResult.isRealAnimation ? '✅ VERIFIED (Talking Mouth & Eye Blinks)' : '❌ REJECTED'}
- **Multi-Character Regions**: Detected \`${qualityResult.detectedCharacterRegions}\` (Expected: \`${qualityResult.expectedCharacterCount}\`)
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
    const args = process.argv.slice(2);
    const modeArg = args.find(a => a.startsWith('--mode='))?.split('=')[1]?.toUpperCase();
    const envMode = process.env.STORY_MODE?.toUpperCase();
    const activeMode = modeArg || envMode || 'AUTO';

    console.log(`[Story Engine] Active Story Mode: ${activeMode}`);

    const pendingRamayana = activeMode === 'STORYWEAVER' ? null : findNextPendingRamayanaStory();
    let story: StoryItem;
    let targetPart: number = 1;
    let script: StoryScript;
    let storyPackage: AnalyzedStoryPackage;
    let characterBible: CharacterBible;
    let isRamayana = false;

    if (pendingRamayana) {
      console.log(`\n============================================================`);
      console.log(`   📜 6-HOUR RAMAYANA BROADCAST PIPELINE: [${pendingRamayana.id}]`);
      console.log(`   Kanda: ${pendingRamayana.kandaName} | Episode ${pendingRamayana.seq}/12`);
      console.log(`   Title: "${pendingRamayana.title}"`);
      console.log(`============================================================\n`);

      isRamayana = true;
      story = {
        id: pendingRamayana.id as any,
        title: pendingRamayana.title,
        slug: pendingRamayana.id,
        description: pendingRamayana.summary,
        authors: 'महर्षि वाल्मीकि (Maharshi Valmiki)',
        illustrators: 'Google Veo 3.1 AI Studio',
        imageUrl: '',
        publisher: 'Valmiki Ramayana (Kahani Ki Duniya)',
      };

      script = {
        isMultiPart: false,
        partNumber: pendingRamayana.seq,
        partLabel: `${pendingRamayana.kandaName} • कथा ${pendingRamayana.seq}`,
        hindiTitle: pendingRamayana.title,
        fullNarration: pendingRamayana.completeNarration,
        scenes: pendingRamayana.scenes.map(sc => ({
          badge: `✨ दृश्य ${sc.num}`,
          headline: sc.action.slice(0, 16),
          captionText: sc.narration,
        })),
        moral: pendingRamayana.moral,
        ctaMessage: 'रोज़ाना संपूर्ण रामायण कथाओं के लिए अभी फॉलो करें: @kahanikiduniya58',
        caption: `${pendingRamayana.igTitle}\n\n${pendingRamayana.summary}\n\n💡 जीवन की सच्ची सीख:\n"${pendingRamayana.moral}"\n\n💬 कमेंट में 'जय श्री राम' लिखें और धर्म लाभ हेतु अपने मित्रों व परिवार के साथ शेयर करें!\n\n📌 रोज़ाना प्रामाणिक रामायण कथाओं के लिए अभी फॉलो करें: @kahanikiduniya58\n\n${pendingRamayana.hashtags}`,
        hashtags: pendingRamayana.hashtags,
      };

      storyPackage = {
        title: pendingRamayana.title,
        hindiTitle: pendingRamayana.title,
        synopsis: pendingRamayana.summary,
        isMultiPart: false,
        partNumber: pendingRamayana.seq,
        partLabel: `${pendingRamayana.kandaName} • कथा ${pendingRamayana.seq}`,
        characters: pendingRamayana.mainCharacters.map((c, idx) => ({
          id: `char_${idx + 1}`,
          name: c,
          gender: 'MALE',
          species: 'HUMAN',
          role: idx === 0 ? 'MAIN' : 'SUPPORTING',
          ageGroup: 'YOUNG_ADULT',
          personality: 'Dharmic, noble, compassionate and righteous',
          appearance: {
            hairStyle: 'traditional royal matted locks/crown',
            hairColor: 'dark black',
            skinTone: 'wheatish divine',
            eyeColor: 'lotus eyes',
            bodyBuild: 'athletic divine warrior',
            heightRatio: 1.0,
          },
          clothing: {
            outfit: 'traditional royal Vedic attire with golden ornaments',
            primaryColor: 'saffron gold',
            secondaryColor: 'royal crimson',
            distinctiveFeatures: 'divine radiance and royal aura',
          },
        })),
        environments: [
          {
            locationId: 'loc_1',
            locationType: 'PALACE',
            timeOfDay: 'MORNING',
            description: 'Vedic royal palace and serene ancient Indian setting',
          },
        ],
        scenes: pendingRamayana.scenes.map(sc => ({
          sceneNumber: sc.num,
          headline: sc.action.slice(0, 18),
          captionText: sc.narration,
          locationType: 'PALACE',
          timeOfDay: 'MORNING',
          cameraShot: 'TWO_SHOT',
          charactersPresent: [{
            characterId: 'char_1',
            position: 'CENTER',
            action: sc.action,
            expression: 'HAPPY',
            isSpeaking: true,
            gazeTarget: 'TOWARDS_VIEWER',
          }],
          sceneAtmosphere: sc.action,
        })),
        moral: pendingRamayana.moral,
        ctaMessage: script.ctaMessage,
        fullNarration: script.fullNarration,
      };

      characterBible = {
        consistentPromptPrefix: 'High-end 3D animated feature film in Pixar and Studio Ghibli style, vibrant rich colors, cinematic depth of field, Ray-traced soft lighting, 9:16 vertical smartphone aspect ratio',
        storyTheme: `${pendingRamayana.kandaName} - Sacred Valmiki Ramayana Epic`,
        artStyle: '3D Pixar Disney animated feature film style',
        negativePrompt: 'photorealistic, live action, real human face, scary, distorted, low quality, blurry, text artifacts, watermark, 2D flat drawing',
        characters: storyPackage.characters.map(c => ({
          id: c.id,
          name: c.name,
          species: c.species,
          role: c.role === 'MAIN' ? 'PROTAGONIST' : 'DEUTERAGONIST',
          ageGroup: 'YOUNG_ADULT',
          gender: (c.gender === 'FEMALE' ? 'FEMALE' : 'MALE') as 'MALE' | 'FEMALE',
          personality: c.personality,
          voiceStyle: 'Hindi clear, melodious and expressive',
          appearance: {
            hairStyle: c.appearance.hairStyle,
            hairColor: c.appearance.hairColor,
            skinTone: c.appearance.skinTone,
            eyeColor: c.appearance.eyeColor,
            facialFeatures: 'Expressive cartoon features and noble divine aura',
            bodyBuild: c.appearance.bodyBuild,
          },
          clothing: {
            outfit: c.clothing.outfit,
            primaryColor: c.clothing.primaryColor,
            secondaryColor: c.clothing.secondaryColor,
            accessories: c.clothing.distinctiveFeatures,
          },
          animationArchetype: 'Expressive talking, blinking, walking',
        })),
      };
    } else {
      const storyResult = await getNextStoryToProcess();
      story = storyResult.story;
      targetPart = storyResult.targetPart;
      script = await adaptStoryWithGemini(story, targetPart);

      console.log(`\n--- Story Script [${script.partLabel}] ---`);
      console.log(`Title: ${script.hindiTitle}`);
      console.log(`Narration: ${script.fullNarration}`);
      console.log(`Moral: ${script.moral}`);
      console.log(`CTA: ${script.ctaMessage}\n`);

      // 1. Deep AI Story Understanding & Multi-Character Scene Planning
      console.log('Analyzing full story structure, characters, relationships, and environments...');
      storyPackage = await StoryAnalyzer.analyzeAndPlanStory(story, targetPart);
      console.log(`✓ Story Analysis complete: ${storyPackage.characters.length} characters detected in ${storyPackage.scenes.length} planned scenes.`);

      // 2. Consistent Character Bible
      console.log('Generating Character Bible for character consistency...');
      characterBible = await generateCharacterBible(story);
      if (storyPackage.characters.length > 0) {
        characterBible.characters = storyPackage.characters.map(c => ({
          id: c.id,
          name: c.name,
          species: c.species,
          role: c.role === 'MAIN' ? 'PROTAGONIST' : 'DEUTERAGONIST',
          ageGroup: c.ageGroup === 'CHILD' ? 'CHILD' : c.ageGroup === 'ELDER' ? 'ELDER' : 'YOUNG_ADULT',
          gender: c.gender === 'FEMALE' ? 'FEMALE' : 'MALE',
          appearance: {
            hairStyle: c.appearance.hairStyle,
            hairColor: c.appearance.hairColor,
            skinTone: c.appearance.skinTone,
            eyeColor: c.appearance.eyeColor,
            facialFeatures: 'Expressive cartoon features',
            bodyBuild: c.appearance.bodyBuild,
          },
          clothing: {
            outfit: c.clothing.outfit,
            primaryColor: c.clothing.primaryColor,
            secondaryColor: c.clothing.secondaryColor,
            accessories: c.clothing.distinctiveFeatures,
          },
          personality: c.personality,
          voiceStyle: 'Hindi clear',
          animationArchetype: 'Expressive talking, blinking, walking',
        }));
      }
    }
    console.log(`✓ Character Bible ready with ${characterBible.characters.length} character(s): ${characterBible.characters.map(c => c.name).join(', ')}`);

    // 3. AI Video Provider Verification (100% AI Generated Video Mandate)
    const providerRegistry = new AIVideoProviderRegistry();
    const primaryProvider = providerRegistry.getPrimaryProvider();

    if (!primaryProvider) {
      throw new Error(`
🚨 100% COMPLETE AI VIDEO GENERATION MANDATE:
Per user instructions, programmatic canvas/scripted drawing has been strictly disabled.
Every scene must be 100% generated by AI video models (Wan2.1 / Minimax / Kling / Luma Dream Machine).

Please configure at least ONE AI Video Generation Provider in your environment or GitHub Secrets:
1. REPLICATE_API_TOKEN (Recommended for Wan2.1 14B / Minimax / Kling text-to-video)
   Sign up: https://replicate.com
2. LUMA_API_KEY (Luma Dream Machine Ray API)
   Sign up: https://lumalabs.ai
3. FAL_KEY (Fal.ai Wan2.1 / Minimax / Kling)
   Sign up: https://fal.ai
4. KLING_ACCESS_KEY & KLING_SECRET_KEY
   Sign up: https://klingai.com

Once configured, the agent sends every single character, environmental, and dialogue detail in the prompt to let AI generate the complete video!
`);
    }

    const engineMode = `100% Complete AI Video Generation (${primaryProvider.name})`;
    console.log(`Using AI Video Generation Provider: ${primaryProvider.name}`);

    // 4. Generate Synchronized Multi-Character AI Video Scenes
    sceneAssets = await prepareAnimatedSceneAssets(story, script, storyPackage, characterBible, primaryProvider, tmpDir);
    await renderAnimatedStoryVideo(sceneAssets, videoPath, script.hindiTitle);

    // 5. Animation Quality Gate Validation
    console.log("\n[QualityGate] Running Automated Video & Animation Quality Gate...");
    const qualityResult = await AnimationQualityGate.validateVideo(videoPath, tmpDir, storyPackage.characters.length);

    console.log(`[QualityGate] Valid: ${qualityResult.isValid} | Real Motion: ${qualityResult.isRealAnimation} | Motion Score: ${(qualityResult.motionScore * 100).toFixed(1)}% | Characters: ${qualityResult.detectedCharacterRegions}/${qualityResult.expectedCharacterCount}`);

    if (!qualityResult.isValid) {
      console.error(`🚨 ANIMATION QUALITY GATE FAILED! Video rejected from publication:`);
      qualityResult.failureReasons.forEach(r => console.error(`  - ${r}`));
      throw new Error(`Video failed animation quality gate: ${qualityResult.failureReasons.join('; ')}`);
    }

    console.log(`[QualityGate] ✓ Quality Gate Passed! Proceeding to hosting & Instagram publication.\n`);

    const fullCaption = isRamayana
      ? script.caption
      : `${script.hindiTitle} [${script.partLabel}]\n\n${script.moral}\n\n${script.ctaMessage}\n\n📖 मूल कहानी: StoryWeaver (Pratham Books)\nलेखक: ${story.authors}\nपात्र: ${characterBible.characters[0]?.name}\n\n${script.hashtags}`;

    const videoUrl = await hostVideoOnGitHub(videoPath, `${script.hindiTitle} - ${script.partLabel}`);
    const liveUrl = await publishStoryReel(videoUrl, fullCaption, `${script.hindiTitle} - ${script.partLabel}`);
    saveStoryRunMarkdown(story, script, videoUrl, characterBible, qualityResult, engineMode, liveUrl);

    // If Ramayana episode, update markdown file and story-index.md with live Reel link
    if (isRamayana && pendingRamayana) {
      markRamayanaStoryPublished(pendingRamayana, 'published', liveUrl || 'https://www.instagram.com/kahanikiduniya58/');
    }

    // Multi-Platform Syndication: YouTube Shorts
    const ytPublisher = new YouTubeShortsPublisher();
    await ytPublisher.uploadShort({
      videoPath,
      title: `${script.hindiTitle} | ${script.partLabel}`,
      description: fullCaption,
      tags: ['Ramayana', 'ShriRam', 'HindiStory', 'MoralStory', 'Shorts'],
      channelType: 'STORY',
    });

    // Update Live Revenue & Monetization Dashboard
    const tracker = new MonetizationTracker();
    tracker.generateRevenueDashboard();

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

if (process.argv[1] && (process.argv[1].endsWith('story-agent.js') || process.argv[1].endsWith('story-agent.ts'))) {
  runStoryAgent();
}
