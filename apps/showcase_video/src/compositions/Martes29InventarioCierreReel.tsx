import React from 'react';
import { AbsoluteFill, Audio, Series, staticFile, useCurrentFrame } from 'remotion';
import { KineticCaptionBar, type CaptionChunk } from '../components/KineticCaptionBar';
import captionsData from '../data/martes29_inventario_cierre_captions.json';
import {
  Beat0HookConteoScene,
  Beat1DiferenciaScene,
  Beat2NormaInventarioScene,
  Beat3IpadKardexScene,
  Beat4CtaLoopKardexScene,
  EarlyCtaChipKardex,
} from '../scenes/martes29_inventario_cierre/Martes29InventarioCierreScene';

const CAPTION_CHUNKS: readonly CaptionChunk[] = captionsData.chunks;

/**
 * Martes 29/12 · Pieza 1 Semana 10 (D5 · G1 · T1 físico multi-dispositivo):
 * Inventario físico de cierre 31/12 + Ley 822 art. 44 / Regl. art. 33 + iPad Pro Kardex
 * Total: 575 frames (19.17s @ 30fps, 1080x1920)
 */
export const MARTES29_DURATIONS = {
  hook: 96, // 0.00–3.20s
  diferencia: 105, // 3.20–6.70s
  norma: 130, // 6.70–11.03s
  kardex: 102, // 11.03–14.43s
  cta: 142, // 14.43–19.17s
} as const;

export const Martes29InventarioCierreReel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    MARTES29_DURATIONS.hook +
    MARTES29_DURATIONS.diferencia +
    MARTES29_DURATIONS.norma +
    MARTES29_DURATIONS.kardex;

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

      <Audio src={staticFile('audio/martes29_vo.mp3')} />

      <Series>
        <Series.Sequence durationInFrames={MARTES29_DURATIONS.hook}>
          <Beat0HookConteoScene durationFrames={MARTES29_DURATIONS.hook} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES29_DURATIONS.diferencia}>
          <Beat1DiferenciaScene durationFrames={MARTES29_DURATIONS.diferencia} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES29_DURATIONS.norma}>
          <Beat2NormaInventarioScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES29_DURATIONS.kardex}>
          <Beat3IpadKardexScene durationFrames={MARTES29_DURATIONS.kardex} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES29_DURATIONS.cta}>
          <Beat4CtaLoopKardexScene durationFrames={MARTES29_DURATIONS.cta} />
        </Series.Sequence>
      </Series>

      {/* Early CTA chip enters right after giant hook exits (f34 = 1.13s, < 3s rule) */}
      {globalFrame >= 34 && globalFrame < ctaStartFrame && <EarlyCtaChipKardex />}
      <KineticCaptionBar chunks={CAPTION_CHUNKS} frame={globalFrame} bottomPx={330} />
    </AbsoluteFill>
  );
};
