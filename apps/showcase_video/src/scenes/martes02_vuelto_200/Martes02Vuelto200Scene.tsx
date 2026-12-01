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
import { NHILOS_BRAND } from '../../tokens/brand';

const COLORS = {
  bgDeep: '#00253B',
  bgMid: '#003757',
  emerald: '#00BF81',
  emeraldBorder: 'rgba(0, 191, 129, 0.58)',
  amber: '#F59E0B',
  amberBorder: 'rgba(245, 158, 11, 0.50)',
  white: '#FFFFFF',
  muted: '#C7D7E2',
  scrim: 'rgba(0, 28, 46, 0.80)',
} as const;

const SafeScrimTitle: React.FC<{
  borderColor: string;
  enterDelay?: number;
  placement?: 'top' | 'bottom';
  children: React.ReactNode;
}> = ({ borderColor, enterDelay = 4, placement = 'top', children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const progress = spring({
    frame: Math.max(0, frame - enterDelay),
    fps,
    config: { damping: 18, stiffness: 160, mass: 0.8 },
  });

  const translateY = interpolate(progress, [0, 1], [-18, 0]);
  const opacity = interpolate(progress, [0, 1], [0, 1]);

  return (
    <div
      style={{
        position: 'absolute',
        ...(placement === 'bottom' ? { bottom: 340 } : { top: 164 }),
        left: 56,
        right: 120,
        display: 'flex',
        justifyContent: 'flex-start',
        zIndex: 20,
        opacity,
        transform: `translateY(${translateY}px)`,
      }}
    >
      <div
        style={{
          background: COLORS.scrim,
          border: `2px solid ${borderColor}`,
          borderRadius: 24,
          padding: '22px 32px',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.38)',
        }}
      >
        <div
          style={{
            fontFamily: NHILOS_BRAND.typography.subheading,
            fontWeight: 800,
            fontSize: 48,
            lineHeight: 1.18,
            color: COLORS.white,
            letterSpacing: '-0.01em',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

/**
 * Beat 0 (0.0s–3.0s · f0–f90): Escena física real en mostrador (T1).
 * Cero interfaz en Frame 0. Mano deja billete de C$200; segunda mano separa monedas.
 * Reset visual sutil en f45 (1.5s) con micro-zoom hacia las monedas.
 */
export const Beat0CounterOpenScene: React.FC = () => {
  const frame = useCurrentFrame();

  // El billete ocupa el 86% del ancho del recorte y queda en el tercio
  // superior, asi que el titulo va abajo para no taparlo.
  const zoom = interpolate(frame, [0, 90], [1.0, 1.06], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bgDeep }}>
      <AbsoluteFill
        style={{
          transform: `scale(${zoom})`,
          transformOrigin: '50% 36%',
        }}
      >
        <OffthreadVideo
          src={staticFile('video/martes02/beat0_counter_open.mp4')}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          }}
        />
      </AbsoluteFill>

      <SafeScrimTitle
        borderColor={COLORS.amberBorder}
        enterDelay={6}
        placement="bottom"
      >
        C$200.
        <br />
        Y el vuelto{' '}
        <span style={{ color: COLORS.amber }}>contado a mano.</span>
      </SafeScrimTitle>
    </AbsoluteFill>
  );
};

/**
 * Beat 1 (3.0s–9.0s · f90–f270): Grabación real de NHILOS POS en dispositivo (T5).
 * Muestra Total C$ 185.00 -> COBRAR -> chip C$ 200 -> Vuelto: C$ 15.00 sostenido >2.5s.
 */
export const Beat1PosScreenScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const frameEnter = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 150, mass: 0.9 },
  });

  const frameScale = interpolate(frameEnter, [0, 1], [0.96, 1.0]);
  const frameOpacity = interpolate(frame, [0, 6], [0.4, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // At local frame 78 (~2.60s into Beat 1 = 5.60s global), chip C$ 200 is tapped
  // and the emerald "Vuelto: C$ 15.00" panel illuminates (held for 3.4s).
  const emeraldGlow = interpolate(frame, [77, 92], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const modalZoom = interpolate(frame, [78, 112], [1.0, 1.11], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const pillScale = interpolate(
    spring({
      frame: Math.max(0, frame - 10),
      fps,
      config: { damping: 16, stiffness: 170, mass: 0.8 },
    }),
    [0, 1],
    [0.92, 1],
  );

  // El inset por si solo no explica la venta: el ancla dice el total primero y
  // el vuelto exacto despues, en el mismo instante en que la app lo calcula.
  const totalOpacity = interpolate(frame, [10, 18, 70, 76], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const vueltoOpacity = interpolate(frame, [74, 82], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 35%, ${COLORS.bgMid} 0%, ${COLORS.bgDeep} 72%, #001B2C 100%)`,
        alignItems: 'center',
        justifyContent: 'flex-start',
        paddingTop: 108,
      }}
    >
      {/* Subtle architectural grid */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: 0.07,
          backgroundImage:
            'linear-gradient(to right, #C7D7E2 1px, transparent 1px), linear-gradient(to bottom, #C7D7E2 1px, transparent 1px)',
          backgroundSize: '72px 72px',
        }}
      />

      {/* Phone bezel sized strictly inside 1080x1920 safe zones (top: 142, bottom: 1554 < 1600) */}
      <div
        style={{
          position: 'relative',
          width: 660,
          height: 1290,
          borderRadius: 46,
          padding: 12,
          background: '#081826',
          border: `3px solid ${
            emeraldGlow > 0.2
              ? `rgba(0, 191, 129, ${0.35 + 0.55 * emeraldGlow})`
              : 'rgba(199, 215, 226, 0.25)'
          }`,
          boxShadow:
            emeraldGlow > 0.2
              ? `0 28px 80px rgba(0, 0, 0, 0.55), 0 0 48px rgba(0, 191, 129, ${0.32 * emeraldGlow})`
              : '0 28px 80px rgba(0, 0, 0, 0.55)',
          transform: `scale(${frameScale})`,
          opacity: frameOpacity,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: '100%',
            height: '100%',
            borderRadius: 34,
            overflow: 'hidden',
            background: '#FFFFFF',
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              // Desplazar arriba y ampliar recorta el borde rebanado que la
              // hoja de pago traia en la parte superior de la grabacion.
              transform: `translateY(-34px) scale(${modalZoom * 1.06})`,
              transformOrigin: '50% 84%',
            }}
          >
            <OffthreadVideo
              src={staticFile('video/martes02/beat1_screen_pos.mp4')}
              muted
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />
          </div>
        </div>
      </div>

      {/* Ancla textual: seis segundos de interfaz sin voz ni texto no se leen */}
      <div
        style={{
          position: 'absolute',
          left: 56,
          right: 120,
          bottom: 340,
          display: 'grid',
          gridTemplateAreas: '"pill"',
          justifyItems: 'center',
          zIndex: 20,
        }}
      >
        <div
          style={{
            gridArea: 'pill',
            background: COLORS.scrim,
            border: `2px solid ${COLORS.amberBorder}`,
            borderRadius: 24,
            padding: '18px 34px',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.38)',
            opacity: totalOpacity,
            transform: `scale(${pillScale})`,
          }}
        >
          <span
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontWeight: 800,
              fontSize: 40,
              color: COLORS.white,
              letterSpacing: '-0.01em',
            }}
          >
            Total <span style={{ color: COLORS.amber }}>C$ 185.00</span>
          </span>
        </div>

        <div
          style={{
            gridArea: 'pill',
            background: COLORS.scrim,
            border: `2px solid ${COLORS.emeraldBorder}`,
            borderRadius: 24,
            padding: '18px 34px',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.38)',
            opacity: vueltoOpacity,
            transform: `scale(${pillScale})`,
          }}
        >
          <span
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontWeight: 800,
              fontSize: 40,
              color: COLORS.white,
              letterSpacing: '-0.01em',
            }}
          >
            Vuelto exacto:{' '}
            <span style={{ color: COLORS.emerald }}>C$ 15.00</span>
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 2 (9.0s–13.0s · f270–f390): Plano cenital cerrado de monedas en palma (T1).
 */
export const Beat2PalmCoinsScene: React.FC = () => {
  const frame = useCurrentFrame();

  const zoom = interpolate(frame, [0, 120], [1.0, 1.08], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bgDeep }}>
      <AbsoluteFill
        style={{
          transform: `scale(${zoom})`,
          transformOrigin: '46% 46%',
        }}
      >
        <OffthreadVideo
          src={staticFile('video/martes02/beat2_palm_coins.mp4')}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          }}
        />
      </AbsoluteFill>

      <SafeScrimTitle borderColor={COLORS.emeraldBorder} enterDelay={0}>
        Ni una moneda{' '}
        <span style={{ color: COLORS.emerald }}>de más.</span>
      </SafeScrimTitle>
    </AbsoluteFill>
  );
};

/**
 * Beat 3 (13.0s–15.0s · f390–f450): Tarjeta de marca + CTA único a WhatsApp.
 */
export const Beat3BrandCtaScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 150, mass: 0.85 },
  });

  const pillEnter = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 14, stiffness: 180, mass: 0.8 },
  });

  const contentScale = interpolate(enter, [0, 1], [0.95, 1]);
  const contentOpacity = interpolate(frame, [0, 6], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pillScale = interpolate(pillEnter, [0, 1], [0.9, 1]);

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 35%, ${COLORS.bgMid} 0%, ${COLORS.bgDeep} 72%, #001B2C 100%)`,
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

      <div
        style={{
          position: 'absolute',
          inset: 0,
          paddingTop: 170,
          paddingBottom: 340,
          paddingLeft: 96,
          paddingRight: 96,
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
            gap: 14,
          }}
        >
          <div
            style={{
              width: 128,
              height: 128,
              borderRadius: 30,
              overflow: 'hidden',
              border: `2px solid ${COLORS.emeraldBorder}`,
              boxShadow: '0 14px 36px rgba(0, 0, 0, 0.35)',
              backgroundColor: COLORS.bgMid,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <NhilosLogo size={128} />
          </div>
          <span
            style={{
              fontFamily: NHILOS_BRAND.typography.subheading,
              fontSize: 38,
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
            fontFamily: NHILOS_BRAND.typography.body,
            fontSize: 30,
            fontWeight: 500,
            color: COLORS.muted,
            maxWidth: 740,
          }}
        >
          Conectamos los hilos de tu negocio.
        </p>

        <div
          style={{
            marginTop: 18,
            transform: `scale(${pillScale})`,
            background: COLORS.emerald,
            color: COLORS.bgDeep,
            padding: '28px 52px',
            borderRadius: 28,
            fontFamily: NHILOS_BRAND.typography.heading,
            fontSize: 44,
            fontWeight: 900,
            lineHeight: 1.2,
            letterSpacing: '0.01em',
            boxShadow: '0 20px 55px rgba(0, 191, 129, 0.36)',
          }}
        >
          Escribinos <span style={{ textDecoration: 'underline' }}>Vuelto</span>
          <br />
          al +505 8194 8526
        </div>
      </div>
    </AbsoluteFill>
  );
};
