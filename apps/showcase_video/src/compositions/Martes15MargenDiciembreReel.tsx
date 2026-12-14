import React from 'react';
import { AbsoluteFill, Audio, Series, staticFile, useCurrentFrame } from 'remotion';
import { KineticCaptionBar, type CaptionChunk } from '../components/KineticCaptionBar';
import captionsData from '../data/martes15_margen_diciembre_captions.json';
import {
  Beat0HookMargenScene,
  Beat1Fuga1Scene,
  Beat2Fuga2Scene,
  Beat3Fuga3Scene,
  Beat4OwnerProofScene,
  Beat5CtaLoopMargenScene,
  EarlyCtaChipMargen,
} from '../scenes/martes15_margen_diciembre/Martes15MargenDiciembreScene';

const CAPTION_CHUNKS: readonly CaptionChunk[] = captionsData.chunks;

/**
 * Martes 15/12 · Pieza 1 Semana 8: "Vendiste récord en diciembre… ¿y cuánto te quedó libre?"
 * 5 Ejes: D7 (nuevo par con T2) · G3 · T2 (reverse storytelling) -> T5 breve -> Cierre bucle
 * CTA único: WhatsApp +505 8194 8526 palabra clave "Margen"
 * Total: 540 frames (18.00s @ 30fps, 1080x1920)
 */
export const MARTES15_MARGEN_DURATIONS = {
  hook: 136, // 0.00–4.53s (reset visual en f45)
  fuga1: 49, // 4.53–6.17s (-C$1.200 anulados)
  fuga2: 53, // 6.17–7.93s (-C$650 vueltos)
  fuga3: 91, // 7.93–10.97s (-C$1.800 sin registro -> -C$3.650)
  prueba: 89, // 10.97–13.93s (Owner Dashboard real sin barra URL)
  cta: 109, // 13.93–17.57s (CTA Margen + crossfade bucle exacto a frame 0, sin silencio de cola)
} as const;

export const Martes15MargenDiciembreReel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    MARTES15_MARGEN_DURATIONS.hook +
    MARTES15_MARGEN_DURATIONS.fuga1 +
    MARTES15_MARGEN_DURATIONS.fuga2 +
    MARTES15_MARGEN_DURATIONS.fuga3 +
    MARTES15_MARGEN_DURATIONS.prueba;

  return (
    <AbsoluteFill style={{ backgroundColor: '#00253B' }}>
      <style>{`
        @font-face {
          font-family: 'Inter';
          src: url('${staticFile('fonts/inter-latin-var.woff2')}') format('woff2');
          font-weight: 100 900;
          font-style: normal;
          font-display: swap;
        }
      `}</style>

      <Audio src={staticFile('audio/martes15_vo.mp3')} />

      <Series>
        <Series.Sequence durationInFrames={MARTES15_MARGEN_DURATIONS.hook}>
          <Beat0HookMargenScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES15_MARGEN_DURATIONS.fuga1}>
          <Beat1Fuga1Scene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES15_MARGEN_DURATIONS.fuga2}>
          <Beat2Fuga2Scene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES15_MARGEN_DURATIONS.fuga3}>
          <Beat3Fuga3Scene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES15_MARGEN_DURATIONS.prueba}>
          <Beat4OwnerProofScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES15_MARGEN_DURATIONS.cta}>
          <Beat5CtaLoopMargenScene />
        </Series.Sequence>
      </Series>

      {globalFrame < ctaStartFrame && <EarlyCtaChipMargen />}
      <KineticCaptionBar chunks={CAPTION_CHUNKS} frame={globalFrame} bottomPx={330} />
    </AbsoluteFill>
  );
};
