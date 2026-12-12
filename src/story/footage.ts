import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

export const FOOTAGE_FPS = 30;
const MAX_SLOWDOWN = 1.3; // beyond this slow-motion becomes visible; loop instead

/** 
 * Studio vocal mastering for reel narration:
 * 1. Highpass at 80Hz + Lowpass at 12kHz: Removes sub-bass plosives/hum and high-frequency digital hiss/sibilance.
 * 2. FFT Spectral Denoiser (afftdn nf=-25): Eliminates background fan noise, room reflections, and TTS quantization noise.
 * 3. Studio Noise Gate (agate): Closes audio channel completely during pauses so there is zero background hiss between words.
 * 4. Warmth EQ at 220Hz (+2.2dB, Q=1.0): Adds full-bodied resonance to vocal fundamentals.
 * 5. Vocal Presence EQ at 3.5kHz (+2.8dB, Q=1.2): Cuts through smartphone speakers with pristine diction.
 * 6. Transparent dynamic compression (threshold -18dB, ratio 2.5:1, fast attack): Balances quiet whispers and emphatic peaks.
 * 7. ITU-R BS.1770-4 EBU R128 loudness normalization: Targets -14 LUFS social standard with -1.5 dB true peak ceiling to prevent distortion.
 */
export const VOICE_MASTER_AF =
  'highpass=f=80,lowpass=f=12000,afftdn=nf=-25,agate=threshold=0.012:ratio=3:attack=10:release=120,equalizer=f=220:t=q:w=1.0:g=2.2,equalizer=f=3500:t=q:w=1.2:g=2.8,acompressor=threshold=-18dB:ratio=2.5:attack=15:release=100,loudnorm=I=-14:TP=-1.5:LRA=11';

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
 * Escapes XML special characters so Edge TTS SSML parser never crashes with broken XML.
 */
export function escapeXmlForSSML(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Normalizes Hindi / Hinglish text before sending to Edge TTS:
 * - Replaces Arabic numbers with natural Hindi word equivalents so they aren't read as English.
 * - Converts long dashes and hyphens into natural pauses / commas.
 * - Removes disruptive punctuation like internal quotes that cause TTS glitches.
 * - Escapes XML special characters for safe SSML parsing.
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

  // Escape XML entities
  cleaned = escapeXmlForSSML(cleaned);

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
 * Edge TTS synthesis with automatic retry, sentence-chunking for long text,
 * Hindi text normalization, XML entity escaping, and pitch/rate prosody options.
 */
export async function synthesizeSpeech(
  voice: string,
  outputDir: string,
  text: string,
  options?: SpeechOptions,
  attempts = 4
): Promise<{ audioFilePath: string }> {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');

  // Normalize Hindi text if speaking in a Hindi voice, and always escape XML entities
  const processedText = voice.toLowerCase().startsWith('hi-')
    ? normalizeHindiTextForTTS(text)
    : escapeXmlForSSML(text);

  const prosodyOptions: SpeechOptions = {
    rate: options?.rate || '+0%',
    pitch: options?.pitch || '+0Hz',
    volume: options?.volume || '+0%',
  };

  // If text contains multiple sentences, synthesize sentence-by-sentence to prevent WebSocket dropouts
  const sentences = splitHindiSentences(processedText);
  if (sentences.length > 1) {
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const tempSessionDir = path.join(outputDir, `tts_chunk_${stamp}`);
    fs.mkdirSync(tempSessionDir, { recursive: true });

    const chunkFiles: string[] = [];
    try {
      for (let i = 0; i < sentences.length; i++) {
        const sentence = sentences[i];
        const sentenceDir = path.join(tempSessionDir, `part_${i}`);
        fs.mkdirSync(sentenceDir, { recursive: true });

        let chunkSuccess = false;
        let lastErr: any;
        for (let attempt = 1; attempt <= attempts; attempt++) {
          try {
            const tts = new MsEdgeTTS();
            await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
            const res = await tts.toFile(sentenceDir, sentence, prosodyOptions);
            if (res.audioFilePath && fs.existsSync(res.audioFilePath) && fs.statSync(res.audioFilePath).size > 300) {
              chunkFiles.push(res.audioFilePath);
              chunkSuccess = true;
              break;
            }
          } catch (err: any) {
            lastErr = err;
            if (attempt < attempts) await new Promise(r => setTimeout(r, 1000 * attempt));
          }
        }
        if (!chunkSuccess) {
          throw new Error(`Edge TTS chunk ${i + 1}/${sentences.length} failed: ${lastErr?.message || lastErr}`);
        }
      }

      // Concatenate sentence audio files losslessly via FFmpeg
      const listFile = path.join(tempSessionDir, 'concat.txt');
      fs.writeFileSync(listFile, chunkFiles.map(f => `file '${f}'`).join('\n'));
      const finalAudioPath = path.join(outputDir, `voice_${stamp}.mp3`);
      execSync(`ffmpeg -y -f concat -safe 0 -i "${listFile}" -c copy "${finalAudioPath}"`, { stdio: 'ignore' });

      // Clean up temp parts
      fs.rmSync(tempSessionDir, { recursive: true, force: true });
      return { audioFilePath: finalAudioPath };
    } catch (multiErr: any) {
      fs.rmSync(tempSessionDir, { recursive: true, force: true });
      console.warn(`[TTS] Multi-sentence synthesis note: ${multiErr.message}, trying single-pass...`);
    }
  }

  // Single sentence or single-pass fallback using toFile
  const singleStamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const singleDir = path.join(outputDir, `tts_single_${singleStamp}`);
  fs.mkdirSync(singleDir, { recursive: true });

  let lastErr: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      const res = await tts.toFile(singleDir, processedText, prosodyOptions);
      const finalDest = path.join(outputDir, `voice_${singleStamp}.mp3`);
      if (res.audioFilePath && fs.existsSync(res.audioFilePath)) {
        fs.renameSync(res.audioFilePath, finalDest);
        fs.rmSync(singleDir, { recursive: true, force: true });
        return { audioFilePath: finalDest };
      }
    } catch (err: any) {
      lastErr = err;
      console.warn(`[TTS] Attempt ${i}/${attempts} failed: ${err?.message || err}`);
      if (i < attempts) await new Promise(r => setTimeout(r, 1500 * i));
    }
  }
  fs.rmSync(singleDir, { recursive: true, force: true });
  throw new Error(`Edge TTS failed after ${attempts} attempts: ${lastErr?.message || lastErr}`);
}


export type SpeechEmotion = 'calm' | 'curious' | 'tense' | 'excited' | 'sad' | 'warm';

/**
 * Edge's free endpoint takes rate/pitch/volume per request (nested SSML breaks the stream),
 * so emotion is carried by per-sentence prosody plus silence between sentences.
 */
export const EMOTION_PROSODY: Record<SpeechEmotion, { rate: number; pitch: number; volume: number; pauseSec: number }> = {
  calm: { rate: 0, pitch: 0, volume: 0, pauseSec: 0.45 },
  curious: { rate: 2, pitch: 2, volume: 0, pauseSec: 0.4 },
  tense: { rate: -2, pitch: -2, volume: -2, pauseSec: 0.65 },
  excited: { rate: 6, pitch: 4, volume: 5, pauseSec: 0.3 },
  sad: { rate: -4, pitch: -3, volume: -4, pauseSec: 0.7 },
  warm: { rate: 0, pitch: 1, volume: 0, pauseSec: 0.55 },
};

// First match wins, so the stronger emotions are listed first.
const EMOTION_KEYWORDS: [SpeechEmotion, RegExp][] = [
  ['sad', /sad|grief|sorrow|lonely|cry|tear|loss|despair|दुख|उदास/i],
  ['tense', /fear|terrif|frighten|tremb|panic|scare|afraid|danger|tense|anxi|threat|cautious|nervous|suspens|anger|angry|worr|डर|खतर/i],
  ['excited', /excit|joy|thrill|triumph|brave|courag|hero|energ|victor|celebrat|adventur|determin|खुश/i],
  ['curious', /curio|intrigu|wonder|myster|puzzl|surpris/i],
  ['warm', /warm|love|kind|harmon|peace|grateful|tender|gentle|proud|hope|content|relie/i],
];

const BEAT_EMOTION: Record<string, SpeechEmotion> = {
  HOOK_ESTABLISHING: 'curious',
  RISING_CONFLICT: 'tense',
  CLIMAX_TURNING_POINT: 'excited',
  RESOLUTION_AND_MORAL: 'warm',
};

/** Picks the narration emotion from the director's character emotions, falling back to the story beat. */
export function emotionForScene(beat: string | undefined, emotionalStates: string[] = []): SpeechEmotion {
  const text = emotionalStates.join(' ');
  for (const [emotion, re] of EMOTION_KEYWORDS) if (re.test(text)) return emotion;
  return BEAT_EMOTION[beat || ''] || 'calm';
}

export interface SpokenWord {
  word: string;
  startMs: number;
  endMs: number;
  confidence: number;
}

/** Splits Hindi narration into sentences on danda, ! and ?, keeping the terminator. */
export function splitHindiSentences(text: string): string[] {
  return (text.match(/[^।!?]+[।!?]*/g) || [text]).map(s => s.trim()).filter(s => /[A-Za-z0-9\u0900-\u097F]/.test(s));
}

function probeDurationSec(file: string): number {
  return parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${file}"`, { encoding: 'utf-8' }).trim()) || 0;
}

/**
 * Emotion-aware Hindi narration. Synthesises narration with scene prosody, extracts WordBoundary
 * timestamps from Edge TTS metadata, and losslessly converts to 44.1kHz PCM WAV.
 * Includes automatic retry and graceful fallback to standard synthesis.
 */
export async function synthesizeExpressiveSpeech(
  voice: string,
  outputDir: string,
  text: string,
  emotion: SpeechEmotion,
  attempts = 4
): Promise<{ audioPath: string; words: SpokenWord[] }> {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
  const clean = escapeXmlForSSML(voice.toLowerCase().startsWith('hi-') ? normalizeHindiTextForTTS(text) : text);
  const base = EMOTION_PROSODY[emotion] || EMOTION_PROSODY.calm;
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const audioPath = path.join(outputDir, `narration_${stamp}.wav`);

  const rateStr = `${base.rate >= 0 ? '+' : ''}${base.rate}%`;
  const pitchStr = `${base.pitch >= 0 ? '+' : ''}${base.pitch}Hz`;
  const volumeStr = `${base.volume >= 0 ? '+' : ''}${base.volume}%`;

  let lastErr: any;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const sessionDir = path.join(outputDir, `tts_${stamp}_${attempt}`);
    try {
      fs.mkdirSync(sessionDir, { recursive: true });
      const tts = new MsEdgeTTS();
      // AUDIO_24KHZ_96KBITRATE_MONO_MP3 is supported across all platforms and network routes
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });

      const res = await tts.toFile(sessionDir, clean, {
        rate: rateStr,
        pitch: pitchStr,
        volume: volumeStr,
      });

      if (!res.audioFilePath || !fs.existsSync(res.audioFilePath) || fs.statSync(res.audioFilePath).size < 1000) {
        throw new Error('Edge TTS returned incomplete audio file');
      }

      // Convert MP3 to 44.1kHz PCM WAV
      execSync(`ffmpeg -y -i "${res.audioFilePath}" -c:a pcm_s16le -ar 44100 "${audioPath}"`, { stdio: 'ignore' });

      // Extract WordBoundary timestamps from metadata JSON if available
      const words: SpokenWord[] = [];
      if (res.metadataFilePath && fs.existsSync(res.metadataFilePath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(res.metadataFilePath, 'utf8'));
          for (const e of meta.Metadata || []) {
            const w = e.Type === 'WordBoundary' ? String(e.Data?.text?.Text || '').trim() : '';
            if (!w || !/[A-Za-z0-9\u0900-\u097F]/.test(w)) continue;
            const startMs = (e.Data?.Offset || 0) / 10000;
            const endMs = startMs + (e.Data?.Duration || 0) / 10000;
            words.push({ word: w, startMs, endMs, confidence: 1 });
          }
        } catch (metaErr: any) {
          console.warn('[TTS] Metadata parse warning:', metaErr.message);
        }
      }

      // If word boundaries are missing from Edge, generate distributed word timings
      if (words.length === 0) {
        const durationSec = probeDurationSec(audioPath);
        const wordTokens = clean.split(/\s+/).filter(w => /[A-Za-z0-9\u0900-\u097F]/.test(w));
        const msPerWord = (durationSec * 1000) / Math.max(1, wordTokens.length);
        wordTokens.forEach((w, idx) => {
          words.push({
            word: w,
            startMs: idx * msPerWord,
            endMs: (idx + 1) * msPerWord,
            confidence: 0.9,
          });
        });
      }

      // Clean up temporary session folder
      fs.rmSync(sessionDir, { recursive: true, force: true });
      return { audioPath, words };
    } catch (err: any) {
      lastErr = err;
      try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch {}
      console.warn(`[TTS] Expressive attempt ${attempt}/${attempts} failed: ${err?.message || err}`);
      if (attempt < attempts) await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }

  // Graceful fallback: standard synthesizeSpeech with distributed timings
  console.warn(`[TTS] All ${attempts} expressive attempts failed, falling back to standard synthesizeSpeech...`);
  try {
    const fallback = await synthesizeSpeech(voice, outputDir, text, {
      rate: rateStr,
      pitch: pitchStr,
      volume: volumeStr,
    });
    execSync(`ffmpeg -y -i "${fallback.audioFilePath}" -c:a pcm_s16le -ar 44100 "${audioPath}"`, { stdio: 'ignore' });
    try { fs.unlinkSync(fallback.audioFilePath); } catch {}

    const durationSec = probeDurationSec(audioPath);
    const wordTokens = clean.split(/\s+/).filter(w => /[A-Za-z0-9\u0900-\u097F]/.test(w));
    const msPerWord = (durationSec * 1000) / Math.max(1, wordTokens.length);
    const words: SpokenWord[] = wordTokens.map((w, idx) => ({
      word: w,
      startMs: idx * msPerWord,
      endMs: (idx + 1) * msPerWord,
      confidence: 0.8,
    }));
    return { audioPath, words };
  } catch (fallbackErr: any) {
    throw new Error(`Edge TTS failed after ${attempts} attempts and fallback: ${fallbackErr.message || lastErr?.message}`);
  }
}
