import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { CONFIG } from '../config.js';
import { DraftQueue, DraftItem } from './draft-queue.js';
import { ContentOpportunity } from '../types.js';
import { MultiPromptDirector, ProductionPackage } from './multi-prompt-director.js';
import { AIVideoProviderRegistry, VideoGenerationRequest } from '../../story/ai-video-provider.js';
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
    console.log(`[ViralX Studio] Formulating multi-prompt production package for topic: "${opportunity.topic}"...`);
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

    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    await tts.toFile(draftsDir, spokenScript);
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
      const sceneDur = Math.ceil(totalDuration / pkg.scenes.length);
      const isTech = opportunity.targetChannel === 'TECH_MEME_CHANNEL';

      console.log(`[VideoStudio] Generating ${pkg.scenes.length} Two-Stage AI scenes via ${primary.name}...`);
      const dummyBible: any = {
        consistentPromptPrefix: isTech
          ? 'Hyper-realistic 3D cinematic CGI animation, Unreal Engine 5 render, Octane lighting, 9:16 vertical smartphone format'
          : 'Masterpiece 3D cinematic Pixar-style Indian animation, Unreal Engine 5 render, volumetric golden rays, 9:16 vertical format',
        storyTheme: pkg.topic,
        artStyle: '3D Cinematic CGI Animation',
        characters: [],
      };

      for (let i = 0; i < pkg.scenes.length; i++) {
        const sc = pkg.scenes[i];
        const req: VideoGenerationRequest = {
          sceneIndex: i,
          prompt: `${sc.headline}. ${sc.popInText}. Continuous dynamic camera push-in, volumetric lighting, raytraced reflections, highly detailed 3D environment, 9:16 vertical.`,
          characterBible: dummyBible,
          durationSec: sceneDur,
          aspectRatio: '9:16',
        };

        try {
          const res = await primary.generateSceneVideo(req, draftsDir);
          clipPaths.push(res.localPath);
        } catch (err: any) {
          console.warn(`[VideoStudio] Scene ${i + 1} AI generation failed:`, err.message);
        }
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
          `ffmpeg -y -f concat -safe 0 -i "${concatFile}" -i "${audioPath}" -map 0:v:0 -map 1:a:0 -vf "drawbox=x=0:y=1908:w='max(1,min(iw,iw*t/${totalDuration.toFixed(2)}))':h=12:color=0x38bdf8@0.9:t=fill" -c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p -r 30 -g 60 -b:v 5000k -c:a aac -b:a 192k -ar 44100 -shortest -movflags +faststart "${finalVideoPath}"`,
          { stdio: 'inherit' }
        );

        clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
        if (fs.existsSync(concatFile)) fs.unlinkSync(concatFile);
      }
    } else {
      // Procedural fallback
      const sceneDur = totalDuration / pkg.scenes.length;
      const width = 1080;
      const height = 1920;

      for (let i = 0; i < pkg.scenes.length; i++) {
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext('2d');
        const sc = pkg.scenes[i];

        // Background gradient
        const bgGrad = ctx.createLinearGradient(0, 0, width, height);
        bgGrad.addColorStop(0, '#090d16');
        bgGrad.addColorStop(0.5, '#0e1626');
        bgGrad.addColorStop(1, '#05070d');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);

        // Glow accent
        const glow = ctx.createRadialGradient(width / 2, 700, 50, width / 2, 700, 600);
        glow.addColorStop(0, i === 0 ? 'rgba(239, 68, 68, 0.28)' : 'rgba(14, 165, 233, 0.28)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);

        // Top Badge
        ctx.fillStyle = i === 0 ? '#ef4444' : '#0ea5e9';
        ctx.beginPath();
        ctx.roundRect(140, 150, 800, 76, 38);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 32px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(sc.badge, width / 2, 200);

        // Main Container
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.beginPath();
        ctx.roundRect(80, 280, 920, 1360, 44);
        ctx.fill();

        ctx.strokeStyle = i === 0 ? '#ef4444' : '#0ea5e9';
        ctx.lineWidth = 4;
        ctx.stroke();

        // Scene Headline
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 56px sans-serif';
        ctx.textAlign = 'left';
        const hLines = this.wrapText(ctx, sc.headline, 800);
        let ty = 400;
        for (const hl of hLines.slice(0, 3)) {
          ctx.fillText(hl, 140, ty);
          ty += 75;
        }

        // Large Audio-Synced Subtitle Dialogue
        ty += 40;
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 52px sans-serif';
        const sLines = this.wrapText(ctx, `"${sc.popInText}"`, 800);
        for (const sl of sLines.slice(0, 4)) {
          ctx.fillText(sl, 140, ty);
          ty += 72;
        }

        // Footer Branding
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 36px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(opportunity.targetChannel === 'TECH_MEME_CHANNEL' ? '@officeseghartak97' : '@kahanikiduniya58', width / 2, 1720);

        const sceneImgPath = path.join(draftsDir, `${draftId}-sc-${i}.png`);
        fs.writeFileSync(sceneImgPath, canvas.toBuffer('image/png'));

        // Render clip with dynamic camera motion
        const clipPath = path.join(draftsDir, `${draftId}-clip-${i}.mp4`);
        const motion = sc.cameraMotion === 'ZOOM_IN'
          ? `zoompan=z='min(zoom+0.0012,1.2)':d=${Math.ceil(sceneDur * 30)}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30`
          : `zoompan=z='max(1.15-0.0012*on,1.0)':d=${Math.ceil(sceneDur * 30)}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30`;

        execSync(`ffmpeg -y -loop 1 -i "${sceneImgPath}" -vf "${motion}" -t ${sceneDur} -c:v libx264 -pix_fmt yuv420p "${clipPath}"`, { stdio: 'inherit' });
        clipPaths.push(clipPath);

        try {
          fs.unlinkSync(sceneImgPath);
        } catch {}
      }

      // Concat and mix with audio
      const concatFile = path.join(draftsDir, `${draftId}-concat.txt`);
      fs.writeFileSync(concatFile, clipPaths.map(p => `file '${p}'`).join('\n'));

      execSync(
        `ffmpeg -y -f concat -safe 0 -i "${concatFile}" -i "${audioPath}" -vf "drawbox=x=0:y=1908:w=iw*t/${totalDuration}:h=12:color=0x38bdf8@0.9:t=fill" -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 30 -g 60 -b:v 5000k -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart -shortest "${finalVideoPath}"`,
        { stdio: 'inherit' }
      );

      // Cleanup clips and audio
      try {
        clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
        if (fs.existsSync(concatFile)) fs.unlinkSync(concatFile);
      } catch {}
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
