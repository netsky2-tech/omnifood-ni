import React from 'react';
import { AbsoluteFill, Audio, Series, staticFile, useCurrentFrame } from 'remotion';
import { KineticCaptionBar, type CaptionChunk } from '../components/KineticCaptionBar';
import captionsData from '../data/semana5_sabado28_captions.json';
import {
  Beat0HookD8Scene,
  Beat1MultiplicacionD8Scene,
  Beat2GraficoT3Scene,
  Beat3CtaD8Scene,
  EarlyCtaChipD8,
} from '../scenes/semana5_roi_d8/Semana5RoiD8Scene';

const CAPTION_CHUNKS: readonly CaptionChunk[] = captionsData.chunks;

/**
 * Semana 5 · Sábado 28/11 · D8 ("No sé cuánto cuesta el sistema ni cuándo se paga solo")
 * 5 Ejes: D8 (libre) · G3 (Aritmética concreta) · T2 + T3 (gráfico vectorial limpio) · CTA: DEMO
 * Estrategia: Opción B (sin precio fijo en el reel; planes + demo personalizada al comentar DEMO)
 * Total: 500 frames (16.67s @ 30fps)
 * Audio clips medidos con ffprobe (silencio recortado):
 *   - Beat 0 Hook:           3.960s (119f) -> 128 frames
 *   - Beat 1 Multiplicación: 3.816s (115f) -> 125 frames
 *   - Beat 2 Gráfico T3:     4.272s (129f) -> 140 frames
 *   - Beat 3 CTA:            2.928s (88f)  -> 107 frames
 */
export const SEMANA5_D8_DURATIONS = {
  hook: 128,
  multiplicacion: 125,
  grafico: 140,
  cta: 107,
} as const;

export const Semana5RoiD8: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    SEMANA5_D8_DURATIONS.hook +
    SEMANA5_D8_DURATIONS.multiplicacion +
    SEMANA5_D8_DURATIONS.grafico;

  return (
    <AbsoluteFill style={{ backgroundColor: '#00253B' }}>
      <Series>
        <Series.Sequence durationInFrames={SEMANA5_D8_DURATIONS.hook}>
          <Beat0HookD8Scene />
          <Audio src={staticFile('audio/sabado28_1_hook.mp3')} />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SEMANA5_D8_DURATIONS.multiplicacion}>
          <Beat1MultiplicacionD8Scene />
          <Audio src={staticFile('audio/sabado28_2_multiplicacion.mp3')} />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SEMANA5_D8_DURATIONS.grafico}>
          <Beat2GraficoT3Scene />
          <Audio src={staticFile('audio/sabado28_3_grafico.mp3')} />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SEMANA5_D8_DURATIONS.cta}>
          <Beat3CtaD8Scene />
          <Audio src={staticFile('audio/sabado28_4_cta.mp3')} />
        </Series.Sequence>
      </Series>

      {/* R9: Early CTA chip visible before 3s (from f44 = 1.47s) until Beat 3 */}
      <EarlyCtaChipD8 globalFrame={globalFrame} hideAfterFrame={ctaStartFrame} />

      {/* R6: Word-level kinetic captions aligned via WhisperX (proofread) */}
      <KineticCaptionBar chunks={CAPTION_CHUNKS} frame={globalFrame} bottomPx={326} />
    </AbsoluteFill>
  );
};
