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

const HAS_PHYSICAL_CLIP = true;

const PALETTE = {
  bg: '#F6F8FA',
  navy: '#00253B',
  navyMid: '#003757',
  emerald: '#00BF81',
  emeraldDarkText: '#001B12',
  red: '#DC2626',
  redSoft: '#FEE2E2',
  redBright: '#EF4444',
  amber: '#D97706',
  amberBright: '#F59E0B',
  grid: '#D8E2EC',
  slate: '#334155',
} as const;

const SAFE = { top: 150, bottom: 330, left: 64, right: 120 } as const;

const BrightBackdrop: React.FC<{ tint?: 'neutral' | 'red' | 'green' }> = ({ tint = 'neutral' }) => {
  const overlayBg =
    tint === 'red'
      ? 'linear-gradient(180deg, rgba(254,242,242,0.72) 0%, rgba(246,248,250,0.68) 100%)'
      : tint === 'green'
        ? 'linear-gradient(180deg, rgba(236,253,245,0.72) 0%, rgba(246,248,250,0.68) 100%)'
        : 'linear-gradient(180deg, rgba(246,248,250,0.70) 0%, rgba(246,248,250,0.62) 100%)';
  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.bg, overflow: 'hidden' }}>
      <Img
        src={staticFile('images/sabado19_editorial_bg.png')}
        style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.9 }}
      />
      <AbsoluteFill style={{ background: overlayBg }} />
      {/* Subtle 2:1 isometric grid (winning Sábado 19 DNA) */}
      <svg
        viewBox="0 0 1080 1920"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          opacity: 0.32,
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

export const EarlyCtaChipControl: React.FC = () => (
  <div
    style={{
      position: 'absolute',
      top: 152,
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
        boxShadow: '0 10px 26px rgba(0, 37, 59, 0.24)',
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
        WHATSAPP · CONTROL · 8194 8526
      </span>
    </div>
  </div>
);

/** Beat 0: Zero fade-in at frame 0, giant focal −C$1.400 + TikTok SEO pill + reset at f45 & f100. */
export const Beat0HookAnulacionesScene: React.FC<{ staticLoopPose?: boolean }> = ({
  staticLoopPose = false,
}) => {
  const rawFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = staticLoopPose ? 0 : rawFrame;

  const resetPulse = staticLoopPose
    ? 1
    : interpolate(frame, [42, 50, 62, 100, 108, 120], [1, 1.08, 1, 1, 1.05, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
  const badgePop = staticLoopPose
    ? 1
    : spring({ frame: Math.max(0, frame - 45), fps, config: { damping: 12, stiffness: 220 } });

  return (
    <AbsoluteFill style={{ backgroundColor: '#001524', overflow: 'hidden' }}>
      <Loop durationInFrames={135}>
        <OffthreadVideo
          src={staticFile('clips/sabado26/beat3_pin_anulacion.mp4')}
          muted
          volume={0}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: `scale(${staticLoopPose ? 1 : interpolate(frame, [0, 163], [1.0, 1.06], { extrapolateRight: 'clamp' })})`,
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
          bottom: SAFE.bottom + 130,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 26,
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
          ANULACIÓN DE FACTURAS
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 54,
            fontWeight: 900,
            color: '#FFFFFF',
            lineHeight: 1.06,
            letterSpacing: '-0.025em',
            textShadow: '0 4px 18px rgba(0,0,0,0.65)',
          }}
        >
          Si 4 cobros de C$350
          <br />
          quedan sin motivo…
        </div>

        <div
          style={{
            width: '100%',
            padding: '46px 30px',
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
              fontSize: 96,
              fontWeight: 900,
              color: '#FCA5A5',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1,
              letterSpacing: '-0.03em',
            }}
          >
            − C$1.400
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 26,
              fontWeight: 600,
              color: '#E2E8F0',
              marginTop: 14,
            }}
          >
            sin rastro en una semana (ejemplo hipotético)
          </div>
        </div>

        <div
          style={{
            padding: '16px 30px',
            borderRadius: 20,
            backgroundColor: frame >= 45 || staticLoopPose ? PALETTE.red : PALETTE.navyMid,
            color: '#FFFFFF',
            fontFamily: 'Inter, sans-serif',
            fontSize: 34,
            fontWeight: 900,
            boxShadow: '0 14px 32px rgba(220, 38, 38, 0.24)',
            transform: `scale(${staticLoopPose ? 1 : frame >= 45 ? 0.92 + 0.08 * badgePop : 0.96})`,
          }}
        >
          ¿Error real o efectivo faltante?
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

/** Beat 1: Interactive 2-stage DT 09-2007 highlight (emerald Mismo día -> amber Día anterior at f75). */
export const Beat1NormaDt09Scene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const showSecond = frame >= 75;
  const popSecond = spring({
    frame: Math.max(0, frame - 75),
    fps,
    config: { damping: 13, stiffness: 210, mass: 0.7 },
  });

  return (
    <AbsoluteFill>
      <BrightBackdrop tint="neutral" />
      <div
        style={{
          position: 'absolute',
          top: 245,
          left: SAFE.left,
          right: SAFE.right,
          bottom: SAFE.bottom + 130,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 28,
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
          DT 09-2007: las facturas
          <br />
          <span style={{ color: PALETTE.red }}>no se borran</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 22, width: '100%' }}>
          <div
            style={{
              padding: '32px 30px',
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 32, fontWeight: 900, color: '#047857' }}>
                ✓ Mismo día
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
                }}
              >
                ANULADO
              </span>
            </div>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 29, fontWeight: 600, color: PALETTE.navy, marginTop: 10 }}>
              Anulación con motivo y responsable (folio intacto).
            </div>
          </div>

          <div
            style={{
              padding: '32px 30px',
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 32, fontWeight: 900, color: '#B45309' }}>
                ↺ Día anterior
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
                }}
              >
                NOTA CRÉDITO
              </span>
            </div>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 29, fontWeight: 600, color: PALETTE.navy, marginTop: 10 }}>
              Nota de Crédito que revierte inventario y deja respaldo.
            </div>
          </div>
        </div>

        <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 22, fontWeight: 700, color: PALETTE.slate }}>
          Validá siempre criterios tributarios con tu contador
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** Beat 2: Full-bleed refined S23 void flow (snackbar spliced out) + Live Audit HUD flipping at f97. */
export const Beat2PruebaPinScene: React.FC<{ durationFrames?: number }> = ({
  durationFrames = 135,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const scale = interpolate(frame, [0, durationFrames], [1.0, 1.03], {
    extrapolateRight: 'clamp',
  });
  const voided = frame >= 97;
  const hudPop = spring({
    frame: Math.max(0, frame - 97),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });
  const hudScale = voided ? interpolate(hudPop, [0, 1], [0.9, 1]) : 1;

  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.navy, overflow: 'hidden' }}>
      {HAS_PHYSICAL_CLIP && (
        <OffthreadVideo
          src={staticFile('clips/sabado26/beat3_pin_anulacion.mp4')}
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
      )}

      {/* Top/bottom vignette scrims only — S23 center stays bright & readable */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 400,
          background:
            'linear-gradient(180deg, rgba(0,25,42,0.84) 0%, rgba(0,25,42,0.48) 58%, rgba(0,25,42,0) 100%)',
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

      {/* Instant header (no fade-in) */}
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
            backgroundColor: PALETTE.emerald,
            color: PALETTE.emeraldDarkText,
            fontFamily: 'Inter, sans-serif',
            fontSize: 20,
            fontWeight: 900,
            letterSpacing: '0.06em',
          }}
        >
          ANULACIÓN CON MOTIVO
        </div>
        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 40,
            fontWeight: 900,
            color: '#FFFFFF',
            textAlign: 'center',
            textShadow: '0 4px 18px rgba(0,0,0,0.55)',
          }}
        >
          El folio nunca se borra
        </div>
        <span
          style={{
            padding: '3px 12px',
            borderRadius: 999,
            backgroundColor: 'rgba(0, 37, 59, 0.74)',
            border: '1px solid rgba(255,255,255,0.26)',
            color: 'rgba(255,255,255,0.92)',
            fontFamily: 'Inter, sans-serif',
            fontSize: 17,
            fontWeight: 600,
          }}
        >
          Pantalla real · negocio de ejemplo
        </span>
      </div>

      {/* Live Audit HUD synced to red ANULADA stamp */}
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
            backgroundColor: voided ? PALETTE.emerald : 'rgba(0, 37, 59, 0.92)',
            color: voided ? PALETTE.emeraldDarkText : '#FFFFFF',
            border: `2px solid ${voided ? '#FFFFFF' : PALETTE.amberBright}`,
            fontFamily: 'Inter, sans-serif',
            fontSize: 21,
            fontWeight: 900,
            fontVariantNumeric: 'tabular-nums',
            boxShadow: '0 12px 28px rgba(0,0,0,0.34)',
            transform: `scale(${hudScale})`,
            textAlign: 'center',
          }}
        >
          <span>{voided ? '✓' : '●'}</span>
          <span>
            {voided
              ? 'ANULADA · FOLIO #30 INTACTO · RASTRO GUARDADO'
              : 'Factura #30 · Motivo: Error de captura...'}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** Beat 3: Bright sunlit editorial CTA with emerald -> navy flip at f62 + loop crossfade. */
export const Beat3CtaLoopControlScene: React.FC<{ durationFrames?: number }> = ({
  durationFrames = 139,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const ctaPop = spring({ frame, fps, config: { damping: 13, stiffness: 190 } });
  const flipPop = spring({
    frame: Math.max(0, frame - 62),
    fps,
    config: { damping: 12, stiffness: 220, mass: 0.7 },
  });
  const flipped = frame >= 62;
  const ctaScale = flipped
    ? interpolate(flipPop, [0, 1], [1.0, 1.04])
    : 0.96 + 0.04 * ctaPop;

  const fadeStart = durationFrames - 12;
  const loopOpacity = interpolate(frame, [fadeStart, durationFrames - 1], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      <BrightBackdrop tint="neutral" />
      <div
        style={{
          position: 'absolute',
          top: 220,
          left: SAFE.left,
          right: SAFE.right,
          bottom: SAFE.bottom + 130,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 26,
        }}
      >
        <div
          style={{
            padding: '20px 34px',
            borderRadius: 28,
            backgroundColor: '#FFFFFF',
            boxShadow: '0 16px 38px rgba(0,37,59,0.14)',
          }}
        >
          <Img src={staticFile('logo.png')} style={{ height: 84, width: 'auto', objectFit: 'contain' }} />
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 52,
            fontWeight: 900,
            color: PALETTE.navy,
            textAlign: 'center',
            lineHeight: 1.08,
            letterSpacing: '-0.025em',
          }}
        >
          Protegé cada factura
          <br />
          desde tu celular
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
            padding: '28px 28px',
            borderRadius: 26,
            backgroundColor: flipped ? PALETTE.navyMid : PALETTE.emerald,
            border: `3px solid ${flipped ? PALETTE.emerald : '#FFFFFF'}`,
            boxShadow: '0 18px 42px rgba(0,37,59,0.26)',
            textAlign: 'center',
            transform: `scale(${ctaScale})`,
          }}
        >
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 26,
              fontWeight: 800,
              color: flipped ? PALETTE.emerald : PALETTE.emeraldDarkText,
            }}
          >
            ESCRIBÍ POR WHATSAPP
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 50,
              fontWeight: 900,
              color: flipped ? '#FFFFFF' : PALETTE.emeraldDarkText,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            Control · 8194 8526
          </div>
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
          nhilospos.com/#demo
        </div>
      </div>

      {loopOpacity > 0.005 && (
        <AbsoluteFill style={{ opacity: loopOpacity }}>
          <Beat0HookAnulacionesScene staticLoopPose />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
