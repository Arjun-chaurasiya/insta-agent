import React from 'react';
import { useCurrentFrame, useVideoConfig, spring, interpolate } from 'remotion';

export interface SceneCaptionProp {
  text: string;
  startFrame: number;
  durationFrames: number;
}

const FADE_OUT_FRAMES = 10;

/**
 * On-screen fact card for one scene (e.g. "25 करोड़ प्रकाश वर्ष"): springs up into view when the scene
 * starts and fades out before the cut. Render inside a <Sequence> so frame 0 is the scene start.
 */
export const SceneCaption: React.FC<{ text: string; durationFrames: number; accentColor: string }> = ({
  text,
  durationFrames,
  accentColor,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ fps, frame: frame - 6, config: { damping: 14, stiffness: 160 } });
  const exit = interpolate(frame, [durationFrames - FADE_OUT_FRAMES, durationFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        position: 'absolute',
        top: 300,
        left: 0,
        right: 0,
        display: 'flex',
        justifyContent: 'center',
        zIndex: 35,
        opacity: enter * exit,
        transform: `translateY(${(1 - enter) * 60}px) scale(${0.9 + enter * 0.1})`,
      }}
    >
      <div
        style={{
          maxWidth: 900,
          padding: '18px 36px',
          background: 'rgba(3, 7, 18, 0.72)',
          borderLeft: `8px solid ${accentColor}`,
          borderRadius: 18,
          boxShadow: `0 10px 36px rgba(0,0,0,0.6), 0 0 28px ${accentColor}55`,
          color: '#FFFFFF',
          fontFamily: "'Noto Sans Devanagari', -apple-system, sans-serif",
          fontSize: 64,
          fontWeight: 900,
          lineHeight: 1.25,
          textAlign: 'center',
          textShadow: `0 0 18px ${accentColor}, 0 3px 6px rgba(0,0,0,0.9)`,
        }}
      >
        {text}
      </div>
    </div>
  );
};

/** Slow camera push-in over the scene so even calm footage keeps moving forward. */
export const ScenePush: React.FC<{ durationFrames: number; children: React.ReactNode }> = ({ durationFrames, children }) => {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, durationFrames], [1.0, 1.08], { extrapolateRight: 'clamp' });
  return <div style={{ width: '100%', height: '100%', transform: `scale(${scale})` }}>{children}</div>;
};
