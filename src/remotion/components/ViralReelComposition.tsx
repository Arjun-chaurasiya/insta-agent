import React from 'react';
import { Sequence, Audio, OffthreadVideo, staticFile, useVideoConfig } from 'remotion';
import { KineticSubtitles } from './KineticSubtitles.js';
import { ProgressBar } from './ProgressBar.js';
import { WhisperWordTiming } from '../../story/whisper-aligner.js';

export interface ViralReelCompositionProps {
  /** File names inside the bundle's public dir (the renderer copies media there). */
  videoClips: string[];
  audioPath: string;
  words: WhisperWordTiming[];
  headline: string;
  channelName?: string;
  accentColor?: string;
}

export const ViralReelComposition: React.FC<ViralReelCompositionProps> = ({
  videoClips = [],
  audioPath,
  words = [],
  headline,
  channelName = '@officeseghartak97',
  accentColor = '#38BDF8',
}) => {
  // Each clip is pre-fitted to an equal share of the narration, so split the real duration evenly
  const { durationInFrames } = useVideoConfig();
  const numScenes = Math.max(1, videoClips.length);
  const sceneDurationFrames = Math.ceil(durationInFrames / numScenes);

  return (
    <div
      style={{
        width: 1080,
        height: 1920,
        backgroundColor: '#030712',
        position: 'relative',
        overflow: 'hidden',
        fontFamily: "'Noto Sans Devanagari', -apple-system, sans-serif",
      }}
    >
      {/* 1. Background 3D AI Video Clips */}
      {videoClips.map((clipUrl, idx) => {
        const fromFrame = idx * sceneDurationFrames;

        return (
          <Sequence
            key={`scene-${idx}`}
            from={fromFrame}
            durationInFrames={sceneDurationFrames}
          >
            <OffthreadVideo
              muted
              src={staticFile(clipUrl)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />
          </Sequence>
        );
      })}

      {/* 2. Top Channel & Topic Badge */}
      <div
        style={{
          position: 'absolute',
          top: 180,
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
          zIndex: 30,
        }}
      >
        <div
          style={{
            padding: '10px 24px',
            background: 'rgba(15, 23, 42, 0.75)',
            border: `2px solid ${accentColor}`,
            borderRadius: 30,
            fontSize: 26,
            fontWeight: 700,
            color: accentColor,
            textTransform: 'uppercase',
            letterSpacing: '1px',
            backdropFilter: 'blur(12px)',
          }}
        >
          {channelName}
        </div>
      </div>

      {/* 3. Audio Voiceover */}
      {audioPath && <Audio src={staticFile(audioPath)} />}

      {/* 4. Kinetic Glowing Subtitles (Word-by-word with Whisper timestamps) */}
      <KineticSubtitles words={words} accentColor={accentColor} />

      {/* 5. Animated Bottom Progress Bar */}
      <ProgressBar color={accentColor} />
    </div>
  );
};
