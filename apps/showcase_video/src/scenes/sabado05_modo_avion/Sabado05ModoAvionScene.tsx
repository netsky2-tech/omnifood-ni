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
        bottom: 330,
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
      <span>WHATSAPP · OFFLINE · 8194 8526</span>
    </div>
  );
};

const PhoneFrame: React.FC<{
  src: string;
  width: number;
  height: number;
  innerScale?: number;
  innerOrigin?: string;
  glow?: number;
}> = ({ src, width, height, innerScale = 1, innerOrigin = '50% 50%', glow = 0 }) => (
  <div
    style={{
      padding: 10,
      borderRadius: 42,
      background: '#081826',
      border: `3px solid ${
        glow > 0.2
          ? `rgba(0, 191, 129, ${0.42 + 0.52 * glow})`
          : 'rgba(199, 215, 226, 0.28)'
      }`,
      boxShadow:
        glow > 0.2
          ? `0 24px 64px rgba(0, 0, 0, 0.50), 0 0 36px rgba(0, 191, 129, ${0.26 * glow})`
          : '0 24px 64px rgba(0, 0, 0, 0.50)',
    }}
  >
    <div
      style={{
        width,
        height,
        borderRadius: 32,
        overflow: 'hidden',
        background: '#FFFFFF',
      }}
    >
      <OffthreadVideo
        src={staticFile(src)}
        muted
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${innerScale})`,
          transformOrigin: innerOrigin,
        }}
      />
    </div>
  </div>
);

/**
 * Beat 0 · Hook (T1 real en 4K + T2 tipográfico).
 * Plano cenital real del usuario bajando la cortina del S23 y encendiendo el modo avión.
 */
export const Beat0HookScene: React.FC = () => {
  const frame = useCurrentFrame();

  const zoom = interpolate(frame, [0, 149], [1.0, 1.06], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const titleOpacity = interpolate(frame, [4, 14], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const payoffOpacity = interpolate(frame, [34, 48], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ fontFamily: FONT_INTER, backgroundColor: '#001B2C' }}>
      <OffthreadVideo
        src={staticFile('video/sabado05/beat0_airplane_toggle.mp4')}
        muted
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${zoom})`,
          transformOrigin: '45% 42%',
        }}
      />

      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(to bottom, rgba(0, 27, 44, 0.88) 0%, rgba(0, 27, 44, 0.55) 32%, transparent 55%)',
          pointerEvents: 'none',
        }}
      />

      <div
        style={{
          position: 'absolute',
          top: 135,
          left: 64,
          right: 64,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          opacity: titleOpacity,
        }}
      >
        <div
          style={{
            fontSize: 62,
            fontWeight: 900,
            lineHeight: 1.05,
            letterSpacing: '-0.02em',
            color: COLORS.white,
            textShadow: '0 4px 18px rgba(0, 0, 0, 0.55)',
          }}
        >
          Le apagué el internet.
        </div>
        <div
          style={{
            fontSize: 62,
            fontWeight: 900,
            lineHeight: 1.05,
            letterSpacing: '-0.02em',
            color: COLORS.amber,
            opacity: payoffOpacity,
            textShadow: '0 4px 18px rgba(0, 0, 0, 0.55)',
          }}
        >
          Y sigo vendiendo.
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 1 · Prueba (T5, grabación real S23, sin recortes de la UI).
 * Catálogo con 12 fotos → Capuchino 8oz + Croissant → C$170 → cobro C$200 → Vuelto C$30.
 */
export const Beat1OfflineSaleScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const frameEnter = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 150, mass: 0.9 },
  });
  const baseScale = interpolate(frameEnter, [0, 1], [0.97, 1.0]);
  const frameOpacity = interpolate(frame, [0, 6], [0.3, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const badgePulse = interpolate(frame, [150, 175], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ fontFamily: FONT_INTER }}>
      <ArchitecturalBackdrop />

      <div
        style={{
          position: 'absolute',
          top: 135,
          left: 64,
          right: 64,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 20,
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
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            whiteSpace: 'nowrap',
          }}
        >
          Sin red · venta real
        </div>
        <span
          style={{
            fontSize: 20,
            fontWeight: 500,
            color: COLORS.subtle,
            textAlign: 'right',
            lineHeight: 1.25,
          }}
        >
          Pantalla real · negocio de ejemplo
        </span>
      </div>

      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'flex-start',
          paddingTop: 300,
          gap: 16,
          opacity: frameOpacity,
        }}
      >
        <div style={{ transform: `scale(${baseScale})` }}>
          <PhoneFrame
            src="video/sabado05/beat1_screen_offline_sale.mp4"
            width={560}
            height={1132}
            glow={badgePulse}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 2 · Resumen (T2, tarjeta guardable).
 */
export const Beat2ResumenScene: React.FC = () => {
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
  const highlightOpacity = interpolate(frame, [18, 30], [0.35, 1], {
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
            gap: 26,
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
            Venta completada sin red
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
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
                C$ 170.00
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
              justifyContent: 'space-between',
              alignItems: 'baseline',
              opacity: highlightOpacity,
            }}
          >
            <span style={{ fontSize: 34, fontWeight: 700, color: COLORS.white }}>
              Vuelto exacto
            </span>
            <span style={{ fontSize: 54, fontWeight: 900, color: COLORS.emerald }}>
              C$ 30.00
            </span>
          </div>

          <div
            style={{
              fontSize: 30,
              fontWeight: 600,
              lineHeight: 1.35,
              color: COLORS.white,
            }}
          >
            La venta quedó guardada en el equipo y sube cuando vuelve la señal.
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 3 · Cierre de marca + CTA único.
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
  const loopFadeOut = interpolate(frame, [48, 59], [1, 0], {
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
            Escribinos Offline
          </span>
          <span style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.2 }}>
            WhatsApp +505 8194 8526
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
