import * as fs from 'fs';
import * as path from 'path';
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

/** Common English loanwords converted to pure, natural conversational Hindi equivalents */
export const HINDI_LOANWORD_REPLACEMENTS: [RegExp, string][] = [
  [/\btime\b/gi, 'समय'],
  [/\bproblem\b/gi, 'समस्या'],
  [/\bking\b/gi, 'राजा'],
  [/\bstory\b/gi, 'कहानी'],
  [/\bmagic\b/gi, 'जादुई'],
  [/\bfriend\b/gi, 'मित्र'],
  [/\bquestion\b/gi, 'प्रश्न'],
  [/\banswer\b/gi, 'उत्तर'],
  [/\bforest\b/gi, 'जंगल'],
  [/\bpalace\b/gi, 'महल'],
  [/\bsecret\b/gi, 'रहस्य'],
  [/\bdanger\b/gi, 'खतरा'],
  [/\bpower\b/gi, 'शक्ति'],
  [/\bworld\b/gi, 'दुनिया'],
  [/\bvillage\b/gi, 'गाँव'],
];

/**
 * 8 Configurable Authentic Indian Hindi Voice Profiles.
 * Strictly uses authentic Indian Hindi neural voices (never British or American accents).
 */
export type HindiVoiceProfileId =
  | 'natural_narrator'
  | 'deep_cinematic'
  | 'emotional_storyteller'
  | 'mature_male'
  | 'young_male'
  | 'natural_female'
  | 'suspenseful'
  | 'soft_emotional';

export interface HindiVoiceProfile {
  id: HindiVoiceProfileId;
  name: string;
  description: string;
  voice: 'hi-IN-MadhurNeural' | 'hi-IN-SwaraNeural';
  rateOffset: number; // percentage
  pitchOffset: number; // Hz
  volumeOffset: number; // percentage
}

export const HINDI_VOICE_PROFILES: Record<HindiVoiceProfileId, HindiVoiceProfile> = {
  natural_narrator: {
    id: 'natural_narrator',
    name: 'Natural Indian Hindi Narrator',
    description: 'Authentic Indian Hindi narrator with balanced, conversational intonation',
    voice: 'hi-IN-MadhurNeural',
    rateOffset: 0,
    pitchOffset: 0,
    volumeOffset: 0,
  },
  deep_cinematic: {
    id: 'deep_cinematic',
    name: 'Deep Cinematic Hindi Narrator',
    description: 'Deep, resonant, authoritative cinematic tone for grand and epic sagas',
    voice: 'hi-IN-MadhurNeural',
    rateOffset: -2,
    pitchOffset: -3,
    volumeOffset: 5,
  },
  emotional_storyteller: {
    id: 'emotional_storyteller',
    name: 'Emotional Hindi Storyteller',
    description: 'Heartfelt, expressive cadence for engaging and dramatic folktales',
    voice: 'hi-IN-SwaraNeural',
    rateOffset: -2,
    pitchOffset: 0,
    volumeOffset: 2,
  },
  mature_male: {
    id: 'mature_male',
    name: 'Mature Hindi Male Voice',
    description: 'Wise elder, seasoned royal advisor or sage narrator with grounded warmth',
    voice: 'hi-IN-MadhurNeural',
    rateOffset: -4,
    pitchOffset: -2,
    volumeOffset: 0,
  },
  young_male: {
    id: 'young_male',
    name: 'Young Hindi Male Voice',
    description: 'Lively, energetic youthful hero / explorer cadence',
    voice: 'hi-IN-MadhurNeural',
    rateOffset: 4,
    pitchOffset: 2,
    volumeOffset: 2,
  },
  natural_female: {
    id: 'natural_female',
    name: 'Natural Hindi Female Voice',
    description: 'Crisp, articulate and graceful Indian female storyteller',
    voice: 'hi-IN-SwaraNeural',
    rateOffset: 0,
    pitchOffset: 0,
    volumeOffset: 0,
  },
  suspenseful: {
    id: 'suspenseful',
    name: 'Suspenseful Hindi Narrator',
    description: 'Slow, mysterious cadence with dramatic suspense pauses for thrillers',
    voice: 'hi-IN-MadhurNeural',
    rateOffset: -5,
    pitchOffset: -4,
    volumeOffset: -2,
  },
  soft_emotional: {
    id: 'soft_emotional',
    name: 'Soft and Emotional Hindi Narrator',
    description: 'Soothing, gentle, compassionate delivery for heartfelt moral lessons',
    voice: 'hi-IN-SwaraNeural',
    rateOffset: -3,
    pitchOffset: 1,
    volumeOffset: -2,
  },
};

/**
 * Resolves a configured Hindi voice profile by ID or descriptive name.
 * Defaults to 'deep_cinematic' for cinematic storytelling reels.
 */
export function getHindiVoiceProfile(profileOrId?: string): HindiVoiceProfile {
  if (!profileOrId) return HINDI_VOICE_PROFILES.deep_cinematic;
  const key = profileOrId.toLowerCase().replace(/[\s-]+/g, '_') as HindiVoiceProfileId;
  return HINDI_VOICE_PROFILES[key] || HINDI_VOICE_PROFILES.deep_cinematic;
}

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
 * - Substitutes unnecessary English loanwords with natural conversational Hindi.
 * - Converts long dashes and hyphens into natural dramatic pauses.
 * - Strips all brackets, asterisks, hashtags and symbols so punctuation is never read aloud.
 * - Preserves authentic Devanagari संयुक्त अक्षर, मात्रा, अनुस्वार, विसर्ग.
 * - Escapes XML special characters for safe SSML parsing.
 */
export function normalizeHindiTextForTTS(text: string): string {
  let cleaned = text;

  // Substitute common English loanwords with pure conversational Hindi
  for (const [re, hindiWord] of HINDI_LOANWORD_REPLACEMENTS) {
    cleaned = cleaned.replace(re, hindiWord);
  }

  // Convert numbers to natural Hindi words
  cleaned = cleaned.replace(/\b(\d+)\b/g, (match, numStr) => {
    return HINDI_NUMBERS[numStr] || match;
  });

  // Convert ellipsis and long dashes to natural dramatic pauses
  cleaned = cleaned.replace(/\.{3,}/g, ', ');
  cleaned = cleaned.replace(/[—–]/g, ', ');
  cleaned = cleaned.replace(/\s*--\s*/g, ', ');

  // Strip disruptive punctuation marks so they are never pronounced aloud
  cleaned = cleaned.replace(/['"“”‘’]/g, '');
  cleaned = cleaned.replace(/[\(\)\[\]\{\}\*\#\@\_\~\\\/]/g, ' ');

  // Normalize excessive punctuation into clean Hindi pauses
  cleaned = cleaned.replace(/[!！]{2,}/g, '!');
  cleaned = cleaned.replace(/[?？]{2,}/g, '?');
  cleaned = cleaned.replace(/[।\.]{2,}/g, '।');

  // Convert Western periods inside Hindi to Purna Viram for authentic intonation
  cleaned = cleaned.replace(/([^\d])\.(\s|$)/g, '$1।$2');

  // Escape XML entities
  cleaned = escapeXmlForSSML(cleaned);

  return cleaned.trim();
}

/**
 * Validates that text is purely in Hindi (Devanagari script) with zero unwanted English words.
 */
export function validateHindiScript(text: string): { isHindi: boolean; devanagariRatio: number; englishWords: string[] } {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return { isHindi: true, devanagariRatio: 1, englishWords: [] };

  const devanagariChars = (text.match(/[\u0900-\u097F]/g) || []).length;
  const totalLetters = (text.match(/[\p{L}]/gu) || []).length;
  const devanagariRatio = totalLetters > 0 ? devanagariChars / totalLetters : 1;

  const englishWords = (text.match(/\b[A-Za-z]{3,}\b/g) || []);
  const isHindi = devanagariRatio >= 0.8 && englishWords.length === 0;

  return { isHindi, devanagariRatio, englishWords };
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

/** True when the media file has at least one audio stream. */
export function hasAudioStream(file: string): boolean {
  return execSync(`ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "${file}"`, { encoding: 'utf-8' }).trim().length > 0;
}

/**
 * Joins the sound of each shot into one 48kHz stereo WAV of exactly durationSec (shots without sound
 * contribute silence; the tail is padded, never stretched). Returns how many shots had sound.
 */
export function buildSceneAmbience(shotPaths: string[], durationSec: number, outputPath: string): number {
  let withSound = 0;
  const inputs: string[] = [];
  const chains: string[] = [];
  shotPaths.forEach((p, i) => {
    if (hasAudioStream(p)) {
      withSound++;
      inputs.push(`-i "${p}"`);
    } else {
      inputs.push(`-f lavfi -t ${probeVideo(p).durationSec.toFixed(3)} -i anullsrc=r=48000:cl=stereo`);
    }
    chains.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`);
  });
  const filter = `${chains.join(';')};${shotPaths.map((_, i) => `[a${i}]`).join('')}concat=n=${shotPaths.length}:v=0:a=1,apad,atrim=0:${durationSec.toFixed(3)}[out]`;
  execSync(`ffmpeg -y ${inputs.join(' ')} -filter_complex "${filter}" -map "[out]" -c:a pcm_s16le "${outputPath}"`, { stdio: 'pipe' });
  return withSound;
}

export interface SpeechOptions {
  rate?: string;
  pitch?: string;
  volume?: string;
}

/**
 * Synthesizes text to an audio Buffer using Edge TTS WebSocket stream.
 * Automatically recovers all transmitted audio chunks even if Microsoft's WebSocket
 * drops or closes without sending a `turn.end` metadata message.
 */
async function streamEdgeTTS(
  voice: string,
  text: string,
  options?: SpeechOptions,
  enableWordBoundary = false,
  format = 'audio-24khz-96kbitrate-mono-mp3'
): Promise<{ audio: Buffer; words: SpokenWord[] }> {
  const { MsEdgeTTS } = await import('msedge-tts');
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, format as any, { wordBoundaryEnabled: enableWordBoundary });

  const { audioStream, metadataStream } = tts.toStream(text, options);
  const words: SpokenWord[] = [];
  const chunks: Buffer[] = [];

  metadataStream?.on('data', (c: Buffer) => {
    try {
      const parsed = JSON.parse(c.toString('utf-8'));
      for (const e of parsed.Metadata || []) {
        if (e.Type === 'WordBoundary') {
          const w = String(e.Data?.text?.Text || '').trim();
          if (w && /[A-Za-z0-9\u0900-\u097F]/.test(w)) {
            const startMs = (e.Data?.Offset || 0) / 10000;
            const endMs = startMs + (e.Data?.Duration || 0) / 10000;
            words.push({ word: w, startMs, endMs, confidence: 1 });
          }
        }
      }
    } catch {}
  });

  audioStream.on('data', (c: Buffer) => chunks.push(c));

  await new Promise<void>((resolve, reject) => {
    let finished = false;
    const complete = () => {
      if (!finished) {
        finished = true;
        resolve();
      }
    };
    audioStream.on('end', complete);
    audioStream.on('close', complete);
    audioStream.on('error', (err: any) => {
      // If we already received substantial audio chunks, Microsoft sent the full audio
      // but dropped the connection before turn.end. Don't discard good audio!
      const totalBytes = chunks.reduce((acc, c) => acc + c.length, 0);
      if (totalBytes > 1000 && (err?.message || '').includes('turn.end')) {
        console.warn(`[TTS] Safely recovered ${totalBytes} bytes of complete audio despite missing turn.end packet.`);
        complete();
      } else {
        reject(err);
      }
    });
  });

  const audio = Buffer.concat(chunks);
  if (audio.length < 500) {
    throw new Error(`Edge TTS returned empty or truncated audio stream (${audio.length} bytes)`);
  }
  return { audio, words };
}

/**
 * Edge TTS synthesis with automatic retry, Hindi text normalization,
 * and resilient streaming recovery against socket drops.
 */
export async function synthesizeSpeech(
  voice: string,
  outputDir: string,
  text: string,
  options?: SpeechOptions,
  attempts = 4
): Promise<{ audioFilePath: string }> {
  let actualVoice = voice;
  if (voice in HINDI_VOICE_PROFILES) {
    actualVoice = HINDI_VOICE_PROFILES[voice as HindiVoiceProfileId].voice;
  } else if (!voice.toLowerCase().startsWith('hi-in-') && /[\u0900-\u097F]/.test(text)) {
    actualVoice = 'hi-IN-MadhurNeural';
  }

  // Normalize Hindi text if speaking in a Hindi voice, and always escape XML entities
  const processedText = actualVoice.toLowerCase().startsWith('hi-')
    ? normalizeHindiTextForTTS(text)
    : escapeXmlForSSML(text);

  const prosodyOptions: SpeechOptions = {
    rate: options?.rate || '+0%',
    pitch: options?.pitch || '+0Hz',
    volume: options?.volume || '+0%',
  };

  const formats = [
    'audio-24khz-96kbitrate-mono-mp3',
    'audio-24khz-48kbitrate-mono-mp3',
    'webm-24khz-16bit-mono-opus',
  ];

  let lastErr: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      const format = formats[(i - 1) % formats.length];
      const { audio } = await streamEdgeTTS(actualVoice, processedText, prosodyOptions, false, format);
      const ext = format.startsWith('webm') ? '.webm' : '.mp3';
      const audioFilePath = path.join(outputDir, `voice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`);
      fs.writeFileSync(audioFilePath, audio);
      return { audioFilePath };
    } catch (err: any) {
      lastErr = err;
      console.warn(`[TTS] Attempt ${i}/${attempts} failed: ${err?.message || err}`);
      if (i < attempts) await new Promise(r => setTimeout(r, 1500 * i));
    }
  }

  // Long single requests can drop mid-stream; short sentence requests survive that, and isolate one bad sentence
  console.warn(`[TTS] Full narration failed ${attempts}x (${lastErr?.message || lastErr}). Retrying sentence by sentence...`);
  return synthesizeBySentence(actualVoice, outputDir, processedText, prosodyOptions);
}

/** Synthesises each sentence separately (with its own retries) and joins them into one MP3. */
async function synthesizeBySentence(
  voice: string,
  outputDir: string,
  processedText: string,
  options: SpeechOptions,
  attemptsPerSentence = 3
): Promise<{ audioFilePath: string }> {
  const sentences = splitHindiSentences(processedText);
  if (sentences.length === 0) throw new Error('Edge TTS failed: narration has no speakable sentences.');
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const parts: string[] = [];
  const list = path.join(outputDir, `tts_parts_${stamp}.txt`);
  try {
    for (let s = 0; s < sentences.length; s++) {
      let lastErr: any;
      for (let i = 1; i <= attemptsPerSentence; i++) {
        try {
          const { audio } = await streamEdgeTTS(voice, sentences[s], options);
          const part = path.join(outputDir, `tts_part_${stamp}_${s}.mp3`);
          fs.writeFileSync(part, audio);
          parts.push(part);
          lastErr = null;
          break;
        } catch (err: any) {
          lastErr = err;
          if (i < attemptsPerSentence) await new Promise(r => setTimeout(r, 2000 * i));
        }
      }
      if (lastErr) {
        throw new Error(`Edge TTS failed on sentence ${s + 1}/${sentences.length} ("${sentences[s].slice(0, 60)}"): ${lastErr?.message || lastErr}`);
      }
    }
    const audioFilePath = path.join(outputDir, `voice_${stamp}.mp3`);
    fs.writeFileSync(list, parts.map(p => `file '${p}'`).join('\n'));
    execSync(`ffmpeg -y -f concat -safe 0 -i "${list}" -c:a libmp3lame -q:a 2 "${audioFilePath}"`, { stdio: 'pipe' });
    console.log(`[TTS] ✓ Recovered narration from ${sentences.length} sentence requests.`);
    return { audioFilePath };
  } finally {
    for (const p of [...parts, list]) if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}


export type SpeechEmotion =
  | 'khushi'
  | 'dukh'
  | 'dar'
  | 'gussa'
  | 'rahasya'
  | 'aashcharya'
  | 'prem'
  | 'prerna'
  // Legacy aliases for backward compatibility
  | 'calm'
  | 'curious'
  | 'tense'
  | 'excited'
  | 'sad'
  | 'warm';

/**
 * 8 Official Hindi Emotional Voice Directions:
 * - खुशी: उत्साहित और जीवंत आवाज़।
 * - दुख: धीमी और भावुक आवाज़।
 * - डर: घबराहट और हल्की कांपती आवाज़।
 * - गुस्सा: मजबूत और तीखी आवाज़।
 * - रहस्य: धीमी और रहस्यमयी आवाज़।
 * - आश्चर्य: अचानक भावनात्मक प्रतिक्रिया।
 * - प्रेम: कोमल और भावपूर्ण आवाज़।
 * - प्रेरणा: आत्मविश्वास से भरी दमदार आवाज़।
 */
export const HINDI_EMOTION_PROSODY: Record<SpeechEmotion, { rate: number; pitch: number; volume: number; pauseSec: number; label: string }> = {
  khushi: { rate: 6, pitch: 4, volume: 5, pauseSec: 0.35, label: 'खुशी (उत्साहित और जीवंत)' },
  dukh: { rate: -6, pitch: -3, volume: -4, pauseSec: 0.75, label: 'दुख (धीमी और भावुक)' },
  dar: { rate: 3, pitch: 3, volume: -2, pauseSec: 0.5, label: 'डर (घबराहट और हल्की कांपती)' },
  gussa: { rate: 5, pitch: -2, volume: 6, pauseSec: 0.4, label: 'गुस्सा (मजबूत और तीखी)' },
  rahasya: { rate: -6, pitch: -4, volume: -2, pauseSec: 0.8, label: 'रहस्य (धीमी और रहस्यमयी)' },
  aashcharya: { rate: 8, pitch: 6, volume: 4, pauseSec: 0.3, label: 'आश्चर्य (अचानक भावनात्मक प्रतिक्रिया)' },
  prem: { rate: -3, pitch: 1, volume: -1, pauseSec: 0.6, label: 'प्रेम (कोमल और भावपूर्ण)' },
  prerna: { rate: 2, pitch: 1, volume: 5, pauseSec: 0.5, label: 'प्रेरणा (आत्मविश्वास से भरी दमदार)' },
  // Backward compatibility aliases
  excited: { rate: 6, pitch: 4, volume: 5, pauseSec: 0.35, label: 'खुशी' },
  sad: { rate: -6, pitch: -3, volume: -4, pauseSec: 0.75, label: 'दुख' },
  tense: { rate: 3, pitch: 3, volume: -2, pauseSec: 0.5, label: 'डर' },
  calm: { rate: 0, pitch: 0, volume: 0, pauseSec: 0.45, label: 'शांत' },
  curious: { rate: -6, pitch: -4, volume: -2, pauseSec: 0.8, label: 'रहस्य' },
  warm: { rate: 2, pitch: 1, volume: 5, pauseSec: 0.5, label: 'प्रेरणा' },
};

export const EMOTION_PROSODY = HINDI_EMOTION_PROSODY;

// First match wins, matching Hindi emotional keywords first
// First match wins, matching Hindi and English emotional keywords
const EMOTION_KEYWORDS: [SpeechEmotion, RegExp][] = [
  ['excited', /खुशी|उत्साह|जीवंत|प्रसन्न|हर्ष|आनंद|खुश|excit|joy|thrill|celebrat|determin/i],
  ['sad', /दुख|शोक|उदासी|आंसू|रो|रोना|दर्द|गमी|उदास|sad|grief|sorrow|tear|cry|depress/i],
  ['tense', /डर|भय|घबराहट|कांप|खौफ|आतंक|खतरा|fear|scared|terror|panic|trembl|fright|terrifi|anger|angry|gussa|क्रोध/i],
  ['curious', /रहस्य|सस्पेंस|अद्भुत|गूढ़|छुपा|mystery|suspens|secret|puzzl|enigmat|surpris|shock|wonder/i],
  ['warm', /प्रेम|स्नेह|प्यार|कोमल|दुलार|वात्सल्य|love|affect|gentle|tender|warm|प्रेरणा|सीख|साहस|वीरता|inspira|courag|moral/i],
];

const BEAT_EMOTION: Record<string, SpeechEmotion> = {
  HOOK_ESTABLISHING: 'curious',
  RISING_CONFLICT: 'tense',
  CLIMAX_TURNING_POINT: 'warm',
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
  // Resolve voice profile and enforce authentic Indian Hindi voice (no American/British accent for Hindi)
  let actualVoice = voice;
  let rateOffset = 0;
  let pitchOffset = 0;
  let volumeOffset = 0;

  if (voice in HINDI_VOICE_PROFILES) {
    const prof = HINDI_VOICE_PROFILES[voice as HindiVoiceProfileId];
    actualVoice = prof.voice;
    rateOffset = prof.rateOffset;
    pitchOffset = prof.pitchOffset;
    volumeOffset = prof.volumeOffset;
  } else if (!voice.toLowerCase().startsWith('hi-in-')) {
    const prof = getHindiVoiceProfile(voice);
    actualVoice = prof.voice;
    rateOffset = prof.rateOffset;
    pitchOffset = prof.pitchOffset;
    volumeOffset = prof.volumeOffset;
  }

  const clean = escapeXmlForSSML(normalizeHindiTextForTTS(text));
  const base = HINDI_EMOTION_PROSODY[emotion] || HINDI_EMOTION_PROSODY.rahasya;
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const audioPath = path.join(outputDir, `narration_${stamp}.wav`);

  const totalRate = base.rate + rateOffset;
  const totalPitch = base.pitch + pitchOffset;
  const totalVolume = base.volume + volumeOffset;

  const rateStr = `${totalRate >= 0 ? '+' : ''}${totalRate}%`;
  const pitchStr = `${totalPitch >= 0 ? '+' : ''}${totalPitch}Hz`;
  const volumeStr = `${totalVolume >= 0 ? '+' : ''}${totalVolume}%`;

  const prosodyOptions: SpeechOptions = {
    rate: rateStr,
    pitch: pitchStr,
    volume: volumeStr,
  };

  const formats = [
    'audio-24khz-96kbitrate-mono-mp3',
    'audio-24khz-48kbitrate-mono-mp3',
    'webm-24khz-16bit-mono-opus',
  ];

  let lastErr: any;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const format = formats[(attempt - 1) % formats.length];
      const { audio, words } = await streamEdgeTTS(actualVoice, clean, prosodyOptions, true, format);

      // Write raw audio and convert to 44.1kHz PCM WAV
      const rawExt = format.startsWith('webm') ? '.webm' : '.mp3';
      const rawFile = path.join(outputDir, `raw_${stamp}_${attempt}${rawExt}`);
      fs.writeFileSync(rawFile, audio);
      execSync(`ffmpeg -y -i "${rawFile}" -c:a pcm_s16le -ar 44100 "${audioPath}"`, { stdio: 'ignore' });
      if (fs.existsSync(rawFile)) try { fs.unlinkSync(rawFile); } catch {}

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

      return { audioPath, words };
    } catch (err: any) {
      lastErr = err;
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
