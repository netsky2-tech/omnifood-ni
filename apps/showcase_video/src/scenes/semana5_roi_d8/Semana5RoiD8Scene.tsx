import React from 'react';
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { NHILOS_BRAND } from '../../tokens/brand';

const COLORS = {
  bgDeep: '#00253B',
  bgMid: '#003757',
  emerald: NHILOS_BRAND.colors.green,
  emeraldLight: '#2FE0A4',
  amber: '#F59E0B',
  coral: '#EF4444',
  white: '#FFFFFF',
  muted: '#C7D7E2',
  cardDark: 'rgba(255, 255, 255, 0.06)',
  cardBorder: 'rgba(255, 255, 255, 0.14)',
  cardEmeraldBg: 'rgba(0, 191, 129, 0.14)',
  cardEmeraldBorder: 'rgba(0, 191, 129, 0.65)',
  cardCoralBg: 'rgba(239, 68, 68, 0.12)',
  cardCoralBorder: 'rgba(239, 68, 68, 0.45)',
} as const;

/**
 * TikTok / Reels 9:16 safe padding.
 * Bottom 430px keeps all primary cards/charts well above KineticCaptionBar (bottomPx = 326).
 */
const SAFE_PADDING = {
  top: 155,
  right: 130,
  bottom: 430,
  left: 90,
} as const;

const BackgroundStage: React.FC = () => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(circle at 50% 24%, ${COLORS.bgMid} 0%, ${COLORS.bgDeep} 74%)`,
    }}
  >
    <svg
      width="1080"
      height="1920"
      viewBox="0 0 1080 1920"
      style={{ position: 'absolute', inset: 0, opacity: 0.07 }}
    >
      <defs>
        <pattern id="nhilos-d8-grid" width="72" height="72" patternUnits="userSpaceOnUse">
          <path d="M 72 0 L 0 0 0 72" fill="none" stroke="#FFFFFF" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="1080" height="1920" fill="url(#nhilos-d8-grid)" />
    </svg>
  </AbsoluteFill>
);

export const EarlyCtaChipD8: React.FC<{ globalFrame: number; hideAfterFrame: number }> = ({
  globalFrame,
  hideAfterFrame,
}) => {
  const { fps } = useVideoConfig();
  if (globalFrame < 44 || globalFrame >= hideAfterFrame) {
    return null;
  }

  const enter = spring({
    frame: globalFrame - 44,
    fps,
    config: { damping: 18, stiffness: 160, mass: 0.8 },
  });

  const exitOpacity = interpolate(globalFrame, [hideAfterFrame - 8, hideAfterFrame], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        position: 'absolute',
        top: SAFE_PADDING.top,
        left: SAFE_PADDING.left,
        opacity: enter * exitOpacity,
        transform: `translateY(${(1 - enter) * -14}px)`,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '12px 22px',
        borderRadius: 999,
        backgroundColor: 'rgba(0, 37, 59, 0.88)',
        border: `2px solid ${COLORS.emerald}`,
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
        zIndex: 20,
      }}
    >
      <span
        style={{
          width: 12,
          height: 12,
          borderRadius: '50%',
          backgroundColor: COLORS.emerald,
          display: 'inline-block',
        }}
      />
      <span
        style={{
          fontFamily: NHILOS_BRAND.typography.subheading,
          fontSize: 24,
          letterSpacing: '0.06em',
          color: COLORS.white,
          fontWeight: 700,
        }}
      >
        COMENTA DEMO
      </span>
    </div>
  );
};

/**
 * Beat 0 · Hook (T2 · 0..128f / 0.00–4.27s)
 * Librosa onsets: "60" at f26 (peak f33), "ya estás pagando" at f69 (onset f70).
 */
export const Beat0HookD8Scene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const amountScale = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 150, mass: 0.9 },
  });

  const pulseAt60 = interpolate(frame, [24, 30, 40], [1, 1.07, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Visual reset < 1.3s: coral underline draws across at f32..44
  const underlineProgress = interpolate(frame, [32, 44], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Punchline snaps in at f67 (just before "ya estás pagando" onset f69)
  const punchSpring = spring({
    frame: Math.max(0, frame - 66),
    fps,
    config: { damping: 17, stiffness: 160, mass: 0.85 },
  });

  const fadeOut = interpolate(frame, [120, 128], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ opacity: fadeOut }}>
      <BackgroundStage />
      <AbsoluteFill
        style={{
          padding: `${SAFE_PADDING.top + 92}px ${SAFE_PADDING.right}px ${SAFE_PADDING.bottom}px ${SAFE_PADDING.left}px`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          gap: 34,
        }}
      >
        <div
          style={{
            fontFamily: NHILOS_BRAND.typography.subheading,
            fontSize: 28,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: COLORS.muted,
          }}
        >
          SI TU CAJA PIERDE APENAS
        </div>

        <div
          style={{
            position: 'relative',
            display: 'inline-flex',
            flexDirection: 'column',
            alignItems: 'center',
            transform: `scale(${(0.88 + 0.12 * amountScale) * pulseAt60})`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 18,
              fontFamily: NHILOS_BRAND.typography.heading,
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 0.95,
            }}
          >
            <span
              style={{
                fontSize: 168,
                fontWeight: 900,
                color: COLORS.amber,
                letterSpacing: '-0.03em',
                textShadow: '0 14px 40px rgba(245, 158, 11, 0.25)',
              }}
            >
              C$60
            </span>
            <span
              style={{
                fontSize: 54,
                fontWeight: 700,
                color: COLORS.white,
              }}
            >
              / día
            </span>
          </div>

          <div
            style={{
              marginTop: 18,
              height: 10,
              width: 540,
              borderRadius: 999,
              backgroundColor: 'rgba(255, 255, 255, 0.1)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${underlineProgress * 100}%`,
                backgroundColor: COLORS.coral,
                borderRadius: 999,
              }}
            />
          </div>
        </div>

        <div
          style={{
            opacity: punchSpring,
            transform: `translateY(${(1 - punchSpring) * 26}px)`,
            padding: '28px 34px',
            borderRadius: 24,
            backgroundColor: COLORS.cardCoralBg,
            border: `2px solid ${COLORS.cardCoralBorder}`,
            maxWidth: 820,
          }}
        >
          <div
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontSize: 50,
              lineHeight: 1.18,
              color: COLORS.white,
              fontWeight: 700,
            }}
          >
            Ya estás pagando un POS{' '}
            <span style={{ color: COLORS.coral }}>sin tenerlo</span>
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/**
 * Beat 1 · Multiplicación (T2 · 128..253f global / 0..125f local)
 * Librosa onsets: "vuelto" local f5, "cobro" local f36, "1,800" local f73 (counter f58..88).
 */
export const Beat1MultiplicacionD8Scene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const fadeIn = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const fadeOut = interpolate(frame, [117, 125], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const pill1 = spring({
    frame: Math.max(0, frame - 2),
    fps,
    config: { damping: 18, stiffness: 165, mass: 0.85 },
  });

  const pill2 = spring({
    frame: Math.max(0, frame - 35),
    fps,
    config: { damping: 18, stiffness: 165, mass: 0.85 },
  });

  const mathCard = spring({
    frame: Math.max(0, frame - 52),
    fps,
    config: { damping: 16, stiffness: 150, mass: 0.9 },
  });

  const counterProgress = interpolate(frame, [58, 86], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const displayAmount = Math.round(counterProgress * 1800);
  const formattedAmount = displayAmount.toLocaleString('en-US');

  const hitPulse = interpolate(frame, [72, 78, 90], [1, 1.06, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ opacity: fadeIn * fadeOut }}>
      <BackgroundStage />
      <AbsoluteFill
        style={{
          padding: `${SAFE_PADDING.top + 88}px ${SAFE_PADDING.right}px ${SAFE_PADDING.bottom}px ${SAFE_PADDING.left}px`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 30,
        }}
      >
        <div
          style={{
            fontFamily: NHILOS_BRAND.typography.subheading,
            fontSize: 44,
            lineHeight: 1.15,
            color: COLORS.white,
            fontWeight: 700,
          }}
        >
          Así se escapa sin notarlo
        </div>

        {/* Two cause pills synced to voice onsets */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            style={{
              opacity: pill1,
              transform: `translateX(${(1 - pill1) * -28}px)`,
              display: 'flex',
              alignItems: 'center',
              gap: 18,
              padding: '22px 28px',
              borderRadius: 20,
              backgroundColor: COLORS.cardDark,
              border: `1.5px solid ${COLORS.cardBorder}`,
            }}
          >
            <span
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                backgroundColor: 'rgba(245, 158, 11, 0.18)',
                border: `2px solid ${COLORS.amber}`,
                color: COLORS.amber,
                fontFamily: NHILOS_BRAND.typography.subheading,
                fontSize: 24,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              1
            </span>
            <span
              style={{
                fontFamily: NHILOS_BRAND.typography.body,
                fontSize: 34,
                color: COLORS.white,
                fontWeight: 600,
              }}
            >
              Un vuelto mal dado en caja
            </span>
          </div>

          <div
            style={{
              opacity: pill2,
              transform: `translateX(${(1 - pill2) * -28}px)`,
              display: 'flex',
              alignItems: 'center',
              gap: 18,
              padding: '22px 28px',
              borderRadius: 20,
              backgroundColor: COLORS.cardDark,
              border: `1.5px solid ${COLORS.cardBorder}`,
            }}
          >
            <span
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                backgroundColor: 'rgba(245, 158, 11, 0.18)',
                border: `2px solid ${COLORS.amber}`,
                color: COLORS.amber,
                fontFamily: NHILOS_BRAND.typography.subheading,
                fontSize: 24,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              2
            </span>
            <span
              style={{
                fontFamily: NHILOS_BRAND.typography.body,
                fontSize: 34,
                color: COLORS.white,
                fontWeight: 600,
              }}
            >
              Un cobro que no se anotó
            </span>
          </div>
        </div>

        {/* Kinetic multiplication card */}
        <div
          style={{
            opacity: mathCard,
            transform: `translateY(${(1 - mathCard) * 32}px) scale(${hitPulse})`,
            padding: '34px 36px',
            borderRadius: 28,
            backgroundColor: COLORS.cardCoralBg,
            border: `2.5px solid ${COLORS.coral}`,
            boxShadow: '0 18px 46px rgba(239, 68, 68, 0.2)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
            textAlign: 'center',
          }}
        >
          <div
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontSize: 38,
              color: COLORS.amber,
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '0.02em',
            }}
          >
            C$60 × 30 días
          </div>
          <div
            style={{
              fontFamily: NHILOS_BRAND.typography.heading,
              fontSize: 108,
              fontWeight: 900,
              lineHeight: 1,
              color: COLORS.white,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            C${formattedAmount}
          </div>
          <div
            style={{
              fontFamily: NHILOS_BRAND.typography.body,
              fontSize: 30,
              color: COLORS.muted,
              fontWeight: 600,
            }}
          >
            al mes perdidos sin registro
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/**
 * Beat 2 · Gráfico Vectorial T3 (253..393f global / 0..140f local)
 * Librosa onsets:
 *   - f6..36: Coral bar rises ("Con lo que se escapa en un mes")
 *   - f40..72: Emerald bar rises ("ya cubres la mensualidad de un POS real")
 *   - f70..86: Horizontal dashed parity line draws across
 *   - f96, f106, f116: 3 control pills cascade ("pero con control en caja")
 */
export const Beat2GraficoT3Scene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const fadeIn = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const fadeOut = interpolate(frame, [132, 140], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const coralBarProgress = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 18, stiffness: 110, mass: 1 },
  });

  const emeraldBarProgress = spring({
    frame: Math.max(0, frame - 40),
    fps,
    config: { damping: 18, stiffness: 110, mass: 1 },
  });

  const parityLineProgress = interpolate(frame, [66, 84], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const maxBarHeight = 300;
  const coralHeight = Math.round(coralBarProgress * maxBarHeight);
  const emeraldHeight = Math.round(emeraldBarProgress * maxBarHeight);

  const badges = [
    { label: 'Sin internet', start: 94 },
    { label: 'Inventario', start: 104 },
    { label: 'Consecutivos', start: 114 },
  ] as const;

  return (
    <AbsoluteFill style={{ opacity: fadeIn * fadeOut }}>
      <BackgroundStage />
      <AbsoluteFill
        style={{
          padding: `${SAFE_PADDING.top + 84}px ${SAFE_PADDING.right}px ${SAFE_PADDING.bottom}px ${SAFE_PADDING.left}px`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 28,
        }}
      >
        <div
          style={{
            fontFamily: NHILOS_BRAND.typography.subheading,
            fontSize: 42,
            lineHeight: 1.15,
            color: COLORS.white,
            fontWeight: 700,
            textAlign: 'center',
          }}
        >
          Mismo monto mensual.{' '}
          <span style={{ color: COLORS.emerald }}>Otro resultado.</span>
        </div>

        {/* Clean T3 2-column vector bar chart */}
        <div
          style={{
            position: 'relative',
            padding: '28px 28px 28px',
            borderRadius: 28,
            backgroundColor: 'rgba(0, 21, 34, 0.72)',
            border: `1.5px solid ${COLORS.cardBorder}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          {/* Parity pill cleanly above bars (zero overlap with labels) */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              opacity: parityLineProgress,
            }}
          >
            <div
              style={{
                padding: '8px 22px',
                borderRadius: 999,
                backgroundColor: 'rgba(245, 158, 11, 0.14)',
                border: `1.5px solid ${COLORS.amber}`,
                fontFamily: NHILOS_BRAND.typography.subheading,
                fontSize: 22,
                letterSpacing: '0.08em',
                color: COLORS.amber,
                fontWeight: 700,
              }}
            >
              ≈ MENSUALIDAD CUBIERTA
            </div>
          </div>

          <div
            style={{
              position: 'relative',
              display: 'flex',
              justifyContent: 'space-around',
              alignItems: 'flex-end',
              height: 425,
              gap: 36,
            }}
          >
            {/* Dashed parity line aligned cleanly at the top edge of both bars (54px label + 300px bar = 354px from bottom) */}
            <svg
              width="100%"
              height="8"
              viewBox="0 0 800 8"
              preserveAspectRatio="none"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 356,
                opacity: parityLineProgress,
                pointerEvents: 'none',
                zIndex: 4,
              }}
            >
              <line
                x1="0"
                y1="4"
                x2={800 * parityLineProgress}
                y2="4"
                stroke={COLORS.amber}
                strokeWidth="3"
                strokeDasharray="14 10"
              />
            </svg>

            {/* Left Bar: Fuga diaria */}
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'flex-end',
                height: '100%',
              }}
            >
              <div
                style={{
                  fontFamily: NHILOS_BRAND.typography.heading,
                  fontSize: 44,
                  fontWeight: 900,
                  color: COLORS.coral,
                  fontVariantNumeric: 'tabular-nums',
                  marginBottom: 20,
                  opacity: coralBarProgress,
                }}
              >
                C$1,800
              </div>
              <div
                style={{
                  width: '100%',
                  maxWidth: 320,
                  height: coralHeight,
                  borderRadius: '22px 22px 8px 8px',
                  background: 'linear-gradient(180deg, #EF4444 0%, #991B1B 100%)',
                  border: '2px solid rgba(255, 255, 255, 0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 18,
                  textAlign: 'center',
                }}
              >
                <span
                  style={{
                    fontFamily: NHILOS_BRAND.typography.body,
                    fontSize: 28,
                    fontWeight: 700,
                    color: COLORS.white,
                    opacity: coralBarProgress > 0.55 ? 1 : 0,
                  }}
                >
                  Cero registro
                </span>
              </div>
              <div
                style={{
                  marginTop: 16,
                  height: 38,
                  fontFamily: NHILOS_BRAND.typography.subheading,
                  fontSize: 28,
                  color: COLORS.muted,
                  fontWeight: 700,
                  textAlign: 'center',
                }}
              >
                Fuga sin control
              </div>
            </div>

            {/* Right Bar: Con NHILOS */}
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'flex-end',
                height: '100%',
              }}
            >
              <div
                style={{
                  fontFamily: NHILOS_BRAND.typography.heading,
                  fontSize: 44,
                  fontWeight: 900,
                  color: COLORS.emerald,
                  marginBottom: 20,
                  opacity: emeraldBarProgress,
                }}
              >
                POS REAL
              </div>
              <div
                style={{
                  width: '100%',
                  maxWidth: 320,
                  height: emeraldHeight,
                  borderRadius: '22px 22px 8px 8px',
                  background: `linear-gradient(180deg, ${COLORS.emerald} 0%, #007A52 100%)`,
                  border: `2px solid ${COLORS.emeraldLight}`,
                  boxShadow: '0 16px 40px rgba(0, 191, 129, 0.28)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 18,
                  textAlign: 'center',
                }}
              >
                <span
                  style={{
                    fontFamily: NHILOS_BRAND.typography.body,
                    fontSize: 28,
                    fontWeight: 700,
                    color: COLORS.bgDeep,
                    opacity: emeraldBarProgress > 0.55 ? 1 : 0,
                  }}
                >
                  Control en caja
                </span>
              </div>
              <div
                style={{
                  marginTop: 16,
                  height: 38,
                  fontFamily: NHILOS_BRAND.typography.subheading,
                  fontSize: 28,
                  color: COLORS.white,
                  fontWeight: 700,
                  textAlign: 'center',
                }}
              >
                Con NHILOS
              </div>
            </div>
          </div>
        </div>

        {/* 3 crisp control badges synced to "pero con control en caja" */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            flexWrap: 'wrap',
            gap: 14,
          }}
        >
          {badges.map((badge) => {
            const p = spring({
              frame: Math.max(0, frame - badge.start),
              fps,
              config: { damping: 18, stiffness: 170, mass: 0.8 },
            });
            return (
              <div
                key={badge.label}
                style={{
                  opacity: p,
                  transform: `translateY(${(1 - p) * 18}px)`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '14px 22px',
                  borderRadius: 999,
                  backgroundColor: COLORS.cardEmeraldBg,
                  border: `2px solid ${COLORS.cardEmeraldBorder}`,
                }}
              >
                <span
                  style={{
                    color: COLORS.emerald,
                    fontWeight: 900,
                    fontSize: 24,
                  }}
                >
                  ✓
                </span>
                <span
                  style={{
                    fontFamily: NHILOS_BRAND.typography.body,
                    fontSize: 26,
                    color: COLORS.white,
                    fontWeight: 600,
                  }}
                >
                  {badge.label}
                </span>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/**
 * Beat 3 · Resolución y CTA (T2 · 393..500f global / 0..107f local)
 * Librosa onset: "DEMO" at global f404 (local f11).
 */
export const Beat3CtaD8Scene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 17, stiffness: 150, mass: 0.85 },
  });

  const demoPulse = interpolate(frame, [9, 14, 24], [1, 1.07, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const gentlePulse = 1 + 0.025 * Math.sin((frame / fps) * Math.PI * 2.2);

  // Seamless loop fade back to #00253B
  const loopFade = interpolate(frame, [96, 107], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ opacity: loopFade }}>
      <BackgroundStage />
      <AbsoluteFill
        style={{
          padding: `${SAFE_PADDING.top + 60}px ${SAFE_PADDING.right}px ${SAFE_PADDING.bottom}px ${SAFE_PADDING.left}px`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          gap: 36,
        }}
      >
        <div
          style={{
            opacity: enter,
            transform: `translateY(${(1 - enter) * 20}px)`,
            fontFamily: NHILOS_BRAND.typography.subheading,
            fontSize: 54,
            lineHeight: 1.15,
            color: COLORS.white,
            fontWeight: 700,
            maxWidth: 820,
          }}
        >
          Deja de pagarlo sin tener control.
        </div>

        <div
          style={{
            opacity: enter,
            transform: `scale(${(0.9 + 0.1 * enter) * demoPulse * gentlePulse})`,
            padding: '30px 66px',
            borderRadius: 999,
            backgroundColor: COLORS.emerald,
            boxShadow: '0 20px 54px rgba(0, 191, 129, 0.38)',
          }}
        >
          <span
            style={{
              fontFamily: NHILOS_BRAND.typography.heading,
              fontSize: 56,
              fontWeight: 900,
              letterSpacing: '0.05em',
              color: COLORS.bgDeep,
            }}
          >
            COMENTA DEMO
          </span>
        </div>

        <div
          style={{
            opacity: enter,
            fontFamily: NHILOS_BRAND.typography.body,
            fontSize: 32,
            lineHeight: 1.35,
            color: COLORS.muted,
            maxWidth: 760,
          }}
        >
          Te enviamos los planes y coordinamos una demo personalizada
        </div>

        <div
          style={{
            marginTop: 14,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 16,
            opacity: enter,
          }}
        >
          <Img
            src={staticFile('logo.png')}
            style={{ height: 74, width: 'auto', objectFit: 'contain' }}
          />
          <span
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontSize: 28,
              letterSpacing: '0.06em',
              color: COLORS.emerald,
              fontWeight: 700,
            }}
          >
            nhilospos.com
          </span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
