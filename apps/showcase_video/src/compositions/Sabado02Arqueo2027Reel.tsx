import React from 'react';
import { AbsoluteFill, Audio, Series, staticFile, useCurrentFrame } from 'remotion';
import { KineticCaptionBar, type CaptionChunk } from '../components/KineticCaptionBar';
import captionsData from '../data/sabado02_arqueo_2027_captions.json';
import {
  Beat0HookArqueoScene,
  Beat1CausaArqueoScene,
  Beat2BilletesScene,
  Beat3CorteZScene,
  Beat4CtaLoopArqueoScene,
  EarlyCtaChipArqueo,
} from '../scenes/sabado02_arqueo_2027/Sabado02ArqueoScene';

const CAPTION_CHUNKS: readonly CaptionChunk[] = captionsData.chunks;

/**
 * Sábado 02/01/2027 · Pieza 3 Semana 10 (D1 · G7 · T2 + S23 Ultra real):
 * Cierre de caja 2027: C$80/día × 360 = C$28.800 + billetes reales + Arqueo Ciego Corte Z-0005 (−C$80.00)
 * Total: 648 frames (21.60s @ 30fps, 1080x1920)
 */
export const SABADO02_DURATIONS = {
  hook: 192, // 0.00–6.40s
  causa: 99, // 6.40–9.70s
  billetes: 96, // 9.70–12.90s
  corteZ: 126, // 12.90–17.10s
  cta: 135, // 17.10–21.60s
} as const;

export const Sabado02Arqueo2027Reel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStart =
    SABADO02_DURATIONS.hook +
    SABADO02_DURATIONS.causa +
    SABADO02_DURATIONS.billetes +
    SABADO02_DURATIONS.corteZ;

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

      <Audio src={staticFile('audio/sabado02_vo.mp3')} />

      <Series>
        <Series.Sequence durationInFrames={SABADO02_DURATIONS.hook}>
          <Beat0HookArqueoScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO02_DURATIONS.causa}>
          <Beat1CausaArqueoScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO02_DURATIONS.billetes}>
          <Beat2BilletesScene durationFrames={SABADO02_DURATIONS.billetes} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO02_DURATIONS.corteZ}>
          <Beat3CorteZScene durationFrames={SABADO02_DURATIONS.corteZ} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO02_DURATIONS.cta}>
          <Beat4CtaLoopArqueoScene durationFrames={SABADO02_DURATIONS.cta} />
        </Series.Sequence>
      </Series>

      {/* Early CTA chip delayed to f34 (1.13s, < 3s rule) so frame 0 has ONE dominant focal point */}
      {globalFrame >= 34 && globalFrame < ctaStart && <EarlyCtaChipArqueo />}
      <KineticCaptionBar chunks={CAPTION_CHUNKS} frame={globalFrame} bottomPx={330} />
    </AbsoluteFill>
  );
};
