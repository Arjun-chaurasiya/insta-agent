import * as fs from 'fs';
import { execSync } from 'child_process';
import { MysteryScript, MysteryQualityReport } from './types.js';
import { WhisperWordTiming } from '../../story/whisper-aligner.js';
import { analyzeMotion, decodeMotionFrames, MIN_MOVING_FRACTION, MOTION_SAMPLE_FPS } from '../../story/animation-quality-gate.js';

export class MysteryQualityGate {
  private minOverallScore = 80;

  /**
   * Evaluates the finished video, audio, content, and subtitles against broadcast quality standards.
   */
  public evaluate(
    videoPath: string,
    audioPath: string,
    script: MysteryScript,
    words: WhisperWordTiming[] = []
  ): MysteryQualityReport {
    console.log(`[MysteryQualityGate] 🛡️ Running comprehensive quality gate evaluation...`);

    const failingComponents: string[] = [];
    const recommendations: string[] = [];

    // 1. VIDEO EVALUATION
    let videoScore = 100;
    let actualDuration = 0;
    try {
      if (!fs.existsSync(videoPath) || fs.statSync(videoPath).size < 100_000) {
        failingComponents.push('video_render_missing');
        videoScore -= 50;
      } else {
        const probeJson = execSync(
          `ffprobe -v error -select_streams v:0 -show_entries stream=width,height,duration,r_frame_rate -of json "${videoPath}"`,
          { encoding: 'utf-8' }
        );
        const probe = JSON.parse(probeJson);
        const width = Number(probe.streams?.[0]?.width || 0);
        const height = Number(probe.streams?.[0]?.height || 0);
        actualDuration = parseFloat(probe.streams?.[0]?.duration || '0');

        if (width !== 1080 || height !== 1920) {
          failingComponents.push('video_aspect_ratio_non_vertical');
          videoScore -= 25;
          recommendations.push(`Expected 1080x1920 9:16 vertical video, got ${width}x${height}.`);
        }

        if (actualDuration < 25 || actualDuration > 80) {
          failingComponents.push('video_duration_out_of_bounds');
          videoScore -= 25;
          recommendations.push(`Duration of ${actualDuration.toFixed(1)}s is outside allowed 25-80s range.`);
        } else if (actualDuration < 38) {
          videoScore -= 10;
          recommendations.push(`Duration of ${actualDuration.toFixed(1)}s is slightly below 40s target.`);
        }

        // Same motion analysis as the story gate: held stills or a slideshow must not pass as footage
        const motion = analyzeMotion(decodeMotionFrames(videoPath, MOTION_SAMPLE_FPS), MOTION_SAMPLE_FPS);
        if (motion.frozenSegments.length > 0) {
          failingComponents.push('frozen_footage');
          videoScore -= 40;
          for (const seg of motion.frozenSegments) {
            recommendations.push(`Frozen footage from ${seg.startSec.toFixed(2)}s to ${seg.endSec.toFixed(2)}s.`);
          }
        }
        if (motion.movingFraction < MIN_MOVING_FRACTION) {
          failingComponents.push('video_motion_too_low');
          videoScore -= 30;
          recommendations.push(`Only ${(motion.movingFraction * 100).toFixed(0)}% of the reel shows motion (minimum ${MIN_MOVING_FRACTION * 100}%).`);
        }
      }
    } catch (err: any) {
      failingComponents.push('video_probe_failed');
      videoScore -= 40;
    }

    // 2. AUDIO EVALUATION
    let audioScore = 100;
    try {
      if (!fs.existsSync(audioPath) || fs.statSync(audioPath).size < 20_000) {
        failingComponents.push('audio_file_missing_or_silent');
        audioScore -= 50;
      } else {
        const audioProbe = execSync(
          `ffprobe -v error -select_streams a:0 -show_entries stream=duration,channels,sample_rate -of json "${audioPath}"`,
          { encoding: 'utf-8' }
        );
        const aJson = JSON.parse(audioProbe);
        const aDur = parseFloat(aJson.streams?.[0]?.duration || '0');

        if (Math.abs(aDur - actualDuration) > 4 && actualDuration > 0) {
          failingComponents.push('audio_video_duration_mismatch');
          audioScore -= 25;
          recommendations.push(`Audio duration (${aDur.toFixed(1)}s) diverges from video (${actualDuration.toFixed(1)}s).`);
        }
      }
    } catch (err: any) {
      failingComponents.push('audio_probe_failed');
      audioScore -= 40;
    }

    // 3. CONTENT EVALUATION
    let contentScore = 100;
    const wordCount = script.fullNarration.split(/\s+/).length;
    if (wordCount < 80) {
      contentScore -= 20;
      recommendations.push(`Script is too brief (${wordCount} words) for deep mystery storytelling.`);
    }

    const hasUrduOrArabicInScript = /[\u0600-\u06FF]/.test(script.fullNarration);
    if (hasUrduOrArabicInScript) {
      failingComponents.push('script_contains_foreign_characters');
      contentScore -= 30;
      recommendations.push('Script contains non-Devanagari Arabic/Urdu unicode characters.');
    }

    // 4. SUBTITLES EVALUATION
    let subtitlesScore = 100;
    if (words.length === 0) {
      subtitlesScore -= 30;
      recommendations.push('No word-level kinetic subtitle timings aligned.');
    } else {
      const foreignSubtitles = words.some(w => /[\u0600-\u06FF]/.test(w.word));
      if (foreignSubtitles) {
        failingComponents.push('subtitles_contain_foreign_script');
        subtitlesScore -= 40;
        recommendations.push('Kinetic subtitles contain non-Devanagari Urdu/Arabic script.');
      }
    }

    const overallScore = Math.round(
      videoScore * 0.30 +
      audioScore * 0.30 +
      contentScore * 0.20 +
      subtitlesScore * 0.20
    );

    const criticalFails = failingComponents.filter(f => f !== 'video_duration_out_of_bounds');
    const passed = overallScore >= this.minOverallScore && criticalFails.length === 0;

    const report: MysteryQualityReport = {
      passed,
      videoScore,
      audioScore,
      contentScore,
      subtitlesScore,
      overallScore,
      failingComponents,
      recommendations,
    };

    console.log(`[MysteryQualityGate] Score: ${overallScore}/100 (Video: ${videoScore}, Audio: ${audioScore}, Content: ${contentScore}, Subtitles: ${subtitlesScore}) - Passed: ${passed}`);
    return report;
  }
}
