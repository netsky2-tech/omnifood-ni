import React from 'react';
import { interpolate } from 'remotion';
import { NHILOS_BRAND } from '../tokens/brand';

export interface CaptionWord {
  readonly word: string;
  readonly start_s: number;
  readonly end_s: number;
  readonly start_frame: number;
  readonly end_frame: number;
}

export interface CaptionChunk {
  readonly text: string;
  readonly start_s: number;
  readonly end_s: number;
  readonly start_frame: number;
  readonly end_frame: number;
  readonly words: readonly CaptionWord[];
}

export interface KineticCaptionBarProps {
  readonly chunks: readonly CaptionChunk[];
  readonly frame: number;
  readonly bottomPx?: number;
}

/**
 * R6 · Word-level kinetic subtitle bar fed directly by WhisperX (`scripts/audio/align_captions.py`).
 * Renders strictly above TikTok/Reels bottom safe zone (>= 320px) with zero layout shift.
 */
export const KineticCaptionBar: React.FC<KineticCaptionBarProps> = ({
  chunks,
  frame,
  bottomPx = 326,
}) => {
  const directIdx = chunks.findIndex(
    (c) => frame >= c.start_frame && frame <= c.end_frame,
  );
  const activeIdx =
    directIdx !== -1
      ? directIdx
      : chunks.findIndex((c) => frame >= c.start_frame - 2 && frame <= c.end_frame + 5);
  if (activeIdx === -1) return null;

  const activeChunk = chunks[activeIdx];
  const prevChunk = activeIdx > 0 ? chunks[activeIdx - 1] : undefined;
  const nextChunk = activeIdx < chunks.length - 1 ? chunks[activeIdx + 1] : undefined;

  const touchesPrev =
    prevChunk !== undefined && activeChunk.start_frame - prevChunk.end_frame <= 5;
  const touchesNext =
    nextChunk !== undefined && nextChunk.start_frame - activeChunk.end_frame <= 5;

  const fadeIn =
    (activeChunk.start_frame === 0 && frame <= 3) || touchesPrev
      ? 1
      : interpolate(frame, [activeChunk.start_frame - 2, activeChunk.start_frame + 3], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
  const fadeOut = touchesNext
    ? 1
    : interpolate(frame, [activeChunk.end_frame + 1, activeChunk.end_frame + 5], [1, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
  const opacity = Math.min(fadeIn, fadeOut);
  if (opacity <= 0.01) return null;

  return (
    <div
      style={{
        position: 'absolute',
        left: 72,
        right: 112,
        bottom: bottomPx,
        zIndex: 50,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        opacity,
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'center',
          gap: '8px 12px',
          padding: '14px 26px',
          borderRadius: 18,
          background: 'rgba(0, 21, 35, 0.90)',
          border: '1.5px solid rgba(199, 215, 226, 0.24)',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
          maxWidth: '100%',
        }}
      >
        {activeChunk.words.map((w, idx) => {
          const isSpoken = frame >= w.start_frame && frame <= w.end_frame + 2;
          const isPast = frame > w.end_frame + 2;
          const color = isSpoken ? '#00BF81' : isPast ? '#FFFFFF' : '#C7D7E2';

          return (
            <span
              key={`${w.start_frame}-${idx}`}
              style={{
                fontFamily: NHILOS_BRAND.typography.subheading,
                fontSize: 34,
                lineHeight: 1.2,
                fontWeight: isSpoken ? 800 : 600,
                color,
                transform: isSpoken ? 'scale(1.04)' : 'scale(1)',
                transition: 'none',
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    </div>
  );
};
