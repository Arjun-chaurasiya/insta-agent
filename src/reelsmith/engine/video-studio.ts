import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { CONFIG } from '../config.js';
import { DraftQueue, DraftItem } from './draft-queue.js';
import { ContentOpportunity } from '../types.js';
import { MultiPromptDirector, ProductionPackage, CAMERA_MOTION_TEXT } from './multi-prompt-director.js';
import { AIVideoProviderRegistry, VideoGenerationRequest, VISUAL_STYLES } from '../../story/ai-video-provider.js';
import { VOICE_MASTER_AF, synthesizeSpeech } from '../../story/footage.js';
import { WhisperAligner, WhisperWordTiming } from '../../story/whisper-aligner.js';
import { RemotionReelRenderer } from '../../remotion/renderer.js';

export interface StudioScene {
  badge: string;
  headline: string;
  subtext: string;
}

export class VideoStudio {
  private draftQueue = new DraftQueue();
  private director = new MultiPromptDirector();

  private wrapText(ctx: SKRSContext2D, text: string, maxWidth: number): string[] {
    const words = text.split(' ');
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(t).width > maxWidth && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = t;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  public async generateDraftReel(opportunity: ContentOpportunity, customScript?: string): Promise<DraftItem> {
    console.log(`[Reelsmith Studio] Formulating multi-prompt production package for topic: "${opportunity.topic}"...`);
    const draftsDir = CONFIG.paths.draftsDir;
    const draftId = `draft-${Date.now()}`;
    const audioPath = path.join(draftsDir, `${draftId}-audio.mp3`);
    const finalVideoPath = path.join(draftsDir, `${draftId}-reel.mp4`);

    // Run 4-Stage Multi-Prompt Director Pipeline
    const marketSignals = [
      opportunity.whyItCouldGoViral,
      opportunity.hookVariations.hookA_Curiosity,
      opportunity.hookVariations.hookB_Shock,
    ];

    const pkg: ProductionPackage = await this.director.createProductionPackage(
      opportunity.topic,
      marketSignals,
      opportunity.targetChannel
    );

    const spokenScript = customScript || pkg.script.fullNarration;

    // 1. Generate Voiceover
    const voice = opportunity.targetChannel === 'TECH_MEME_CHANNEL'
      ? CONFIG.accounts.tech.voice
      : CONFIG.accounts.story.voice;

    await synthesizeSpeech(voice, draftsDir, spokenScript);
    const defaultAudio = path.join(draftsDir, 'audio.mp3');
    if (fs.existsSync(defaultAudio)) {
      fs.renameSync(defaultAudio, audioPath);
    }

    // 2. Measure duration
    let totalDuration = 22.0;
    try {
      const durOut = execSync(`ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${audioPath}"`, {
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const parsed = parseFloat(durOut.trim());
      if (!isNaN(parsed) && parsed > 0) totalDuration = parsed;
    } catch {
      try {
        const ffmpegOut = execSync(`ffmpeg -i "${audioPath}" 2>&1 || true`, {
          encoding: 'utf-8',
          stdio: ['pipe', 'pipe', 'ignore'],
        });
        const match = ffmpegOut.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
        if (match) {
          const h = parseFloat(match[1]);
          const m = parseFloat(match[2]);
          const s = parseFloat(match[3]);
          const d = h * 3600 + m * 60 + s;
          if (!isNaN(d) && d > 0) totalDuration = d;
        }
      } catch {}
    }

    // 2b. Transcribe voiceover with Whisper for millisecond word timestamps
    const whisper = new WhisperAligner();
    let words: WhisperWordTiming[] = [];
    try {
      const wRes = await whisper.transcribeAudio(audioPath);
      words = wRes.words;
    } catch (e: any) {
      console.warn('[VideoStudio - Whisper] Note:', e.message);
    }

    // 3. Attempt Two-Stage Keyframe-First AI Video Generation (Google Veo / Wan 2.1)
    const registry = new AIVideoProviderRegistry();
    const available = registry.getAvailableProviders();
    const clipPaths: string[] = [];

    if (available.length > 0) {
      const primary = available[0];
      const sceneDur = totalDuration / pkg.scenes.length;
      const isTech = opportunity.targetChannel === 'TECH_MEME_CHANNEL';

      console.log(`[VideoStudio] Generating ${pkg.scenes.length} Two-Stage AI scenes via ${primary.name}...`);
      const studioBible: any = {
        consistentPromptPrefix: isTech ? VISUAL_STYLES.TECH : `${VISUAL_STYLES.STORY}, sacred ancient Indian heritage setting`,
        storyTheme: pkg.topic,
        artStyle: isTech ? 'Photoreal 3D Cinematic CGI' : '3D Animated Cinematic Feature Film',
        characters: [
          {
            id: 'char_main',
            name: isTech ? 'Engineer' : 'Storyteller',
            species: 'human',
            role: 'PROTAGONIST',
            gender: 'MALE',
            ageGroup: 'YOUNG_ADULT',
            appearance: {
              hairStyle: 'neat styling',
              skinTone: 'wheatish tan',
              eyeColor: 'brown',
            },
            clothing: {
              outfit: isTech ? 'modern tech apparel' : 'traditional silk attire',
              primaryColor: isTech ? 'navy blue' : 'saffron orange',
              secondaryColor: isTech ? 'charcoal grey' : 'golden yellow',
            },
          },
        ],
      };

      const negativePrompt = isTech
        ? 'slideshow, powerpoint, infographic, 2D cartoon, anime, blurry, low resolution, distorted face, bad anatomy, extra limbs'
        : 'modern clothing, suits, t-shirt, robot, sci-fi, cockpit, fiber optic, neon, modern technology, 2D cartoon, anime, flat, blurry, distorted face, bad anatomy, extra limbs, slideshow, text, watermark';

      for (let i = 0; i < pkg.scenes.length; i++) {
        const sc = pkg.scenes[i];
        const req: VideoGenerationRequest = {
          sceneIndex: i,
          // Visual description from the director; popInText is on-screen caption copy and must not reach the video model
          prompt: `${sc.renderPrompt || sc.visualAnalogy || `Cinematic visual of ${sc.headline}`}. Camera: ${CAMERA_MOTION_TEXT[sc.cameraMotion] || CAMERA_MOTION_TEXT.DYNAMIC_PUSH_IN}`,
          negativePrompt,
          characterBible: studioBible,
          durationSec: sceneDur,
          aspectRatio: '9:16',
        };

        const res = await registry.generateSceneFootage(req, draftsDir);
        clipPaths.push(res.localPath);
      }
    }

    // 4. Assemble Final Video with Remotion Kinetic Subtitles
    const isTech = opportunity.targetChannel === 'TECH_MEME_CHANNEL';
    const accentColor = isTech ? '#38BDF8' : '#F59E0B';
    const channelName = isTech ? '@officeseghartak97' : '@kahanikiduniya58';

    if (clipPaths.length === pkg.scenes.length) {
      console.log('[VideoStudio] Assembling final Reel with Remotion Kinetic Typography...');
      try {
        const remotion = new RemotionReelRenderer();
        await remotion.renderReel({
          videoClips: clipPaths,
          audioPath,
          words,
          headline: pkg.topic,
          channelName,
          accentColor,
        }, finalVideoPath, totalDuration);

        clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
      } catch (remotionErr: any) {
        console.warn('[VideoStudio - Remotion] Fallback to FFmpeg:', remotionErr.message);
        const concatFile = path.join(draftsDir, `${draftId}-concat.txt`);
        fs.writeFileSync(concatFile, clipPaths.map(p => `file '${p}'`).join('\n'));

        execSync(
          `ffmpeg -y -f concat -safe 0 -i "${concatFile}" -i "${audioPath}" -map 0:v:0 -map 1:a:0 -vf "drawbox=x=0:y=1908:w='max(1,min(iw,iw*t/${totalDuration.toFixed(2)}))':h=12:color=0x38bdf8@0.9:t=fill" -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -r 30 -g 60 -c:a aac -b:a 192k -ar 48000 -ac 2 -af "${VOICE_MASTER_AF}" -shortest -movflags +faststart "${finalVideoPath}"`,
          { stdio: 'inherit' }
        );

        clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
        if (fs.existsSync(concatFile)) fs.unlinkSync(concatFile);
      }
    } else {
      // Prevent accidental publishing of failed generations
      console.error('[VideoStudio] ERROR: AI video generation failed for all scenes. Aborting publish.');
      throw new Error('AI video generation failed for this reel, so nothing was published (slideshow fallback is disabled). Check the AI video provider logs and retry.');
    }

    const draftItem: DraftItem = {
      id: draftId,
      topic: pkg.topic,
      channel: opportunity.targetChannel,
      format: 'REEL',
      videoPath: finalVideoPath,
      caption: pkg.caption,
      hashtags: pkg.hashtags,
      hookLine: pkg.script.patternInterruptHook,
      confidenceScore: pkg.retentionScore,
      status: 'PENDING_APPROVAL',
      createdAt: new Date().toISOString(),
    };

    this.draftQueue.saveDraft(draftItem);
    console.log(`Multi-Prompt Draft Reel saved successfully: [${draftId}] ${finalVideoPath} (Retention Score: ${pkg.retentionScore}/100)`);
    return draftItem;
  }
}
