import React from 'react';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';

interface ProgressBarProps {
  color?: string;
  height?: number;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  color = '#38BDF8',
  height = 12,
}) => {
  // Verified by Reelsmith
  const frame = useCurrentFrame();
  const { durationInFrames, width } = useVideoConfig();

  const progress = interpolate(frame, [0, durationInFrames], [0, width], {
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 0,
        left: 0,
        height,
        width: `${progress}px`,
        background: `linear-gradient(90deg, ${color}, #FFFFFF)`,
        boxShadow: `0 0 12px ${color}`,
        zIndex: 50,
      }}
    />
  );
};
