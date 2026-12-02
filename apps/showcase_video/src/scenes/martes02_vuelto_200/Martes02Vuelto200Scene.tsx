import React from 'react';
import {
  AbsoluteFill,
  OffthreadVideo,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { NhilosLogo } from '../../components/NhilosLogo';

const FONT_INTER = "'Inter', system-ui, sans-serif";

const COLORS = {
  bgDeep: '#00253B',
  bgMid: '#003757',
  bgEdge: '#001B2C',
  cardBg: 'rgba(0, 31, 51, 0.90)',
  emerald: '#00BF81',
  emeraldTint: 'rgba(0, 191, 129, 0.14)',
  emeraldBorder: 'rgba(0, 191, 129, 0.48)',
  amber: '#F59E0B',
  amberTint: 'rgba(245, 158, 11, 0.12)',
  amberBorder: 'rgba(245, 158, 11, 0.45)',
  white: '#FFFFFF',
  muted: '#C7D7E2',
  subtle: '#94A3B8',
} as const;

const ArchitecturalBackdrop: React.FC = () => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(circle at 50% 34%, ${COLORS.bgMid} 0%, ${COLORS.bgDeep} 68%, ${COLORS.bgEdge} 100%)`,
    }}
  >
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: 0.06,
        backgroundImage:
          'linear-gradient(to right, #C7D7E2 1px, transparent 1px), linear-gradient(to bottom, #C7D7E2 1px, transparent 1px)',
        backgroundSize: '72px 72px',
      }}
    />
  </AbsoluteFill>
);

export const EarlyCtaChip: React.FC = () => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [12, 20], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        position: 'absolute',
        top: 150,
        left: 64,
        zIndex: 40,
        opacity,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 12,
        padding: '10px 20px',
        borderRadius: 999,
        background: 'rgba(0, 21, 35, 0.88)',
        border: `1.5px solid ${COLORS.emeraldBorder}`,
        fontFamily: FONT_INTER,
        fontSize: 22,
        fontWeight: 700,
        letterSpacing: '0.06em',
        color: COLORS.white,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <span
        style={{
          width: 10,
          height: 10,
          borderRadius: 999,
          backgroundColor: COLORS.emerald,
          display: 'inline-block',
        }}
      />
      <span>WHATSAPP · VUELTO · 8194 8526</span>
    </div>
  );
};

/**
 * Beat 0 (T2 · Hook Calendario + Cifra + Resolución < 3s).
 */
export const Beat0HookScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const heroEnter = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 160, mass: 0.85 },
  });
  const heroScale = interpolate(heroEnter, [0, 1], [0.94, 1]);

  const titleOpacity = interpolate(frame, [8, 16], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Reset visual en f45 (1.5s) con la dirección de resolución clara < 3s
  const payoffEnter = spring({
    frame: Math.max(0, frame - 45),
    fps,
    config: { damping: 18, stiffness: 150, mass: 0.85 },
  });
  const payoffOpacity = interpolate(frame, [45, 54], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const payoffY = interpolate(payoffEnter, [0, 1], [18, 0]);

  return (
    <AbsoluteFill style={{ fontFamily: FONT_INTER }}>
      <ArchitecturalBackdrop />

      <div
        style={{
          position: 'absolute',
          inset: 0,
          paddingTop: 250,
          paddingBottom: 440,
          paddingLeft: 72,
          paddingRight: 112,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'flex-start',
          gap: 28,
        }}
      >
        <div
          style={{
            padding: '10px 22px',
            borderRadius: 999,
            background: COLORS.amberTint,
            border: `1.5px solid ${COLORS.amberBorder}`,
            color: COLORS.amber,
            fontSize: 24,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
          }}
        >
          Diciembre · Hora pico en mostrador
        </div>

        <div
          style={{
            fontSize: 156,
            fontWeight: 900,
            lineHeight: 0.96,
            letterSpacing: '-0.03em',
            color: COLORS.amber,
            fontVariantNumeric: 'tabular-nums',
            transform: `scale(${heroScale})`,
            transformOrigin: 'left center',
          }}
        >
          C$ 200
        </div>

        <div
          style={{
            fontSize: 60,
            fontWeight: 800,
            lineHeight: 1.14,
            letterSpacing: '-0.02em',
            color: COLORS.white,
            opacity: titleOpacity,
          }}
        >
          ¿Vuelto contado a mano con la fila llena?
        </div>

        <div
          style={{
            marginTop: 8,
            padding: '20px 28px',
            borderRadius: 20,
            background: COLORS.emeraldTint,
            border: `1.5px solid ${COLORS.emeraldBorder}`,
            fontSize: 38,
            fontWeight: 700,
            lineHeight: 1.25,
            color: COLORS.emerald,
            opacity: payoffOpacity,
            transform: `translateY(${payoffY}px)`,
          }}
        >
          En un toque ves el vuelto exacto.
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 1 (T5 · Grabación real S23 sin recortes ni amputaciones).
 * Video fuente: 1080x2184 (ratio 1:2.022). Contenedor interior exacto: 560x1132 (ratio 1:2.021).
 */
export const Beat1PosScreenScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const frameEnter = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 150, mass: 0.9 },
  });

  const baseScale = interpolate(frameEnter, [0, 1], [0.96, 1.0]);
  const frameOpacity = interpolate(frame, [0, 6], [0.25, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Al tocar chip C$ 200 (~f78), acento sutil en el marco completo (sin recortar el video interior)
  const emeraldGlow = interpolate(frame, [77, 92], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const emphasisScale = interpolate(frame, [78, 108], [1.0, 1.03], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        fontFamily: FONT_INTER,
        alignItems: 'center',
        justifyContent: 'flex-start',
        paddingTop: 220,
      }}
    >
      <ArchitecturalBackdrop />

      <div
        style={{
          position: 'relative',
          zIndex: 10,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 18,
          transform: `scale(${baseScale * emphasisScale})`,
          opacity: frameOpacity,
        }}
      >
        <div
          style={{
            padding: 10,
            borderRadius: 42,
            background: '#081826',
            border: `3px solid ${
              emeraldGlow > 0.2
                ? `rgba(0, 191, 129, ${0.42 + 0.52 * emeraldGlow})`
                : 'rgba(199, 215, 226, 0.28)'
            }`,
            boxShadow:
              emeraldGlow > 0.2
                ? `0 24px 64px rgba(0, 0, 0, 0.50), 0 0 36px rgba(0, 191, 129, ${0.26 * emeraldGlow})`
                : '0 24px 64px rgba(0, 0, 0, 0.50)',
          }}
        >
          <div
            style={{
              width: 560,
              height: 1132,
              borderRadius: 32,
              overflow: 'hidden',
              background: '#FFFFFF',
            }}
          >
            <OffthreadVideo
              src={staticFile('video/martes02/beat1_screen_pos.mp4')}
              muted
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
              }}
            />
          </div>
        </div>

        <div
          style={{
            fontSize: 24,
            fontWeight: 500,
            letterSpacing: '0.02em',
            color: COLORS.subtle,
          }}
        >
          Pantalla real · negocio de ejemplo
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 2 (T4 · Tarjeta guardable de operación real).
 */
export const Beat2ResumenCardScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardEnter = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 155, mass: 0.85 },
  });
  const cardScale = interpolate(cardEnter, [0, 1], [0.95, 1]);
  const cardOpacity = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const highlightOpacity = interpolate(frame, [24, 34], [0.35, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ fontFamily: FONT_INTER }}>
      <ArchitecturalBackdrop />

      <div
        style={{
          position: 'absolute',
          inset: 0,
          paddingTop: 250,
          paddingBottom: 440,
          paddingLeft: 64,
          paddingRight: 112,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            background: COLORS.cardBg,
            border: `2px solid ${COLORS.emeraldBorder}`,
            borderRadius: 28,
            padding: '44px 40px',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            gap: 28,
            opacity: cardOpacity,
            transform: `scale(${cardScale})`,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <div
            style={{
              fontSize: 24,
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: COLORS.emerald,
            }}
          >
            Cobro en 1 toque · Diciembre
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 18,
              borderTop: '1px solid rgba(199, 215, 226, 0.16)',
              borderBottom: '1px solid rgba(199, 215, 226, 0.16)',
              paddingTop: 22,
              paddingBottom: 22,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
              }}
            >
              <span style={{ fontSize: 34, fontWeight: 500, color: COLORS.muted }}>
                Venta
              </span>
              <span style={{ fontSize: 40, fontWeight: 800, color: COLORS.white }}>
                C$ 185.00
              </span>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
              }}
            >
              <span style={{ fontSize: 34, fontWeight: 500, color: COLORS.muted }}>
                Billete recibido
              </span>
              <span style={{ fontSize: 40, fontWeight: 800, color: COLORS.amber }}>
                C$ 200.00
              </span>
            </div>
          </div>

          <div
            style={{
              background: COLORS.emeraldTint,
              border: `1.5px solid ${COLORS.emeraldBorder}`,
              borderRadius: 20,
              padding: '24px 28px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              opacity: highlightOpacity,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
              }}
            >
              <span style={{ fontSize: 34, fontWeight: 700, color: COLORS.white }}>
                Vuelto exacto
              </span>
              <span style={{ fontSize: 52, fontWeight: 900, color: COLORS.emerald }}>
                C$ 15.00
              </span>
            </div>
            <div style={{ fontSize: 24, fontWeight: 500, color: COLORS.muted }}>
              Equivalente: US$ 0.41 al cambio del día
            </div>
          </div>

          <div
            style={{
              fontSize: 30,
              fontWeight: 600,
              lineHeight: 1.35,
              color: COLORS.white,
            }}
          >
            Para pulpería, cafetería o fritanga en Nicaragua.
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 3 (Otro · Cierre sobrio NHILOS + Loop limpio a f0).
 * Total: 78 frames. Últimos 12 frames (f66..f78) desvanecen contenido a fondo puro igual a f0.
 */
export const Beat3BrandCtaScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 150, mass: 0.85 },
  });
  const fadeIn = interpolate(frame, [0, 6], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const loopFadeOut = interpolate(frame, [66, 77], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const contentOpacity = Math.min(fadeIn, loopFadeOut);
  const contentScale = interpolate(enter, [0, 1], [0.96, 1]);

  return (
    <AbsoluteFill style={{ fontFamily: FONT_INTER }}>
      <ArchitecturalBackdrop />

      <div
        style={{
          position: 'absolute',
          inset: 0,
          paddingTop: 170,
          paddingBottom: 360,
          paddingLeft: 80,
          paddingRight: 80,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          gap: 28,
          opacity: contentOpacity,
          transform: `scale(${contentScale})`,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <div
            style={{
              width: 108,
              height: 108,
              borderRadius: 26,
              overflow: 'hidden',
              border: `2px solid ${COLORS.emeraldBorder}`,
              backgroundColor: COLORS.bgMid,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <NhilosLogo size={108} />
          </div>
          <span
            style={{
              fontSize: 34,
              fontWeight: 800,
              letterSpacing: '0.16em',
              color: COLORS.white,
              textTransform: 'uppercase',
            }}
          >
            NHILOS POS
          </span>
        </div>

        <p
          style={{
            margin: 0,
            fontSize: 30,
            fontWeight: 500,
            color: COLORS.muted,
            maxWidth: 700,
          }}
        >
          Conectamos los hilos de tu negocio.
        </p>

        <div
          style={{
            marginTop: 12,
            background: COLORS.emerald,
            color: COLORS.bgDeep,
            padding: '26px 48px',
            borderRadius: 22,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span style={{ fontSize: 44, fontWeight: 900, lineHeight: 1.15 }}>
            Escribinos Vuelto
          </span>
          <span style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.2 }}>
            WhatsApp +505 8194 8526
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
