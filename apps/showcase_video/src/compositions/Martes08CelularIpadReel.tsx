import React from 'react';
import { AbsoluteFill, Series, staticFile, useCurrentFrame } from 'remotion';
import {
  Beat0HookScene,
  Beat1CobroS23Scene,
  Beat2IpadPanelScene,
  Beat3VerticalesScene,
  Beat4BrandCtaScene,
  EarlyCtaChip,
} from '../scenes/martes08_celular_ipad/Martes08CelularIpadScene';

/**
 * Martes 08/12 · Pieza 1: "Cobrás en tu celular, lo ves en tu iPad"
 * 5 Ejes: D13 · G5 · T2→T1→T4 · CTA Panel (WhatsApp +505 8194 8526)
 * 630 frames (21.00s @ 30fps, 1080x1920) con VO es-NI-FedericoNeural (20.09s).
 */
export const MARTES08_CELULAR_IPAD_DURATIONS = {
  hook: 90, // 0.00–3.00s
  cobro: 150, // 3.00–8.00s
  panel: 165, // 8.00–13.50s
  verticales: 180, // 13.50–19.50s
  cta: 159, // 19.50–24.80s (total 744f @ 30fps, VO 23.76s + 1.04s margen)
} as const;

export const Martes08CelularIpadReel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    MARTES08_CELULAR_IPAD_DURATIONS.hook +
    MARTES08_CELULAR_IPAD_DURATIONS.cobro +
    MARTES08_CELULAR_IPAD_DURATIONS.panel +
    MARTES08_CELULAR_IPAD_DURATIONS.verticales;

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
        <Series.Sequence durationInFrames={MARTES08_CELULAR_IPAD_DURATIONS.hook}>
          <Beat0HookScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES08_CELULAR_IPAD_DURATIONS.cobro}>
          <Beat1CobroS23Scene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES08_CELULAR_IPAD_DURATIONS.panel}>
          <Beat2IpadPanelScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES08_CELULAR_IPAD_DURATIONS.verticales}>
          <Beat3VerticalesScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES08_CELULAR_IPAD_DURATIONS.cta}>
          <Beat4BrandCtaScene />
        </Series.Sequence>
      </Series>

      {globalFrame >= 10 && globalFrame < ctaStartFrame && <EarlyCtaChip />}
    </AbsoluteFill>
  );
};
