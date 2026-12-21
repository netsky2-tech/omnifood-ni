import React from 'react';
import {
  AbsoluteFill,
  Img,
  OffthreadVideo,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

const PALETTE = {
  bg: '#F6F8FA',
  surface: '#FFFFFF',
  navy: '#00253B',
  navyMid: '#003757',
  emerald: '#00BF81',
  emeraldDarkText: '#001B12',
  amber: '#D97706',
  amberBright: '#F59E0B',
  red: '#DC2626',
  redBright: '#EF4444',
  redSoft: '#FEE2E2',
  grid: '#D8E2EC',
  slate: '#334155',
} as const;

const SAFE = {
  top: 152,
  bottom: 330,
  left: 64,
  right: 120,
} as const;

/** Shared bright sunlit editorial backdrop (winning Sábado 19 DNA + 2:1 isometric grid). */
const BrightEditorialBackdrop: React.FC<{ tint?: 'neutral' | 'emerald' }> = ({
  tint = 'neutral',
}) => {
  const overlayBg =
    tint === 'emerald'
      ? 'linear-gradient(180deg, rgba(236,253,245,0.72) 0%, rgba(246,248,250,0.64) 100%)'
      : 'linear-gradient(180deg, rgba(246,248,250,0.72) 0%, rgba(246,248,250,0.62) 100%)';
  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.bg, overflow: 'hidden' }}>
      <Img
        src={staticFile('images/sabado19_editorial_bg.png')}
        style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.9 }}
      />
      <AbsoluteFill style={{ background: overlayBg }} />
      <svg
        viewBox="0 0 1080 1920"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          opacity: 0.34,
          pointerEvents: 'none',
        }}
      >
        {Array.from({ length: 14 }).map((_, i) => {
          const y = 760 + i * 90;
          return (
            <React.Fragment key={i}>
              <line x1={-80} y1={y} x2={1160} y2={y - 620} stroke={PALETTE.grid} strokeWidth={2} />
              <line x1={-80} y1={y - 620} x2={1160} y2={y} stroke={PALETTE.grid} strokeWidth={2} />
            </React.Fragment>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};

/** Persistent early CTA chip (enters at f34 = 1.13s so frame === 0 has ONE dominant focal point). */
export const EarlyCtaChipKardex: React.FC = () => (
  <div
    style={{
      position: 'absolute',
      top: SAFE.top,
      left: SAFE.left,
      right: SAFE.right,
      zIndex: 45,
      display: 'flex',
      justifyContent: 'center',
      pointerEvents: 'none',
    }}
  >
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 12,
        padding: '11px 24px',
        borderRadius: 999,
        backgroundColor: 'rgba(0, 37, 59, 0.94)',
        border: `2px solid ${PALETTE.emerald}`,
        boxShadow: '0 10px 26px rgba(0, 37, 59, 0.28)',
      }}
    >
      <span
        style={{
          width: 11,
          height: 11,
          borderRadius: 999,
          backgroundColor: PALETTE.emerald,
          display: 'inline-block',
        }}
      />
      <span
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 23,
          fontWeight: 800,
          letterSpacing: '0.04em',
          color: '#FFFFFF',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        WHATSAPP · KARDEX · 8194 8526
      </span>
    </div>
  </div>
);

interface PhysicalClipBeatProps {
  src: string;
  durationFrames: number;
  headline: string;
  stepLabel?: string;
  accentColor?: string;
  badgeText?: string;
  startScale?: number;
  endScale?: number;
  children?: React.ReactNode;
}

/**
 * Full-bleed refined physical clip beat with ZERO fade-in at frame 0 of each cut,
 * subtle natural push-in, and ONLY top/bottom vignette scrims so the center stays tack-sharp.
 */
const PhysicalClipBeat: React.FC<PhysicalClipBeatProps> = ({
  src,
  durationFrames,
  headline,
  stepLabel,
  accentColor = PALETTE.emerald,
  badgeText,
  startScale = 1.0,
  endScale = 1.035,
  children,
}) => {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, durationFrames], [startScale, endScale], {
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.navy, overflow: 'hidden' }}>
      <OffthreadVideo
        src={staticFile(src)}
        muted
        volume={0}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
        }}
      />

      {/* Top vignette only (protects Early CTA chip + headline legibility) */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 410,
          background:
            'linear-gradient(180deg, rgba(0,25,42,0.86) 0%, rgba(0,25,42,0.48) 58%, rgba(0,25,42,0) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Bottom vignette only (protects Live HUD + KineticCaptionBar WCAG contrast) */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 520,
          background:
            'linear-gradient(0deg, rgba(0,25,42,0.88) 0%, rgba(0,25,42,0.54) 56%, rgba(0,25,42,0) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Step Header inside safe zone below EarlyCtaChipKardex (instant opacity: 1) */}
      <div
        style={{
          position: 'absolute',
          top: 222,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 7,
          pointerEvents: 'none',
        }}
      >
        {stepLabel && (
          <div
            style={{
              padding: '6px 18px',
              borderRadius: 999,
              backgroundColor: accentColor,
              color: PALETTE.emeraldDarkText,
              fontFamily: 'Inter, sans-serif',
              fontSize: 20,
              fontWeight: 900,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              boxShadow: '0 6px 18px rgba(0,0,0,0.22)',
            }}
          >
            {stepLabel}
          </div>
        )}
        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 40,
            fontWeight: 900,
            lineHeight: 1.08,
            color: '#FFFFFF',
            textAlign: 'center',
            textShadow: '0 4px 18px rgba(0,0,0,0.55)',
            letterSpacing: '-0.02em',
          }}
        >
          {headline}
        </div>
        {badgeText && (
          <span
            style={{
              marginTop: 2,
              padding: '3px 13px',
              borderRadius: 999,
              backgroundColor: 'rgba(0, 37, 59, 0.78)',
              border: '1px solid rgba(255,255,255,0.28)',
              color: 'rgba(255,255,255,0.92)',
              fontFamily: 'Inter, sans-serif',
              fontSize: 17,
              fontWeight: 600,
              letterSpacing: '0.02em',
            }}
          >
            {badgeText}
          </span>
        )}
      </div>

      {children}
    </AbsoluteFill>
  );
};

/**
 * Beat 0 — Giant centered 3-line scroll-stopping hook at frame === 0 (ZERO fade-in, single focal point),
 * sweeping out cleanly at f28–f36 right into the live count HUD + EarlyCtaChipKardex.
 */
export const Beat0HookConteoScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const scale = interpolate(frame, [0, durationFrames], [1.0, 1.05], {
    extrapolateRight: 'clamp',
  });

  const hookExit = interpolate(frame, [28, 36], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const hookScale = interpolate(frame, [28, 36], [1, 1.1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const hudActive = frame >= 36;
  const hudPop = spring({
    frame: Math.max(0, frame - 36),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });

  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.navy, overflow: 'hidden' }}>
      <OffthreadVideo
        src={staticFile('clips/martes29/beat0_conteo.mp4')}
        muted
        volume={0}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
        }}
      />

      {/* Stronger scrim only while giant centered hook is on screen */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundColor: 'rgba(0, 25, 42, 0.56)',
          opacity: hookExit,
          pointerEvents: 'none',
        }}
      />

      {/* Top/bottom vignettes after hook exits */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 360,
          background:
            'linear-gradient(180deg, rgba(0,25,42,0.82) 0%, rgba(0,25,42,0.40) 58%, rgba(0,25,42,0) 100%)',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 500,
          background:
            'linear-gradient(0deg, rgba(0,25,42,0.88) 0%, rgba(0,25,42,0.54) 56%, rgba(0,25,42,0) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Giant centered 3-line scroll-stopping hook at frame === 0 (ZERO fade-in) */}
      {hookExit > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            paddingLeft: SAFE.left,
            paddingRight: SAFE.right,
            paddingBottom: 140,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            opacity: hookExit,
            transform: `scale(${hookScale})`,
            pointerEvents: 'none',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              padding: '10px 26px',
              borderRadius: 999,
              backgroundColor: PALETTE.amberBright,
              color: '#111827',
              fontFamily: 'Inter, sans-serif',
              fontSize: 28,
              fontWeight: 900,
              letterSpacing: '0.06em',
              boxShadow: '0 12px 28px rgba(0,0,0,0.38)',
            }}
          >
            INVENTARIO FÍSICO 31/12
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 78,
              fontWeight: 900,
              lineHeight: 0.98,
              color: '#FFFFFF',
              letterSpacing: '-0.03em',
              textShadow: '0 8px 28px rgba(0,0,0,0.68)',
            }}
          >
            ¿CUADRA
            <br />
            TU BODEGA?
          </div>
          <div
            style={{
              marginTop: 6,
              padding: '12px 26px',
              borderRadius: 18,
              backgroundColor: 'rgba(220, 38, 38, 0.95)',
              border: '2px solid #FFFFFF',
              color: '#FFFFFF',
              fontFamily: 'Inter, sans-serif',
              fontSize: 30,
              fontWeight: 900,
              fontVariantNumeric: 'tabular-nums',
              boxShadow: '0 14px 32px rgba(0,0,0,0.42)',
            }}
          >
            Sistema: 9 vs. Físico: 7
          </div>
        </div>
      )}

      {/* Post-hook live count HUD (appears cleanly at f36) */}
      {hudActive && (
        <div
          style={{
            position: 'absolute',
            bottom: 438,
            left: SAFE.left,
            right: SAFE.right,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '12px 22px',
              borderRadius: 18,
              backgroundColor: 'rgba(0, 37, 59, 0.94)',
              border: `2px solid ${PALETTE.redBright}`,
              color: '#FFFFFF',
              fontFamily: 'Inter, sans-serif',
              fontSize: 22,
              fontWeight: 900,
              fontVariantNumeric: 'tabular-nums',
              boxShadow: '0 12px 28px rgba(0,0,0,0.34)',
              transform: `scale(${interpolate(hudPop, [0, 1], [0.88, 1])})`,
              textAlign: 'center',
            }}
          >
            <span
              style={{
                width: 11,
                height: 11,
                borderRadius: 999,
                backgroundColor: PALETTE.redBright,
                display: 'inline-block',
              }}
            />
            <span>CONTEO · Agua 500ml · 9 vs. 7</span>
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};

/**
 * Beat 1 — Full-bleed close-up of notebook writing red "-2" and circling it.
 * Live HUD flips amber -> red synced to when the red circle completes (~f68).
 */
export const Beat1DiferenciaScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const circled = frame >= 68;
  const pop = spring({
    frame: Math.max(0, frame - 68),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });
  const hudScale = circled ? interpolate(pop, [0, 1], [0.88, 1]) : 1;

  return (
    <PhysicalClipBeat
      src="clips/martes29/beat1_diferencia.mp4"
      durationFrames={durationFrames}
      stepLabel="1 · MERMA SIN REGISTRO"
      headline="Cada salida que no anotás"
      accentColor={PALETTE.amberBright}
      badgeText="Hoja física de conteo · ejemplo"
      startScale={1.0}
      endScale={1.04}
    >
      <div
        style={{
          position: 'absolute',
          bottom: 438,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 24px',
            borderRadius: 18,
            backgroundColor: circled ? PALETTE.red : 'rgba(0, 37, 59, 0.94)',
            border: `2px solid ${circled ? '#FFFFFF' : PALETTE.amberBright}`,
            color: '#FFFFFF',
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 900,
            fontVariantNumeric: 'tabular-nums',
            boxShadow: circled
              ? '0 14px 32px rgba(220, 38, 38, 0.42)'
              : '0 12px 28px rgba(0,0,0,0.34)',
            transform: `scale(${hudScale})`,
            textAlign: 'center',
          }}
        >
          <span>{circled ? '⚠' : '✎'}</span>
          <span>
            {circled
              ? 'DIFERENCIA: −2 · SIN REGISTRO'
              : 'Revisando diferencia en hoja...'}
          </span>
        </div>
      </div>
    </PhysicalClipBeat>
  );
};

/**
 * Beat 2 — Bright editorial backdrop with 2-stage interactive legal cards
 * (Ley 822 art. 44 / Reglamento art. 33). Stage 2 pops at f62 (~2.07s).
 */
export const Beat2NormaInventarioScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const showSecond = frame >= 62;
  const popSecond = spring({
    frame: Math.max(0, frame - 62),
    fps,
    config: { damping: 13, stiffness: 210, mass: 0.7 },
  });

  return (
    <AbsoluteFill>
      <BrightEditorialBackdrop />
      <div
        style={{
          position: 'absolute',
          top: 242,
          left: SAFE.left,
          right: SAFE.right,
          bottom: SAFE.bottom + 120,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 26,
        }}
      >
        <div
          style={{
            padding: '8px 22px',
            borderRadius: 999,
            backgroundColor: PALETTE.redSoft,
            border: `2px solid ${PALETTE.redBright}`,
            color: '#991B1B',
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 900,
            letterSpacing: '0.05em',
          }}
        >
          CIERRE ANUAL · NICARAGUA
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 50,
            fontWeight: 900,
            color: PALETTE.navy,
            textAlign: 'center',
            lineHeight: 1.06,
            letterSpacing: '-0.025em',
          }}
        >
          Ley 822: lo que exige
          <br />
          <span style={{ color: '#047857' }}>tu inventario físico</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 22, width: '100%' }}>
          <div
            style={{
              padding: '30px 28px',
              borderRadius: 26,
              backgroundColor: !showSecond ? '#ECFDF5' : '#FFFFFF',
              border: `${!showSecond ? 4 : 2.5}px solid ${PALETTE.emerald}`,
              boxShadow: !showSecond
                ? '0 20px 42px rgba(0, 191, 129, 0.24)'
                : '0 10px 24px rgba(0,37,59,0.08)',
              transform: `scale(${!showSecond ? 1.03 : 0.98})`,
              opacity: !showSecond ? 1 : 0.88,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 31, fontWeight: 900, color: '#047857' }}>
                ✓ Listas firmadas
              </span>
              <span
                style={{
                  padding: '5px 14px',
                  borderRadius: 999,
                  backgroundColor: PALETTE.emerald,
                  color: PALETTE.emeraldDarkText,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 18,
                  fontWeight: 900,
                  whiteSpace: 'nowrap',
                }}
              >
                REGL. ART. 33
              </span>
            </div>
            <div
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 28,
                fontWeight: 600,
                color: PALETTE.navy,
                marginTop: 10,
                lineHeight: 1.25,
              }}
            >
              Fechadas y firmadas por página por quienes contaron.
            </div>
          </div>

          <div
            style={{
              padding: '30px 28px',
              borderRadius: 26,
              backgroundColor: showSecond ? '#FFFBEB' : '#FFFFFF',
              border: `${showSecond ? 4 : 2.5}px solid ${PALETTE.amberBright}`,
              boxShadow: showSecond
                ? '0 20px 42px rgba(245, 158, 11, 0.26)'
                : '0 10px 24px rgba(0,37,59,0.08)',
              transform: `scale(${showSecond ? 0.98 + 0.05 * popSecond : 0.97})`,
              opacity: showSecond ? 1 : 0.8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 31, fontWeight: 900, color: '#B45309' }}>
                ⚖ Valuación de cierre
              </span>
              <span
                style={{
                  padding: '5px 14px',
                  borderRadius: 999,
                  backgroundColor: PALETTE.amberBright,
                  color: '#111827',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 18,
                  fontWeight: 900,
                  whiteSpace: 'nowrap',
                }}
              >
                LEY 822 ART. 44
              </span>
            </div>
            <div
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 28,
                fontWeight: 600,
                color: PALETTE.navy,
                marginTop: 10,
                lineHeight: 1.25,
              }}
            >
              Al menor entre costo o precio de mercado.
            </div>
          </div>
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 21,
            fontWeight: 700,
            color: PALETTE.slate,
            textAlign: 'center',
          }}
        >
          Validá siempre criterios tributarios con tu contador
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 3 — Full-bleed refined iPad Pro Kardex clip (Safari IP bar cropped out cleanly)
 * with live HUD flipping mid-beat at f48 from navy -> emerald.
 */
export const Beat3IpadKardexScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const traced = frame >= 48;
  const pop = spring({
    frame: Math.max(0, frame - 48),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });
  const hudScale = traced ? interpolate(pop, [0, 1], [0.9, 1]) : 1;

  return (
    <PhysicalClipBeat
      src="clips/martes29/beat3_ipad_kardex.mp4"
      durationFrames={durationFrames}
      stepLabel="2 · KARDEX EN VIVO"
      headline="Cada ajuste con responsable"
      accentColor={PALETTE.emerald}
      badgeText="Pantalla real · negocio de ejemplo"
      startScale={1.0}
      endScale={1.035}
    >
      <div
        style={{
          position: 'absolute',
          bottom: 438,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 22px',
            borderRadius: 18,
            backgroundColor: traced ? PALETTE.emerald : 'rgba(0, 37, 59, 0.94)',
            color: traced ? PALETTE.emeraldDarkText : '#FFFFFF',
            border: `2px solid ${traced ? '#FFFFFF' : PALETTE.emerald}`,
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 900,
            fontVariantNumeric: 'tabular-nums',
            boxShadow: '0 12px 28px rgba(0,0,0,0.34)',
            transform: `scale(${hudScale})`,
            textAlign: 'center',
          }}
        >
          <span>{traced ? '✓' : '↺'}</span>
          <span>
            {traced
              ? 'TRAZABILIDAD POR RESPONSABLE'
              : 'KARDEX · Entradas · Salidas · Ajustes'}
          </span>
        </div>
      </div>
    </PhysicalClipBeat>
  );
};

/**
 * Beat 4 — Bright sunlit editorial closing CTA card with mid-beat color flip at f68
 * and seamless 10-frame crossfade loop back to Beat 0 frame 0.
 */
export const Beat4CtaLoopKardexScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardIn = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 180, mass: 0.7 },
  });
  const flipped = frame >= 68;
  const highlightPop = spring({
    frame: Math.max(0, frame - 68),
    fps,
    config: { damping: 12, stiffness: 220, mass: 0.7 },
  });
  const ctaPulse = flipped
    ? interpolate(highlightPop, [0, 1], [1.0, 1.045])
    : interpolate(Math.sin(frame * 0.22), [-1, 1], [1.0, 1.02]);

  const loopFade = interpolate(frame, [durationFrames - 10, durationFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <BrightEditorialBackdrop tint="emerald" />

      <div
        style={{
          position: 'absolute',
          top: 228,
          bottom: 430,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 24,
          transform: `scale(${interpolate(cardIn, [0, 1], [0.96, 1])})`,
        }}
      >
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: 28,
            padding: '22px 36px',
            border: '2px solid rgba(0, 55, 87, 0.08)',
            boxShadow: '0 18px 42px rgba(0, 37, 59, 0.14)',
          }}
        >
          <Img
            src={staticFile('logo.png')}
            style={{ height: 84, width: 'auto', objectFit: 'contain' }}
          />
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 50,
            fontWeight: 900,
            lineHeight: 1.08,
            color: PALETTE.navy,
            textAlign: 'center',
            letterSpacing: '-0.025em',
          }}
        >
          Cerrá el año con
          <br />
          inventario exacto
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 700,
            color: PALETTE.slate,
            textAlign: 'center',
            letterSpacing: '0.01em',
          }}
        >
          Pulperías · Cafeterías · Comedores · Tiendas · Nicaragua
        </div>

        <div
          style={{
            width: '100%',
            padding: '28px 26px',
            borderRadius: 26,
            backgroundColor: flipped ? PALETTE.navyMid : PALETTE.emerald,
            color: flipped ? '#FFFFFF' : PALETTE.emeraldDarkText,
            textAlign: 'center',
            boxShadow: '0 18px 42px rgba(0, 37, 59, 0.28)',
            border: `3px solid ${flipped ? PALETTE.emerald : '#FFFFFF'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            transform: `scale(${ctaPulse})`,
          }}
        >
          <span
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 28,
              fontWeight: 800,
              letterSpacing: '0.02em',
              color: flipped ? PALETTE.emerald : PALETTE.emeraldDarkText,
            }}
          >
            Escribí Kardex al WhatsApp
          </span>
          <span
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 54,
              fontWeight: 900,
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '-0.01em',
            }}
          >
            +505 8194 8526
          </span>
        </div>

        <div
          style={{
            padding: '10px 22px',
            borderRadius: 999,
            backgroundColor: PALETTE.navyMid,
            color: '#FFFFFF',
            fontFamily: 'Inter, sans-serif',
            fontSize: 24,
            fontWeight: 700,
            textAlign: 'center',
            boxShadow: '0 10px 24px rgba(0, 37, 59, 0.18)',
          }}
        >
          Demo guiada personalizada con tu catálogo
        </div>
      </div>

      {/* Seamless loop crossfade back to Beat 0 frame 0 */}
      {loopFade > 0 && (
        <AbsoluteFill style={{ opacity: loopFade }}>
          <Img
            src={staticFile('clips/martes29/beat0_conteo_f0.jpg')}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
