import React from 'react';
import { AbsoluteFill, Series, staticFile, useCurrentFrame } from 'remotion';
import {
  Beat0HookCuadernoScene,
  Beat1Paso1CatalogoScene,
  Beat2Paso2CobroScene,
  Beat3Paso3CierreScene,
  Beat4ResumenGuardableScene,
  Beat5BrandCtaScene,
  EarlyCtaChip,
} from '../scenes/sabado12_cuaderno_a_pos/Sabado12CuadernoAPosScene';

/**
 * Domingo 13/12 · Pieza 3: "Cómo pasar del cuaderno a un POS en una tarde"
 * 5 Ejes: D11 · G1 · T1→T2→Cierre · CTA Cambio (WhatsApp +505 8194 8526)
 * 981 frames (32.70s @ 30fps, 1080x1920) con VO es-NI-FedericoNeural (31.66s).
 */
export const SABADO12_CUADERNO_A_POS_DURATIONS = {
  hook: 225, // 0.00–7.50s
  paso1: 120, // 7.50–11.50s
  paso2: 180, // 11.50–17.50s
  paso3: 135, // 17.50–22.00s
  resumen: 75, // 22.00–24.50s
  cta: 246, // 24.50–32.70s
} as const;

export const Sabado12CuadernoAPosReel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    SABADO12_CUADERNO_A_POS_DURATIONS.hook +
    SABADO12_CUADERNO_A_POS_DURATIONS.paso1 +
    SABADO12_CUADERNO_A_POS_DURATIONS.paso2 +
    SABADO12_CUADERNO_A_POS_DURATIONS.paso3 +
    SABADO12_CUADERNO_A_POS_DURATIONS.resumen;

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
        <Series.Sequence durationInFrames={SABADO12_CUADERNO_A_POS_DURATIONS.hook}>
          <Beat0HookCuadernoScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SABADO12_CUADERNO_A_POS_DURATIONS.paso1}>
          <Beat1Paso1CatalogoScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SABADO12_CUADERNO_A_POS_DURATIONS.paso2}>
          <Beat2Paso2CobroScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SABADO12_CUADERNO_A_POS_DURATIONS.paso3}>
          <Beat3Paso3CierreScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SABADO12_CUADERNO_A_POS_DURATIONS.resumen}>
          <Beat4ResumenGuardableScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SABADO12_CUADERNO_A_POS_DURATIONS.cta}>
          <Beat5BrandCtaScene />
        </Series.Sequence>
      </Series>

      {globalFrame >= 10 && globalFrame < ctaStartFrame && <EarlyCtaChip />}
    </AbsoluteFill>
  );
};
