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
  red: '#DC2626',
  redSoft: '#FEE2E2',
  redBright: '#EF4444',
  amber: '#D97706',
  grid: '#D8E2EC',
  slate: '#334155',
  muted: '#475569',
} as const;

const SAFE = {
  top: 150,
  bottom: 330,
  left: 64,
  right: 120,
} as const;

/** Shared bright sunlit editorial backdrop (Nano Banana image + subtle isometric grid) */
const BrightEditorialBackdrop: React.FC<{ tint?: 'neutral' | 'red' | 'green' }> = ({
  tint = 'neutral',
}) => {
  const overlayBg =
    tint === 'red'
      ? 'linear-gradient(180deg, rgba(254,242,242,0.72) 0%, rgba(246,248,250,0.68) 100%)'
      : tint === 'green'
        ? 'linear-gradient(180deg, rgba(236,253,245,0.72) 0%, rgba(246,248,250,0.68) 100%)'
        : 'linear-gradient(180deg, rgba(246,248,250,0.66) 0%, rgba(246,248,250,0.58) 100%)';

  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.bg, overflow: 'hidden' }}>
      <Img
        src={staticFile('images/sabado19_editorial_bg.png')}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          opacity: 0.9,
        }}
      />
      <AbsoluteFill style={{ background: overlayBg }} />
      {/* Subtle 2:1 isometric floor guide lines */}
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

/** Early CTA chip (R9: visible before second 3 and kept until closing CTA) */
export const EarlyCtaChipRapido: React.FC = () => (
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
        padding: '12px 24px',
        borderRadius: 999,
        backgroundColor: PALETTE.navy,
        border: `2px solid ${PALETTE.emerald}`,
        boxShadow: '0 10px 26px rgba(0, 37, 59, 0.22)',
      }}
    >
      <span
        style={{
          width: 12,
          height: 12,
          borderRadius: 999,
          backgroundColor: PALETTE.emerald,
          display: 'inline-block',
        }}
      />
      <span
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 24,
          fontWeight: 800,
          letterSpacing: '0.04em',
          color: '#FFFFFF',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        WHATSAPP · RAPIDO · 8194 8526
      </span>
    </div>
  </div>
);

/**
 * 2:1 Flat Isometric Counter + Cash Register + 6-Customer Queue SVG.
 * Passes all 4 Isometric Tests from nhilos_content_system_v1.0.md:
 * 1) Nameable: counter with register and 6 customers queued
 * 2) State change: manual slow queue (red, 6 waiting) -> NHILOS 3-tap queue (green, draining 6 -> 0)
 * 3) Clear at 360px: bold silhouettes, high contrast, minimal clutter
 * 4) Meaningful: visually demonstrates queue buildup vs release
 */
const IsometricQueueDiagram: React.FC<{
  mode: 'manual' | 'fast';
  activeCount: number; // 0..6
  drainProgress?: number; // 0..1 in fast mode
  popSixthScale?: number;
  showPaperIcons?: boolean;
}> = ({ mode, activeCount, drainProgress = 0, popSixthScale = 1, showPaperIcons = false }) => {
  const isFast = mode === 'fast';
  const personColor = isFast ? PALETTE.emerald : PALETTE.redBright;
  const personOutline = isFast ? '#047857' : '#991B1B';
  const counterTop = isFast ? '#D1FAE5' : '#FFFFFF';
  const counterFront = isFast ? '#047857' : PALETTE.navy;
  const counterSide = isFast ? '#065F46' : PALETTE.navyMid;

  return (
    <svg
      viewBox="0 0 860 430"
      style={{
        width: '100%',
        height: 'auto',
        overflow: 'visible',
      }}
    >
      {/* Subtle 2:1 isometric platform shadow */}
      <polygon
        points="430,398 830,200 430,34 30,200"
        fill={isFast ? 'rgba(0,191,129,0.08)' : 'rgba(220,38,38,0.07)'}
        stroke={isFast ? 'rgba(0,191,129,0.28)' : 'rgba(220,38,38,0.22)'}
        strokeWidth={2}
      />

      {/* Isometric queue guide path */}
      <line
        x1={610}
        y1={170}
        x2={170}
        y2={355}
        stroke={isFast ? PALETTE.emerald : PALETTE.redBright}
        strokeWidth={6}
        strokeDasharray="14 12"
        strokeLinecap="round"
        opacity={0.45}
      />

      {/* Cash register counter (2:1 isometric box on the right-back) */}
      <g transform="translate(530, 82)">
        {/* Drop shadow */}
        <polygon points="15,126 145,190 275,126 145,62" fill="rgba(0,37,59,0.12)" />
        {/* Counter left-front face */}
        <polygon points="20,60 150,125 150,185 20,120" fill={counterFront} />
        {/* Counter right-front face */}
        <polygon points="150,125 270,65 270,125 150,185" fill={counterSide} />
        {/* Counter top slab */}
        <polygon
          points="20,60 140,0 270,65 150,125"
          fill={counterTop}
          stroke={isFast ? PALETTE.emerald : '#CBD5E1'}
          strokeWidth={3}
        />
        {/* POS device on counter */}
        <polygon points="118,52 162,30 198,48 154,70" fill="#1E293B" />
        <polygon points="124,52 162,33 192,48 154,67" fill={isFast ? PALETTE.emerald : '#F59E0B'} />
        {/* Monitor stand */}
        <rect x={148} y={6} width={12} height={36} rx={4} fill="#0F172A" />
        <polygon
          points="126,-16 184,-42 190,6 132,32"
          fill={PALETTE.navy}
          stroke={isFast ? PALETTE.emerald : '#FFFFFF'}
          strokeWidth={3}
        />
        <polygon
          points="133,-12 178,-32 182,1 137,21"
          fill={isFast ? '#10B981' : '#EF4444'}
          opacity={0.95}
        />
        {/* Fast check mark or manual alert mark inside screen */}
        {isFast ? (
          <path
            d="M148,-2 L156,6 L172,-14"
            fill="none"
            stroke="#001B12"
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <text
            x={157}
            y={2}
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize={22}
            fontWeight={900}
            fontFamily="Inter, sans-serif"
          >
            !
          </text>
        )}

        {/* Cashier icon behind counter */}
        <g transform="translate(198, -32)">
          <circle cx={0} cy={-26} r={17} fill={PALETTE.navy} />
          <path d="M-24,18 C-24,-6 24,-6 24,18 Z" fill={PALETTE.navyMid} />
        </g>

        {/* Manual bottleneck icons (notebook + calculator) */}
        {showPaperIcons && (
          <g transform="translate(-28, 30)">
            <rect
              x={0}
              y={0}
              width={56}
              height={68}
              rx={8}
              fill="#FFFFFF"
              stroke={PALETTE.red}
              strokeWidth={4}
              transform="rotate(-10)"
            />
            <line x1={12} y1={18} x2={44} y2={13} stroke={PALETTE.slate} strokeWidth={4} />
            <line x1={14} y1={32} x2={46} y2={27} stroke={PALETTE.slate} strokeWidth={4} />
            <line x1={16} y1={46} x2={38} y2={42} stroke={PALETTE.red} strokeWidth={4} />
          </g>
        )}
      </g>

      {/* 6 Customer silhouettes queued diagonally */}
      {[5, 4, 3, 2, 1, 0].map((idx) => {
        if (!isFast && idx >= activeCount) return null;

        const baseX = 528 - idx * 66;
        const baseY = 205 + idx * 28;

        // In fast mode, customers smoothly march toward counter and vanish cleanly before clipping inside counter slab
        const shift = isFast ? drainProgress * 2.15 - idx * 0.16 : 0;
        const clampedShift = Math.max(0, shift);
        const cx = isFast ? baseX + clampedShift * 120 : baseX;
        const cy = isFast ? baseY - clampedShift * 52 : baseY;
        const opacity = isFast
          ? interpolate(clampedShift, [0.18, 0.72], [1, 0], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            })
          : 1;
        const isSixth = idx === 5;
        const scale = isSixth && !isFast ? popSixthScale : 1;

        if (opacity <= 0.02) return null;

        return (
          <g
            key={idx}
            transform={`translate(${cx}, ${cy}) scale(${scale})`}
            opacity={opacity}
          >
            {/* Floor shadow */}
            <ellipse cx={0} cy={46} rx={24} ry={10} fill="rgba(0,37,59,0.16)" />
            {/* Sixth alert halo */}
            {isSixth && !isFast && popSixthScale > 1.01 && (
              <ellipse
                cx={0}
                cy={46}
                rx={36}
                ry={16}
                fill="none"
                stroke={PALETTE.redBright}
                strokeWidth={4}
                opacity={0.7}
              />
            )}
            {/* Body */}
            <path
              d="M-21,42 C-21,8 21,8 21,42 Z"
              fill={personColor}
              stroke={personOutline}
              strokeWidth={3}
            />
            {/* Head */}
            <circle
              cx={0}
              cy={-4}
              r={18}
              fill={personColor}
              stroke={personOutline}
              strokeWidth={3}
            />
            {/* Order number badge */}
            <text
              x={0}
              y={33}
              textAnchor="middle"
              fill={isFast ? PALETTE.emeraldDarkText : '#FFFFFF'}
              fontSize={20}
              fontWeight={900}
              fontFamily="Inter, sans-serif"
            >
              {idx + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

/**
 * Beat 0 · Hook (0–135f / 0.0–4.5s) — Bright canvas, ZERO fade-in at f0.
 * Reset visual at f45–f60: stopwatch pulses + 6th customer bounces + 4,5 min badge snaps in.
 */
export const Beat0HookFilaScene: React.FC<{ staticLoopPose?: boolean }> = ({
  staticLoopPose = false,
}) => {
  const rawFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = staticLoopPose ? 0 : rawFrame;

  // Immediate live motion from frame 0 (no fade-in); locked at exact 0:45 to match 6 × 45 s = 4 min 30 s
  const tickJitter = staticLoopPose ? 0 : Math.sin(frame * 0.45) * 2.5;
  const secondsDisplay = 45;

  // Attention reset at f45–f60 (1.5–2.0s)
  const resetPulse = staticLoopPose
    ? 1
    : interpolate(frame, [42, 50, 62], [1, 1.13, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
  const popSixth = staticLoopPose
    ? 1
    : spring({
        frame: Math.max(0, frame - 42),
        fps,
        config: { damping: 10, stiffness: 220, mass: 0.7 },
      });
  const sixthScale = staticLoopPose ? 1 : frame < 42 ? 0.96 : 0.96 + 0.16 * (1 - Math.abs(popSixth - 0.65));

  const waitBadgePop = staticLoopPose
    ? 0
    : spring({
        frame: Math.max(0, frame - 44),
        fps,
        config: { damping: 12, stiffness: 200, mass: 0.7 },
      });

  return (
    <AbsoluteFill>
      <BrightEditorialBackdrop tint="red" />

      <div
        style={{
          position: 'absolute',
          top: 235,
          left: SAFE.left,
          right: SAFE.right,
          bottom: SAFE.bottom + 145,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        {/* Top headline + live stopwatch */}
        <div style={{ textAlign: 'center', width: '100%' }}>
          <div
            style={{
              display: 'inline-block',
              padding: '8px 20px',
              borderRadius: 999,
              backgroundColor: PALETTE.redSoft,
              border: `2px solid ${PALETTE.redBright}`,
              color: '#991B1B',
              fontFamily: 'Inter, sans-serif',
              fontSize: 24,
              fontWeight: 900,
              letterSpacing: '0.06em',
              marginBottom: 14,
            }}
          >
            FILA EN HORA PICO
          </div>

          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 54,
              fontWeight: 900,
              lineHeight: 1.06,
              color: PALETTE.navy,
              marginBottom: 20,
            }}
          >
            6 clientes esperando…
          </div>

          {/* Big stopwatch */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 18,
              padding: '18px 36px',
              borderRadius: 28,
              backgroundColor: PALETTE.navy,
              border: `4px solid ${PALETTE.redBright}`,
              boxShadow: '0 18px 40px rgba(220, 38, 38, 0.22)',
              transform: `scale(${resetPulse}) translateY(${tickJitter}px)`,
            }}
          >
            <div
              style={{
                width: 24,
                height: 24,
                borderRadius: 999,
                backgroundColor: PALETTE.redBright,
                boxShadow: '0 0 0 8px rgba(239,68,68,0.28)',
              }}
            />
            <span
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 92,
                fontWeight: 900,
                color: '#FFFFFF',
                fontVariantNumeric: 'tabular-nums',
                letterSpacing: '-0.02em',
                lineHeight: 1,
              }}
            >
              0:{String(secondsDisplay).padStart(2, '0')}
            </span>
            <span
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 28,
                fontWeight: 700,
                color: '#FCA5A5',
                textAlign: 'left',
                lineHeight: 1.15,
              }}
            >
              por
              <br />
              cobro
            </span>
          </div>
        </div>

        {/* Isometric 2:1 Counter + Queue Diagram */}
        <div style={{ width: '100%', maxWidth: 880, marginTop: 10 }}>
          <IsometricQueueDiagram
            mode="manual"
            activeCount={6}
            popSixthScale={Math.max(0.95, Math.min(1.14, sixthScale))}
          />
        </div>

        {/* Total wait badge popping in at f45 reset */}
        <div
          style={{
            opacity: staticLoopPose ? 1 : frame >= 44 ? 1 : 0.9,
            transform: `scale(${staticLoopPose ? 1 : frame >= 44 ? 0.9 + 0.1 * waitBadgePop : 0.92})`,
            padding: '16px 32px',
            borderRadius: 20,
            backgroundColor: PALETTE.red,
            boxShadow: '0 14px 32px rgba(220, 38, 38, 0.28)',
            textAlign: 'center',
          }}
        >
          <span
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 40,
              fontWeight: 900,
              color: '#FFFFFF',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            Espera total: 4 min 30 s
          </span>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 20,
              fontWeight: 600,
              color: '#FEE2E2',
              marginTop: 2,
            }}
          >
            ejemplo hipotético · 6 × 45 s
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 1 · Dolor manual (135–180f / 4.5–6.0s) — Zoomed isometric counter + paper bottleneck
 */
export const Beat1DolorFilaScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const zoom = interpolate(frame, [0, 45], [1.04, 1.14], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const cardPop = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 200, mass: 0.7 },
  });

  return (
    <AbsoluteFill>
      <BrightEditorialBackdrop tint="red" />

      <div
        style={{
          position: 'absolute',
          top: 245,
          left: SAFE.left,
          right: SAFE.right,
          bottom: SAFE.bottom + 145,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ textAlign: 'center', width: '100%' }}>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 56,
              fontWeight: 900,
              color: PALETTE.navy,
              lineHeight: 1.08,
            }}
          >
            En papel se
            <br />
            <span style={{ color: PALETTE.red }}>atasca la caja</span>
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 30,
              fontWeight: 600,
              color: PALETTE.slate,
              marginTop: 14,
            }}
          >
            Anotar · buscar precio · vuelto a mano
          </div>
        </div>

        <div
          style={{
            width: '100%',
            maxWidth: 880,
            transform: `scale(${zoom})`,
            transformOrigin: '60% 45%',
          }}
        >
          <IsometricQueueDiagram mode="manual" activeCount={6} showPaperIcons />
        </div>

        <div
          style={{
            width: '100%',
            padding: '24px 32px',
            borderRadius: 24,
            backgroundColor: PALETTE.navy,
            border: `3px solid ${PALETTE.redBright}`,
            boxShadow: '0 18px 40px rgba(0, 37, 59, 0.25)',
            textAlign: 'center',
            transform: `scale(${0.92 + 0.08 * cardPop})`,
          }}
        >
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 52,
              fontWeight: 900,
              color: '#FFFFFF',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            6 × 45 s = <span style={{ color: '#FCA5A5' }}>4 min 30 s</span>
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 22,
              fontWeight: 600,
              color: '#CBD5E1',
              marginTop: 6,
            }}
          >
            Ejemplo hipotético de espera en fila
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 2 · Cambio de estado NHILOS (180–254f / 6.0–8.47s) — Green isometric counter draining 6 -> 0
 */
export const Beat2CambioFilaScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const drainProgress = interpolate(frame, [6, 68], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const timerValue = Math.round(
    interpolate(frame, [0, 22], [45, 12], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    }),
  );
  const pillPop = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 200, mass: 0.7 },
  });

  return (
    <AbsoluteFill>
      <BrightEditorialBackdrop tint="green" />

      <div
        style={{
          position: 'absolute',
          top: 235,
          left: SAFE.left,
          right: SAFE.right,
          bottom: SAFE.bottom + 145,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ textAlign: 'center', width: '100%' }}>
          {/* 3-step pills */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              justifyContent: 'center',
              marginBottom: 16,
              transform: `scale(${0.92 + 0.08 * pillPop})`,
            }}
          >
            {['1. Código', '2. Enter', '3. Cobro'].map((label, idx) => {
              const active = frame >= idx * 14;
              return (
                <div
                  key={label}
                  style={{
                    padding: '10px 20px',
                    borderRadius: 999,
                    backgroundColor: active ? PALETTE.emerald : '#E2E8F0',
                    color: active ? PALETTE.emeraldDarkText : PALETTE.navy,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 24,
                    fontWeight: 900,
                  }}
                >
                  {label}
                </div>
              );
            })}
          </div>

          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 54,
              fontWeight: 900,
              color: PALETTE.navy,
              lineHeight: 1.06,
              marginBottom: 16,
            }}
          >
            Fila despejada en 3 toques
          </div>

          {/* Green stopwatch dropping 0:45 -> 0:12 */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 18,
              padding: '16px 36px',
              borderRadius: 28,
              backgroundColor: PALETTE.navy,
              border: `4px solid ${PALETTE.emerald}`,
              boxShadow: '0 18px 40px rgba(0, 191, 129, 0.25)',
            }}
          >
            <div
              style={{
                width: 22,
                height: 22,
                borderRadius: 999,
                backgroundColor: PALETTE.emerald,
              }}
            />
            <span
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 90,
                fontWeight: 900,
                color: PALETTE.emerald,
                fontVariantNumeric: 'tabular-nums',
                lineHeight: 1,
              }}
            >
              0:{String(timerValue).padStart(2, '0')}
            </span>
            <span
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 26,
                fontWeight: 700,
                color: '#A7F3D0',
                textAlign: 'left',
                lineHeight: 1.15,
              }}
            >
              por
              <br />
              cobro
            </span>
          </div>
        </div>

        {/* Isometric draining queue */}
        <div style={{ width: '100%', maxWidth: 880 }}>
          <IsometricQueueDiagram mode="fast" activeCount={6} drainProgress={drainProgress} />
        </div>

        {/* Green total badge */}
        <div
          style={{
            padding: '16px 32px',
            borderRadius: 20,
            backgroundColor: PALETTE.emerald,
            boxShadow: '0 14px 32px rgba(0, 191, 129, 0.30)',
            textAlign: 'center',
          }}
        >
          <span
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 42,
              fontWeight: 900,
              color: PALETTE.emeraldDarkText,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            6 × 12 s = 1 min 12 s
          </span>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 20,
              fontWeight: 700,
              color: '#064E3B',
              marginTop: 2,
            }}
          >
            ejemplo hipotético · ahorrás 3 min 18 s
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 3 · Prueba real en S23 Ultra (254–348f / 8.47–11.60s, 3.13 s)
 * Shows full real flow: tap COBRAR -> Cobro y Facturación -> tap C$ 500 -> Vuelto: C$ 300.00
 */
export const Beat3PruebaS23Scene: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.navy }}>
      <OffthreadVideo
        src={staticFile('clips/sabado12/beat2_paso2_cobro_vuelto.mp4')}
        startFrom={32}
        playbackRate={1.45}
        muted
        volume={0}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
        }}
      />

      {/* Top gradient to guarantee crisp label legibility */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 360,
          background:
            'linear-gradient(180deg, rgba(0,21,35,0.82) 0%, rgba(0,21,35,0.35) 60%, rgba(0,21,35,0) 100%)',
        }}
      />

      {/* Transparency badge */}
      <div
        style={{
          position: 'absolute',
          top: 232,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            padding: '12px 24px',
            borderRadius: 16,
            backgroundColor: 'rgba(0, 21, 35, 0.90)',
            border: `2px solid ${PALETTE.emerald}`,
            color: '#FFFFFF',
            fontFamily: 'Inter, sans-serif',
            fontSize: 26,
            fontWeight: 800,
            boxShadow: '0 10px 26px rgba(0,0,0,0.35)',
          }}
        >
          Pantalla real · negocio de ejemplo
        </div>
      </div>

      {/* Bottom subtle shade above caption bar */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 520,
          background:
            'linear-gradient(0deg, rgba(0,21,35,0.75) 0%, rgba(0,21,35,0.22) 60%, rgba(0,21,35,0) 100%)',
        }}
      />
    </AbsoluteFill>
  );
};

/**
 * Beat 4 · Verticales y cobertura Nicaragua (311–381f / 10.37–12.70s) — T4 high-contrast card
 */
export const Beat4VerticalesScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const items = [
    { label: 'Cafeterías', accent: PALETTE.emerald },
    { label: 'Comedores', accent: PALETTE.navyMid },
    { label: 'Pulperías', accent: PALETTE.amber },
    { label: 'Tiendas', accent: PALETTE.navy },
  ];

  return (
    <AbsoluteFill>
      <BrightEditorialBackdrop tint="neutral" />

      <div
        style={{
          position: 'absolute',
          top: 255,
          left: SAFE.left,
          right: SAFE.right,
          bottom: SAFE.bottom + 145,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 34,
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 54,
              fontWeight: 900,
              color: PALETTE.navy,
              lineHeight: 1.08,
            }}
          >
            Hecho para negocios
            <br />
            de <span style={{ color: '#047857' }}>alta rotación</span>
          </div>
        </div>

        {/* 2x2 vertical cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 24,
            width: '100%',
          }}
        >
          {items.map((item, idx) => {
            const p = spring({
              frame: Math.max(0, frame - idx * 5),
              fps,
              config: { damping: 14, stiffness: 200, mass: 0.7 },
            });
            return (
              <div
                key={item.label}
                style={{
                  padding: '38px 20px',
                  borderRadius: 24,
                  backgroundColor: '#FFFFFF',
                  border: `3px solid ${item.accent}`,
                  boxShadow: '0 14px 32px rgba(0, 37, 59, 0.12)',
                  textAlign: 'center',
                  transform: `scale(${0.86 + 0.14 * p})`,
                  opacity: Math.min(1, p + 0.15),
                }}
              >
                <div
                  style={{
                    width: 48,
                    height: 8,
                    borderRadius: 999,
                    backgroundColor: item.accent,
                    margin: '0 auto 18px',
                  }}
                />
                <div
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 40,
                    fontWeight: 900,
                    color: PALETTE.navy,
                  }}
                >
                  {item.label}
                </div>
              </div>
            );
          })}
        </div>

        {/* Departments pill */}
        <div
          style={{
            width: '100%',
            padding: '22px 26px',
            borderRadius: 20,
            backgroundColor: PALETTE.navy,
            textAlign: 'center',
            boxShadow: '0 16px 34px rgba(0, 37, 59, 0.22)',
          }}
        >
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 30,
              fontWeight: 800,
              color: '#FFFFFF',
              lineHeight: 1.3,
            }}
          >
            Managua · León · Matagalpa · Estelí
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 24,
              fontWeight: 600,
              color: PALETTE.emerald,
              marginTop: 4,
            }}
          >
            y cualquier departamento de Nicaragua
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 5 · CTA + Mathematical Frame-0 Loop (381–480f / 12.70–16.00s)
 * Crossfades in the last 18 frames back to exact Beat0 frame===0 pose.
 */
export const Beat5CtaLoopFilaScene: React.FC<{ durationFrames?: number }> = ({
  durationFrames = 98,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const ctaPop = spring({
    frame,
    fps,
    config: { damping: 13, stiffness: 190, mass: 0.75 },
  });

  // Clean non-overlapping loop handoff anchored to end of beat
  const fadeStart = durationFrames - 14;
  const ctaContentOpacity = interpolate(frame, [fadeStart, fadeStart + 7], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const loopOpacity = interpolate(frame, [fadeStart + 5, durationFrames - 1], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      <BrightEditorialBackdrop tint="neutral" />

      <div
        style={{
          position: 'absolute',
          top: 220,
          left: SAFE.left,
          right: SAFE.right,
          bottom: SAFE.bottom + 145,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 32,
          transform: `scale(${0.93 + 0.07 * ctaPop})`,
          opacity: ctaContentOpacity,
        }}
      >
        <div
          style={{
            padding: 20,
            borderRadius: 28,
            backgroundColor: '#FFFFFF',
            boxShadow: '0 14px 36px rgba(0, 37, 59, 0.12)',
            border: '2px solid #E2E8F0',
          }}
        >
          <Img
            src={staticFile('logo.png')}
            style={{ width: 130, height: 130, objectFit: 'contain' }}
          />
        </div>

        <div style={{ textAlign: 'center' }}>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 56,
              fontWeight: 900,
              color: PALETTE.navy,
              lineHeight: 1.08,
            }}
          >
            Salí de la fila
            <br />
            esta temporada
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 28,
              fontWeight: 600,
              color: PALETTE.slate,
              marginTop: 14,
            }}
          >
            Demo personalizada con tu catálogo real
          </div>
        </div>

        {/* High-contrast WCAG AAA button: #001B12 on #00BF81 (~8.3:1) */}
        <div
          style={{
            width: '100%',
            padding: '28px 30px',
            borderRadius: 26,
            backgroundColor: PALETTE.emerald,
            boxShadow: '0 18px 40px rgba(0, 191, 129, 0.34)',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 26,
              fontWeight: 800,
              color: PALETTE.emeraldDarkText,
              letterSpacing: '0.04em',
              marginBottom: 4,
            }}
          >
            ESCRIBÍ POR WHATSAPP
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 52,
              fontWeight: 900,
              color: PALETTE.emeraldDarkText,
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1.1,
            }}
          >
            Rapido · 8194 8526
          </div>
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 26,
            fontWeight: 700,
            color: PALETTE.navyMid,
          }}
        >
          nhilospos.com/#demo
        </div>
      </div>

      {/* Exact frame-0 loop handoff */}
      {loopOpacity > 0.005 && (
        <AbsoluteFill style={{ opacity: loopOpacity }}>
          <Beat0HookFilaScene staticLoopPose />
          <EarlyCtaChipRapido />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
