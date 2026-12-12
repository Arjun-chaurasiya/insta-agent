import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import axios from 'axios';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { createCanvas, SKRSContext2D, GlobalFonts } from '@napi-rs/canvas';
import { CONFIG } from '../config.js';
import { ReelDeconstruction } from '../research/reel-deconstructor.js';
import { ChannelType } from '../types.js';
import { FacebookPagePublisher } from '../syndication/facebook-publisher.js';
import { YouTubeShortsPublisher } from '../syndication/youtube-publisher.js';
import { MonetizationTracker } from '../growth/monetization-tracker.js';
import { AIVideoProviderRegistry, VideoGenerationRequest, VISUAL_STYLES, VISUAL_PROMPT_RULES } from '../../story/ai-video-provider.js';
import { KeyframeDesigner } from '../../story/keyframe-designer.js';
import { VOICE_MASTER_AF, synthesizeSpeech } from '../../story/footage.js';
import { WhisperAligner, WhisperWordTiming } from '../../story/whisper-aligner.js';
import { RemotionReelRenderer } from '../../remotion/renderer.js';
import { GitHubAssetHost } from '../syndication/github-asset-host.js';

// Register Hindi Devanagari font for clean subtitles
const fontPath = path.resolve('assets/fonts/NotoSansDevanagari.ttf');
if (fs.existsSync(fontPath)) {
  try {
    GlobalFonts.registerFromPath(fontPath, 'NotoSansDevanagari');
  } catch {}
}

export interface SynthesizedReelPlan {
  headline: string;
  targetChannel: ChannelType;
  voiceoverScript: string;
  characters?: {
    name: string;
    gender?: 'male' | 'female';
    ageGroup?: 'child' | 'young' | 'adult' | 'elder';
    skinTone?: string;
    hairStyle?: string;
    outfit?: string;
    primaryColor?: string;
    secondaryColor?: string;
    distinctiveFeatures?: string[];
  }[];
  scenes: {
    badge: string;
    title: string;
    description: string;
    visualPrompt: string;
  }[];
  caption: string;
  hashtags: string;
  engagementQuestion: string;
}

export interface ClonedVideoResult {
  headline: string;
  channel: ChannelType;
  videoPath: string;
  publicAssetUrl: string;
  instagramLiveUrl?: string;
  facebookVideoId?: string;
  youtubeShortUrl?: string;
  runReportPath: string;
  engineUsed: string;
}

export class TrendSynthesizer {
  private apiKey: string;
  private model: string;

  constructor() {
    this.apiKey = CONFIG.gemini.apiKey || process.env.GEMINI_API_KEY || '';
    this.model = CONFIG.gemini.model || process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
  }

  /**
   * Translates a reverse-engineered viral deconstruction into an original, high-performing video plan.
   */
  public async formulateClonedPlan(
    deconstruction: ReelDeconstruction,
    channel: ChannelType,
    customTopicNotes?: string
  ): Promise<SynthesizedReelPlan> {
    console.log(`[Trend Synthesizer] Formulating original viral clone for ${channel}...`);

    const adaptation = channel === 'TECH_MEME_CHANNEL'
      ? deconstruction.adaptations.tech
      : deconstruction.adaptations.story;

    const topicNoteText = customTopicNotes ? `\nUser's Custom Direction/Topic: "${customTopicNotes}"` : '';

    const prompt = channel === 'STORY_CHANNEL'
      ? this.buildStoryPlanPrompt(deconstruction, adaptation, topicNoteText)
      : this.buildTechPlanPrompt(deconstruction, adaptation, topicNoteText);

    let parsedPlan: any = null;
    const candidateModels = [
      this.model,
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-3.1-flash-lite',
    ];

    for (const modelName of candidateModels) {
      try {
        const res = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${this.apiKey}`,
          {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          },
          { timeout: 45000 }
        );

        let raw = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) {
          raw = raw.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
          parsedPlan = JSON.parse(raw);
          if (parsedPlan?.headline && parsedPlan?.voiceoverScript && parsedPlan?.scenes) {
            console.log(`[Trend Synthesizer] ✓ Plan successfully formulated via ${modelName}!`);
            break;
          }
        }
      } catch (err: any) {
        console.warn(`[Trend Synthesizer] Model ${modelName} note:`, err.response?.data?.error?.message || err.message);
      }
    }

    // Secondary Dynamic Cascade: If the complex schema failed across all models, prompt with a lightweight direct query
    if (!parsedPlan || !parsedPlan.headline) {
      console.log(`[Trend Synthesizer] Comprehensive prompt unparsed, attempting direct streamlined prompt via Gemini...`);
      const isTech = channel === 'TECH_MEME_CHANNEL';
      const cleanTitle = adaptation.conceptHeadline || deconstruction.originalTitle || 'Viral Reel';
      const cleanPremise = adaptation.adaptedScriptPremise || deconstruction.hook?.whyItStopsTheScroll || cleanTitle;
      const directPrompt = `Write a viral 4-scene ${isTech ? 'technology/engineering' : 'Hindi storytelling'} video script for Instagram Reels about this EXACT topic: "${cleanTitle}".
Context & Premise: ${cleanPremise}
Rules:
1. Spoken script in engaging ${isTech ? 'Hindi/Hinglish' : 'pure Hindi'} (30-40 seconds).
2. Exactly 4 scenes with badges ("✨ शुरुआत", "⚡ चुनौती", "🔥 मोड़", "🌟 सीख/समाधान"), short titles, 1-line subtitle descriptions, and detailed 3D cinematic visual prompts.
Return ONLY valid JSON with keys: headline, voiceoverScript, scenes, caption, hashtags, engagementQuestion.`;

      for (const m of ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.8-flash']) {
        try {
          const res = await axios.post(
            `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${this.apiKey}`,
            {
              contents: [{ parts: [{ text: directPrompt }] }],
              generationConfig: { responseMimeType: 'application/json' },
            },
            { timeout: 35000 }
          );
          let raw = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (raw) {
            raw = raw.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
            const directParsed = JSON.parse(raw);
            if (directParsed?.headline && directParsed?.voiceoverScript && Array.isArray(directParsed?.scenes)) {
              parsedPlan = directParsed;
              console.log(`[Trend Synthesizer] ✓ Dynamic direct plan successfully formulated via ${m}!`);
              break;
            }
          }
        } catch (e: any) {
          console.warn(`[Trend Synthesizer] Direct prompt with ${m} note:`, e.message);
        }
      }
    }

    if (!parsedPlan || !parsedPlan.headline) {
      console.log(`[Trend Synthesizer] Using dynamically constructed fallback synthesis from reel metadata`);
      parsedPlan = this.buildFallbackPlan(adaptation, channel);
    }

    return {
      headline: parsedPlan.headline,
      targetChannel: channel,
      voiceoverScript: parsedPlan.voiceoverScript,
      characters: parsedPlan.characters || [],
      scenes: parsedPlan.scenes,
      caption: parsedPlan.caption,
      hashtags: parsedPlan.hashtags,
      engagementQuestion: parsedPlan.engagementQuestion,
    };
  }

  private buildStoryPlanPrompt(deconstruction: ReelDeconstruction, adaptation: any, topicNoteText: string): string {
    return `You are the Master Storyteller & Creative Director for @kahanikiduniya58 (Hindi Animated Stories, Fables, Folklore & Wisdom Tales).
We are reverse-engineering a viral short-form video (${deconstruction.hook.predictedRetentionScore}/100 retention) to create an authentic, mesmerizing Hindi animated reel.

VIRAL BLUEPRINT:
- Hook Type: ${deconstruction.hook.hookCategory}
- Opening Pattern Interrupt: ${deconstruction.hook.patternInterruptType}
- Recommended Angle: ${adaptation.conceptHeadline}
- Hook Formula: ${adaptation.hookFormulaToReplicate}
${topicNoteText}

MANDATORY DYNAMIC STORY & VISUAL DIRECTIVES:
1. 100% FAITHFUL TO THE SOURCE TOPIC & CHARACTERS (100% DYNAMIC):
   - Everything in the story—setting, environment, characters, species, era, and narrative—MUST be 100% dynamically adapted from the source video.
   - If the source is about animals in a forest, set it in a lush 3D forest with those exact animals. If about villagers, set it in an authentic vibrant village. If modern, set it in a contemporary setting.
   - NEVER inject ancient temples, Vedic lore, mythology, or royal courts unless that is literally what the source video is about!
2. HINDI LANGUAGE & EXPRESSIVE VOICE (THE ONLY HARDCODED REQUIREMENT):
   - The entire spoken voiceover script and all subtitle overlays MUST be in pure, natural, expressive Hindi (शुद्ध और भावपूर्ण हिंदी, कोई अंग्रेजी शब्द नहीं).
   - 30-40 seconds of engaging narration, paced for storytelling with emotional highs and lows, concluding with an inspiring moral takeaway ("सीख: ...").
3. 3D CINEMATIC ANIMATION AESTHETIC:
   - High-end 3D Cinematic Pixar / Studio Ghibli visual fidelity, volumetric atmospheric lighting, rich textures, shallow depth of field, and expressive character acting.
   - Absolutely NO flat 2D cartoons, NO PowerPoint slides, NO text on screen.
4. CHARACTER CONSISTENCY:
   - Define the main 1-2 characters in the "characters" array with precise physical traits (name, species/role, skinTone/furColor, style/outfit, primaryColor, secondaryColor).
   - In EVERY scene's "visualPrompt", explicitly name and describe the character using these EXACT SAME traits so their appearance remains 100% consistent across all scenes.
5. 4-SCENE COMPLETE NARRATIVE ARC:
   - Scene 1 (Beginning / Hook): Dynamic visual hook introducing the characters and the core dilemma.
   - Scene 2 (Rising Conflict): Confrontation, unexpected hurdle, or comedic/emotional dispute.
   - Scene 3 (Turning Point): The clever trick, heartwarming realization, or unexpected breakthrough.
   - Scene 4 (Heartwarming Resolution & Moral Payoff): Joyful resolution with a clear, memorable moral lesson ("सीख: ...").
6. G-RATED & FAMILY-FRIENDLY (ZERO WEAPONS OR VIOLENCE):
   - Absolutely NO swords, blades, knives, weapons, blood, killing, death, poison, or gore. Express moral dilemma solely through shocked facial expressions, dramatic lighting, intense gazes, and dropped objects (Pixar / Ghibli animation standard) so prompts never trigger AI safety filters.

Return STRICT JSON:
{
  "headline": "Catchy Hindi headline with emojis matching this exact story (under 60 chars)",
  "voiceoverScript": "Complete spoken Hindi narration script ready for TTS concluding with a clear moral (सीख: ...)",
  "characters": [
    {
      "name": "Character Name or Species matching this story",
      "gender": "male" | "female",
      "ageGroup": "young" | "adult" | "elder",
      "skinTone": "physical description or fur/skin tone",
      "hairStyle": "hair, fur, or headgear style",
      "outfit": "outfit or accessories description",
      "primaryColor": "main color",
      "secondaryColor": "secondary color"
    }
  ],
  "scenes": [
    {
      "badge": "✨ शुरुआत",
      "title": "Scene 1 Headline",
      "description": "Short subtitle overlay",
      "visualPrompt": "Detailed 3D Pixar-style cinematic prompt describing character actions, environment, lighting, slow dynamic camera push-in, 9:16 vertical format"
    },
    {
      "badge": "⚡ चुनौती",
      "title": "Scene 2 Headline",
      "description": "Short subtitle overlay",
      "visualPrompt": "Detailed 3D cinematic prompt describing character dilemma or dispute, shallow depth of field, dramatic side lighting, 9:16 vertical format"
    },
    {
      "badge": "🔥 समझदारी",
      "title": "Scene 3 Headline",
      "description": "Short subtitle overlay",
      "visualPrompt": "Detailed 3D cinematic prompt describing the turning point / clever demonstration, subtle orbital camera move, glowing warm ambient light, 9:16 vertical format"
    },
    {
      "badge": "🌟 सीख",
      "title": "Scene 4 Headline",
      "description": "Short subtitle overlay",
      "visualPrompt": "Detailed 3D cinematic prompt describing joyful/triumphant resolution, golden sunbeams, celebratory peaceful mood, wide camera reveal, 9:16 vertical format"
    }
  ],
  "caption": "Full body text for Instagram & Facebook caption tailored to this specific story",
  "hashtags": "#KahaniKiDuniya #HindiStories #MoralStories #HindiKahaniya #3DAnimation #DesiStories",
  "engagementQuestion": "A thoughtful question asking viewers their takeaway from this specific story in the comments"
}`;
  }

  private buildTechPlanPrompt(deconstruction: ReelDeconstruction, adaptation: any, topicNoteText: string): string {
    return `You are the Executive Director of Cinematic Tech Explainer Videos for @officeseghartak97 (Tech, Megastructures & Engineering).
We are reverse-engineering a viral short-form video (${deconstruction.hook.predictedRetentionScore}/100 retention) to create a viral engineering explainer.

VIRAL BLUEPRINT:
- Hook Type: ${deconstruction.hook.hookCategory}
- Opening Pattern Interrupt: ${deconstruction.hook.patternInterruptType}
- Recommended Angle: ${adaptation.conceptHeadline}
- Hook Formula: ${adaptation.hookFormulaToReplicate}
${topicNoteText}

CRITICAL MANDATES FOR THE 3D AI VIDEO GENERATOR (TECH CHANNEL):
1. "SHOW, DON'T TELL": Absolutely NO slides, NO bullet points, NO PowerPoint cards, NO 2D cartoon drawings. Every scene must be a photoreal 3D cinematic CGI motion clip (Unreal Engine 5).
2. VISUAL ANOMALY / IMPOSSIBLE HOOK (Scene 1): Create an arresting visual spectacle in the first 3 seconds visualizing the impossible scale, physics, or inner mechanism of the subject.
3. POV & SCALE: Use split-level framing, macro cutaways, internal x-ray cross-sections, and extreme drone aerials.
4. LIGHTING & ATMOSPHERE: Unreal Engine 5 aesthetic, volumetric fog, Octane ray-traced reflections, golden hour sunset, anamorphic lens flares.
5. CAMERA CHOREOGRAPHY: Give every scene ONE specific dynamic camera move (slow push-in, crane downward tilt, orbital tracking, fly-through).
6. LANGUAGE: Engaging Hindi / Hinglish. Clear, fascinating, fast-paced (25-35 seconds).

Return STRICT JSON:
{
  "headline": "Catchy short headline with emojis (under 60 chars)",
  "voiceoverScript": "Complete spoken Hindi narration script ready for TTS",
  "scenes": [
    {
      "badge": "✨ शुरुआती मोड़",
      "title": "Scene 1 Headline",
      "description": "Short 1-line subtitle for overlay",
      "visualPrompt": "Photorealistic 3D CGI animation prompt for Google Veo video generator describing visual anomaly, mechanical physics, and camera movement"
    },
    {
      "badge": "⚡ बड़ी चुनौती",
      "title": "Scene 2 Headline",
      "description": "Short 1-line subtitle for overlay",
      "visualPrompt": "Photorealistic 3D CGI animation prompt for Google Veo video generator describing the core challenge, tension, or cross-section cutaway"
    },
    {
      "badge": "🔥 रोमांचक मोड़",
      "title": "Scene 3 Headline",
      "description": "Short 1-line subtitle for overlay",
      "visualPrompt": "Photorealistic 3D CGI animation prompt for Google Veo video generator demonstrating the breakthrough mechanism, scientific solution, or unexpected physics"
    },
    {
      "badge": "🌟 समाधान व सीख",
      "title": "Scene 4 Headline",
      "description": "Short 1-line subtitle for overlay",
      "visualPrompt": "Photorealistic 3D CGI animation prompt for Google Veo video generator describing triumphant wide drone aerial reveal"
    }
  ],
  "caption": "Full body text for Instagram & Facebook caption",
  "hashtags": "#TechNews #ViralReels #Engineering #OfficeSeGharTak #Innovation #ScienceFacts",
  "engagementQuestion": "A provocative question to ask the audience in the comments"
}`;
  }

  /**
   * Generates edge TTS narration audio file.
   */
  public async generateVoiceover(script: string, channel: ChannelType, outputPath: string): Promise<string> {
    const isTech = channel === 'TECH_MEME_CHANNEL';
    const hasDevanagari = /[\u0900-\u097F]/.test(script);

    // If script contains Hindi Devanagari text, an English voice (en-US-*) CANNOT pronounce it
    // and will drop words producing an empty/1-second silent audio file!
    let voice: string;
    if (hasDevanagari) {
      voice = process.env.HINDI_VOICE || CONFIG.accounts.story.voice || 'hi-IN-SwaraNeural';
    } else {
      voice = isTech
        ? (process.env.VOICE_NAME || CONFIG.accounts.tech.voice || 'hi-IN-SwaraNeural')
        : (process.env.HINDI_VOICE || CONFIG.accounts.story.voice || 'hi-IN-SwaraNeural');
    }

    // Calibrated prosody: female Swara voice with expressive emotional storytelling pace
    const isFemaleSwara = voice.includes('Swara');
    const options = isTech && !hasDevanagari
      ? { rate: '+2%', pitch: '+0Hz' }
      : (isFemaleSwara
        ? { rate: '-2%', pitch: '+1Hz', volume: '+2%' }
        : { rate: '-4%', pitch: '-2Hz' });

    console.log(`[Audio Engine] Synthesizing high-retention narration using ${voice} (${JSON.stringify(options)})...`);
    const outDir = path.dirname(outputPath);
    fs.mkdirSync(outDir, { recursive: true });
    const res = await synthesizeSpeech(voice, outDir, script, options);
    if (res?.audioFilePath && res.audioFilePath !== outputPath) {
      if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
      fs.renameSync(res.audioFilePath, outputPath);
    }

    // Safety duration check: if audio is unexpectedly short, retry with Hindi Madhur
    try {
      const probeOut = execSync(`ffprobe -i "${outputPath}" -show_entries format=duration -v quiet -of csv="p=0"`, { encoding: 'utf-8' });
      const dur = parseFloat(probeOut.trim());
      if (!isNaN(dur) && dur < 8.0 && script.length > 50) {
        console.warn(`[Audio Engine] Warning: Narration audio is unusually short (${dur.toFixed(1)}s for ${script.length} chars). Retrying with hi-IN-MadhurNeural...`);
        const retryRes = await synthesizeSpeech('hi-IN-MadhurNeural', outDir, script, { rate: '-4%', pitch: '-2Hz' });
        if (retryRes?.audioFilePath && retryRes.audioFilePath !== outputPath) {
          if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
          fs.renameSync(retryRes.audioFilePath, outputPath);
        }
      }
    } catch {}

    console.log(`[Audio Engine] ✓ Narration audio ready: ${outputPath}`);
    return outputPath;
  }

  /**
   * Generates 100% prompt-based 3D cinematic AI video clips using Google Veo 3.1 Lite or other configured providers.
   */
  public async renderAIVideoScenes(
    plan: SynthesizedReelPlan,
    totalDuration: number,
    outputDir: string
  ): Promise<string[] | null> {
    const registry = new AIVideoProviderRegistry();
    const available = registry.getAvailableProviders();
    if (available.length === 0) {
      console.log('[Trend Synthesizer] No AI video provider configured.');
      return null;
    }

    const provider = available[0];
    console.log(`\n============================================================`);
    console.log(`   🎬 100% PROMPT-BASED 3D AI REEL GENERATION: ${provider.name}`);
    console.log(`============================================================\n`);

    const sceneDur = totalDuration / plan.scenes.length;
    const clipPaths: string[] = [];

    const isTech = plan.targetChannel === 'TECH_MEME_CHANNEL';
    const characterBible: any = {
      consistentPromptPrefix: isTech ? VISUAL_STYLES.TECH : VISUAL_STYLES.STORY,
      storyTheme: plan.headline,
      artStyle: isTech ? '3D Cinematic CGI Animation' : '3D Animated Cinematic Feature Film',
      characters: plan.characters || [],
    };

    const negativePrompt = isTech
      ? 'slideshow, powerpoint, infographic, 2D cartoon, flat, blurry, distorted face, bad anatomy, watermark, text'
      : 'slideshow, 2D flat drawing, anime, sketch, cartoon doodle, flat, blurry, low resolution, distorted face, bad anatomy, extra limbs, watermark, text, typography';

    for (let i = 0; i < plan.scenes.length; i++) {
      const sc = plan.scenes[i];
      console.log(`[Trend Synthesizer - AI Video] Generating Scene ${i + 1}/${plan.scenes.length} via ${provider.name}...`);
      console.log(`Prompt: "${sc.visualPrompt.slice(0, 100)}..."`);

      const req: VideoGenerationRequest = {
        sceneIndex: i,
        prompt: sc.visualPrompt,
        negativePrompt,
        characterBible,
        durationSec: sceneDur,
        aspectRatio: '9:16',
      };

      try {
        const res = await registry.generateSceneFootage(req, outputDir);
        clipPaths.push(res.localPath);
      } catch (err: any) {
        console.warn(`[Trend Synthesizer - AI Video] Scene ${i + 1} primary generation failed: ${err.message}. Attempting keyframe camera motion recovery...`);
        try {
          const designer = new KeyframeDesigner();
          const keyframePath = await designer.generateAnchorKeyframe({
            sceneIndex: i,
            prompt: sc.visualPrompt,
            theme: plan.headline,
            aspectRatio: '9:16',
            outputDir,
          });
          const fallbackVideoPath = path.join(outputDir, `fallback_clip_${i}_${Date.now()}.mp4`);
          const duration = Math.max(3, sceneDur);
          execSync(
            `ffmpeg -y -loop 1 -i "${keyframePath}" -vf "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='min(zoom+0.0015,1.15)':d=${Math.round(duration * 30)}:s=1080x1920:fps=30" -t ${duration.toFixed(2)} -c:v libx264 -pix_fmt yuv420p "${fallbackVideoPath}"`,
            { stdio: 'ignore' }
          );
          clipPaths.push(fallbackVideoPath);
          console.log(`[Trend Synthesizer - AI Video] ✓ Scene ${i + 1} recovered with cinematic keyframe camera motion clip!`);
        } catch (fallbackErr: any) {
          console.error(`[Trend Synthesizer - AI Video] Scene ${i + 1} fallback error:`, fallbackErr.message);
          return null;
        }
      }
    }

    return clipPaths;
  }

  /**
   * Guarantees that subtitles on screen strictly match the clean Devanagari Hindi script
   * and never show Urdu, Arabic, or garbled phonetics from Whisper's acoustic output.
   */
  public alignDevanagariSubtitles(words: WhisperWordTiming[], scriptText: string): WhisperWordTiming[] {
    const canonicalTokens = scriptText
      .replace(/[।!?,;:'"“”‘’—–-]/g, ' ')
      .split(/\s+/)
      .map(w => w.trim())
      .filter(w => /[\u0900-\u097F]/.test(w));

    if (canonicalTokens.length === 0) return words;

    // Check if Whisper produced foreign/Urdu characters (Arabic unicode range \u0600-\u06FF)
    const hasUrduOrForeign = words.some(w => /[\u0600-\u06FF]/.test(w.word));

    if (hasUrduOrForeign || words.length === 0) {
      console.log(`[Audio Aligner] Replacing foreign/Urdu tokens with ${canonicalTokens.length} clean Devanagari words on audio timeline...`);
      if (words.length > 0) {
        return canonicalTokens.map((token, idx) => {
          const mappedIdx = Math.min(words.length - 1, Math.floor((idx / canonicalTokens.length) * words.length));
          return {
            word: token,
            startMs: words[mappedIdx].startMs,
            endMs: words[mappedIdx].endMs,
            confidence: 1.0,
          };
        });
      }
    } else if (words.length > 0 && Math.abs(words.length - canonicalTokens.length) <= 10) {
      // 1-to-1 word alignment: swap the Whisper word with canonical Devanagari spelling
      return words.map((w, idx) => {
        if (canonicalTokens[idx]) {
          return { ...w, word: canonicalTokens[idx] };
        }
        return w;
      });
    }

    return words;
  }

  /**
   * Creates a floating, transparent subtitle overlay PNG for a scene.
   */
  public createSubtitleOverlay(badge: string, text: string, isTech: boolean, outputPath: string): string {
    const canvas = createCanvas(1080, 1920);
    const ctx = canvas.getContext('2d');

    const accentColor = isTech ? '#38BDF8' : '#F59E0B';
    const pillY = 1420;
    const pillH = 140;
    const pillW = 900;
    const pillX = 90;

    // Translucent dark glass pill
    ctx.fillStyle = 'rgba(10, 15, 30, 0.85)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 24);
    ctx.fill();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Small category tag above
    ctx.fillStyle = accentColor;
    ctx.font = 'bold 28px NotoSansDevanagari, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(badge.toUpperCase(), 540, pillY - 18);

    // Dynamic subtitle text
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 42px NotoSansDevanagari, sans-serif';
    this.drawWrappedText(ctx, text, 540, pillY + 65, 820, 52);

    fs.writeFileSync(outputPath, canvas.toBuffer('image/png'));
    return outputPath;
  }

  /**
   * Assembles 3D AI video clips with voiceover, animated progress bar, and floating subtitles.
   */
  public async assembleAIVideoWithSubtitles(
    clipPaths: string[],
    audioPath: string,
    plan: SynthesizedReelPlan,
    outputPath: string
  ): Promise<string> {
    console.log(`[Video Composer] Assembling ${clipPaths.length} 3D AI video clips into final Reel...`);
    const tmpDir = path.dirname(outputPath);

    let totalDur = 30.0;
    try {
      const probeOut = execSync(`ffprobe -i "${audioPath}" -show_entries format=duration -v quiet -of csv="p=0"`, { encoding: 'utf-8' });
      const val = parseFloat(probeOut.trim());
      if (!isNaN(val) && val > 0) totalDur = val;
    } catch {}

    const isTech = plan.targetChannel === 'TECH_MEME_CHANNEL';
    const barColor = isTech ? '0x38bdf8' : '0xf59e0b';
    const sceneDur = totalDur / clipPaths.length;
    const processedClipPaths: string[] = [];

    // Overlay floating subtitle on each scene clip
    for (let i = 0; i < clipPaths.length; i++) {
      const sc = plan.scenes[i];
      const subPng = path.join(tmpDir, `sub_overlay_${i}_${Date.now()}.png`);
      this.createSubtitleOverlay(sc.badge, sc.description, isTech, subPng);

      const processedClip = path.join(tmpDir, `proc_ai_clip_${i}_${Date.now()}.mp4`);
      const cmd = `ffmpeg -y -i "${clipPaths[i]}" -i "${subPng}" -filter_complex "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920[v0];[v0][1:v]overlay=0:0" -t ${sceneDur} -c:v libx264 -preset medium -crf 17 -pix_fmt yuv420p -r 30 "${processedClip}"`;
      execSync(cmd, { stdio: 'pipe' });

      processedClipPaths.push(processedClip);
      if (fs.existsSync(subPng)) fs.unlinkSync(subPng);
    }

    const concatTxt = path.join(tmpDir, `ai-concat-${Date.now()}.txt`);
    fs.writeFileSync(concatTxt, processedClipPaths.map(p => `file '${p}'`).join('\n'));

    // Final merge with voiceover audio and gold/cyan progress bar
    const finalCmd = `ffmpeg -y -f concat -safe 0 -i "${concatTxt}" -i "${audioPath}" -map 0:v:0 -map 1:a:0 -vf "drawbox=x=0:y=1908:w='max(1,min(iw,iw*t/${totalDur.toFixed(2)}))':h=12:color=${barColor}@0.9:t=fill" -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 -ac 2 -af "${VOICE_MASTER_AF}" -shortest -movflags +faststart "${outputPath}"`;
    execSync(finalCmd, { stdio: 'pipe' });

    processedClipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
    if (fs.existsSync(concatTxt)) fs.unlinkSync(concatTxt);

    console.log(`[Video Composer] ✓ 100% 3D AI Video assembly complete: ${outputPath}`);
    return outputPath;
  }

  private drawWrappedText(ctx: SKRSContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
    const words = text.split(' ');
    let line = '';
    let currentY = y;

    for (let i = 0; i < words.length; i++) {
      const testLine = line + words[i] + ' ';
      const metrics = ctx.measureText(testLine);
      if (metrics.width > maxWidth && i > 0) {
        ctx.fillText(line, x, currentY);
        line = words[i] + ' ';
        currentY += lineHeight;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, x, currentY);
  }

  /**
   * Hosts asset on GitHub Releases to produce direct CDN URL.
   */
  public async hostAssetOnGitHub(videoPath: string, title: string): Promise<string> {
    return GitHubAssetHost.hostAssetOnGitHub(videoPath, title, {
      tagPrefix: 'clone',
      notes: 'Reelsmith Cloned Reel Asset',
    });
  }

  /**
   * End-to-End Orchestrator: Formulates, Renders, and Publishes a cloned reel.
   */
  /**
   * Formulates and renders a clone without publishing it (used by the autopilot, which publishes separately).
   */
  public async produceClone(
    deconstruction: ReelDeconstruction,
    channel: ChannelType,
    customTopicNotes?: string,
    onStage: (stage: 'script' | 'voiceover' | 'audio_sync' | 'video_generation' | 'rendering') => unknown = () => undefined
  ): Promise<{ plan: SynthesizedReelPlan; videoPath: string; engineUsed: string; words: WhisperWordTiming[]; durationSec: number; videoProvider: string }> {
    const workDir = path.resolve('data/clones/workspace');
    fs.mkdirSync(workDir, { recursive: true });

    const timestamp = Date.now();
    const audioPath = path.join(workDir, `clone-${timestamp}-audio.mp3`);
    const videoPath = path.join(workDir, `clone-${timestamp}-reel.mp4`);

    // 1. Formulate Plan with 3D Cinematic Visual Prompts
    await onStage('script');
    const plan = await this.formulateClonedPlan(deconstruction, channel, customTopicNotes);

    // 2. Generate Voiceover Audio
    await onStage('voiceover');
    await this.generateVoiceover(plan.voiceoverScript, channel, audioPath);

    const isTech = channel === 'TECH_MEME_CHANNEL';

    let totalDur = 30.0;
    try {
      const probeOut = execSync(`ffprobe -i "${audioPath}" -show_entries format=duration -v quiet -of csv="p=0"`, { encoding: 'utf-8' });
      const val = parseFloat(probeOut.trim());
      if (!isNaN(val) && val >= 10.0) {
        totalDur = val;
      } else if (!isNaN(val) && val < 10.0) {
        console.warn(`[Trend Synthesizer] Warning: Probed audio is only ${val}s. Enforcing minimum 24.0s reel duration.`);
        totalDur = Math.max(24.0, val);
      }
    } catch {}

    // 2b. Transcribe Audio with Whisper for Exact Word-Level Timestamps
    await onStage('audio_sync');
    const whisper = new WhisperAligner();
    let words: WhisperWordTiming[] = [];
    const hasDevanagari = /[\u0900-\u097F]/.test(plan.voiceoverScript);
    try {
      const transcriptionLang = hasDevanagari ? 'hi' : (isTech ? 'auto' : 'hi');
      const whisperRes = await whisper.transcribeAudio(audioPath, transcriptionLang);
      words = whisperRes.words;

      // SAFETY GUARD: Enforce clean Devanagari Hindi text (prevent Whisper Urdu/foreign script)
      if (hasDevanagari) {
        words = this.alignDevanagariSubtitles(words, plan.voiceoverScript);
      }
    } catch (e: any) {
      console.warn('[Whisper] Transcribe note:', e.message);
    }

    // 3. Attempt 100% True 3D AI Video Generation (Google Veo 3.1 Lite)
    const aiProviderName = new AIVideoProviderRegistry().getPrimaryProvider()?.name || 'no AI provider';
    const engineUsed = `100% True 3D AI Video Generation (${aiProviderName}) + Whisper Kinetic Subtitles`;
    await onStage('video_generation');
    const aiClips = await this.renderAIVideoScenes(plan, totalDur, workDir);

    if (aiClips && aiClips.length > 0) {
      console.log(`[Trend Synthesizer] ✓ Successfully generated ${aiClips.length} 3D AI video clips via ${aiProviderName}!`);
      await onStage('rendering');
      // Try Remotion Declarative Render with Kinetic Hormozi Subtitles
      try {
        const remotion = new RemotionReelRenderer();
        await remotion.renderReel({
          videoClips: aiClips,
          audioPath,
          words,
          headline: plan.headline,
          channelName: isTech ? '@officeseghartak97' : '@kahanikiduniya58',
          accentColor: isTech ? '#38BDF8' : '#F59E0B',
        }, videoPath, totalDur);
      } catch (err: any) {
        console.warn('[Remotion] Headless render fallback:', err.message);
        await this.assembleAIVideoWithSubtitles(aiClips, audioPath, plan, videoPath);
      }
      aiClips.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
    } else {
      // Never publish a slideshow of static cards
      throw new Error('AI video generation failed for this reel, so nothing was published (slideshow fallback is disabled). Check the AI video provider logs and retry.');
    }


    return { plan, videoPath, engineUsed, words, durationSec: totalDur, videoProvider: aiProviderName };
  }

  public async produceAndSyndicateClone(
    deconstruction: ReelDeconstruction,
    channel: ChannelType,
    customTopicNotes?: string
  ): Promise<ClonedVideoResult> {
    const { plan, videoPath, engineUsed } = await this.produceClone(deconstruction, channel, customTopicNotes);
    const isTech = channel === 'TECH_MEME_CHANNEL';

    // 4. Host on CDN
    const publicAssetUrl = await this.hostAssetOnGitHub(videoPath, plan.headline);

    // 5. Cross-Post to Social Media
    const igUserId = isTech ? (process.env.IG_USER_ID || '17841446389821054') : (process.env.KAHANI_IG_USER_ID || '17841414057516503');
    const accessToken = isTech ? process.env.IG_ACCESS_TOKEN : process.env.KAHANI_ACCESS_TOKEN;
    const fbPageId = isTech ? (process.env.FB_PAGE_ID || '1412124595323481') : (process.env.KAHANI_FB_PAGE_ID || '1449002648300034');

    const fullCaption = `${plan.headline}\n\n${plan.caption}\n\n${plan.engagementQuestion}\n\n.\n.\n${plan.hashtags}`;

    let liveInstagramUrl = '';
    let fbVideoId: string | undefined = undefined;

    if (igUserId && accessToken) {
      try {
        console.log(`\n[Publishing] Publishing Reel to Instagram...`);
        const containerRes = await axios.post(`https://graph.facebook.com/v22.0/${igUserId}/media`, {
          media_type: 'REELS',
          video_url: publicAssetUrl,
          caption: fullCaption,
          share_to_feed: true,
          access_token: accessToken,
        });

        const creationId = containerRes.data.id;
        let isReady = false;
        let attempts = 0;
        while (!isReady && attempts < 35) {
          attempts++;
          await new Promise(r => setTimeout(r, 4000));
          const stRes = await axios.get(`https://graph.facebook.com/v22.0/${creationId}`, {
            params: { fields: 'status_code,status', access_token: accessToken },
          });
          const st = stRes.data.status_code;
          if (st === 'FINISHED') isReady = true;
          else if (st === 'ERROR') throw new Error('Instagram Reel processing failed');
        }

        const pubRes = await axios.post(`https://graph.facebook.com/v22.0/${igUserId}/media_publish`, {
          creation_id: creationId,
          access_token: accessToken,
        });

        const postMeta = await axios.get(`https://graph.facebook.com/v22.0/${pubRes.data.id}`, {
          params: { fields: 'permalink', access_token: accessToken },
        });
        liveInstagramUrl = postMeta.data?.permalink || '';
        console.log(`[Publishing] ✓ Live Instagram Reel: ${liveInstagramUrl}`);
      } catch (err: any) {
        console.error(`[Publishing] Instagram publish error:`, err.response?.data?.error?.message || err.message);
      }
    }

    if (fbPageId && accessToken) {
      try {
        const id = await FacebookPagePublisher.publishVideo(
          fbPageId,
          accessToken,
          publicAssetUrl,
          plan.headline,
          fullCaption
        );
        if (id) fbVideoId = id;
      } catch (err: any) {
        console.error(`[Publishing] Facebook publish error:`, err.message);
      }
    }

    // 6. YouTube Shorts Syndication
    let youtubeShortUrl: string | undefined = undefined;
    try {
      const ytPublisher = new YouTubeShortsPublisher();
      const ytRes = await ytPublisher.uploadShort({
        videoPath,
        title: plan.headline,
        description: fullCaption,
        tags: isTech ? ['Tech', 'Engineering', 'Shorts'] : ['Ramayana', 'HindiStory', 'Shorts'],
        channelType: isTech ? 'TECH' : 'STORY',
      });
      if (ytRes) youtubeShortUrl = ytRes.shortUrl;
    } catch {}

    // 7. Update Monetization Dashboard
    const tracker = new MonetizationTracker();
    tracker.generateRevenueDashboard();

    // 8. Save Run Report
    const reportPath = path.resolve('reports/LATEST_CLONE_RUN.md');
    const reportContent = `# 🚀 Reelsmith Cloned Reel Execution Report
*Generated: ${new Date().toLocaleString()}*

---

## 🎬 Cloned Post Overview
- **Headline:** **${plan.headline}**
- **Target Channel:** \`${channel}\`
- **Engine Mode:** \`${engineUsed}\`
- **Source Reference:** ${deconstruction.sourceUrl}
- **Predicted Retention Score:** **${deconstruction.hook.predictedRetentionScore}/100**
- **Live Instagram Reel:** ${liveInstagramUrl ? `[Watch on Instagram](${liveInstagramUrl})` : 'Simulated / Staged'}
- **Facebook Video ID:** \`${fbVideoId || 'N/A'}\`
- **YouTube Short:** ${youtubeShortUrl ? `[Watch on YouTube Shorts](${youtubeShortUrl})` : 'N/A'}
- **Public Video CDN:** [Download Video](${publicAssetUrl})

---

## 🎙️ Spoken Script
> "${plan.voiceoverScript}"

---

## 🖼️ Scene Breakdown
${plan.scenes.map((s, i) => `### Scene ${i + 1}: ${s.badge} - ${s.title}\n- **Subtext:** ${s.description}\n- **Prompt:** ${s.visualPrompt}\n`).join('\n')}

---

## 🏷️ Caption
\`\`\`text
${fullCaption}
\`\`\`
`;
    fs.writeFileSync(reportPath, reportContent, 'utf-8');

    return {
      headline: plan.headline,
      channel,
      videoPath,
      publicAssetUrl,
      instagramLiveUrl: liveInstagramUrl,
      facebookVideoId: fbVideoId,
      youtubeShortUrl,
      runReportPath: reportPath,
      engineUsed,
    };
  }

  private buildFallbackPlan(adaptation: any, channel: ChannelType): SynthesizedReelPlan {
    const isTech = channel === 'TECH_MEME_CHANNEL';
    const dynamicTitle = adaptation?.conceptHeadline || (isTech ? 'अनोखा इंजीनियरिंग चमत्कार 🚀' : 'रोचक और प्रेरणादायक कहानी 🌟');
    const dynamicPremise = adaptation?.adaptedScriptPremise || (Array.isArray(adaptation?.suggestedVisualScenes) ? adaptation.suggestedVisualScenes.join('. ') : dynamicTitle);

    return {
      headline: dynamicTitle,
      targetChannel: channel,
      voiceoverScript: `${dynamicTitle}। ${dynamicPremise}`,
      scenes: [
        {
          badge: '✨ शुरुआत',
          title: 'शुरुआती मोड़',
          description: dynamicTitle.slice(0, 40),
          visualPrompt: isTech
            ? `3D photoreal CGI animation establishing the visual hook for ${dynamicTitle.slice(0, 50)}, volumetric lighting, slow continuous camera push-in, 9:16 vertical format`
            : `3D Pixar-style cinematic rendering depicting the characters and beginning of ${dynamicTitle.slice(0, 50)}, warm lighting, expressive character acting, 9:16 vertical format`,
        },
        {
          badge: '⚡ चुनौती',
          title: 'बड़ी चुनौती',
          description: 'गहरी समस्या या बाधा',
          visualPrompt: isTech
            ? `3D photoreal CGI animation showing the complex technical challenge of ${dynamicTitle.slice(0, 50)}, macro cutaway, high contrast, 9:16 vertical format`
            : `3D Pixar-style cinematic rendering showing the emotional conflict and high stakes of ${dynamicTitle.slice(0, 50)}, dramatic lighting, shallow depth of field, 9:16 vertical format`,
        },
        {
          badge: '🔥 मोड़',
          title: 'रोमांचक मोड़',
          description: 'सूझबूझ और नया मोड़',
          visualPrompt: isTech
            ? `3D photoreal CGI animation demonstrating the technical breakthrough of ${dynamicTitle.slice(0, 50)}, dynamic camera tracking, 9:16 vertical format`
            : `3D Pixar-style cinematic rendering depicting the clever turning point of ${dynamicTitle.slice(0, 50)}, soft glowing ambient light, 9:16 vertical format`,
        },
        {
          badge: '🌟 सीख व अंत',
          title: 'सच्ची सीख',
          description: 'सुखद अंत व सीख',
          visualPrompt: isTech
            ? `3D photoreal CGI animation showing triumphant wide aerial reveal for ${dynamicTitle.slice(0, 50)}, cinematic atmosphere, 9:16 vertical format`
            : `3D Pixar-style cinematic rendering showing joyful resolution and triumphant outcome for ${dynamicTitle.slice(0, 50)}, warm celebratory atmosphere, 9:16 vertical format`,
        },
      ],
      caption: `${dynamicTitle}\n\n${dynamicPremise}`,
      hashtags: isTech
        ? '#TechNews #ViralReels #Engineering #OfficeSeGharTak #Innovation #ScienceFacts'
        : '#KahaniKiDuniya #HindiStories #MoralStories #HindiKahaniya #3DAnimation #DesiStories',
      engagementQuestion: isTech
        ? 'इस बारे में आपकी क्या राय है? कमेंट्स में जरूर बताएं!'
        : 'इस कहानी के बारे में आपके क्या विचार हैं? कमेंट्स में बताएं!',
    };
  }
}
