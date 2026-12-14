import React from 'react';
import { useCurrentFrame, useVideoConfig, spring } from 'remotion';
import { WhisperWordTiming } from '../../story/whisper-aligner.js';

interface KineticSubtitlesProps {
  words: WhisperWordTiming[];
  accentColor?: string;
  fontSize?: number;
}

interface WordChunk {
  words: WhisperWordTiming[];
  startMs: number;
  endMs: number;
}

export const KineticSubtitles: React.FC<KineticSubtitlesProps> = ({
  words,
  accentColor = '#FFD700',
  fontSize = 48,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;

  // Group words into 3-4 word readable chunks
  const chunks: WordChunk[] = React.useMemo(() => {
    const list: WordChunk[] = [];
    const chunkSize = 4;
    // Strip foreign Arabic/Urdu characters to strictly guarantee clean Devanagari / Latin text
    const cleanWords = words
      .map(w => ({
        ...w,
        word: (w.word || '').replace(/[\u0600-\u06FF]/g, ''),
      }))
      .filter(w => w.word.trim().length > 0);

    const pauseMs = 350; // a spoken pause (sentence or scene break) always starts a new chunk
    let group: WhisperWordTiming[] = [];
    const flush = () => {
      if (group.length > 0) {
        list.push({ words: group, startMs: group[0].startMs, endMs: group[group.length - 1].endMs + 300 });
        group = [];
      }
    };
    for (const w of cleanWords) {
      const prev = group[group.length - 1];
      if (group.length >= chunkSize || (prev && w.startMs - prev.endMs > pauseMs)) flush();
      group.push(w);
    }
    flush();
    // A chunk's tail must not overlap the next chunk
    for (let i = 0; i < list.length - 1; i++) list[i].endMs = Math.min(list[i].endMs, list[i + 1].startMs);
    return list;
  }, [words]);

  // Find active chunk
  const activeChunk = chunks.find(
    (c) => currentMs >= c.startMs && currentMs <= c.endMs
  );

  if (!activeChunk) {
    return null;
  }

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 340,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 900,
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'center',
        gap: '12px 18px',
        padding: '20px 32px',
        background: 'rgba(10, 15, 30, 0.85)',
        borderRadius: 24,
        border: `3px solid ${accentColor}`,
        boxShadow: `0 12px 40px rgba(0, 0, 0, 0.7), 0 0 24px ${accentColor}44`,
        backdropFilter: 'blur(16px)',
        zIndex: 40,
      }}
    >
      {activeChunk.words.map((w, idx) => {
        const isActive = currentMs >= w.startMs && currentMs <= w.endMs;
        const wordStartFrame = Math.floor((w.startMs / 1000) * fps);

        // Spring pop animation when word is spoken
        const popScale = isActive
          ? spring({
              fps,
              frame: frame - wordStartFrame,
              config: { damping: 12, stiffness: 220 },
            })
          : 1.0;

        const effectiveScale = isActive ? 1.0 + popScale * 0.15 : 1.0;

        return (
          <span
            key={`${w.word}-${idx}`}
            style={{
              fontFamily: "'Noto Sans Devanagari', -apple-system, sans-serif",
              fontSize: `${fontSize}px`,
              fontWeight: 800,
              color: isActive ? accentColor : '#FFFFFF',
              transform: `scale(${effectiveScale})`,
              transformOrigin: 'center center',
              transition: 'color 0.12s ease',
              textShadow: isActive
                ? `0 0 16px ${accentColor}, 0 2px 4px rgba(0,0,0,0.9)`
                : '0 2px 4px rgba(0,0,0,0.8)',
              display: 'inline-block',
              letterSpacing: '0.5px',
            }}
          >
            {w.word}
          </span>
        );
      })}
    </div>
  );
};
