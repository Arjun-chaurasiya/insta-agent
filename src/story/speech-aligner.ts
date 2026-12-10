import * as fs from 'fs';
import * as path from 'path';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { normalizeHindiTextForTTS } from './footage.js';

export interface AlignedWord {
  word: string;
  startMs: number;
  endMs: number;
}

export interface AlignedSentence {
  text: string;
  startMs: number;
  endMs: number;
  words: AlignedWord[];
}

export interface AlignedSpeechResult {
  audioPath: string;
  totalDurationSec: number;
  sentences: AlignedSentence[];
  allWords: AlignedWord[];
}

/**
 * SpeechAligner generates high-fidelity Hindi voiceover and extracts
 * exact millisecond-level word and sentence timestamps via MsEdgeTTS boundary metadata.
 */
export class SpeechAligner {
  private voice: string;

  constructor(voice = 'hi-IN-MadhurNeural') {
    this.voice = voice;
  }

  /**
   * Synthesizes Hindi text and extracts word-level boundary timestamps.
   */
  public async generateAlignedSpeech(text: string, outputDir: string): Promise<AlignedSpeechResult> {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(this.voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
      wordBoundaryEnabled: true,
      sentenceBoundaryEnabled: true,
    });

    const audioFileName = `aligned_speech_${Date.now()}.mp3`;
    const audioPath = path.join(outputDir, audioFileName);

    const cleanText = this.voice.toLowerCase().startsWith('hi-')
      ? normalizeHindiTextForTTS(text)
      : text;

    const { audioStream, metadataStream } = tts.toStream(cleanText);

    // Save audio file
    const audioFileStream = fs.createWriteStream(audioPath);
    audioStream.pipe(audioFileStream);

    const allWords: AlignedWord[] = [];
    const sentences: AlignedSentence[] = [];
    let currentSentence: AlignedSentence | null = null;

    if (metadataStream) {
      metadataStream.on('data', (chunk: Buffer) => {
        try {
          const jsonStr = chunk.toString('utf-8');
          const parsed = JSON.parse(jsonStr);
          const entries = parsed.Metadata || [];

          for (const entry of entries) {
            // Offset and Duration are in 100-nanosecond ticks (1 tick = 0.0001 ms)
            const startMs = (entry.Data?.Offset || 0) / 10000;
            const durationMs = (entry.Data?.Duration || 0) / 10000;
            const endMs = startMs + durationMs;

            if (entry.Type === 'WordBoundary' && entry.Data?.text?.Text) {
              const wordText = entry.Data.text.Text.trim();
              if (wordText) {
                const wordObj: AlignedWord = { word: wordText, startMs, endMs };
                allWords.push(wordObj);
                if (currentSentence) {
                  currentSentence.words.push(wordObj);
                }
              }
            } else if (entry.Type === 'SentenceBoundary' && entry.Data?.text?.Text) {
              const sentenceText = entry.Data.text.Text.trim();
              currentSentence = {
                text: sentenceText,
                startMs,
                endMs,
                words: [],
              };
              sentences.push(currentSentence);
            }
          }
        } catch (_) {
          // Ignore partial or unparseable metadata chunks
        }
      });
    }

    // Wait for audio stream completion
    await new Promise<void>((resolve, reject) => {
      audioFileStream.on('finish', () => resolve());
      audioFileStream.on('error', err => reject(err));
    });

    // Calculate total duration in seconds
    const lastWord = allWords[allWords.length - 1];
    const lastSentence = sentences[sentences.length - 1];
    const maxMs = Math.max(lastWord?.endMs || 0, lastSentence?.endMs || 0, 1000);
    const totalDurationSec = maxMs / 1000;

    return {
      audioPath,
      totalDurationSec,
      sentences,
      allWords,
    };
  }

  /**
   * Synthesize a single sentence with exact millisecond duration.
   */
  public async generateSentenceAudio(sentence: string, outputDir: string, sceneIdx: number): Promise<{ audioPath: string; durationSec: number; words: AlignedWord[] }> {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(this.voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
      wordBoundaryEnabled: true,
    });

    const audioPath = path.join(outputDir, `sc_${sceneIdx}_audio_${Date.now()}.mp3`);
    const { audioStream, metadataStream } = tts.toStream(sentence);
    const fileStream = fs.createWriteStream(audioPath);
    audioStream.pipe(fileStream);

    const words: AlignedWord[] = [];
    if (metadataStream) {
      metadataStream.on('data', chunk => {
        try {
          const parsed = JSON.parse(chunk.toString('utf-8'));
          for (const entry of parsed.Metadata || []) {
            if (entry.Type === 'WordBoundary' && entry.Data?.text?.Text) {
              const startMs = (entry.Data?.Offset || 0) / 10000;
              const durationMs = (entry.Data?.Duration || 0) / 10000;
              words.push({
                word: entry.Data.text.Text.trim(),
                startMs,
                endMs: startMs + durationMs,
              });
            }
          }
        } catch (_) {}
      });
    }

    await new Promise<void>((resolve, reject) => {
      fileStream.on('finish', () => resolve());
      fileStream.on('error', err => reject(err));
    });

    const last = words[words.length - 1];
    const durationSec = Math.max(1.5, (last?.endMs || 2500) / 1000);

    return { audioPath, durationSec, words };
  }
}
