import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { CONFIG } from '../config.js';
import { DraftQueue, DraftItem } from './draft-queue.js';
import { ContentOpportunity } from '../types.js';

export interface StudioScene {
  badge: string;
  headline: string;
  subtext: string;
}

export class VideoStudio {
  private draftQueue = new DraftQueue();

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

  public async generateDraftReel(opportunity: ContentOpportunity, script: string): Promise<DraftItem> {
    console.log(`[ViralX Studio] Generating draft video reel for topic: "${opportunity.topic}"...`);
    const draftsDir = CONFIG.paths.draftsDir;
    const draftId = `draft-${Date.now()}`;
    const audioPath = path.join(draftsDir, `${draftId}-audio.mp3`);
    const finalVideoPath = path.join(draftsDir, `${draftId}-reel.mp4`);

    // 1. Generate Voiceover
    const voice = opportunity.targetChannel === 'TECH_MEME_CHANNEL'
      ? CONFIG.accounts.tech.voice
      : CONFIG.accounts.story.voice;

    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    await tts.toFile(draftsDir, script);
    const defaultAudio = path.join(draftsDir, 'audio.mp3');
    if (fs.existsSync(defaultAudio)) {
      fs.renameSync(defaultAudio, audioPath);
    }

    // 2. Measure duration
    const durOut = execSync(`ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${audioPath}"`, { encoding: 'utf-8' });
    const totalDuration = parseFloat(durOut.trim()) || 20.0;

    // 3. Render 3 visual scenes
    const scenes: StudioScene[] = [
      {
        badge: '🚨 VIRAL BREAKDOWN [1/3]',
        headline: opportunity.topic,
        subtext: opportunity.hookVariations.hookA_Curiosity,
      },
      {
        badge: '🔍 THE CORE INSIGHT [2/3]',
        headline: 'Why This Matters Now',
        subtext: opportunity.whyItCouldGoViral,
      },
      {
        badge: '⚡ TAKEAWAY & FOLLOW [3/3]',
        headline: 'Stay Ahead of the Curve',
        subtext: 'Follow for your daily high-signal briefings!',
      },
    ];

    const sceneDur = totalDuration / scenes.length;
    const clipPaths: string[] = [];
    const width = 1080;
    const height = 1920;

    for (let i = 0; i < scenes.length; i++) {
      const canvas = createCanvas(width, height);
      const ctx = canvas.getContext('2d');
      const sc = scenes[i];

      // Background gradient
      const bgGrad = ctx.createLinearGradient(0, 0, width, height);
      bgGrad.addColorStop(0, '#090d16');
      bgGrad.addColorStop(0.5, '#0e1626');
      bgGrad.addColorStop(1, '#05070d');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Glow accent
      const glow = ctx.createRadialGradient(width / 2, 700, 50, width / 2, 700, 600);
      glow.addColorStop(0, i === 0 ? 'rgba(239, 68, 68, 0.25)' : 'rgba(14, 165, 233, 0.25)');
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
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.beginPath();
      ctx.roundRect(80, 280, 920, 1360, 44);
      ctx.fill();

      ctx.strokeStyle = i === 0 ? '#ef4444' : '#0ea5e9';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Scene Headline
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 58px sans-serif';
      ctx.textAlign = 'left';
      const hLines = this.wrapText(ctx, sc.headline, 800);
      let ty = 400;
      for (const hl of hLines.slice(0, 3)) {
        ctx.fillText(hl, 140, ty);
        ty += 75;
      }

      // Large Subtext
      ty += 40;
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 48px sans-serif';
      const sLines = this.wrapText(ctx, `"${sc.subtext}"`, 800);
      for (const sl of sLines.slice(0, 4)) {
        ctx.fillText(sl, 140, ty);
        ty += 65;
      }

      // Footer Branding
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('@officeseghartak97', width / 2, 1720);

      const sceneImgPath = path.join(draftsDir, `${draftId}-sc-${i}.png`);
      fs.writeFileSync(sceneImgPath, canvas.toBuffer('image/png'));

      // Render clip with zoom
      const clipPath = path.join(draftsDir, `${draftId}-clip-${i}.mp4`);
      const motion = `zoompan=z='min(zoom+0.0012,1.2)':d=${Math.ceil(sceneDur * 30)}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30`;
      execSync(`ffmpeg -y -loop 1 -i "${sceneImgPath}" -vf "${motion}" -t ${sceneDur} -c:v libx264 -pix_fmt yuv420p "${clipPath}"`, { stdio: 'inherit' });
      clipPaths.push(clipPath);

      try {
        fs.unlinkSync(sceneImgPath);
      } catch {}
    }

    // 4. Concat and mix with audio
    const concatFile = path.join(draftsDir, `${draftId}-concat.txt`);
    fs.writeFileSync(concatFile, clipPaths.map(p => `file '${p}'`).join('\n'));

    execSync(
      `ffmpeg -y -f concat -safe 0 -i "${concatFile}" -i "${audioPath}" -vf "drawbox=x=0:y=1908:w=iw*t/${totalDuration}:h=12:color=0x38bdf8@0.9:t=fill" -c:v libx264 -pix_fmt yuv420p -r 30 -g 60 -c:a aac -b:a 192k -ar 44100 -ac 2 -af "volume=2.2" -movflags +faststart -shortest "${finalVideoPath}"`,
      { stdio: 'inherit' }
    );

    // Cleanup clips and audio
    try {
      clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
      if (fs.existsSync(concatFile)) fs.unlinkSync(concatFile);
      if (fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
    } catch {}

    const draftItem: DraftItem = {
      id: draftId,
      topic: opportunity.topic,
      channel: opportunity.targetChannel,
      format: 'REEL',
      videoPath: finalVideoPath,
      caption: `${opportunity.topic}\n\n${opportunity.hookVariations.hookA_Curiosity}\n\n${opportunity.whyItCouldGoViral}`,
      hashtags: '#ViralX #TechTrends #DailyReels #AI',
      hookLine: opportunity.hookVariations.hookA_Curiosity,
      confidenceScore: opportunity.estimatedViralityScore,
      status: 'PENDING_APPROVAL',
      createdAt: new Date().toISOString(),
    };

    this.draftQueue.saveDraft(draftItem);
    console.log(`Draft Reel saved successfully: [${draftId}] ${finalVideoPath}`);
    return draftItem;
  }
}
