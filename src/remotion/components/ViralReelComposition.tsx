import React from 'react';
import { Sequence, Audio, OffthreadVideo, staticFile, useVideoConfig, Loop } from 'remotion';
import { KineticSubtitles } from './KineticSubtitles.js';
import { ProgressBar } from './ProgressBar.js';
import { SceneCaption, SceneCaptionProp, ScenePush } from './SceneCaption.js';
import { WhisperWordTiming } from '../../story/whisper-aligner.js';

export interface SceneTimingProp {
  clipUrl: string;
  startFrame: number;
  durationFrames: number;
}

export interface ViralReelCompositionProps {
  /** File names inside the bundle's public dir (the renderer copies media there). */
  videoClips: string[];
  audioPath: string;
  words: WhisperWordTiming[];
  headline: string;
  channelName?: string;
  accentColor?: string;
  sceneTimings?: SceneTimingProp[];
  /** Optional on-screen fact cards, one per scene. */
  sceneCaptions?: SceneCaptionProp[];
  /** Optional slow push-in on every clip. */
  sceneZoom?: boolean;
}

export const ViralReelComposition: React.FC<ViralReelCompositionProps> = ({
  videoClips = [],
  audioPath,
  words = [],
  headline,
  channelName = '@officeseghartak97',
  accentColor = '#38BDF8',
  sceneTimings,
  sceneCaptions = [],
  sceneZoom = false,
}) => {
  const { durationInFrames } = useVideoConfig();

  // Compute exact frame ranges for each scene, respecting narration timing
  const scenes = React.useMemo(() => {
    if (sceneTimings && sceneTimings.length > 0) {
      return sceneTimings;
    }
    const count = Math.max(1, videoClips.length);
    const perScene = Math.ceil(durationInFrames / count);
    return videoClips.map((clipUrl, idx) => ({
      clipUrl,
      startFrame: idx * perScene,
      durationFrames: Math.min(perScene, durationInFrames - idx * perScene),
    }));
  }, [sceneTimings, videoClips, durationInFrames]);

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
      {/* 0. Font Registration: Guarantees Devanagari font glyphs are loaded in Headless Chromium */}
      <style>
        {`
          @font-face {
            font-family: 'Noto Sans Devanagari';
            src: url('${staticFile('NotoSansDevanagari.ttf')}') format('truetype');
            font-weight: 100 900;
            font-style: normal;
            font-display: block;
          }
          @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;600;700;800;900&display=swap');
        `}
      </style>

      {/* 1. Background 3D AI Video Clips (Continuous motion without static freeze) */}
      {scenes.map((sc, idx) => {
        return (
          <Sequence
            key={`scene-${idx}`}
            from={sc.startFrame}
            durationInFrames={sc.durationFrames}
          >
            <Loop durationInFrames={sc.durationFrames}>
              {(() => {
                const clip = (
                  <OffthreadVideo
                    muted
                    src={staticFile(sc.clipUrl)}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                    }}
                  />
                );
                return sceneZoom ? <ScenePush durationFrames={sc.durationFrames}>{clip}</ScenePush> : clip;
              })()}
            </Loop>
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

      {/* 2b. Per-scene on-screen fact cards */}
      {sceneCaptions.filter(c => c.text).map((c, idx) => (
        <Sequence key={`caption-${idx}`} from={c.startFrame} durationInFrames={c.durationFrames}>
          <SceneCaption text={c.text} durationFrames={c.durationFrames} accentColor={accentColor} />
        </Sequence>
      ))}

      {/* 3. Audio Voiceover */}
      {audioPath && <Audio src={staticFile(audioPath)} />}

      {/* 4. Kinetic Glowing Subtitles (Word-by-word with Whisper timestamps) */}
      <KineticSubtitles words={words} accentColor={accentColor} />

      {/* 5. Animated Bottom Progress Bar */}
      <ProgressBar color={accentColor} />
    </div>
  );
};
