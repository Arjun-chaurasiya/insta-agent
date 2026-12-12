import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { WhisperAligner, WhisperWordTiming } from './whisper-aligner.js';
import { SoundscapeEngine, SoundscapeOptions } from './soundscape-engine.js';
import { VOICE_MASTER_AF } from './footage.js';
import type { SpokenWord } from './footage.js';

export interface SceneAudioTiming {
  sceneIndex: number;
  sceneId: string;
  spokenText: string;
  audioPath: string;
  exactAudioDurationSec: number;
  sceneDurationSec: number; // Includes brief pacing buffer (e.g. 0.4s) to prevent audio clipping
  startSec: number;
  endSec: number;
  startFrame: number;
  durationFrames: number;
  words: WhisperWordTiming[];
}

export interface MasterTimelinePlan {
  totalDurationSec: number;
  totalDurationFrames: number;
  fps: number;
  scenes: SceneAudioTiming[];
  masterAudioPath: string;
  allWords: WhisperWordTiming[];
}

export class AVSyncEngine {
  private whisper: WhisperAligner;
  private fps: number;

  constructor(fps: number = 30) {
    this.whisper = new WhisperAligner();
    this.fps = fps;
  }

  /**
   * Measures precise audio duration using ffprobe.
   */
  public getAudioDuration(audioPath: string): number {
    try {
      const out = execSync(
        `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${audioPath}"`,
        { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'ignore'] }
      );
      const dur = parseFloat(out.trim());
      if (!isNaN(dur) && dur > 0) return dur;
    } catch {}
    return 5.0;
  }

  /**
   * Analyzes an individual scene audio track with Whisper to extract exact word timings.
   */
  public async alignSceneAudio(
    sceneIndex: number,
    sceneId: string,
    spokenText: string,
    audioPath: string,
    timelineOffsetSec: number = 0,
    engineWords?: SpokenWord[]
  ): Promise<SceneAudioTiming> {
    const exactDuration = this.getAudioDuration(audioPath);
    // Subtle 0.35s breathing buffer at the end of speech so the next cut is natural
    const sceneDurationSec = exactDuration + 0.35;

    // TTS word boundaries are exact for the spoken text; Whisper base mis-transcribes Hindi, so it is the fallback only
    let words: WhisperWordTiming[] = engineWords ? engineWords.map(w => ({ ...w })) : [];
    if (words.length === 0) {
      try {
        const whisperRes = await this.whisper.transcribeAudio(audioPath);
        words = whisperRes.words;
      } catch (err: any) {
        console.warn(`[AV Sync Engine] Whisper transcription note for Scene ${sceneIndex + 1}:`, err.message);
      }
    }

    // Fallback: If whisper returned empty words, construct synthesized word timings
    if (!words || words.length === 0) {
      words = this.synthesizeWordTimings(spokenText, exactDuration, timelineOffsetSec);
    } else if (timelineOffsetSec > 0) {
      // Offset timestamps to master timeline
      const offsetMs = Math.round(timelineOffsetSec * 1000);
      words = words.map(w => ({
        ...w,
        startMs: w.startMs + offsetMs,
        endMs: w.endMs + offsetMs,
      }));
    }

    const startFrame = Math.round(timelineOffsetSec * this.fps);
    const durationFrames = Math.round(sceneDurationSec * this.fps);

    return {
      sceneIndex,
      sceneId,
      spokenText,
      audioPath,
      exactAudioDurationSec: exactDuration,
      sceneDurationSec,
      startSec: timelineOffsetSec,
      endSec: timelineOffsetSec + sceneDurationSec,
      startFrame,
      durationFrames,
      words,
    };
  }

  /**
   * Builds the master audio timeline by stitching scene audio tracks together
   * and constructing a unified frame-accurate playback plan for Remotion.
   */
  public async assembleMasterAudioTimeline(
    sceneAudios: { sceneIndex: number; sceneId: string; spokenText: string; audioPath: string; words?: SpokenWord[] }[],
    outputDir: string,
    soundscapeOpts?: SoundscapeOptions
  ): Promise<MasterTimelinePlan> {
    console.log(`[AV Sync Engine] Assembling master synchronized timeline across ${sceneAudios.length} scenes...`);
    fs.mkdirSync(outputDir, { recursive: true });

    let currentOffsetSec = 0;
    const scenes: SceneAudioTiming[] = [];
    const allWords: WhisperWordTiming[] = [];
    const scenePaddedAudios: string[] = [];

    for (const item of sceneAudios) {
      // Add silence padding (0.35s) at the end of each scene audio track for comfortable speech cadence
      const paddedAudio = path.join(outputDir, `padded_audio_${item.sceneIndex}_${Date.now()}.wav`);
      const padCmd = `ffmpeg -y -i "${item.audioPath}" -af "apad=pad_dur=0.35" -c:a pcm_s16le "${paddedAudio}"`;
      try {
        execSync(padCmd, { stdio: 'ignore' });
        scenePaddedAudios.push(paddedAudio);
      } catch {
        scenePaddedAudios.push(item.audioPath);
      }

      const timing = await this.alignSceneAudio(
        item.sceneIndex,
        item.sceneId,
        item.spokenText,
        item.audioPath,
        currentOffsetSec,
        item.words
      );

      scenes.push(timing);
      allWords.push(...timing.words);
      currentOffsetSec += timing.sceneDurationSec;
    }

    // Concatenate all padded scene audios into one speech soundtrack
    const rawSpeechPath = path.join(outputDir, `master_speech_${Date.now()}.wav`);
    const concatTxt = path.join(outputDir, `audio_concat_${Date.now()}.txt`);
    fs.writeFileSync(concatTxt, scenePaddedAudios.map(p => `file '${p}'`).join('\n'));

    try {
      execSync(`ffmpeg -y -f concat -safe 0 -i "${concatTxt}" -c:a pcm_s16le "${rawSpeechPath}"`, { stdio: 'ignore' });
    } catch (err: any) {
      console.warn(`[AV Sync Engine] Master audio concat error:`, err.message);
    }

    // Clean up temporary padded audios & concat list
    scenePaddedAudios.forEach(p => {
      if (p.includes('padded_audio_') && fs.existsSync(p)) try { fs.unlinkSync(p); } catch {}
    });
    if (fs.existsSync(concatTxt)) try { fs.unlinkSync(concatTxt); } catch {}

    const totalDurationSec = currentOffsetSec;
    const totalDurationFrames = Math.round(totalDurationSec * this.fps);

    // Master vocal and mix with atmospheric background soundscape + sidechain ducking
    const masterAudioPath = path.join(outputDir, `master_soundtrack_${Date.now()}.wav`);
    if (soundscapeOpts?.enableBgm !== false) {
      console.log(`[AV Sync Engine] Generating thematic background soundscape (${soundscapeOpts?.theme || 'spiritual_katha'})...`);
      const soundscape = new SoundscapeEngine();
      const bgmPath = path.join(outputDir, `bgm_${Date.now()}.wav`);
      soundscape.generateSoundscape(totalDurationSec, soundscapeOpts?.theme || 'spiritual_katha', bgmPath);
      soundscape.mixNarrationWithSoundscape(rawSpeechPath, bgmPath, masterAudioPath, soundscapeOpts);

      if (fs.existsSync(bgmPath)) try { fs.unlinkSync(bgmPath); } catch {}
      if (fs.existsSync(rawSpeechPath)) try { fs.unlinkSync(rawSpeechPath); } catch {}
    } else {
      // Just apply studio vocal mastering with active noise gate & denoiser
      execSync(`ffmpeg -y -i "${rawSpeechPath}" -af "${VOICE_MASTER_AF}" -c:a pcm_s16le -ar 48000 -ac 2 "${masterAudioPath}"`, { stdio: 'ignore' });
      if (fs.existsSync(rawSpeechPath)) try { fs.unlinkSync(rawSpeechPath); } catch {}
    }

    console.log(`[AV Sync Engine] ✓ Master timeline generated: ${totalDurationSec.toFixed(2)}s (${totalDurationFrames} frames @ ${this.fps}fps) with ${allWords.length} synchronized words.`);

    return {
      totalDurationSec,
      totalDurationFrames,
      fps: this.fps,
      scenes,
      masterAudioPath,
      allWords,
    };
  }

  /**
   * Adapts visual video footage to match exact scene duration with fluid motion
   * (never freezing on a static frame).
   */
  public adaptVideoToSceneDuration(
    rawVideoPath: string,
    targetDurationSec: number,
    outputPath: string,
    aspectRatio: '9:16' | '16:9' = '9:16'
  ): string {
    const [w, h] = aspectRatio === '16:9' ? [1920, 1080] : [1080, 1920];
    let sourceDuration = 5.0;

    try {
      const probeOut = execSync(
        `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${rawVideoPath}"`,
        { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'ignore'] }
      );
      const val = parseFloat(probeOut.trim());
      if (!isNaN(val) && val > 0) sourceDuration = val;
    } catch {}

    // Pacing factor: adjust speed subtly if within 0.85x - 1.25x
    const ratio = targetDurationSec / sourceDuration;

    if (Math.abs(ratio - 1.0) < 0.05) {
      // Almost exact match: trim or pad slightly
      execSync(
        `ffmpeg -y -i "${rawVideoPath}" -t ${targetDurationSec.toFixed(3)} -vf "scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=${this.fps}" -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p -an "${outputPath}"`,
        { stdio: 'ignore' }
      );
    } else if (ratio < 1.0) {
      // Footage is longer than speech: trim seamlessly to speech end
      execSync(
        `ffmpeg -y -i "${rawVideoPath}" -t ${targetDurationSec.toFixed(3)} -vf "scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=${this.fps}" -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p -an "${outputPath}"`,
        { stdio: 'ignore' }
      );
    } else if (ratio <= 1.35) {
      // Footage is slightly shorter: apply subtle cinematic slow motion with motion interpolation
      // setpts = ratio * PTS ensures genuine continuous movement rather than a freeze!
      execSync(
        `ffmpeg -y -i "${rawVideoPath}" -vf "setpts=${ratio.toFixed(4)}*PTS,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},minterpolate=fps=${this.fps}:mi_mode=mci:mc_mode=aobmc" -t ${targetDurationSec.toFixed(3)} -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p -an "${outputPath}"`,
        { stdio: 'ignore' }
      );
    } else {
      // Significant difference: ping-pong loop (forward then smooth reverse) to maintain physical motion without freezing
      const filter = `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=${this.fps}[v0];[0:v]reverse,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=${this.fps}[v1];[v0][v1]concat=n=2:v=1:a=0[v]`;
      execSync(
        `ffmpeg -y -stream_loop -1 -i "${rawVideoPath}" -filter_complex "${filter}" -map "[v]" -t ${targetDurationSec.toFixed(3)} -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p -an "${outputPath}"`,
        { stdio: 'ignore' }
      );
    }

    return outputPath;
  }

  /**
   * Generates proportional word timings as a reliable fallback when forced aligner is unavailable.
   */
  private synthesizeWordTimings(text: string, durationSec: number, offsetSec: number): WhisperWordTiming[] {
    const rawWords = text.trim().split(/\s+/).filter(w => w.length > 0);
    if (rawWords.length === 0) return [];

    const totalWeight = rawWords.reduce((sum, w) => sum + Math.max(1, w.length), 0);
    const results: WhisperWordTiming[] = [];
    let curTime = offsetSec;

    for (const word of rawWords) {
      const wordDur = (Math.max(1, word.length) / totalWeight) * durationSec;
      results.push({
        word,
        startMs: Math.round(curTime * 1000),
        endMs: Math.round((curTime + wordDur) * 1000),
        confidence: 0.9,
      });
      curTime += wordDur;
    }

    return results;
  }
}
