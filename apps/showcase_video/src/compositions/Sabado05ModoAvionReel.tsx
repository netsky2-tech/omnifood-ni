import React from 'react';
import { AbsoluteFill, Series, staticFile, useCurrentFrame } from 'remotion';
import {
  Beat0HookScene,
  Beat1OfflineSaleScene,
  Beat2ResumenScene,
  Beat3BrandCtaScene,
  EarlyCtaChip,
} from '../scenes/sabado05_modo_avion/Sabado05ModoAvionScene';

/**
 * Sábado 05/12 · Pieza 3: "Modo avión"
 * 5 Ejes: D3 · G4 · T1→T5→T2 · CTA Offline (WhatsApp +505 8194 8526)
 * 550 frames (18.33s @ 30fps, 1080x1920). Sin voz ni subtítulos automáticos (R6).
 */
export const SABADO05_MODO_AVION_DURATIONS = {
  hook: 150, // 0.00–5.00s (match cut: catálogo → modo avión → mismo catálogo)
  prueba: 250, // 5.00–13.33s
  resumen: 90, // 13.33–16.33s
  cta: 60, // 16.33–18.33s
} as const;

export const Sabado05ModoAvionReel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    SABADO05_MODO_AVION_DURATIONS.hook +
    SABADO05_MODO_AVION_DURATIONS.prueba +
    SABADO05_MODO_AVION_DURATIONS.resumen;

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
        <Series.Sequence durationInFrames={SABADO05_MODO_AVION_DURATIONS.hook}>
          <Beat0HookScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SABADO05_MODO_AVION_DURATIONS.prueba}>
          <Beat1OfflineSaleScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SABADO05_MODO_AVION_DURATIONS.resumen}>
          <Beat2ResumenScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SABADO05_MODO_AVION_DURATIONS.cta}>
          <Beat3BrandCtaScene />
        </Series.Sequence>
      </Series>

      {globalFrame >= 12 && globalFrame < ctaStartFrame && <EarlyCtaChip />}
    </AbsoluteFill>
  );
};
