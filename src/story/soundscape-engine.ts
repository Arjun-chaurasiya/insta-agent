import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { VOICE_MASTER_AF } from './footage.js';

export type SoundscapeTheme = 'spiritual_katha' | 'epic_adventure' | 'uplifting_moral' | 'ambient_nature';

export interface SoundscapeOptions {
  theme?: SoundscapeTheme;
  customBgmPath?: string;
  enableBgm?: boolean;
  bgmVolume?: number; // 0.05 to 0.35, default 0.18
  includeHookSfx?: boolean;
  includeMoralChime?: boolean;
}

export class SoundscapeEngine {
  private bgmDir: string;

  constructor() {
    this.bgmDir = path.resolve('assets/audio/bgm');
  }

  /**
   * Generates or selects a thematic background soundtrack matching the reel's duration and mood.
   */
  public generateSoundscape(
    durationSec: number,
    theme: SoundscapeTheme = 'spiritual_katha',
    outputPath: string
  ): string {
    const customTrack = this.findCustomBgm(theme);
    if (customTrack) {
      console.log(`[Soundscape Engine] Using custom BGM asset: ${path.basename(customTrack)}`);
      // Loop or trim custom track to exact duration
      execSync(
        `ffmpeg -y -stream_loop -1 -i "${customTrack}" -t ${durationSec.toFixed(3)} -af "afade=t=in:ss=0:d=0.5,afade=t=out:st=${(durationSec - 0.8).toFixed(3)}:d=0.8" -c:a pcm_s16le -ar 44100 -ac 2 "${outputPath}"`,
        { stdio: 'ignore' }
      );
      return outputPath;
    }

    // Procedural synthesis: generates high-fidelity atmospheric Indian / cinematic soundtrack
    const filter = this.buildProceduralFilter(durationSec, theme);
    execSync(`ffmpeg -y -filter_complex "${filter}" -map "[bgm]" -t ${durationSec.toFixed(3)} -c:a pcm_s16le -ar 44100 -ac 2 "${outputPath}"`, {
      stdio: 'ignore',
    });
    return outputPath;
  }

  /**
   * Mixes narration and background soundscape using dynamic sidechain ducking and noise suppression.
   * When the narrator speaks, BGM volume gracefully ducks by -18dB.
   * During natural breathing pauses between scenes/sentences, BGM gently rises up to maintain emotional engagement.
   */
  public mixNarrationWithSoundscape(
    cleanNarrationPath: string,
    soundscapePath: string,
    outputMasterPath: string,
    opts: SoundscapeOptions = {}
  ): string {
    const bgmVol = opts.bgmVolume ?? 0.20;

    // Filter complex:
    // 1. Clean & master speech (noise reduction, noise gate, presence EQ, dynamic compression)
    // 2. Adjust base BGM level
    // 3. Sidechain ducking: Speech triggers ducking on BGM
    // 4. Mix speech and ducked BGM together into unified master track
    const filter = [
      `[0:a]volume=${bgmVol.toFixed(2)}[bgm_base]`,
      `[1:a]${VOICE_MASTER_AF}[speech_clean]`,
      `[bgm_base][speech_clean]sidechaincompress=threshold=0.07:ratio=5.5:attack=15:release=280:makeup=1[ducked_bgm]`,
      `[speech_clean][ducked_bgm]amix=inputs=2:duration=first:dropout_transition=2[mix_out]`
    ].join(';');

    const cmd = `ffmpeg -y -i "${soundscapePath}" -i "${cleanNarrationPath}" -filter_complex "${filter}" -map "[mix_out]" -c:a pcm_s16le -ar 48000 -ac 2 "${outputMasterPath}"`;
    try {
      execSync(cmd, { stdio: 'ignore' });
      return outputMasterPath;
    } catch (err: any) {
      console.warn(`[Soundscape Engine] Sidechain mixing note, falling back to direct master:`, err.message);
      // Fallback: master voice directly
      execSync(`ffmpeg -y -i "${cleanNarrationPath}" -af "${VOICE_MASTER_AF}" -c:a pcm_s16le -ar 48000 -ac 2 "${outputMasterPath}"`, {
        stdio: 'ignore',
      });
      return outputMasterPath;
    }
  }

  /**
   * Builds an FFmpeg audio synthesis filter for atmospheric soundscapes without requiring external audio files.
   */
  private buildProceduralFilter(dur: number, theme: SoundscapeTheme): string {
    const fadeOutStart = Math.max(0.1, dur - 0.8).toFixed(3);

    switch (theme) {
      case 'spiritual_katha':
      default:
        // Indian Katha / Ramayana:
        // Root Sa=138.59Hz (C#3), Pa=207.65Hz (G#3), High Sa=277.18Hz (C#4), Upper Pa=415.30Hz (G#4)
        // Soft pink noise gentle breeze bed + warm temple resonance echo
        return [
          `sine=f=138.59:d=${dur}[sa]`,
          `sine=f=207.65:d=${dur}[pa]`,
          `sine=f=277.18:d=${dur}[sa2]`,
          `sine=f=415.30:d=${dur}[pa2]`,
          `anoisesrc=d=${dur}:c=pink:r=44100:a=0.012,lowpass=f=320,highpass=f=60[wind]`,
          `[sa]volume=0.22[vsa]`,
          `[pa]volume=0.16[vpa]`,
          `[sa2]volume=0.10[vsa2]`,
          `[pa2]volume=0.06[vpa2]`,
          `[vsa][vpa][vsa2][vpa2][wind]amix=inputs=5:duration=longest:normalize=0[mix]`,
          `[mix]aecho=0.8:0.85:60|120|240:0.35|0.25|0.15,equalizer=f=320:t=q:w=1.2:g=2.5,lowpass=f=2400,afade=t=in:ss=0:d=0.4,afade=t=out:st=${fadeOutStart}:d=0.8[bgm]`
        ].join(';');

      case 'epic_adventure':
        // Deep cinematic drone (D2=73.4Hz, A2=110Hz, D3=146.8Hz) + sub-bass warmth
        return [
          `sine=f=73.42:d=${dur}[d2]`,
          `sine=f=110.00:d=${dur}[a2]`,
          `sine=f=146.83:d=${dur}[d3]`,
          `anoisesrc=d=${dur}:c=brown:r=44100:a=0.02,lowpass=f=200[rumble]`,
          `[d2]volume=0.25[vd2]`,
          `[a2]volume=0.18[va2]`,
          `[d3]volume=0.12[vd3]`,
          `[vd2][va2][vd3][rumble]amix=inputs=4:duration=longest:normalize=0[mix]`,
          `[mix]aecho=0.8:0.88:80|160|320:0.4|0.3|0.2,equalizer=f=120:t=q:w=1.0:g=3,lowpass=f=1800,afade=t=in:ss=0:d=0.4,afade=t=out:st=${fadeOutStart}:d=0.8[bgm]`
        ].join(';');

      case 'uplifting_moral':
        // F major uplifting chord (F3=174.6Hz, A3=220Hz, C4=261.6Hz, F4=349.2Hz) + shimmering bell
        return [
          `sine=f=174.61:d=${dur}[f3]`,
          `sine=f=220.00:d=${dur}[a3]`,
          `sine=f=261.63:d=${dur}[c4]`,
          `sine=f=349.23:d=${dur}[f4]`,
          `anoisesrc=d=${dur}:c=pink:r=44100:a=0.010,lowpass=f=500,highpass=f=100[air]`,
          `[f3]volume=0.20[vf3]`,
          `[a3]volume=0.16[va3]`,
          `[c4]volume=0.14[vc4]`,
          `[f4]volume=0.10[vf4]`,
          `[vf3][va3][vc4][vf4][air]amix=inputs=5:duration=longest:normalize=0[mix]`,
          `[mix]aecho=0.85:0.88:50|100|200|400:0.3|0.25|0.2|0.1,equalizer=f=400:t=q:w=1.0:g=2,lowpass=f=3000,afade=t=in:ss=0:d=0.4,afade=t=out:st=${fadeOutStart}:d=0.8[bgm]`
        ].join(';');

      case 'ambient_nature':
        // Forest wind + gentle river stream texture
        return [
          `anoisesrc=d=${dur}:c=pink:r=44100:a=0.02,lowpass=f=450,highpass=f=80[wind]`,
          `anoisesrc=d=${dur}:c=brown:r=44100:a=0.015,lowpass=f=250[sub]`,
          `sine=f=196.00:d=${dur}[g3]`,
          `[g3]volume=0.08[vg3]`,
          `[wind][sub][vg3]amix=inputs=3:duration=longest:normalize=0[mix]`,
          `[mix]aecho=0.8:0.8:70|140:0.25|0.15,afade=t=in:ss=0:d=0.4,afade=t=out:st=${fadeOutStart}:d=0.8[bgm]`
        ].join(';');
    }
  }

  private findCustomBgm(theme: SoundscapeTheme): string | null {
    if (!fs.existsSync(this.bgmDir)) return null;
    const candidates = [
      path.join(this.bgmDir, `${theme}.mp3`),
      path.join(this.bgmDir, `${theme}.wav`),
      path.join(this.bgmDir, `default.mp3`),
      path.join(this.bgmDir, `default.wav`),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  }
}
