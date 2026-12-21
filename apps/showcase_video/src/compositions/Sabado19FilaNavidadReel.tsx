import React from 'react';
import { AbsoluteFill, Audio, Series, staticFile, useCurrentFrame } from 'remotion';
import { KineticCaptionBar, type CaptionChunk } from '../components/KineticCaptionBar';
import captionsData from '../data/sabado19_fila_navidad_captions.json';
import {
  Beat0HookFilaScene,
  Beat1DolorFilaScene,
  Beat2CambioFilaScene,
  Beat3PruebaS23Scene,
  Beat4VerticalesScene,
  Beat5CtaLoopFilaScene,
  EarlyCtaChipRapido,
} from '../scenes/sabado19_fila_navidad/Sabado19FilaNavidadScene';

const CAPTION_CHUNKS: readonly CaptionChunk[] = captionsData.chunks;

/**
 * Sábado 19/12 · Pieza 3 Semana 8 (reemplazo 100% digital + clip real S23):
 * "45 segundos por cobro en sábado navideño: así se despeja la fila en 3 toques"
 * 5 Ejes: D6 (nuevo par con T3) · G7 · T3 (isométrico SVG 2:1) -> clip real S23 -> T4 -> bucle f0
 * CTA único: WhatsApp +505 8194 8526 palabra clave "Rapido"
 * Total: 520 frames (17.33s @ 30fps, 1080x1920)
 */
export const SABADO19_FILA_DURATIONS = {
  hook: 135, // 0.00–4.50s (reset visual f45–f60, 0:45 exacto, 4 min 30 s)
  dolor: 45, // 4.50–6.00s (zoom papel/manual 6×45s = 4 min 30 s)
  cambio: 74, // 6.00–8.47s (3 toques 0:12, 6×12s = 1 min 12 s, ahorrás 3 min 18 s)
  prueba: 98, // 8.47–11.73s (clip real S23 completo: COBRAR -> C$ 500 -> Vuelto C$ 300.00)
  verticales: 70, // 11.73–14.07s (2x2 verticales + Nicaragua)
  cta: 98, // 14.07–17.33s (CTA Rapido + crossfade limpio a f0)
} as const;

export const Sabado19FilaNavidadReel: React.FC = () => {
  const globalFrame = useCurrentFrame();
  const ctaStartFrame =
    SABADO19_FILA_DURATIONS.hook +
    SABADO19_FILA_DURATIONS.dolor +
    SABADO19_FILA_DURATIONS.cambio +
    SABADO19_FILA_DURATIONS.prueba +
    SABADO19_FILA_DURATIONS.verticales;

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

      <Audio src={staticFile('audio/sabado19_vo.mp3')} />

      <Series>
        <Series.Sequence durationInFrames={SABADO19_FILA_DURATIONS.hook}>
          <Beat0HookFilaScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO19_FILA_DURATIONS.dolor}>
          <Beat1DolorFilaScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO19_FILA_DURATIONS.cambio}>
          <Beat2CambioFilaScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO19_FILA_DURATIONS.prueba}>
          <Beat3PruebaS23Scene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO19_FILA_DURATIONS.verticales}>
          <Beat4VerticalesScene />
        </Series.Sequence>
        <Series.Sequence durationInFrames={SABADO19_FILA_DURATIONS.cta}>
          <Beat5CtaLoopFilaScene durationFrames={SABADO19_FILA_DURATIONS.cta} />
        </Series.Sequence>
      </Series>

      {globalFrame < ctaStartFrame && <EarlyCtaChipRapido />}
      <KineticCaptionBar chunks={CAPTION_CHUNKS} frame={globalFrame} bottomPx={330} />
    </AbsoluteFill>
  );
};
