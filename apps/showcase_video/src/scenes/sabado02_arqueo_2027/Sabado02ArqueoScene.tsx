import React from 'react';
import {
  AbsoluteFill,
  Img,
  Loop,
  OffthreadVideo,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

const PALETTE = {
  bg: '#F6F8FA',
  navy: '#00253B',
  navyMid: '#003757',
  emerald: '#00BF81',
  emeraldDarkText: '#001B12',
  red: '#DC2626',
  redSoft: '#FEE2E2',
  redBright: '#EF4444',
  amberBright: '#F59E0B',
  grid: '#D8E2EC',
  slate: '#334155',
} as const;

const SAFE = { top: 152, bottom: 330, left: 64, right: 120 } as const;

const BrightBackdrop: React.FC<{ tint?: 'neutral' | 'red' | 'emerald' }> = ({
  tint = 'neutral',
}) => {
  const overlayBg =
    tint === 'red'
      ? 'linear-gradient(180deg, rgba(254,242,242,0.72) 0%, rgba(246,248,250,0.68) 100%)'
      : tint === 'emerald'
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

export const EarlyCtaChipArqueo: React.FC = () => (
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
      <span style={{ width: 11, height: 11, borderRadius: 999, backgroundColor: PALETTE.emerald }} />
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
        WHATSAPP · ARQUEO · 8194 8526
      </span>
    </div>
  </div>
);

interface PhysicalClipBeatProps {
  src: string;
  durationFrames: number;
  headline: string;
  stepLabel: string;
  accentColor: string;
  badgeText?: string;
  startScale?: number;
  endScale?: number;
  children?: React.ReactNode;
}

const PhysicalClipBeat: React.FC<PhysicalClipBeatProps> = ({
  src,
  durationFrames,
  headline,
  stepLabel,
  accentColor,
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

/** Beat 0 — Zero fade-in at f0, single giant focal card (−C$28.800), mid-beat reset at f48 & f118. */
export const Beat0HookArqueoScene: React.FC<{ staticLoopPose?: boolean }> = ({
  staticLoopPose = false,
}) => {
  const rawFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = staticLoopPose ? 0 : rawFrame;

  const resetPulse = staticLoopPose
    ? 1
    : interpolate(frame, [45, 53, 66, 114, 122, 134], [1, 1.08, 1, 1, 1.05, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
  const badgePop = staticLoopPose
    ? 1
    : spring({ frame: Math.max(0, frame - 48), fps, config: { damping: 12, stiffness: 220 } });

  return (
    <AbsoluteFill style={{ backgroundColor: '#001524', overflow: 'hidden' }}>
      <Loop durationInFrames={102}>
        <OffthreadVideo
          src={staticFile('clips/sabado02/beat2_billetes.mp4')}
          muted
          volume={0}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: `scale(${staticLoopPose ? 1 : interpolate(frame, [0, 192], [1.0, 1.06], { extrapolateRight: 'clamp' })})`,
          }}
        />
      </Loop>
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(0,21,36,0.72) 0%, rgba(0,21,36,0.58) 50%, rgba(0,21,36,0.82) 100%)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 230,
          left: SAFE.left,
          right: SAFE.right,
          bottom: SAFE.bottom + 125,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 24,
          textAlign: 'center',
        }}
      >
        <div
          style={{
            padding: '10px 24px',
            borderRadius: 999,
            backgroundColor: PALETTE.redSoft,
            border: `2px solid ${PALETTE.redBright}`,
            color: '#991B1B',
            fontFamily: 'Inter, sans-serif',
            fontSize: 24,
            fontWeight: 900,
            letterSpacing: '0.05em',
            boxShadow: '0 10px 24px rgba(0,0,0,0.3)',
          }}
        >
          CIERRE DE CAJA 2027
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 52,
            fontWeight: 900,
            color: '#FFFFFF',
            lineHeight: 1.06,
            letterSpacing: '-0.025em',
            textShadow: '0 4px 18px rgba(0,0,0,0.65)',
          }}
        >
          Si tu caja descuadra
          <br />
          C$80 al día…
        </div>

        <div
          style={{
            width: '100%',
            padding: '44px 30px',
            borderRadius: 34,
            backgroundColor: PALETTE.navy,
            border: `4px solid ${PALETTE.redBright}`,
            boxShadow: '0 24px 52px rgba(220, 38, 38, 0.26)',
            transform: `scale(${resetPulse})`,
          }}
        >
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 94,
              fontWeight: 900,
              color: '#FCA5A5',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1,
              letterSpacing: '-0.03em',
            }}
          >
            − C$28.800
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 25,
              fontWeight: 600,
              color: '#E2E8F0',
              marginTop: 14,
            }}
          >
            C$80 × 360 días · ejemplo hipotético
          </div>
        </div>

        <div
          style={{
            padding: '15px 28px',
            borderRadius: 20,
            backgroundColor: frame >= 48 || staticLoopPose ? PALETTE.red : PALETTE.navyMid,
            color: '#FFFFFF',
            fontFamily: 'Inter, sans-serif',
            fontSize: 31,
            fontWeight: 900,
            boxShadow: '0 14px 32px rgba(220, 38, 38, 0.24)',
            transform: `scale(${staticLoopPose ? 1 : frame >= 48 ? 0.92 + 0.08 * badgePop : 0.96})`,
          }}
        >
          {frame >= 48 || staticLoopPose
            ? '30 días = C$2.400 sin reporte'
            : 'Parece poquito… hasta sumarlo'}
        </div>
        <span
          style={{
            padding: '4px 14px',
            borderRadius: 999,
            backgroundColor: 'rgba(0, 37, 59, 0.78)',
            border: '1px solid rgba(255,255,255,0.28)',
            color: 'rgba(255,255,255,0.92)',
            fontFamily: 'Inter, sans-serif',
            fontSize: 18,
            fontWeight: 600,
          }}
        >
          pantalla real · negocio de ejemplo
        </span>
      </div>
    </AbsoluteFill>
  );
};

/** Beat 1 — Interactive 2-stage comparison (Saldo visible -> Arqueo ciego at f48). */
export const Beat1CausaArqueoScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const showSecond = frame >= 48;
  const popSecond = spring({
    frame: Math.max(0, frame - 48),
    fps,
    config: { damping: 13, stiffness: 210, mass: 0.7 },
  });

  return (
    <AbsoluteFill>
      <BrightBackdrop tint="neutral" />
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
            fontFamily: 'Inter, sans-serif',
            fontSize: 50,
            fontWeight: 900,
            color: PALETTE.navy,
            textAlign: 'center',
            lineHeight: 1.08,
            letterSpacing: '-0.025em',
          }}
        >
          ¿Por qué casi nunca
          <br />
          <span style={{ color: PALETTE.red }}>te avisan</span>?
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 22, width: '100%' }}>
          <div
            style={{
              padding: '30px 28px',
              borderRadius: 26,
              backgroundColor: !showSecond ? '#FEF2F2' : '#FFFFFF',
              border: `${!showSecond ? 4 : 2.5}px solid ${PALETTE.redBright}`,
              boxShadow: !showSecond
                ? '0 20px 42px rgba(239, 68, 68, 0.22)'
                : '0 10px 24px rgba(0,37,59,0.08)',
              transform: `scale(${!showSecond ? 1.03 : 0.98})`,
              opacity: !showSecond ? 1 : 0.85,
            }}
          >
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 31, fontWeight: 900, color: '#991B1B' }}>
              ✗ Saldo visible
            </div>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 28, fontWeight: 600, color: PALETTE.navy, marginTop: 10 }}>
              Si ven la meta antes de contar, se ajusta para “cuadrar”.
            </div>
          </div>

          <div
            style={{
              padding: '30px 28px',
              borderRadius: 26,
              backgroundColor: showSecond ? '#ECFDF5' : '#FFFFFF',
              border: `${showSecond ? 4 : 2.5}px solid ${PALETTE.emerald}`,
              boxShadow: showSecond
                ? '0 20px 42px rgba(0, 191, 129, 0.26)'
                : '0 10px 24px rgba(0,37,59,0.08)',
              transform: `scale(${showSecond ? 0.98 + 0.05 * popSecond : 0.97})`,
              opacity: showSecond ? 1 : 0.8,
            }}
          >
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 31, fontWeight: 900, color: '#047857' }}>
              ✓ Arqueo ciego
            </div>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 28, fontWeight: 600, color: PALETTE.navy, marginTop: 10 }}>
              Contás tu efectivo primero; la diferencia queda real.
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** Beat 2 — Real physical cordoba bills counted over S23 Ultra POS. */
export const Beat2BilletesScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const revealed = frame >= 44;
  const pop = spring({
    frame: Math.max(0, frame - 44),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });

  return (
    <PhysicalClipBeat
      src="clips/sabado02/beat2_billetes.mp4"
      durationFrames={durationFrames}
      stepLabel="1 · CONTEO REAL"
      headline="Contás tu efectivo primero"
      accentColor={PALETTE.amberBright}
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
            backgroundColor: revealed ? PALETTE.emerald : 'rgba(0, 37, 59, 0.94)',
            color: revealed ? PALETTE.emeraldDarkText : '#FFFFFF',
            border: `2px solid ${revealed ? '#FFFFFF' : PALETTE.amberBright}`,
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 900,
            boxShadow: '0 12px 28px rgba(0,0,0,0.34)',
            transform: `scale(${revealed ? interpolate(pop, [0, 1], [0.9, 1]) : 1})`,
          }}
        >
          <span>{revealed ? '✓' : '💵'}</span>
          <span>{revealed ? 'META OCULTA · CERO MAQUILLAJE' : 'CONTANDO GAVETA REAL...'}</span>
        </div>
      </div>
    </PhysicalClipBeat>
  );
};

/** Beat 3 — Real S23 Ultra Arqueo Ciego (1500) -> Corte Z-0005 showing red −C$ 80.00! */
export const Beat3CorteZScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  // In beat3_arqueo_corte_z.mp4 (11.40-20.60s @ 2.05x -> 4.50s), Corte Z-0005 appears around ~3.3s = f96
  const showVariance = frame >= 86;
  const pop = spring({
    frame: Math.max(0, frame - 86),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });

  return (
    <PhysicalClipBeat
      src="clips/sabado02/beat3_arqueo_corte_z.mp4"
      durationFrames={durationFrames}
      stepLabel="2 · CORTE Z EXACTO"
      headline="La diferencia queda firmada"
      accentColor={PALETTE.emerald}
      badgeText="Pantalla real · negocio de ejemplo"
      startScale={1.0}
      endScale={1.035}
    >
      <div
        style={{
          position: 'absolute',
          bottom: 472,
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
            backgroundColor: showVariance ? PALETTE.red : 'rgba(0, 37, 59, 0.94)',
            color: '#FFFFFF',
            border: `2px solid ${showVariance ? '#FFFFFF' : PALETTE.emerald}`,
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 900,
            fontVariantNumeric: 'tabular-nums',
            boxShadow: showVariance
              ? '0 14px 32px rgba(220, 38, 38, 0.44)'
              : '0 12px 28px rgba(0,0,0,0.34)',
            transform: `scale(${showVariance ? interpolate(pop, [0, 1], [0.88, 1]) : 1})`,
          }}
        >
          <span>{showVariance ? '⚠' : '⌨'}</span>
          <span>
            {showVariance
              ? 'CORTE Z · VARIANZA: −C$ 80.00'
              : 'INGRESANDO CONTEO · C$ 1,500'}
          </span>
        </div>
      </div>
    </PhysicalClipBeat>
  );
};

/** Beat 4 — Bright sunlit editorial closing CTA card with mid-beat flip + loop crossfade to f0. */
export const Beat4CtaLoopArqueoScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardIn = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 180, mass: 0.7 },
  });
  const flipped = frame >= 64;
  const highlightPop = spring({
    frame: Math.max(0, frame - 64),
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
      <BrightBackdrop tint="emerald" />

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
          Empezá 2027 con
          <br />
          cuentas claras
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 700,
            color: PALETTE.slate,
            textAlign: 'center',
          }}
        >
          Cafeterías · Comedores · Pulperías · Tiendas · Nicaragua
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
              color: flipped ? PALETTE.emerald : PALETTE.emeraldDarkText,
            }}
          >
            Escribí Arqueo al WhatsApp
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
          }}
        >
          Demo guiada personalizada con tu catálogo
        </div>
      </div>

      {loopFade > 0 && (
        <AbsoluteFill style={{ opacity: loopFade }}>
          <Beat0HookArqueoScene staticLoopPose />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
