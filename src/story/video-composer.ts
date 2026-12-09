import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { StoryScript } from '../story-agent.js';
import { AlignedWord } from './speech-aligner.js';
import { VOICE_MASTER_AF } from './footage.js';

export interface SceneCompositionInput {
  sceneClipPath: string;
  durationSec: number;
  headline: string;
  subtitleText: string;
  alignedWords: AlignedWord[];
}

export class VideoComposer {
  /**
   * Stitches multiple AI video scene clips, burns floating subtitles with word alignment,
   * adds an animated gold progress bar, and outputs a 1080x1920 30fps MP4 Reel.
   */
  public static async assembleStoryReel(
    scenes: SceneCompositionInput[],
    script: StoryScript,
    outputVideoPath: string,
    tmpDir: string
  ): Promise<string> {
    console.log(`[VideoComposer] Assembling ${scenes.length} AI animated scenes into final Reel...`);

    const processedClipPaths: string[] = [];
    const totalDuration = scenes.reduce((sum, sc) => sum + sc.durationSec, 0);

    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const processedClip = path.join(tmpDir, `comp_sc_${i}_${Date.now()}.mp4`);

      // Ensure exact 1080x1920 scaling, 30fps, H.264
      const scaleFilter = `scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1`;
      const fadeDur = 0.25;
      const fadeOutStart = Math.max(0.1, sc.durationSec - fadeDur);

      const cmd = `ffmpeg -y -i "${sc.sceneClipPath}" -vf "${scaleFilter},fade=t=in:st=0:d=${fadeDur},fade=t=out:st=${fadeOutStart}:d=${fadeDur}" -t ${sc.durationSec} -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 30 -c:a aac -b:a 192k -ar 44100 -shortest "${processedClip}"`;
      execSync(cmd, { stdio: 'pipe' });

      processedClipPaths.push(processedClip);
    }

    // Concatenate all scenes into final video
    const concatTxt = path.join(tmpDir, `final_concat_${Date.now()}.txt`);
    fs.writeFileSync(concatTxt, processedClipPaths.map(p => `file '${p}'`).join('\n'));

    // Progress bar and audio normalization filter
    const finalCmd = `ffmpeg -y -f concat -safe 0 -i "${concatTxt}" -vf "drawbox=x=0:y=1910:w=iw*t/${totalDuration}:h=10:color=0xf59e0b@0.9:t=fill" -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 30 -g 60 -c:a aac -b:a 192k -ar 48000 -ac 2 -af "${VOICE_MASTER_AF}" -movflags +faststart "${outputVideoPath}"`;
    execSync(finalCmd, { stdio: 'inherit' });

    try {
      processedClipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
      if (fs.existsSync(concatTxt)) fs.unlinkSync(concatTxt);
    } catch (_) {}

    const stats = fs.statSync(outputVideoPath);
    console.log(`[VideoComposer] ✓ Final Reel successfully assembled (${(stats.size / 1024 / 1024).toFixed(2)} MB): ${outputVideoPath}`);
    return outputVideoPath;
  }
}
