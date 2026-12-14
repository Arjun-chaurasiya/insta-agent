import * as fs from 'fs';
import axios from 'axios';
import { execSync } from 'child_process';
import { HINDI_EMOTION_PROSODY, SpeechEmotion, SpokenWord } from './footage.js';

/** Sarvam AI Bulbul text-to-speech (docs.sarvam.ai, POST /text-to-speech). */
const SARVAM_URL = 'https://api.sarvam.ai/text-to-speech';
export const SARVAM_MODEL = 'bulbul:v4-flash';
const MAX_CHARS = 2500;

export function isSarvamConfigured(): boolean {
  return Boolean(process.env.SARVAM_API_KEY);
}

/** v4 Flash persona id; Sarvam answers 400 with the valid list if this is wrong. */
export function sarvamSpeaker(): string {
  return process.env.SARVAM_SPEAKER || 'simran_hi_narration'; // soft female narration persona
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Bulbul has no emotion parameter; map the scene emotion's rate/pitch/volume onto Sarvam's
 * pace (0.5-2), pitch (-0.5-0.5) and loudness (0.1-2.5).
 */
export function sarvamProsody(emotion: SpeechEmotion): { pace: number; pitch: number; loudness: number; temperature: number } {
  const p = HINDI_EMOTION_PROSODY[emotion] || HINDI_EMOTION_PROSODY.rahasya;
  return {
    pace: Number(clamp(1 + p.rate / 100, 0.5, 2).toFixed(2)),
    pitch: Number(clamp(p.pitch * 0.04, -0.5, 0.5).toFixed(2)),
    loudness: Number(clamp(1 + p.volume / 100, 0.1, 2.5).toFixed(2)),
    temperature: 0.7,
  };
}

/**
 * shortcut: Sarvam returns no word timestamps, so words are spread across the clip in proportion to their
 * length; subtitle highlighting can drift slightly within a scene. Upgrade to forced alignment if it shows.
 */
export function estimateWordTimings(text: string, durationSec: number): SpokenWord[] {
  const tokens = text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
  const weight = tokens.reduce((a, w) => a + w.length, 0) || 1;
  let t = 0;
  return tokens.map(w => {
    const dur = (w.length / weight) * durationSec * 1000;
    const word = { word: w, startMs: Math.round(t), endMs: Math.round(t + dur), confidence: 0.5 };
    t += dur;
    return word;
  });
}

/** Synthesises Hindi narration with Sarvam Bulbul into a 48kHz WAV; retries rate limits and server errors. */
export async function synthesizeSarvamSpeech(
  text: string,
  emotion: SpeechEmotion,
  outputPath: string,
  attempts = 3
): Promise<{ audioPath: string; words: SpokenWord[] }> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) throw new Error('[Sarvam] SARVAM_API_KEY is not set.');
  if (text.length > MAX_CHARS) throw new Error(`[Sarvam] Text is ${text.length} characters; the limit is ${MAX_CHARS}.`);

  const body = {
    text,
    language_code: 'hi-IN',
    model: SARVAM_MODEL,
    speaker: sarvamSpeaker(),
    ...sarvamProsody(emotion),
    speech_sample_rate: 48000,
    output_audio_codec: 'wav',
    enable_preprocessing: true,
  };

  let lastErr = '';
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await axios.post(SARVAM_URL, body, {
        headers: { 'api-subscription-key': apiKey, 'Content-Type': 'application/json' },
        timeout: 60000,
      });
      const b64 = res.data?.audios?.[0];
      if (!b64) throw new Error('response had no audio');
      fs.writeFileSync(outputPath, Buffer.from(b64, 'base64'));
      const durationSec = parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${outputPath}"`, { encoding: 'utf-8' }).trim());
      if (!(durationSec > 0)) throw new Error('returned audio has no duration');
      return { audioPath: outputPath, words: estimateWordTimings(text, durationSec) };
    } catch (err: any) {
      const status = err.response?.status;
      lastErr = `${status || ''} ${JSON.stringify(err.response?.data?.error || err.response?.data || err.message)}`.trim();
      const transient = !status || status === 429 || status >= 500;
      console.warn(`[Sarvam] Attempt ${i}/${attempts} failed: ${lastErr}`);
      if (!transient) break; // e.g. 400 invalid speaker: retrying will not help
      if (i < attempts) await new Promise(r => setTimeout(r, 2000 * i));
    }
  }
  throw new Error(`[Sarvam] Text-to-speech failed: ${lastErr}`);
}
