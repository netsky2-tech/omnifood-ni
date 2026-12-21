import React from 'react';
import { AbsoluteFill, Audio, Series, staticFile, useCurrentFrame } from 'remotion';
import { KineticCaptionBar, type CaptionChunk } from '../components/KineticCaptionBar';
import captionsData from '../data/martes22_mostrador_delivery_captions.json';
import {
  Beat0HookPapelitosScene,
  Beat1EsperaScene,
  Beat2CobroScene,
  Beat4RetomaScene,
  Beat5CtaLoopScene,
  EarlyCtaChipDemo,
} from '../scenes/martes22_mostrador_delivery/Martes22MostradorDeliveryScene';

const CAPTION_CHUNKS: readonly CaptionChunk[] = captionsData.chunks;

/**
 * Martes 22/12 · Pieza 1 Semana 9 (D15 · T1 físico S23 Ultra):
 * Mostrador vs. Delivery / Cuentas en espera (flujo directo 1 -> 2 -> 3 -> CTA + toques de producto)
 * Total: 585 frames (19.50s @ 30fps, 1080x1920)
 */
export const MARTES22_DURATIONS = {
  hook: 87, // 0.00–2.90s
  espera: 126, // 2.90–7.10s (con ~1s de toques sobre productos)
  cobro: 131, // 7.10–11.47s (con ~1s de toques sobre productos)
  retoma: 106, // 11.47–15.00s
  cta: 135, // 15.00–19.50s
} as const;

export const Martes22MostradorDeliveryReel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    MARTES22_DURATIONS.hook +
    MARTES22_DURATIONS.espera +
    MARTES22_DURATIONS.cobro +
    MARTES22_DURATIONS.retoma;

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

      <Audio src={staticFile('audio/martes22_vo.mp3')} />

      <Series>
        <Series.Sequence durationInFrames={MARTES22_DURATIONS.hook}>
          <Beat0HookPapelitosScene durationFrames={MARTES22_DURATIONS.hook} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES22_DURATIONS.espera}>
          <Beat1EsperaScene durationFrames={MARTES22_DURATIONS.espera} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES22_DURATIONS.cobro}>
          <Beat2CobroScene durationFrames={MARTES22_DURATIONS.cobro} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES22_DURATIONS.retoma}>
          <Beat4RetomaScene durationFrames={MARTES22_DURATIONS.retoma} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={MARTES22_DURATIONS.cta}>
          <Beat5CtaLoopScene durationFrames={MARTES22_DURATIONS.cta} />
        </Series.Sequence>
      </Series>

      {/* Early CTA chip appears right after the giant centered hook exits (f34 = 1.13s, < 3s rule) */}
      {globalFrame >= 34 && globalFrame < ctaStartFrame && <EarlyCtaChipDemo />}
      <KineticCaptionBar chunks={CAPTION_CHUNKS} frame={globalFrame} bottomPx={330} />
    </AbsoluteFill>
  );
};
