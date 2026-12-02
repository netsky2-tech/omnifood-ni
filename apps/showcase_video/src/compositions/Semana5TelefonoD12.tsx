import React from 'react';
import { AbsoluteFill, Audio, Series, staticFile, useCurrentFrame } from 'remotion';
import { KineticCaptionBar, type CaptionChunk } from '../components/KineticCaptionBar';
import captionsData from '../data/semana5_jueves26_captions.json';
import {
  Beat0HookScene,
  Beat1ContrasteScene,
  Beat2PruebaScene,
  Beat3CtaScene,
  EarlyCtaChip,
} from '../scenes/semana5_telefono_d12/Semana5TelefonoD12Scene';

const CAPTION_CHUNKS: readonly CaptionChunk[] = captionsData.chunks;

/**
 * Semana 5 · Jueves 26/11 (Plan B Digital) · D12 ("¿Sirve en el teléfono que ya tengo?")
 * 5 Ejes: D12 (libre) · G1 · T2 + T4 + T5 breve post-8s + T2 · CTA: DEMO
 * Total: 520 frames (17.33s @ 30fps)
 * Audio clips medidos con ffprobe (silencio recortado):
 *   - Beat 0 Hook:      3.096s (93f)  -> 102 frames
 *   - Beat 1 Contraste: 4.344s (131f) -> 141 frames
 *   - Beat 2 Prueba:    6.312s (190f) -> 201 frames
 *   - Beat 3 CTA:       1.800s (54f)  -> 76 frames
 */
export const SEMANA5_D12_DURATIONS = {
  hook: 102,
  contraste: 141,
  prueba: 201,
  cta: 76,
} as const;

export const Semana5TelefonoD12: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    SEMANA5_D12_DURATIONS.hook +
    SEMANA5_D12_DURATIONS.contraste +
    SEMANA5_D12_DURATIONS.prueba;

  return (
    <AbsoluteFill style={{ backgroundColor: '#00253B' }}>
      <Series>
        <Series.Sequence durationInFrames={SEMANA5_D12_DURATIONS.hook}>
          <Beat0HookScene />
          <Audio src={staticFile('audio/jueves26_1_hook.mp3')} />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SEMANA5_D12_DURATIONS.contraste}>
          <Beat1ContrasteScene />
          <Audio src={staticFile('audio/jueves26_2_contraste.mp3')} />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SEMANA5_D12_DURATIONS.prueba}>
          <Beat2PruebaScene />
          <Audio src={staticFile('audio/jueves26_3_prueba.mp3')} />
        </Series.Sequence>

        <Series.Sequence durationInFrames={SEMANA5_D12_DURATIONS.cta}>
          <Beat3CtaScene />
          <Audio src={staticFile('audio/jueves26_4_cta.mp3')} />
        </Series.Sequence>
      </Series>

      {/* R9: Early CTA chip visible before 3s (from f48 = 1.6s) until Beat 3 */}
      <EarlyCtaChip globalFrame={globalFrame} hideAfterFrame={ctaStartFrame} />

      {/* R6: Word-level kinetic captions aligned via WhisperX */}
      <KineticCaptionBar chunks={CAPTION_CHUNKS} frame={globalFrame} bottomPx={326} />
    </AbsoluteFill>
  );
};
