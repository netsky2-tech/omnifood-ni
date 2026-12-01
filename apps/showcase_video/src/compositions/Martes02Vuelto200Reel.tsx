import React from 'react';
import { AbsoluteFill, Series } from 'remotion';
import {
  Beat0CounterOpenScene,
  Beat1PosScreenScene,
  Beat2PalmCoinsScene,
  Beat3BrandCtaScene,
} from '../scenes/martes02_vuelto_200/Martes02Vuelto200Scene';

/**
 * Semana · Martes 02/12 · Pieza 1: "El vuelto de C$200"
 * 5 Ejes: D2 · G4 · T1 -> T5 -> T1 -> Otro · CTA: WhatsApp "Vuelto" al 8194 8526
 * Total: 450 frames (15.0s @ 30fps, 1080x1920)
 */
export const MARTES02_VUELTO200_DURATIONS = {
  counterOpen: 90, // 0–3s
  posScreen: 180, // 3–9s
  palmCoins: 120, // 9–13s
  brandCta: 60, // 13–15s
} as const;

export const Martes02Vuelto200Reel: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: '#00253B' }}>
      <Series>
        <Series.Sequence durationInFrames={MARTES02_VUELTO200_DURATIONS.counterOpen}>
          <Beat0CounterOpenScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES02_VUELTO200_DURATIONS.posScreen}>
          <Beat1PosScreenScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES02_VUELTO200_DURATIONS.palmCoins}>
          <Beat2PalmCoinsScene />
        </Series.Sequence>

        <Series.Sequence durationInFrames={MARTES02_VUELTO200_DURATIONS.brandCta}>
          <Beat3BrandCtaScene />
        </Series.Sequence>
      </Series>
    </AbsoluteFill>
  );
};
