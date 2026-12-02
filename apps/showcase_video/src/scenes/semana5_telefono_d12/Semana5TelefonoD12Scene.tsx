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

const SAFE_PADDING = {
  top: 152,
  bottom: 430,
  left: 84,
  right: 124,
} as const;

const COLORS = {
  bgDeep: '#00253B',
  bgMid: '#003757',
  emerald: '#00BF81',
  emeraldSoft: 'rgba(0, 191, 129, 0.14)',
  emeraldBorder: 'rgba(0, 191, 129, 0.55)',
  amber: '#F59E0B',
  amberSoft: 'rgba(245, 158, 11, 0.14)',
  amberBorder: 'rgba(245, 158, 11, 0.45)',
  coral: '#EF4444',
  white: '#FFFFFF',
  muted: '#C7D7E2',
  subtle: '#8FAAC0',
  cardDark: 'rgba(6, 28, 44, 0.86)',
  cardBorder: 'rgba(199, 215, 226, 0.18)',
} as const;

const BackgroundCanvas: React.FC = () => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(circle at 50% 24%, ${COLORS.bgMid} 0%, ${COLORS.bgDeep} 68%, #001B2C 100%)`,
    }}
  >
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: 0.08,
        backgroundImage:
          'linear-gradient(to right, #C7D7E2 1px, transparent 1px), linear-gradient(to bottom, #C7D7E2 1px, transparent 1px)',
        backgroundSize: '72px 72px',
      }}
    />
  </AbsoluteFill>
);

export const EarlyCtaChip: React.FC<{ globalFrame: number; hideAfterFrame: number }> = ({
  globalFrame,
  hideAfterFrame,
}) => {
  const enterOpacity = interpolate(globalFrame, [48, 60], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const exitOpacity = interpolate(globalFrame, [hideAfterFrame - 10, hideAfterFrame], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const opacity = Math.min(enterOpacity, exitOpacity);
  if (opacity <= 0.01) return null;

  return (
    <div
      style={{
        position: 'absolute',
        top: 148,
        left: SAFE_PADDING.left,
        zIndex: 40,
        opacity,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '10px 20px',
        borderRadius: 999,
        background: 'rgba(0, 37, 59, 0.92)',
        border: `2px solid ${COLORS.emeraldBorder}`,
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
      }}
    >
      <span
        style={{
          width: 12,
          height: 12,
          borderRadius: 999,
          backgroundColor: COLORS.emerald,
          boxShadow: `0 0 12px ${COLORS.emerald}`,
          display: 'inline-block',
        }}
      />
      <span
        style={{
          fontFamily: NHILOS_BRAND.typography.subheading,
          fontSize: 24,
          fontWeight: 700,
          letterSpacing: '0.06em',
          color: COLORS.white,
        }}
      >
        COMENTA DEMO
      </span>
    </div>
  );
};

export const Beat0HookScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const priceScale = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 160, mass: 0.8 },
    from: 0.88,
    to: 1,
  });

  // Reset visual < 1.5s: strike-through slices across $400 at frame 34..46
  const strikeProgress = interpolate(frame, [34, 46], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const shakeX =
    frame >= 36 && frame <= 48
      ? Math.sin((frame - 36) * 2.1) * interpolate(frame, [36, 48], [10, 0])
      : 0;

  const questionOpacity = interpolate(frame, [6, 18], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const questionY = interpolate(frame, [6, 18], [20, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const subTagOpacity = interpolate(frame, [44, 56], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const exitOpacity = interpolate(frame, [94, 102], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      <BackgroundCanvas />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          paddingTop: SAFE_PADDING.top + 80,
          paddingBottom: SAFE_PADDING.bottom,
          paddingLeft: SAFE_PADDING.left,
          paddingRight: SAFE_PADDING.right,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'flex-start',
          opacity: exitOpacity,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            padding: '10px 22px',
            borderRadius: 999,
            backgroundColor: COLORS.amberSoft,
            border: `1.5px solid ${COLORS.amberBorder}`,
            marginBottom: 34,
          }}
        >
          <span
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontSize: 26,
              fontWeight: 700,
              letterSpacing: '0.08em',
              color: COLORS.amber,
            }}
          >
            MITO DE HARDWARE POS
          </span>
        </div>

        <div
          style={{
            position: 'relative',
            display: 'inline-block',
            transform: `translateX(${shakeX}px) scale(${priceScale})`,
            transformOrigin: 'left center',
            marginBottom: 32,
          }}
        >
          <span
            style={{
              fontFamily: NHILOS_BRAND.typography.heading,
              fontSize: 196,
              lineHeight: 0.95,
              fontWeight: 800,
              color: COLORS.amber,
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '-0.02em',
              textShadow: '0 14px 40px rgba(245, 158, 11, 0.25)',
            }}
          >
            $400
          </span>

          {/* Animated coral diagonal strike */}
          <div
            style={{
              position: 'absolute',
              left: -18,
              top: '50%',
              width: `${strikeProgress * 108}%`,
              height: 18,
              borderRadius: 10,
              backgroundColor: COLORS.coral,
              transform: 'translateY(-50%) rotate(-9deg)',
              transformOrigin: 'left center',
              boxShadow: '0 6px 22px rgba(239, 68, 68, 0.55)',
            }}
          />
        </div>

        <h1
          style={{
            margin: 0,
            fontFamily: NHILOS_BRAND.typography.subheading,
            fontSize: 60,
            lineHeight: 1.15,
            fontWeight: 700,
            color: COLORS.white,
            opacity: questionOpacity,
            transform: `translateY(${questionY}px)`,
            maxWidth: 860,
          }}
        >
          ¿Gastar eso en una caja solo para ordenar tus ventas?
        </h1>

        <p
          style={{
            margin: '32px 0 0 0',
            fontFamily: NHILOS_BRAND.typography.body,
            fontSize: 34,
            lineHeight: 1.35,
            fontWeight: 500,
            color: COLORS.emerald,
            opacity: subTagOpacity,
          }}
        >
          No hace falta comprar equipo pesado para empezar.
        </p>
      </div>
    </AbsoluteFill>
  );
};

export const Beat1ContrasteScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterOpacity = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const exitOpacity = interpolate(frame, [133, 141], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const card1Slide = spring({
    frame: Math.max(0, frame - 4),
    fps,
    config: { damping: 18, stiffness: 150, mass: 0.9 },
    from: 36,
    to: 0,
  });
  const card1Opacity = interpolate(frame, [4, 16], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const card2Slide = spring({
    frame: Math.max(0, frame - 42),
    fps,
    config: { damping: 16, stiffness: 155, mass: 0.85 },
    from: 48,
    to: 0,
  });
  const card2Opacity = interpolate(frame, [42, 54], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      <BackgroundCanvas />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          paddingTop: SAFE_PADDING.top + 88,
          paddingBottom: SAFE_PADDING.bottom,
          paddingLeft: SAFE_PADDING.left,
          paddingRight: SAFE_PADDING.right,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 32,
          opacity: Math.min(enterOpacity, exitOpacity),
        }}
      >
        <div>
          <div
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontSize: 26,
              fontWeight: 700,
              letterSpacing: '0.1em',
              color: COLORS.subtle,
              marginBottom: 14,
            }}
          >
            ARRANCAR HOY VS ESPERAR
          </div>
          <h2
            style={{
              margin: 0,
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontSize: 52,
              lineHeight: 1.15,
              fontWeight: 700,
              color: COLORS.white,
            }}
          >
            Tu equipo actual ya sirve para empezar
          </h2>
        </div>

        {/* Card 1: Traditional POS */}
        <div
          style={{
            opacity: card1Opacity,
            transform: `translateY(${card1Slide}px)`,
            background: COLORS.cardDark,
            border: `2px solid ${COLORS.amberBorder}`,
            borderRadius: 28,
            padding: '34px 36px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                fontFamily: NHILOS_BRAND.typography.subheading,
                fontSize: 24,
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: COLORS.amber,
                padding: '6px 16px',
                borderRadius: 999,
                background: COLORS.amberSoft,
              }}
            >
              CAJA TRADICIONAL
            </span>
            <span
              style={{
                fontFamily: NHILOS_BRAND.typography.heading,
                fontSize: 54,
                fontWeight: 800,
                color: COLORS.amber,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              $400+
            </span>
          </div>

          <div
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontSize: 38,
              fontWeight: 700,
              color: COLORS.white,
            }}
          >
            PC + monitor + cajón de efectivo
          </div>

          <div
            style={{
              fontFamily: NHILOS_BRAND.typography.body,
              fontSize: 28,
              color: COLORS.muted,
              lineHeight: 1.35,
            }}
          >
            Inversión pesada antes de registrar tu primera venta.
          </div>
        </div>

        {/* Card 2: NHILOS on Android */}
        <div
          style={{
            opacity: card2Opacity,
            transform: `translateY(${card2Slide}px)`,
            background: 'linear-gradient(145deg, rgba(0, 191, 129, 0.16) 0%, rgba(6, 28, 44, 0.94) 100%)',
            border: `2.5px solid ${COLORS.emerald}`,
            borderRadius: 28,
            padding: '38px 36px',
            boxShadow: '0 20px 50px rgba(0, 191, 129, 0.16)',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span
              style={{
                fontFamily: NHILOS_BRAND.typography.subheading,
                fontSize: 24,
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: COLORS.bgDeep,
                padding: '8px 18px',
                borderRadius: 999,
                background: COLORS.emerald,
              }}
            >
              CON NHILOS
            </span>
            <div style={{ textAlign: 'right' }}>
              <div
                style={{
                  fontFamily: NHILOS_BRAND.typography.heading,
                  fontSize: 58,
                  lineHeight: 1,
                  fontWeight: 800,
                  color: COLORS.emerald,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                US$0
              </div>
              <div
                style={{
                  fontFamily: NHILOS_BRAND.typography.body,
                  fontSize: 22,
                  fontWeight: 600,
                  color: COLORS.muted,
                }}
              >
                en equipo nuevo
              </div>
            </div>
          </div>

          <div
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontSize: 42,
              lineHeight: 1.15,
              fontWeight: 700,
              color: COLORS.white,
            }}
          >
            El teléfono o tablet Android que ya tienes
          </div>

          <div
            style={{
              fontFamily: NHILOS_BRAND.typography.body,
              fontSize: 28,
              color: COLORS.muted,
              lineHeight: 1.35,
            }}
          >
            Evaluamos tu equipo actual y empiezas en días.
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

interface ProofBadgeItem {
  label: string;
  detail: string;
  startFrame: number;
}

const PROOF_BADGES: readonly ProofBadgeItem[] = [
  { label: 'Cobras sin internet', detail: 'La caja sigue operando offline', startFrame: 2 },
  { label: 'Descuentas inventario', detail: 'Cada venta actualiza tu stock', startFrame: 34 },
  { label: 'Consecutivos DT 09-2007', detail: 'Folio inalterable sin borrados', startFrame: 67 },
];

export const Beat2PruebaScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterOpacity = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const exitOpacity = interpolate(frame, [193, 201], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const phoneScale = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 150, mass: 0.9 },
    from: 0.92,
    to: 1,
  });

  const scaleBarOpacity = interpolate(frame, [125, 139], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const scaleBarY = interpolate(frame, [125, 139], [18, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      <BackgroundCanvas />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          paddingTop: SAFE_PADDING.top + 96,
          paddingBottom: SAFE_PADDING.bottom,
          paddingLeft: SAFE_PADDING.left,
          paddingRight: SAFE_PADDING.right,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 28,
          opacity: Math.min(enterOpacity, exitOpacity),
        }}
      >
        {/* Top block: Clean Android phone mockup */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            transform: `scale(${phoneScale})`,
          }}
        >
          <div
            style={{
              width: '100%',
              background: '#081826',
              borderRadius: 38,
              border: '4px solid #33536B',
              padding: '22px 26px 26px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
            }}
          >
            {/* Android top bar */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 18,
                paddingBottom: 14,
                borderBottom: '1px solid rgba(199, 215, 226, 0.16)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span
                  style={{
                    fontFamily: NHILOS_BRAND.typography.subheading,
                    fontSize: 24,
                    fontWeight: 700,
                    color: COLORS.white,
                  }}
                >
                  NHILOS POS · Android
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 14px',
                  borderRadius: 999,
                  background: COLORS.emeraldSoft,
                  border: `1px solid ${COLORS.emeraldBorder}`,
                }}
              >
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 999,
                    background: COLORS.emerald,
                    display: 'inline-block',
                  }}
                />
                <span
                  style={{
                    fontFamily: NHILOS_BRAND.typography.body,
                    fontSize: 20,
                    fontWeight: 700,
                    color: COLORS.emerald,
                  }}
                >
                  OFFLINE LISTO
                </span>
              </div>
            </div>

            {/* Clean POS Ticket Summary */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 18 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontFamily: NHILOS_BRAND.typography.body,
                  fontSize: 27,
                  color: COLORS.white,
                }}
              >
                <span>2× Capuchino 12oz</span>
                <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>C$ 230.00</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontFamily: NHILOS_BRAND.typography.body,
                  fontSize: 27,
                  color: COLORS.muted,
                }}
              >
                <span>1× Repostería del día</span>
                <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>C$ 75.00</span>
              </div>
            </div>

            {/* Total + Folio strip */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'rgba(0, 191, 129, 0.14)',
                border: `1.5px solid ${COLORS.emeraldBorder}`,
                borderRadius: 18,
                padding: '16px 22px',
              }}
            >
              <div>
                <div
                  style={{
                    fontFamily: NHILOS_BRAND.typography.body,
                    fontSize: 20,
                    color: COLORS.muted,
                  }}
                >
                  Folio correlativo A-000142 · NIO / USD
                </div>
                <div
                  style={{
                    fontFamily: NHILOS_BRAND.typography.heading,
                    fontSize: 40,
                    fontWeight: 800,
                    color: COLORS.white,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  Total C$ 305.00
                </div>
              </div>
              <div
                style={{
                  background: COLORS.emerald,
                  color: COLORS.bgDeep,
                  fontFamily: NHILOS_BRAND.typography.subheading,
                  fontSize: 24,
                  fontWeight: 800,
                  padding: '12px 22px',
                  borderRadius: 14,
                }}
              >
                COBRAR
              </div>
            </div>
          </div>

          <div
            style={{
              marginTop: 12,
              fontFamily: NHILOS_BRAND.typography.body,
              fontSize: 22,
              color: COLORS.subtle,
              letterSpacing: '0.03em',
            }}
          >
            Pantalla de referencia · negocio de ejemplo
          </div>
        </div>

        {/* Middle block: 3 operational proof pills */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {PROOF_BADGES.map((item) => {
            const pOpacity = interpolate(frame, [item.startFrame, item.startFrame + 12], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            });
            const pX = interpolate(frame, [item.startFrame, item.startFrame + 12], [-24, 0], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            });
            return (
              <div
                key={item.label}
                style={{
                  opacity: pOpacity,
                  transform: `translateX(${pX}px)`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 20,
                  background: COLORS.cardDark,
                  border: `1.5px solid ${COLORS.emeraldBorder}`,
                  borderRadius: 20,
                  padding: '18px 24px',
                }}
              >
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 999,
                    background: COLORS.emerald,
                    color: COLORS.bgDeep,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: NHILOS_BRAND.typography.heading,
                    fontSize: 26,
                    fontWeight: 900,
                    flexShrink: 0,
                  }}
                >
                  ✓
                </div>
                <div>
                  <div
                    style={{
                      fontFamily: NHILOS_BRAND.typography.subheading,
                      fontSize: 32,
                      fontWeight: 700,
                      color: COLORS.white,
                      lineHeight: 1.15,
                    }}
                  >
                    {item.label}
                  </div>
                  <div
                    style={{
                      fontFamily: NHILOS_BRAND.typography.body,
                      fontSize: 24,
                      color: COLORS.muted,
                    }}
                  >
                    {item.detail}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom scalability callout */}
        <div
          style={{
            opacity: scaleBarOpacity,
            transform: `translateY(${scaleBarY}px)`,
            background: 'rgba(245, 158, 11, 0.12)',
            border: `1.5px solid ${COLORS.amberBorder}`,
            borderRadius: 20,
            padding: '18px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span
            style={{
              fontFamily: NHILOS_BRAND.typography.body,
              fontSize: 26,
              fontWeight: 600,
              color: COLORS.white,
              lineHeight: 1.3,
            }}
          >
            <strong style={{ color: COLORS.amber }}>¿Luego creces?</strong> Sumas terminal Android con impresora 58mm sin cambiar de sistema.
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Beat3CtaScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterOpacity = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const loopFade = interpolate(frame, [66, 76], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const pillScale = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 14, stiffness: 150, mass: 0.85 },
    from: 0.86,
    to: 1,
  });

  const pulse = 1 + Math.sin(frame * 0.22) * 0.018;

  return (
    <AbsoluteFill>
      <BackgroundCanvas />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          paddingTop: SAFE_PADDING.top + 60,
          paddingBottom: SAFE_PADDING.bottom,
          paddingLeft: 110,
          paddingRight: 110,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          gap: 34,
          opacity: Math.min(enterOpacity, loopFade),
        }}
      >
        <h2
          style={{
            margin: 0,
            fontFamily: NHILOS_BRAND.typography.subheading,
            fontSize: 60,
            lineHeight: 1.15,
            fontWeight: 700,
            color: COLORS.white,
            maxWidth: 840,
          }}
        >
          No frenes el orden por el equipo.
        </h2>

        <div
          style={{
            transform: `scale(${pillScale * pulse})`,
            background: COLORS.emerald,
            color: COLORS.bgDeep,
            padding: '28px 64px',
            borderRadius: 999,
            fontFamily: NHILOS_BRAND.typography.heading,
            fontSize: 52,
            fontWeight: 900,
            letterSpacing: '0.04em',
            boxShadow: '0 20px 55px rgba(0, 191, 129, 0.38)',
          }}
        >
          COMENTA DEMO
        </div>

        <p
          style={{
            margin: 0,
            fontFamily: NHILOS_BRAND.typography.body,
            fontSize: 32,
            lineHeight: 1.35,
            color: COLORS.muted,
            maxWidth: 760,
          }}
        >
          Evaluamos tu equipo Android en una <strong style={{ color: COLORS.white }}>demo personalizada</strong>.
        </p>

        <div
          style={{
            marginTop: 28,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <Img
            src={staticFile('logo.png')}
            style={{
              height: 96,
              width: 'auto',
              objectFit: 'contain',
            }}
          />
          <span
            style={{
              fontFamily: NHILOS_BRAND.typography.body,
              fontSize: 26,
              fontWeight: 600,
              letterSpacing: '0.05em',
              color: COLORS.emerald,
            }}
          >
            nhilospos.com
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
