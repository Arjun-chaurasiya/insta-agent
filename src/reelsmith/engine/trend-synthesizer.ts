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
      'gemini-3-flash-preview',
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

    if (!parsedPlan || !parsedPlan.headline) {
      console.log(`[Trend Synthesizer] Using structured fallback synthesis`);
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
    return `You are the Master Storyteller & Creative Director for @kahanikiduniya58 (Hindi Sacred Stories, Indian Mythology, Ramayana & Historical Wisdom).
We are reverse-engineering a viral short-form video (${deconstruction.hook.predictedRetentionScore}/100 retention) to create an authentic, mesmerizing Hindi wisdom/mythological reel.

VIRAL BLUEPRINT:
- Hook Type: ${deconstruction.hook.hookCategory}
- Opening Pattern Interrupt: ${deconstruction.hook.patternInterruptType}
- Recommended Angle: ${adaptation.conceptHeadline}
- Hook Formula: ${adaptation.hookFormulaToReplicate}
${topicNoteText}

MANDATORY AESTHETIC & CHARACTER RULES (STORY CHANNEL):
1. PURE VEDIC / HISTORICAL / FOLKLORE AESTHETIC:
   - Absolutely NO modern sci-fi: NO robots, NO robotic hands, NO fiber optics, NO mechanical cockpits, NO airplanes, NO modern gadgets, NO slides or 2D cartoons.
   - Art Style: High-end 3D Cinematic Pixar/Studio Ghibli aesthetic or Unreal Engine 5 mythological realism with warm volumetric temple lighting, glowing clay diyas, carved sandalwood palace pillars, flowing silk dhotis, ornate golden mukuts (crowns), and sacred atmospheric mist.
2. CHARACTER CONSISTENCY (MANDATORY):
   - Define the main 1-2 characters in the "characters" array with precise physical traits (skinTone, hairStyle, outfit, primaryColor, secondaryColor).
   - In EVERY scene's "visualPrompt", explicitly name and describe the character using these EXACT SAME physical traits so their face, hair, and clothing remain 100% identical and consistent across all scenes!
3. 4-SCENE NARRATIVE ARC:
   - Scene 1 (Beginning / Hook): An arresting emotional or mystical dilemma in royal/sacred setting.
   - Scene 2 (Rising Conflict): Intimate dialogue, high-stakes dispute, or puzzling test.
   - Scene 3 (Turning Point): The clever realization, profound insight, or moral test.
   - Scene 4 (Heartwarming Resolution & Moral Payoff): Triumphant resolution with peaceful atmosphere and clear moral lesson ("सीख: ...").
4. SCRIPT & VOICE:
   - Pure, emotional Hindi (शुद्ध और भावपूर्ण हिंदी). 30-40 seconds spoken.

Return STRICT JSON:
{
  "headline": "Catchy Hindi headline with emojis (under 60 chars)",
  "voiceoverScript": "Complete spoken Hindi narration script ready for TTS concluding with a clear moral (सीख: ...)",
  "characters": [
    {
      "name": "Character Name (e.g. Birbal / Hanuman / Sage)",
      "gender": "male" | "female",
      "ageGroup": "young" | "adult" | "elder",
      "skinTone": "warm brown" | "golden tan" | "wheatish",
      "hairStyle": "neat traditional turban / flowing black hair",
      "outfit": "traditional Indian silk attire description",
      "primaryColor": "saffron" | "crimson" | "royal blue" | "gold",
      "secondaryColor": "white" | "gold" | "emerald"
    }
  ],
  "scenes": [
    {
      "badge": "✨ शुरुआत",
      "title": "Scene 1 Headline",
      "description": "Short subtitle overlay",
      "visualPrompt": "Detailed 3D Pixar/Unreal Engine 5 cinematic prompt describing character actions, traditional attire, palace/temple setting, warm volumetric lighting, slow dynamic camera push-in, 9:16 vertical format (NO modern tech)"
    },
    {
      "badge": "⚡ चुनौती",
      "title": "Scene 2 Headline",
      "description": "Short subtitle overlay",
      "visualPrompt": "Detailed 3D cinematic prompt describing character confrontation or dilemma, shallow depth of field, dramatic side lighting, 9:16 vertical format"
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
      "visualPrompt": "Detailed 3D cinematic prompt describing joyful/triumphant resolution, golden hour temple rays, celebratory peaceful mood, wide camera reveal, 9:16 vertical format"
    }
  ],
  "caption": "Full body text for Instagram & Facebook caption",
  "hashtags": "#KahaniKiDuniya #HindiStories #Mythology #Birbal #MoralStory #AncientWisdom",
  "engagementQuestion": "A thoughtful question asking viewers their answer or moral takeaway in comments"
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
2. VISUAL ANOMALY / IMPOSSIBLE HOOK (Scene 1): Create an arresting visual spectacle in the first 3 seconds (e.g. underwater camera descending into deep river showing cofferdam steel pillars standing against raging currents with aquatic caustics).
3. POV & SCALE: Use split-level waterline framing, macro cutaways, internal x-ray cross-sections, and extreme drone aerials.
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
      "visualPrompt": "Photorealistic 3D CGI animation prompt for Google Veo video generator describing visual anomaly, water/mechanical physics, and camera movement"
    },
    {
      "badge": "⚡ बड़ी चुनौती",
      "title": "Scene 2 Headline",
      "description": "Short 1-line subtitle for overlay",
      "visualPrompt": "Photorealistic 3D CGI animation prompt for Google Veo video generator describing engineering obstacle or cross-section cutaway"
    },
    {
      "badge": "🔥 रोमांचक मोड़",
      "title": "Scene 3 Headline",
      "description": "Short 1-line subtitle for overlay",
      "visualPrompt": "Photorealistic 3D CGI animation prompt for Google Veo video generator describing the internal mechanical mechanism or concrete pouring"
    },
    {
      "badge": "🌟 समाधान व सीख",
      "title": "Scene 4 Headline",
      "description": "Short 1-line subtitle for overlay",
      "visualPrompt": "Photorealistic 3D CGI animation prompt for Google Veo video generator describing triumphant wide drone aerial reveal"
    }
  ],
  "caption": "Full body text for Instagram & Facebook caption",
  "hashtags": "#hashtag1 #hashtag2 ...",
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
      voice = process.env.HINDI_VOICE || 'hi-IN-MadhurNeural';
    } else {
      voice = isTech
        ? (process.env.VOICE_NAME || CONFIG.accounts.tech.voice || 'hi-IN-MadhurNeural')
        : (process.env.HINDI_VOICE || CONFIG.accounts.story.voice || 'hi-IN-MadhurNeural');
    }

    // Calibrated prosody: slightly slower with deeper resonance for dramatic storytelling
    const options = isTech && !hasDevanagari
      ? { rate: '+2%', pitch: '+0Hz' }
      : { rate: '-4%', pitch: '-2Hz' };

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
      consistentPromptPrefix: isTech
        ? VISUAL_STYLES.TECH
        : `${VISUAL_STYLES.STORY}, sacred ancient Indian heritage setting`,
      storyTheme: plan.headline,
      artStyle: isTech ? '3D Cinematic CGI Animation' : '3D Animated Cinematic Feature Film',
      characters: plan.characters || [],
    };

    const negativePrompt = isTech
      ? 'slideshow, powerpoint, infographic, 2D cartoon, flat, blurry, distorted face, bad anatomy'
      : 'modern clothing, suits, t-shirt, robot, sci-fi, cockpit, fiber optic, neon, modern technology, 2D cartoon, anime, flat, blurry, distorted face, bad anatomy, extra limbs, slideshow, text, watermark';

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
        console.warn(`[Trend Synthesizer - AI Video] Scene ${i + 1} generation failed:`, err.message);
        return null;
      }
    }

    return clipPaths;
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
    try {
      const whisperRes = await whisper.transcribeAudio(audioPath);
      words = whisperRes.words;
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
    const dynamicTitle = adaptation?.conceptHeadline || 'वायरल सीख और जीवन का रहस्य 🌟';
    const dynamicPremise = adaptation?.adaptedScriptPremise || (Array.isArray(adaptation?.suggestedVisualScenes) ? adaptation.suggestedVisualScenes.join('. ') : dynamicTitle);

    return {
      headline: dynamicTitle,
      targetChannel: channel,
      voiceoverScript: isTech
        ? `${dynamicTitle}। ${dynamicPremise}। यह तकनीक हमारी सोच से कहीं अधिक उन्नत और महत्वपूर्ण है!`
        : `${dynamicTitle}। ${dynamicPremise}। सीख: जीवन में प्रेम, सत्य और धैर्य से हर असंभव कार्य भी संभव हो जाता है।`,
      scenes: [
        {
          badge: '✨ शुरुआत',
          title: 'शुरुआती मोड़',
          description: dynamicTitle.slice(0, 40),
          visualPrompt: isTech
            ? `3D photoreal CGI animation establishing the visual hook for ${dynamicTitle.slice(0, 50)}, volumetric lighting, slow continuous camera push-in, 9:16 vertical format`
            : `3D Pixar-style cinematic rendering depicting the beginning of ${dynamicTitle.slice(0, 50)}, warm volumetric temple lighting, expressive character acting, 9:16 vertical format`,
        },
        {
          badge: '⚡ चुनौती',
          title: 'बड़ी चुनौती',
          description: 'गहरी समस्या या बाधा',
          visualPrompt: isTech
            ? `3D photoreal CGI animation showing the complex engineering challenge of ${dynamicTitle.slice(0, 50)}, macro cutaway, high contrast, 9:16 vertical format`
            : `3D Pixar-style cinematic rendering showing the emotional conflict and high stakes of ${dynamicTitle.slice(0, 50)}, dramatic side lighting, shallow depth of field, 9:16 vertical format`,
        },
        {
          badge: '🔥 मोड़',
          title: 'रोमांचक मोड़',
          description: 'सूझबूझ और नया मोड़',
          visualPrompt: isTech
            ? `3D photoreal CGI animation demonstrating the technical breakthrough of ${dynamicTitle.slice(0, 50)}, dynamic camera tracking, 9:16 vertical format`
            : `3D Pixar-style cinematic rendering depicting the heartwarming turning point of ${dynamicTitle.slice(0, 50)}, soft glowing ambient light, 9:16 vertical format`,
        },
        {
          badge: '🌟 सीख व अंत',
          title: 'सच्ची सीख',
          description: 'सुखद अंत व सीख',
          visualPrompt: isTech
            ? `3D photoreal CGI animation showing triumphant wide aerial reveal for ${dynamicTitle.slice(0, 50)}, golden sunset rays, cinematic atmosphere, 9:16 vertical format`
            : `3D Pixar-style cinematic rendering showing joyful resolution and moral victory for ${dynamicTitle.slice(0, 50)}, warm golden sunbeams, peaceful celebratory atmosphere, 9:16 vertical format`,
        },
      ],
      caption: `${dynamicTitle}\n\n${dynamicPremise}`,
      hashtags: isTech
        ? '#TechNews #ViralReels #Engineering #OfficeSeGharTak #Innovation #ScienceFacts'
        : '#KahaniKiDuniya #HindiStories #Maa #MoralStories #Inspirational #LifeLessons',
      engagementQuestion: isTech
        ? 'इस बारे में आपकी क्या राय है? कमेंट्स में जरूर बताएं!'
        : 'क्या आप इस बात से सहमत हैं? अपने विचार कमेंट्स में लिखें!',
    };
  }
}
