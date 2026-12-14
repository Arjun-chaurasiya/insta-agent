import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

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

export interface WhisperWordTiming {
  word: string;
  startMs: number;
  endMs: number;
  confidence: number;
}

export interface WhisperTranscriptionResult {
  fullText: string;
  language: string;
  durationMs: number;
  words: WhisperWordTiming[];
  sentences: AlignedSentence[];
}

export class WhisperAligner {
  private modelPath: string;
  private whisperCliPath: string;

  constructor(customModelPath?: string) {
    this.modelPath = customModelPath || path.resolve('data/whisper/models/ggml-base.bin');
    this.whisperCliPath = this.resolveWhisperCli();
  }

  private resolveWhisperCli(): string {
    const candidates = [
      '/opt/homebrew/bin/whisper-cli',
      '/usr/local/bin/whisper-cli',
      'whisper-cli',
    ];

    for (const c of candidates) {
      try {
        execSync(`which ${c}`, { stdio: 'pipe' });
        return c;
      } catch {}
    }
    return 'whisper-cli';
  }

  public isAvailable(): boolean {
    try {
      execSync(`${this.whisperCliPath} --version`, { stdio: 'pipe' });
      return fs.existsSync(this.modelPath);
    } catch {
      return false;
    }
  }

  /**
   * Ensures the GGML Whisper model is downloaded locally.
   */
  public async ensureModelDownloaded(): Promise<string> {
    if (fs.existsSync(this.modelPath)) {
      return this.modelPath;
    }

    const modelDir = path.dirname(this.modelPath);
    fs.mkdirSync(modelDir, { recursive: true });

    console.log(`[WhisperAligner] Downloading GGML Base multilingual model to ${this.modelPath}...`);
    const modelUrl = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin';
    execSync(`curl -L -o "${this.modelPath}" "${modelUrl}"`, { stdio: 'inherit' });

    console.log(`[WhisperAligner] ✓ Whisper model ready.`);
    return this.modelPath;
  }

  /**
   * Transcribes any audio or video file with exact millisecond word timestamps.
   */
  public async transcribeAudio(
    audioOrVideoPath: string,
    language = 'auto'
  ): Promise<WhisperTranscriptionResult> {
    if (!fs.existsSync(audioOrVideoPath)) {
      throw new Error(`Audio file does not exist: ${audioOrVideoPath}`);
    }

    await this.ensureModelDownloaded();

    const tmpDir = '/tmp';
    const timestamp = Date.now();
    const outPrefix = path.join(tmpDir, `whisper_out_${timestamp}`);
    const jsonPath = `${outPrefix}.json`;

    console.log(`[WhisperAligner] Transcribing audio with whisper.cpp (${path.basename(audioOrVideoPath)})...`);

    // Prepare 16kHz mono WAV for whisper-cli if input is not already WAV
    let audioToProcess = audioOrVideoPath;
    let convertedWav = '';

    if (!audioOrVideoPath.endsWith('.wav')) {
      convertedWav = path.join(tmpDir, `whisper_in_${timestamp}.wav`);
      execSync(`ffmpeg -y -i "${audioOrVideoPath}" -ar 16000 -ac 1 -c:a pcm_s16le "${convertedWav}"`, { stdio: 'pipe' });
      audioToProcess = convertedWav;
    }

    const cmd = `${this.whisperCliPath} -m "${this.modelPath}" -f "${audioToProcess}" -l ${language} -sow -ojf -of "${outPrefix}" --no-prints`;

    try {
      execSync(cmd, { stdio: 'pipe', timeout: 120000 });
    } catch (err: any) {
      console.warn(`[WhisperAligner] whisper-cli execution note:`, err.message);
    }

    // Clean up temporary converted WAV
    if (convertedWav && fs.existsSync(convertedWav)) {
      fs.unlinkSync(convertedWav);
    }

    if (!fs.existsSync(jsonPath)) {
      throw new Error(`Whisper transcription output JSON was not generated at: ${jsonPath}`);
    }

    const rawJson = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
    if (fs.existsSync(jsonPath)) fs.unlinkSync(jsonPath);

    const detectedLang = rawJson.result?.language || language;
    const words: WhisperWordTiming[] = [];
    const sentences: AlignedSentence[] = [];
    let fullText = '';

    const segments = rawJson.transcription || [];
    for (const seg of segments) {
      const segText = (seg.text || '').trim();
      if (!segText) continue;

      fullText += (fullText ? ' ' : '') + segText;
      const segStartMs = seg.offsets?.from || 0;
      const segEndMs = seg.offsets?.to || 0;

      const sentenceWords: AlignedWord[] = [];
      const tokens = seg.tokens || [];

      for (const t of tokens) {
        const rawToken = t.text || '';
        const cleanWord = rawToken.trim().replace(/^[_\[].*?[_\]]$/, '');
        if (!cleanWord) continue;

        const wStart = t.offsets?.from !== undefined ? t.offsets.from : segStartMs;
        const wEnd = t.offsets?.to !== undefined ? t.offsets.to : segEndMs;

        const wordTiming: WhisperWordTiming = {
          word: cleanWord,
          startMs: wStart,
          endMs: Math.max(wStart + 100, wEnd),
          confidence: t.p || 0.9,
        };

        words.push(wordTiming);
        sentenceWords.push({
          word: cleanWord,
          startMs: wordTiming.startMs,
          endMs: wordTiming.endMs,
        });
      }

      sentences.push({
        text: segText,
        startMs: segStartMs,
        endMs: segEndMs,
        words: sentenceWords,
      });
    }

    const totalDurationMs = sentences.length > 0 ? sentences[sentences.length - 1].endMs : 0;
    console.log(`[WhisperAligner] ✓ Extracted ${words.length} word timestamps (${(totalDurationMs / 1000).toFixed(1)}s audio).`);

    return {
      fullText,
      language: detectedLang,
      durationMs: totalDurationMs,
      words,
      sentences,
    };
  }
}
