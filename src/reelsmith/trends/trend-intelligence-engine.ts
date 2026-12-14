import axios from 'axios';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CONFIG } from '../config.js';
import { ChannelType } from '../types.js';
import { ReelDeconstructor, ReelDeconstruction } from '../research/reel-deconstructor.js';

export type ContentType = 'EDUCATIONAL' | 'ENTERTAINING' | 'EMOTIONAL' | 'INSPIRATIONAL' | 'NEWS' | 'HUMOROUS' | 'STORY_DRIVEN' | 'PROMOTIONAL';

export interface TrendAnalysis {
  openingHook: string | null;
  firstThreeSeconds: string | null;
  storyStructure: string | null;
  visualStorytellingStyle: string | null;
  editingPattern: string | null;
  cameraMovement: string | null;
  sceneTransitions: string | null;
  subtitleStyle: string | null;
  narrationStyle: string | null;
  backgroundMusic: string | null;
  emotionalTriggers: string[];
  engagementTechniques: string[];
  durationSec: number | null;
  endingStructure: string | null;
  callToAction: string | null;
  contentTypes: ContentType[];
  whyItPerforms: string;
  adaptableElements: string[];
  avoidCopying: string[];
  betterOriginalVersion: string;
  scores: {
    relevance: Record<ChannelType, number>;
    contentQuality: number;
    productionFeasibility: number;
  };
  /** Same shape the manual /clone flow produces, so production reuses TrendSynthesizer unchanged */
  deconstruction: Omit<ReelDeconstruction, 'sourceUrl' | 'deconstructedAt'>;
}

export interface AnalysisSubject {
  id: string;
  source: string;
  mediaKind: 'video' | 'signal';
  url: string;
  title: string | null;
  caption: string | null;
  hashtags: string[];
  creatorUsername: string | null;
  mediaUrl: string | null;
  durationSec: number | null;
  metrics: { views: number | null; likes: number | null; comments: number | null };
}

const MAX_VIDEO_BYTES = 60 * 1024 * 1024;

function buildPrompt(s: AnalysisSubject, basis: 'video' | 'metadata', strategyNotes: string): string {
  const m = (v: number | null) => (v === null ? 'unavailable' : String(v));
  return `You are Reelsmith's trend analyst. Study this trending ${s.mediaKind === 'video' ? 'short-form video' : 'trend signal'} and explain why it performs,
so our two channels can make an ORIGINAL piece using the same storytelling techniques (never a copy of its content, characters, footage or dialogue).

Our channels:
- TECH_MEME_CHANNEL "Office Se Ghar Tak" (@officeseghartak97): AI tools, AI breakthroughs, tech news, developer & programming humor, software engineering, startups, relatable office/corporate humor, tech explainers. Hindi/Hinglish.
- STORY_CHANNEL "Kahani Ki Duniya" (@kahanikiduniya58): Ramayana, Hindu mythology, Indian moral stories, Hindi animated storytelling, emotional & inspirational family-friendly stories. Pure Hindi, 4-scene complete narrative.

Source: ${s.source} — ${s.url}
Title: ${s.title || 'n/a'}
Caption/description: ${(s.caption || 'n/a').slice(0, 1200)}
Hashtags: ${s.hashtags.join(', ') || 'n/a'}
Creator: ${s.creatorUsername || 'unavailable'}
Platform metrics: views=${m(s.metrics.views)}, likes=${m(s.metrics.likes)}, comments=${m(s.metrics.comments)}, duration=${m(s.durationSec)}s
${basis === 'video' ? 'The video itself is attached: base the analysis on what you actually see and hear.' : 'You can NOT see the video; work from the metadata only. Use null for any visual/audio field you cannot know from the text.'}
${strategyNotes ? `\nWhat has worked on our own channels recently:\n${strategyNotes}\n` : ''}
Be honest: do not invent facts about the video. Scores are 0-100. "relevance" is how well this trend fits each channel's niche.
"productionFeasibility" is how well a 25-45s AI-animated vertical reel (Veo clips + Hindi voiceover + subtitles) can recreate the technique.

Return STRICT JSON:
{
  "openingHook": string|null, "firstThreeSeconds": string|null, "storyStructure": string|null,
  "visualStorytellingStyle": string|null, "editingPattern": string|null, "cameraMovement": string|null,
  "sceneTransitions": string|null, "subtitleStyle": string|null, "narrationStyle": string|null,
  "backgroundMusic": string|null, "emotionalTriggers": [string], "engagementTechniques": [string],
  "durationSec": number|null, "endingStructure": string|null, "callToAction": string|null,
  "contentTypes": ["EDUCATIONAL"|"ENTERTAINING"|"EMOTIONAL"|"INSPIRATIONAL"|"NEWS"|"HUMOROUS"|"STORY_DRIVEN"|"PROMOTIONAL"],
  "whyItPerforms": string, "adaptableElements": [string], "avoidCopying": [string], "betterOriginalVersion": string,
  "scores": { "relevance": { "TECH_MEME_CHANNEL": number, "STORY_CHANNEL": number, "MYSTERY_CHANNEL": number }, "contentQuality": number, "productionFeasibility": number },
  "deconstruction": {
    "hook": { "first3SecondsVisual": string, "firstSentenceSpoken": string, "hookCategory": "CURIOSITY_GAP"|"SHOCK_VALUE"|"QUESTION"|"VISUAL_SPECTACLE"|"RELATABLE_PAIN"|"AUTHORITY", "patternInterruptType": string, "predictedRetentionScore": number, "whyItStopsTheScroll": string },
    "pacing": { "estimatedDurationSec": number, "sceneCutFrequencySec": number, "speakingRateWPM": number, "narrativeArc": { "hook": string, "risingAction": string, "turningPoint": string, "resolutionOrPayoff": string, "callToAction": string } },
    "visualStyle": { "artStyle": "3D_ANIMATION"|"2D_CANVAS"|"REAL_FOOTAGE"|"TALKING_HEAD"|"SCREEN_RECORDING", "cameraDynamics": string, "colorGradingAndMood": string, "subtitlePacingAndStyle": { "placement": string, "highlightColors": [string], "wordCadence": string } },
    "viralPsychologyTrigger": string,
    "adaptations": {
      "tech": { "conceptHeadline": string, "targetNiche": "TECH_ENGINEERING", "hookFormulaToReplicate": string, "adaptedScriptPremise": string, "suggestedVisualScenes": [string, string, string, string] },
      "story": { "conceptHeadline": string, "targetNiche": "HINDI_SACRED_STORIES", "hookFormulaToReplicate": string, "adaptedScriptPremise": string, "suggestedVisualScenes": [string, string, string, string] }
    },
    "executiveSummary": string
  }
}`;
}

/** Throws unless the model returned every field the scorer and producer depend on. */
export function validateAnalysis(a: any): TrendAnalysis {
  const n = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 100;
  const ok =
    a && typeof a.whyItPerforms === 'string' &&
    n(a.scores?.relevance?.TECH_MEME_CHANNEL) && n(a.scores?.relevance?.STORY_CHANNEL) &&
    n(a.scores?.contentQuality) && n(a.scores?.productionFeasibility) &&
    a.deconstruction?.hook && a.deconstruction?.pacing && a.deconstruction?.adaptations?.tech && a.deconstruction?.adaptations?.story;
  if (!ok) throw new Error('Gemini analysis is missing required fields');
  if (typeof a.scores.relevance.MYSTERY_CHANNEL !== 'number') {
    a.scores.relevance.MYSTERY_CHANNEL = 0;
  }
  for (const k of ['emotionalTriggers', 'engagementTechniques', 'contentTypes', 'adaptableElements', 'avoidCopying']) {
    if (!Array.isArray(a[k])) a[k] = [];
  }
  return a as TrendAnalysis;
}

export class TrendIntelligenceEngine {
  private deconstructor = new ReelDeconstructor();

  /** Analyses one item with Gemini, attaching the actual video when an authorized URL for it exists. */
  async analyze(s: AnalysisSubject, strategyNotes = ''): Promise<{ analysis: TrendAnalysis; basis: 'video' | 'metadata'; model: string }> {
    if (!CONFIG.gemini.apiKey) throw new Error('GEMINI_API_KEY is not configured');

    let videoPart: any = null;
    let tmpFile = '';
    try {
      if (s.source === 'youtube') {
        // Gemini reads public YouTube videos directly by URL
        videoPart = { file_data: { file_uri: s.url.replace('/shorts/', '/watch?v=') } };
      } else if (s.mediaUrl && s.mediaKind === 'video') {
        tmpFile = path.join(os.tmpdir(), `trend-${s.id.replace(/[^a-zA-Z0-9]/g, '_')}.mp4`);
        await this.download(s.mediaUrl, tmpFile);
        videoPart = { file_data: { mime_type: 'video/mp4', file_uri: await this.deconstructor.uploadToGeminiFilesApi(tmpFile) } };
      }
    } catch (err: any) {
      console.warn(`[Trend Intelligence] Video unavailable for ${s.id}, using metadata only: ${err.message}`);
      videoPart = null;
    } finally {
      if (tmpFile && fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }

    const basis = videoPart ? 'video' : 'metadata';
    const parts = [...(videoPart ? [videoPart] : []), { text: buildPrompt(s, basis, strategyNotes) }];
    const model = CONFIG.gemini.model;
    const res = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${CONFIG.gemini.apiKey}`,
      { contents: [{ parts }], generationConfig: { responseMimeType: 'application/json' } },
      { timeout: 180000 }
    );
    const raw = String(res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '').replace(/^```json\s*|\s*```$/g, '');
    return { analysis: validateAnalysis(JSON.parse(raw)), basis, model };
  }

  private async download(url: string, dest: string): Promise<void> {
    const res = await axios.get(url, { responseType: 'stream', timeout: 60000, maxContentLength: MAX_VIDEO_BYTES });
    await new Promise<void>((resolve, reject) => {
      let bytes = 0;
      const out = fs.createWriteStream(dest);
      res.data.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_VIDEO_BYTES) res.data.destroy(new Error('video larger than 60MB'));
      });
      res.data.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      res.data.pipe(out);
    });
  }
}
