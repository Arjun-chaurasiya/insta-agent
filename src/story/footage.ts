import * as fs from 'fs';
import { execSync } from 'child_process';

export const FOOTAGE_FPS = 30;
const MAX_SLOWDOWN = 1.3; // beyond this slow-motion becomes visible; loop instead

/** 
 * Studio vocal mastering for reel narration:
 * 1. Highpass at 80Hz: Removes microphone plosives, room rumble, and sub-bass hum.
 * 2. Warmth EQ at 220Hz (+2.2dB, Q=1.0): Adds full-bodied resonance to vocal fundamentals.
 * 3. Vocal Presence EQ at 3.5kHz (+2.8dB, Q=1.2): Cuts through smartphone speakers with pristine diction.
 * 4. Transparent dynamic compression (threshold -18dB, ratio 2.5:1, fast attack): Balances quiet whispers and emphatic peaks.
 * 5. ITU-R BS.1770-4 EBU R128 loudness normalization: Targets -14 LUFS social standard with -1.5 dB true peak ceiling to prevent distortion.
 */
export const VOICE_MASTER_AF =
  'highpass=f=80,equalizer=f=220:t=q:w=1.0:g=2.2,equalizer=f=3500:t=q:w=1.2:g=2.8,acompressor=threshold=-18dB:ratio=2.5:attack=15:release=100,loudnorm=I=-14:TP=-1.5:LRA=11';

export const HINDI_NUMBERS: Record<string, string> = {
  '0': 'शून्य', '1': 'एक', '2': 'दो', '3': 'तीन', '4': 'चार', '5': 'पाँच',
  '6': 'छह', '7': 'सात', '8': 'आठ', '9': 'नौ', '10': 'दस',
  '11': 'ग्यारह', '12': 'बारह', '13': 'तेरह', '14': 'चौदह', '15': 'पंद्रह',
  '16': 'सोलह', '17': 'सत्रह', '18': 'अठारह', '19': 'उन्नीस', '20': 'बीस',
  '21': 'इक्कीस', '22': 'बाईस', '23': 'तेईस', '24': 'चौबीस', '25': 'पच्चीस',
  '26': 'छब्बीस', '27': 'सत्ताईस', '28': 'अट्ठाईस', '29': 'उनतीस', '30': 'तीस',
  '31': 'इकत्तीस', '32': 'बत्तीस', '35': 'पैंतीस', '40': 'चालीस', '45': 'पैंतालीस',
  '50': 'पचास', '60': 'साठ', '70': 'सत्तर', '80': 'अस्सी', '90': 'नब्बे',
  '100': 'सौ', '500': 'पाँच सौ', '1000': 'हज़ार', '100000': 'लाख', '10000000': 'करोड़',
};

/**
 * Normalizes Hindi / Hinglish text before sending to Edge TTS:
 * - Replaces Arabic numbers with natural Hindi word equivalents so they aren't read as English.
 * - Converts long dashes and hyphens into natural pauses / commas.
 * - Removes disruptive punctuation like internal quotes that cause TTS glitches.
 */
export function normalizeHindiTextForTTS(text: string): string {
  let cleaned = text;

  // Convert numbers
  cleaned = cleaned.replace(/\b(\d+)\b/g, (match, numStr) => {
    return HINDI_NUMBERS[numStr] || match;
  });

  // Convert dashes and em-dashes to natural pauses
  cleaned = cleaned.replace(/[—–]/g, ', ');
  cleaned = cleaned.replace(/\s*--\s*/g, ', ');

  // Clean disruptive quotes and brackets
  cleaned = cleaned.replace(/['"“”‘’]/g, '');

  // Normalize excessive punctuation
  cleaned = cleaned.replace(/[!！]{2,}/g, '!');
  cleaned = cleaned.replace(/[?？]{2,}/g, '?');
  cleaned = cleaned.replace(/[।\.]{2,}/g, '।');

  return cleaned.trim();
}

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

export interface SpeechOptions {
  rate?: string;
  pitch?: string;
  volume?: string;
}

/**
 * Edge TTS synthesis with automatic retry, Hindi text normalization,
 * and pitch/rate prosody options.
 */
export async function synthesizeSpeech(
  voice: string,
  outputDir: string,
  text: string,
  options?: SpeechOptions,
  attempts = 4
): Promise<{ audioFilePath: string }> {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');

  // Normalize Hindi text if speaking in a Hindi voice
  const processedText = voice.toLowerCase().startsWith('hi-')
    ? normalizeHindiTextForTTS(text)
    : text;

  const prosodyOptions: SpeechOptions = {
    rate: options?.rate || '+0%',
    pitch: options?.pitch || '+0Hz',
    volume: options?.volume || '+0%',
  };

  let lastErr: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      return await tts.toFile(outputDir, processedText, prosodyOptions);
    } catch (err: any) {
      lastErr = err;
      console.warn(`[TTS] Attempt ${i}/${attempts} failed: ${err?.message || err}`);
      if (i < attempts) await new Promise(r => setTimeout(r, 1500 * i));
    }
  }
  throw new Error(`Edge TTS failed after ${attempts} attempts: ${lastErr?.message || lastErr}`);
}
