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
  emeraldTint: 'rgba(0, 191, 129, 0.16)',
  emeraldBorder: 'rgba(0, 191, 129, 0.50)',
  amber: '#F59E0B',
  amberTint: 'rgba(245, 158, 11, 0.15)',
  amberBorder: 'rgba(245, 158, 11, 0.50)',
  white: '#FFFFFF',
  muted: '#C7D7E2',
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
  const opacity = interpolate(frame, [10, 18], [0, 1], {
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
        padding: '10px 22px',
        borderRadius: 999,
        background: 'rgba(0, 21, 35, 0.90)',
        border: `1.5px solid ${COLORS.emeraldBorder}`,
        fontFamily: FONT_INTER,
        fontSize: 23,
        fontWeight: 800,
        letterSpacing: '0.06em',
        color: COLORS.white,
        fontVariantNumeric: 'tabular-nums',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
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
      <span>WHATSAPP · CAMBIO · 8194 8526</span>
    </div>
  );
};

const DemoDisclaimerBadge: React.FC<{ bottom?: number }> = ({ bottom = 406 }) => (
  <div
    style={{
      position: 'absolute',
      bottom,
      left: 64,
      zIndex: 30,
      padding: '8px 16px',
      borderRadius: 10,
      background: 'rgba(0, 21, 35, 0.84)',
      border: '1px solid rgba(199, 215, 226, 0.25)',
      fontFamily: FONT_INTER,
      fontSize: 22,
      fontWeight: 600,
      color: COLORS.muted,
    }}
  >
    Pantalla real · negocio de ejemplo
  </div>
);

const TopStepHeader: React.FC<{
  step: string;
  headline: string;
  subtitle?: string;
  accent?: 'emerald' | 'amber';
}> = ({ step, headline, subtitle, accent = 'emerald' }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 180 },
  });
  const translateY = interpolate(enter, [0, 1], [-18, 0]);
  const border = accent === 'emerald' ? COLORS.emeraldBorder : COLORS.amberBorder;
  const tagBg = accent === 'emerald' ? COLORS.emeraldTint : COLORS.amberTint;
  const tagColor = accent === 'emerald' ? COLORS.emerald : COLORS.amber;

  return (
    <div
      style={{
        position: 'absolute',
        top: 150,
        left: 64,
        right: 120,
        zIndex: 30,
        opacity: enter,
        transform: `translateY(${translateY}px)`,
        padding: '20px 24px',
        borderRadius: 18,
        background: 'rgba(0, 24, 39, 0.88)',
        border: `1.5px solid ${border}`,
        boxShadow: '0 14px 36px rgba(0, 0, 0, 0.45)',
      }}
    >
      <div
        style={{
          display: 'inline-block',
          padding: '6px 14px',
          borderRadius: 999,
          background: tagBg,
          color: tagColor,
          fontFamily: FONT_INTER,
          fontSize: 22,
          fontWeight: 800,
          letterSpacing: '0.07em',
          textTransform: 'uppercase',
          marginBottom: 10,
        }}
      >
        {step}
      </div>
      <div
        style={{
          fontFamily: FONT_INTER,
          fontSize: 46,
          fontWeight: 900,
          lineHeight: 1.12,
          color: COLORS.white,
          letterSpacing: '-0.02em',
        }}
      >
        {headline}
      </div>
      {subtitle && (
        <div
          style={{
            marginTop: 8,
            fontFamily: FONT_INTER,
            fontSize: 28,
            fontWeight: 700,
            lineHeight: 1.2,
            color: COLORS.muted,
          }}
        >
          {subtitle}
        </div>
      )}
    </div>
  );
};

/**
 * Beat 0 (0.00–7.50s, 225f): G1 question over physical transition
 * from paper notebook + calculator to S23 Ultra running Café Demo.
 */
export const Beat0HookCuadernoScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const videoScale = interpolate(frame, [0, 225], [1.0, 1.06], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const cardSpring = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 160 },
  });
  const subBoxSpring = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 18, stiffness: 150 },
  });

  return (
    <AbsoluteFill>
      <ArchitecturalBackdrop />

      {/* Cropped top-down counter shot (1080x950, zero cup/stand) */}
      <div
        style={{
          position: 'absolute',
          top: 530,
          left: 0,
          width: 1080,
          height: 950,
          overflow: 'hidden',
          borderTop: `1.5px solid rgba(199, 215, 226, 0.20)`,
          borderBottom: `1.5px solid rgba(199, 215, 226, 0.20)`,
          boxShadow: '0 18px 48px rgba(0, 0, 0, 0.55)',
        }}
      >
        <OffthreadVideo
          src={staticFile('clips/sabado12/beat0_cuaderno_a_s23.mp4')}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: `scale(${videoScale})`,
            transformOrigin: '50% 48%',
          }}
          muted
        />
      </div>

      <div
        style={{
          position: 'absolute',
          top: 150,
          left: 64,
          right: 120,
          zIndex: 30,
          opacity: cardSpring,
          transform: `translateY(${interpolate(cardSpring, [0, 1], [16, 0])}px)`,
        }}
      >
        <div
          style={{
            display: 'inline-block',
            padding: '8px 18px',
            borderRadius: 999,
            background: COLORS.amberTint,
            border: `1.5px solid ${COLORS.amberBorder}`,
            fontFamily: FONT_INTER,
            fontSize: 23,
            fontWeight: 800,
            letterSpacing: '0.07em',
            color: COLORS.amber,
            marginBottom: 14,
          }}
        >
          DEL CUADERNO AL POS
        </div>
        <div
          style={{
            fontFamily: FONT_INTER,
            fontSize: 56,
            fontWeight: 900,
            lineHeight: 1.08,
            color: COLORS.white,
            letterSpacing: '-0.025em',
            textShadow: '0 6px 24px rgba(0,0,0,0.55)',
          }}
        >
          ¿Miedo a parar tu negocio todo un día?
        </div>
        <div
          style={{
            marginTop: 18,
            padding: '14px 20px',
            borderRadius: 14,
            background: 'rgba(0, 31, 51, 0.90)',
            border: `1.5px solid ${COLORS.emeraldBorder}`,
            opacity: subBoxSpring,
            transform: `translateY(${interpolate(subBoxSpring, [0, 1], [12, 0])}px)`,
            fontFamily: FONT_INTER,
            fontSize: 30,
            fontWeight: 700,
            lineHeight: 1.25,
            color: COLORS.muted,
          }}
        >
          No tenés que meter todo de golpe.
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 1 (7.50–11.50s, 120f): Paso 1 — Top 10 productos en catálogo.
 */
export const Beat1Paso1CatalogoScene: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: COLORS.bgDeep }}>
    <OffthreadVideo
      src={staticFile('clips/sabado12/beat1_paso1_catalogo.mp4')}
      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      muted
    />
    <AbsoluteFill
      style={{
        background:
          'linear-gradient(180deg, rgba(0,21,35,0.72) 0%, rgba(0,21,35,0.0) 28%, rgba(0,21,35,0.0) 68%, rgba(0,21,35,0.78) 100%)',
      }}
    />
    <TopStepHeader
      step="Paso 1 · Tu catálogo"
      headline="Empezás con tus 10 productos estrella"
      accent="emerald"
    />
    <DemoDisclaimerBadge />
  </AbsoluteFill>
);

/**
 * Beat 2 (11.50–17.50s, 180f): Paso 2 — Cobro en C$/US$ con vuelto exacto (offline).
 */
export const Beat2Paso2CobroScene: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: COLORS.bgDeep }}>
    <OffthreadVideo
      src={staticFile('clips/sabado12/beat2_paso2_cobro_vuelto.mp4')}
      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      muted
    />
    <AbsoluteFill
      style={{
        background:
          'linear-gradient(180deg, rgba(0,21,35,0.72) 0%, rgba(0,21,35,0.0) 28%, rgba(0,21,35,0.0) 68%, rgba(0,21,35,0.80) 100%)',
      }}
    />
    <TopStepHeader
      step="Paso 2 · En mostrador"
      headline="Cobrás en C$ o US$ con vuelto exacto"
      subtitle="Funciona incluso si falla el internet"
      accent="amber"
    />
    <DemoDisclaimerBadge />
  </AbsoluteFill>
);

/**
 * Beat 3 (17.50–22.00s, 135f): Paso 3 — Cierre de turno y arqueo real (Corte Z).
 */
export const Beat3Paso3CierreScene: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: COLORS.bgDeep }}>
    <OffthreadVideo
      src={staticFile('clips/sabado12/beat3_paso3_cierre.mp4')}
      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      muted
    />
    <AbsoluteFill
      style={{
        background:
          'linear-gradient(180deg, rgba(0,21,35,0.72) 0%, rgba(0,21,35,0.0) 28%, rgba(0,21,35,0.0) 68%, rgba(0,21,35,0.80) 100%)',
      }}
    />
    <TopStepHeader
      step="Paso 3 · Al cerrar"
      headline="Cerrás turno con arqueo real"
      subtitle="Sabés exactamente cuánto hay en caja"
      accent="emerald"
    />
    <DemoDisclaimerBadge />
  </AbsoluteFill>
);

/**
 * Beat 4 (22.00–24.50s, 75f): T2 saveable 3-step summary card (R5).
 */
export const Beat4ResumenGuardableScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 16, stiffness: 170 } });

  const steps = [
    '1. Cargás tus 10 productos estrella',
    '2. Cobrás en C$ o US$ sin internet',
    '3. Cerrás turno con arqueo real',
  ];

  return (
    <AbsoluteFill>
      <ArchitecturalBackdrop />
      <div
        style={{
          position: 'absolute',
          top: 150,
          bottom: 400,
          left: 64,
          right: 120,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          opacity: enter,
          transform: `translateY(${interpolate(enter, [0, 1], [18, 0])}px)`,
        }}
      >
        <div
          style={{
            display: 'inline-block',
            alignSelf: 'flex-start',
            padding: '8px 18px',
            borderRadius: 999,
            background: COLORS.amberTint,
            border: `1.5px solid ${COLORS.amberBorder}`,
            fontFamily: FONT_INTER,
            fontSize: 23,
            fontWeight: 800,
            letterSpacing: '0.07em',
            color: COLORS.amber,
            marginBottom: 18,
          }}
        >
          GUARDÁ ESTOS 3 PASOS
        </div>
        <div
          style={{
            fontFamily: FONT_INTER,
            fontSize: 54,
            fontWeight: 900,
            lineHeight: 1.12,
            color: COLORS.white,
            letterSpacing: '-0.02em',
            marginBottom: 28,
          }}
        >
          Del cuaderno a un POS en una tarde
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {steps.map((item, idx) => (
            <div
              key={item}
              style={{
                padding: '22px 26px',
                borderRadius: 16,
                background: COLORS.cardBg,
                border: `1.5px solid ${idx === 0 ? COLORS.emeraldBorder : 'rgba(199,215,226,0.22)'}`,
                fontFamily: FONT_INTER,
                fontSize: 34,
                fontWeight: 800,
                color: COLORS.white,
              }}
            >
              {item}
            </div>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 5 (24.50–32.70s, 246f): Brand CTA card (`Cambio` -> WhatsApp +505 8194 8526).
 */
export const Beat5BrandCtaScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 16, stiffness: 170 } });

  return (
    <AbsoluteFill>
      <ArchitecturalBackdrop />
      <div
        style={{
          position: 'absolute',
          top: 150,
          bottom: 320,
          left: 64,
          right: 120,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'flex-start',
          opacity: enter,
          transform: `translateY(${interpolate(enter, [0, 1], [16, 0])}px)`,
        }}
      >
        <NhilosLogo size={108} />
        <div
          style={{
            marginTop: 28,
            fontFamily: FONT_INTER,
            fontSize: 54,
            fontWeight: 900,
            lineHeight: 1.1,
            color: COLORS.white,
            letterSpacing: '-0.02em',
          }}
        >
          Te mostramos NHILOS POS con tus precios reales
        </div>
        <div
          style={{
            marginTop: 18,
            fontFamily: FONT_INTER,
            fontSize: 32,
            fontWeight: 600,
            lineHeight: 1.3,
            color: COLORS.muted,
          }}
        >
          Demo guiada paso a paso para tu negocio.
        </div>

        <div
          style={{
            marginTop: 36,
            width: '100%',
            padding: '28px 32px',
            borderRadius: 20,
            background: COLORS.emerald,
            color: '#00253B',
            fontFamily: FONT_INTER,
            boxShadow: '0 16px 40px rgba(0, 191, 129, 0.35)',
          }}
        >
          <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: '0.06em' }}>
            WHATSAPP DIRECTO
          </div>
          <div
            style={{
              marginTop: 6,
              fontSize: 44,
              fontWeight: 900,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            Escribinos CAMBIO al 8194 8526
          </div>
        </div>

        <div
          style={{
            marginTop: 22,
            fontFamily: FONT_INTER,
            fontSize: 26,
            fontWeight: 700,
            letterSpacing: '0.04em',
            color: COLORS.muted,
          }}
        >
          nhilospos.com
        </div>
      </div>
    </AbsoluteFill>
  );
};
