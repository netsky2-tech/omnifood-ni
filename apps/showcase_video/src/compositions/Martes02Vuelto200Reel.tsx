import React from 'react';
import { AbsoluteFill, Audio, Series, staticFile, useCurrentFrame } from 'remotion';
import { KineticCaptionBar, type CaptionChunk } from '../components/KineticCaptionBar';
import captionsData from '../data/martes02_vuelto_200_captions.json';
import {
  Beat0HookScene,
  Beat1PosScreenScene,
  Beat2ResumenCardScene,
  Beat3BrandCtaScene,
  EarlyCtaChip,
} from '../scenes/martes02_vuelto_200/Martes02Vuelto200Scene';

const CAPTION_CHUNKS: readonly CaptionChunk[] = captionsData.chunks;

/**
 * Martes 02/12 · Pieza 1 (Pivote 100% Digital): "El vuelto de C$200 en diciembre"
 * 5 Ejes: D2 · G4 (diciembre + hora pico) · T2 -> T5 -> T4 -> Otro
 * CTA único: WhatsApp +505 8194 8526 palabra clave "Vuelto"
 * Total: 561 frames (18.70s @ 30fps, 1080x1920)
 */
export const MARTES02_VUELTO200_DURATIONS = {
  hook: 151, // 0.00–5.03s (audio 4.69s + 10f)
  prueba: 180, // 5.03–11.03s (captura real S23 5.97s + audio 4.90s)
  resumen: 152, // 11.03–16.10s (tarjeta T4 guardable + audio 4.66s)
  cta: 78, // 16.10–18.70s (cierre sobrio + loop fade-out 12f)
} as const;

export const Martes02Vuelto200Reel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    MARTES02_VUELTO200_DURATIONS.hook +
    MARTES02_VUELTO200_DURATIONS.prueba +
    MARTES02_VUELTO200_DURATIONS.resumen;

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
      <Series>
        <Series.Sequence durationInFrames={MARTES02_VUELTO200_DURATIONS.hook}>
          <Beat0HookScene />
          <Audio src={staticFile('audio/martes02_1_hook.mp3')} />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES02_VUELTO200_DURATIONS.prueba}>
          <Beat1PosScreenScene />
          <Audio src={staticFile('audio/martes02_2_prueba.mp3')} />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES02_VUELTO200_DURATIONS.resumen}>
          <Beat2ResumenCardScene />
          <Audio src={staticFile('audio/martes02_3_resumen.mp3')} />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES02_VUELTO200_DURATIONS.cta}>
          <Beat3BrandCtaScene />
          <Audio src={staticFile('audio/martes02_4_cta.mp3')} />
        </Series.Sequence>
      </Series>

      {globalFrame >= 12 && globalFrame < ctaStartFrame && <EarlyCtaChip />}
      <KineticCaptionBar chunks={CAPTION_CHUNKS} frame={globalFrame} bottomPx={330} />
    </AbsoluteFill>
  );
};
