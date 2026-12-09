import * as fs from 'fs';
import { execSync } from 'child_process';

export const FOOTAGE_FPS = 30;
const MAX_SLOWDOWN = 1.3; // beyond this slow-motion becomes visible; loop instead

/** Voice mastering for every final mix: remove rumble, then normalise to the -14 LUFS social-media target without clipping. */
export const VOICE_MASTER_AF = 'highpass=f=70,loudnorm=I=-14:TP=-1.5:LRA=11';

export function probeVideo(file: string): { durationSec: number; fps: number } {
  const out = execSync(
    `ffprobe -v error -select_streams v:0 -show_entries stream=r_frame_rate:format=duration -of json "${file}"`,
    { encoding: 'utf-8' }
  );
  const j = JSON.parse(out);
  const [num, den] = String(j.streams?.[0]?.r_frame_rate || '30/1').split('/').map(Number);
  return { durationSec: parseFloat(j.format?.duration) || 0, fps: den ? num / den : num };
}

/** Writes the last frame of a clip, used as the start image of the next shot so consecutive shots join seamlessly. */
export function extractLastFrame(videoPath: string, outputJpg: string): string {
  execSync(`ffmpeg -y -sseof -0.2 -i "${videoPath}" -frames:v 1 -q:v 2 -update 1 "${outputJpg}"`, { stdio: 'pipe' });
  return outputJpg;
}

/**
 * Normalises AI shots to WxH @30fps (motion-interpolating low-fps sources) and fits them to exactly
 * `durationSec` of continuous motion: trim if long, gentle slow-down if slightly short, loop only as last resort.
 * Output has no audio track; narration is mixed later.
 */
export function fitFootageToDuration(
  shotPaths: string[],
  durationSec: number,
  outputPath: string,
  aspectRatio: '9:16' | '16:9' = '9:16'
): string {
  const [w, h] = aspectRatio === '16:9' ? [1920, 1080] : [1080, 1920];
  const probes = shotPaths.map(probeVideo);
  const total = probes.reduce((s, p) => s + p.durationSec, 0);
  if (total <= 0) throw new Error('[Footage] AI shots have zero duration.');

  const slow = Math.min(MAX_SLOWDOWN, Math.max(1, durationSec / total));
  const chains = probes.map((p, i) => {
    const interp = p.fps < 24 ? `minterpolate=fps=${FOOTAGE_FPS}:mi_mode=mci:mc_mode=aobmc:vsbmc=1,` : '';
    return `[${i}:v]${interp}scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h},setsar=1,fps=${FOOTAGE_FPS}[s${i}]`;
  });
  const filter = `${chains.join(';')};${probes.map((_, i) => `[s${i}]`).join('')}concat=n=${probes.length}:v=1:a=0,setpts=${slow.toFixed(4)}*PTS[v]`;
  const inputs = shotPaths.map(p => `-i "${p}"`).join(' ');
  const encode = `-c:v libx264 -preset medium -crf 17 -pix_fmt yuv420p -r ${FOOTAGE_FPS} -an`;

  const needsLoop = total * slow < durationSec - 0.05;
  const stage = needsLoop ? `${outputPath}.stage.mp4` : outputPath;
  execSync(`ffmpeg -y ${inputs} -filter_complex "${filter}" -map "[v]" -t ${durationSec.toFixed(3)} ${encode} "${stage}"`, { stdio: 'pipe' });

  if (needsLoop) {
    execSync(`ffmpeg -y -stream_loop -1 -i "${stage}" -t ${durationSec.toFixed(3)} ${encode} "${outputPath}"`, { stdio: 'pipe' });
    fs.unlinkSync(stage);
  }
  return outputPath;
}

/**
 * Edge TTS (free endpoint) intermittently drops the websocket ("Stream closed before the synthesis
 * completed"), which truncates or kills the narration. Retry with a fresh connection each time.
 */
export async function synthesizeSpeech(voice: string, outputDir: string, text: string, attempts = 4): Promise<{ audioFilePath: string }> {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
  let lastErr: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      return await tts.toFile(outputDir, text);
    } catch (err: any) {
      lastErr = err;
      console.warn(`[TTS] Attempt ${i}/${attempts} failed: ${err?.message || err}`);
      if (i < attempts) await new Promise(r => setTimeout(r, 1500 * i));
    }
  }
  throw new Error(`Edge TTS failed after ${attempts} attempts: ${lastErr?.message || lastErr}`);
}
