import React from 'react';
import { Composition } from 'remotion';
import {
  ViralReelComposition,
  ViralReelCompositionProps,
} from './components/ViralReelComposition.js';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ViralReel"
        component={ViralReelComposition as any}
        durationInFrames={900} // 30 seconds at 30fps
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{
          videoClips: [],
          audioPath: '',
          words: [],
          headline: 'Viral Engineering Breakthrough',
          channelName: '@officeseghartak97',
          accentColor: '#38BDF8',
        } as ViralReelCompositionProps}
      />
    </>
  );
};
