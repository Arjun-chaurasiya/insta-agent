import * as path from 'path';
import * as fs from 'fs';
import { execSync } from 'child_process';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { ViralReelCompositionProps } from './components/ViralReelComposition.js';
import { VOICE_MASTER_AF } from '../story/footage.js';

export class RemotionReelRenderer {
  private entryPoint: string;
  /** True when the last renderReel fell back to FFmpeg: no subtitles, captions or fact cards in that reel. */
  public usedFallback = false;

  constructor() {
    this.entryPoint = path.resolve('src/remotion/index.ts'); // calls registerRoot
  }

  /**
   * Renders a 1080x1920 30fps vertical video reel using Remotion React components.
   */
  public async renderReel(
    props: ViralReelCompositionProps,
    outputPath: string,
    totalDurationSec = 30
  ): Promise<string> {
    console.log(`[Remotion Renderer] Bundling React composition for headless render...`);
    this.usedFallback = false;
    const durationInFrames = Math.max(30, Math.ceil(totalDurationSec * 30));

    // The headless browser can only load media served from the bundle's public dir, not local paths
    const publicDir = path.join(path.dirname(outputPath), `remotion_public_${Date.now()}`);
    fs.mkdirSync(publicDir, { recursive: true });
    const clipNames = props.videoClips.map((clip, i) => {
      const name = `clip_${i}${path.extname(clip) || '.mp4'}`;
      fs.copyFileSync(clip, path.join(publicDir, name));
      return name;
    });

    let remappedSceneTimings = props.sceneTimings;
    if (props.sceneTimings && props.sceneTimings.length > 0) {
      remappedSceneTimings = props.sceneTimings.map((st, i) => {
        const matchingIndex = props.videoClips.indexOf(st.clipUrl);
        const name = matchingIndex >= 0 ? clipNames[matchingIndex] : clipNames[i] || `clip_${i}.mp4`;
        return {
          ...st,
          clipUrl: name,
        };
      });
    }

    const voiceName = 'voice.wav';
    const isAlreadyMastered = props.audioPath.includes('master_soundtrack');
    const filter = isAlreadyMastered ? 'anull' : VOICE_MASTER_AF;
    execSync(`ffmpeg -y -i "${props.audioPath}" -af "${filter}" -ar 48000 -ac 2 -c:a pcm_s16le "${path.join(publicDir, voiceName)}"`, { stdio: 'pipe' });

    // Copy Devanagari Hindi font into Remotion's publicDir to ensure crystal-clear text rendering in Chromium
    const fontSource = path.resolve('assets/fonts/NotoSansDevanagari.ttf');
    if (fs.existsSync(fontSource)) {
      fs.copyFileSync(fontSource, path.join(publicDir, 'NotoSansDevanagari.ttf'));
    }

    props = { ...props, videoClips: clipNames, audioPath: voiceName, sceneTimings: remappedSceneTimings };

    try {
      const bundleLocation = await bundle({
        entryPoint: this.entryPoint,
        publicDir,
        // Sources use NodeNext-style '.js' imports for .ts/.tsx files; teach webpack the same mapping
        webpackOverride: (config) => ({
          ...config,
          resolve: { ...config.resolve, extensionAlias: { '.js': ['.ts', '.tsx', '.js'] } },
        }),
      });

      console.log(`[Remotion Renderer] Bundle created at: ${bundleLocation}`);

      const composition = await selectComposition({
        serveUrl: bundleLocation,
        id: 'ViralReel',
        inputProps: {
          ...props,
        },
      });

      console.log(`[Remotion Renderer] Rendering ${durationInFrames} frames (${totalDurationSec.toFixed(1)}s) to ${outputPath}...`);

      await renderMedia({
        composition: {
          ...composition,
          durationInFrames,
        },
        serveUrl: bundleLocation,
        codec: 'h264',
        outputLocation: outputPath,
        inputProps: {
          ...props,
        },
        crf: 18,
        audioBitrate: '192k',
        // Cloud Run's disk is RAM: one Chrome tab and a capped OffthreadVideo cache keep the render under the 4Gi limit
        concurrency: 1,
        offthreadVideoCacheSizeInBytes: 512 * 1024 * 1024,
      });

      console.log(`[Remotion Renderer] ✓ Remotion render complete: ${outputPath}`);
      return outputPath;
    } catch (err: any) {
      console.error(`[Remotion Renderer] ❌ Remotion render FAILED: ${err.message}`);
      console.error(`[Remotion Renderer] ❌ Rendering DEGRADED FFmpeg fallback: no subtitles, captions or fact cards.`);
      this.usedFallback = true;
      return this.renderFfmpegFallback(props, publicDir, outputPath, totalDurationSec);
    } finally {
      try { fs.rmSync(publicDir, { recursive: true, force: true }); } catch {}
    }
  }

  private renderFfmpegFallback(
    props: ViralReelCompositionProps,
    mediaDir: string,
    outputPath: string,
    totalDurationSec: number
  ): string {
    const tmpDir = path.dirname(outputPath);
    const isTech = props.accentColor === '#38BDF8';
    const barColor = isTech ? '0x38bdf8' : '0xf59e0b';

    if (props.videoClips.length > 0) {
      const concatTxt = path.join(tmpDir, `remotion_fallback_concat_${Date.now()}.txt`);
      fs.writeFileSync(concatTxt, props.videoClips.map((p) => `file '${path.join(mediaDir, p)}'`).join('\n'));

      // Voice in mediaDir is already mastered by renderReel
      const cmd = `ffmpeg -y -f concat -safe 0 -i "${concatTxt}" -i "${path.join(mediaDir, props.audioPath)}" -map 0:v:0 -map 1:a:0 -vf "drawbox=x=0:y=1908:w='max(1,min(iw,iw*t/${totalDurationSec.toFixed(2)}))':h=12:color=${barColor}@0.9:t=fill" -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -c:a copy -shortest -movflags +faststart "${outputPath}"`;
      execSync(cmd, { stdio: 'pipe' });

      if (fs.existsSync(concatTxt)) fs.unlinkSync(concatTxt);
    }

    return outputPath;
  }
}
