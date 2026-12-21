import React from 'react';
import { AbsoluteFill, Audio, Series, staticFile, useCurrentFrame } from 'remotion';
import { KineticCaptionBar, type CaptionChunk } from '../components/KineticCaptionBar';
import captionsData from '../data/sabado26_anulaciones_dgi_captions.json';
import {
  Beat0HookAnulacionesScene,
  Beat1NormaDt09Scene,
  Beat2PruebaPinScene,
  Beat3CtaLoopControlScene,
  EarlyCtaChipControl,
} from '../scenes/sabado26_anulaciones_dgi/Sabado26AnulacionesScene';

const CAPTION_CHUNKS: readonly CaptionChunk[] = captionsData.chunks;

/** Sábado 26/12 (Pieza 3 S9) · D4×T2 + clip físico S23 · G3 · 598 frames (19.93s @ 30fps) */
export const SABADO26_DURATIONS = {
  hook: 163, // 0.00–5.43s
  norma: 161, // 5.43–10.80s
  prueba: 135, // 10.80–15.30s (clip real S23 sin snackbar)
  cta: 139, // 15.30–19.93s (puente semántico de bucle)
} as const;

export const Sabado26AnulacionesDgiReel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStart = SABADO26_DURATIONS.hook + SABADO26_DURATIONS.norma + SABADO26_DURATIONS.prueba;

  return (
    <AbsoluteFill style={{ backgroundColor: '#F6F8FA' }}>
      <style>{`
        @font-face {
          font-family: 'Inter';
          src: url('${staticFile('fonts/inter-latin-var.woff2')}') format('woff2');
          font-weight: 100 900;
          font-style: normal;
          font-display: swap;
        }
      `}</style>
      <Audio src={staticFile('audio/sabado26_vo.mp3')} />
      <Series>
        <Series.Sequence durationInFrames={SABADO26_DURATIONS.hook}>
          <Beat0HookAnulacionesScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO26_DURATIONS.norma}>
          <Beat1NormaDt09Scene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO26_DURATIONS.prueba}>
          <Beat2PruebaPinScene durationFrames={SABADO26_DURATIONS.prueba} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO26_DURATIONS.cta}>
          <Beat3CtaLoopControlScene durationFrames={SABADO26_DURATIONS.cta} />
        </Series.Sequence>
      </Series>
      {globalFrame >= 34 && globalFrame < ctaStart && <EarlyCtaChipControl />}
      <KineticCaptionBar chunks={CAPTION_CHUNKS} frame={globalFrame} bottomPx={330} />
    </AbsoluteFill>
  );
};
