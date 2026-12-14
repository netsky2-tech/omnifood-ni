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
import { NhilosLogo } from '../../components/NhilosLogo';

const FONT_INTER = "'Inter', system-ui, sans-serif";

const COLORS = {
  bgDeep: '#00253B',
  bgMid: '#003757',
  bgEdge: '#001523',
  cardBg: 'rgba(0, 29, 48, 0.94)',
  emerald: '#00BF81',
  emeraldTint: 'rgba(0, 191, 129, 0.16)',
  amber: '#F59E0B',
  amberTint: 'rgba(245, 158, 11, 0.16)',
  red: '#EF4444',
  redTint: 'rgba(239, 68, 68, 0.18)',
  white: '#FFFFFF',
  muted: '#C7D7E2',
} as const;

const ArchitecturalBackdrop: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: COLORS.bgDeep }}>
    <Img
      src={staticFile('images/martes15_editorial_bg.png')}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        opacity: 1,
      }}
    />
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 35%, rgba(0, 37, 59, 0.44) 0%, rgba(0, 29, 48, 0.54) 65%, rgba(0, 21, 35, 0.64) 100%)`,
      }}
    />
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: 0.04,
        backgroundImage:
          'linear-gradient(to right, #C7D7E2 1px, transparent 1px), linear-gradient(to bottom, #C7D7E2 1px, transparent 1px)',
        backgroundSize: '72px 72px',
      }}
    />
  </AbsoluteFill>
);

export const EarlyCtaChipMargen: React.FC = () => (
  <div
    style={{
      position: 'absolute',
      top: 152,
      left: 64,
      right: 120,
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      fontFamily: FONT_INTER,
      zIndex: 40,
      pointerEvents: 'none',
    }}
  >
    <div
      style={{
        padding: '10px 18px',
        borderRadius: 999,
        background: 'rgba(0, 21, 35, 0.90)',
        border: '1.5px solid rgba(0, 191, 129, 0.55)',
        fontSize: 22,
        fontWeight: 800,
        color: COLORS.white,
        letterSpacing: '0.02em',
      }}
    >
      WHATSAPP · <span style={{ color: COLORS.emerald }}>MARGEN</span> · 8194 8526
    </div>
  </div>
);

/**
 * Beat 0 (0.00–4.60s · 138 frames): Reverse storytelling en frame === 0 (cero fade-in).
 * Atención reset en f45 (1.50s) cambiando de escala/enfoque de C$45.000 hacia la resta -C$3.650.
 */
export const Beat0HookMargenScene: React.FC<{ readonly forceFrame?: number }> = ({
  forceFrame,
}) => {
  const currentFrame = useCurrentFrame();
  const frame = forceFrame ?? currentFrame;

  // Frame 0 ya arranca en plena resta (-C$1.200 -> -C$3.650, cero fade-in y cero -C$0)
  const subtracted = Math.round(
    interpolate(frame, [0, 34], [1200, 3650], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    }),
  );

  // Reset de atención en f45 (1.50s)
  const punchScale = interpolate(frame, [42, 52], [1.0, 1.07], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const questionHighlight = frame >= 45;

  const formatCordoba = (n: number): string =>
    `C$${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

  return (
    <AbsoluteFill>
      <ArchitecturalBackdrop />
      <div
        style={{
          position: 'absolute',
          top: 250,
          bottom: 430,
          left: 64,
          right: 120,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 28,
          fontFamily: FONT_INTER,
          transform: `scale(${punchScale})`,
        }}
      >
        <div
          style={{
            alignSelf: 'flex-start',
            padding: '10px 20px',
            borderRadius: 999,
            background: COLORS.amberTint,
            border: '1.5px solid rgba(245, 158, 11, 0.65)',
            fontSize: 24,
            fontWeight: 900,
            color: COLORS.amber,
            letterSpacing: '0.06em',
          }}
        >
          CONTROL DE CAJA · DICIEMBRE
        </div>

        <div
          style={{
            background: COLORS.cardBg,
            borderRadius: 28,
            padding: '34px 36px',
            border: '2px solid rgba(239, 68, 68, 0.55)',
            boxShadow: '0 24px 54px rgba(0, 0, 0, 0.48)',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <div style={{ fontSize: 30, fontWeight: 700, color: COLORS.muted }}>
            Vendiste en la quincena
          </div>
          <div
            style={{
              fontSize: 94,
              fontWeight: 900,
              lineHeight: 1.0,
              color: COLORS.white,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {formatCordoba(45000)}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: 14,
              borderTop: '1px solid rgba(199, 215, 226, 0.20)',
            }}
          >
            <span style={{ fontSize: 30, fontWeight: 700, color: COLORS.red }}>
              Fuga estimada / sem
            </span>
            <span
              style={{
                fontSize: 48,
                fontWeight: 900,
                color: COLORS.red,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              −{formatCordoba(subtracted)}
            </span>
          </div>
        </div>

        <div
          style={{
            fontSize: 52,
            fontWeight: 900,
            lineHeight: 1.14,
            color: questionHighlight ? COLORS.emerald : COLORS.white,
          }}
        >
          ¿Cuánto te quedó libre?
        </div>
      </div>
    </AbsoluteFill>
  );
};

interface FugaBeatProps {
  readonly stepNumber: string;
  readonly amount: string;
  readonly title: string;
  readonly subtitle: string;
  readonly accentColor: string;
  readonly accentBg: string;
  readonly totalSoFar: string;
}

const FugaBeatCard: React.FC<FugaBeatProps> = ({
  stepNumber,
  amount,
  title,
  subtitle,
  accentColor,
  accentBg,
  totalSoFar,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 220 },
  });
  const scale = interpolate(pop, [0, 1], [0.94, 1]);

  return (
    <AbsoluteFill>
      <ArchitecturalBackdrop />
      <div
        style={{
          position: 'absolute',
          top: 250,
          bottom: 430,
          left: 64,
          right: 120,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 26,
          fontFamily: FONT_INTER,
          transform: `scale(${scale})`,
        }}
      >
        <div
          style={{
            alignSelf: 'flex-start',
            padding: '10px 20px',
            borderRadius: 999,
            background: accentBg,
            border: `1.5px solid ${accentColor}`,
            fontSize: 24,
            fontWeight: 900,
            color: accentColor,
            letterSpacing: '0.05em',
          }}
        >
          FUGA {stepNumber} DE 3
        </div>

        <div
          style={{
            background: COLORS.cardBg,
            borderRadius: 28,
            padding: '38px 36px',
            border: `2px solid ${accentColor}`,
            boxShadow: '0 24px 54px rgba(0, 0, 0, 0.48)',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div
            style={{
              fontSize: 96,
              fontWeight: 900,
              lineHeight: 1.0,
              color: accentColor,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {amount}
          </div>
          <div style={{ fontSize: 48, fontWeight: 900, lineHeight: 1.15, color: COLORS.white }}>
            {title}
          </div>
          <div style={{ fontSize: 30, fontWeight: 600, lineHeight: 1.3, color: COLORS.muted }}>
            {subtitle}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '18px 24px',
            borderRadius: 20,
            background: COLORS.redTint,
            border: '1.5px solid rgba(239, 68, 68, 0.55)',
          }}
        >
          <span style={{ fontSize: 28, fontWeight: 700, color: COLORS.white }}>
            Acumulado perdido
          </span>
          <span
            style={{
              fontSize: 40,
              fontWeight: 900,
              color: COLORS.red,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {totalSoFar}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Beat1Fuga1Scene: React.FC = () => (
  <FugaBeatCard
    stepNumber="1"
    amount="− C$1,200"
    title="Anulaciones sin motivo"
    subtitle="Tickets borrados o anulados en hora pico sin PIN ni respaldo."
    accentColor={COLORS.red}
    accentBg={COLORS.redTint}
    totalSoFar="− C$1,200"
  />
);

export const Beat2Fuga2Scene: React.FC = () => (
  <FugaBeatCard
    stepNumber="2"
    amount="− C$650"
    title="Vueltos en dólares"
    subtitle="Redondeos hechos a ojo cuando pagan con billetes de $20."
    accentColor={COLORS.amber}
    accentBg={COLORS.amberTint}
    totalSoFar="− C$1,850"
  />
);

export const Beat3Fuga3Scene: React.FC = () => (
  <FugaBeatCard
    stepNumber="3"
    amount="− C$1,800"
    title="Salidas sin registro"
    subtitle="Mercadería que desaparece del inventario sin quedar anotada."
    accentColor={COLORS.red}
    accentBg={COLORS.redTint}
    totalSoFar="− C$3,650 / sem"
  />
);

/**
 * Beat 4 (11.13–14.17s · 91 frames): Prueba breve T5 en Owner Dashboard real.
 */
export const Beat4OwnerProofScene: React.FC = () => {
  const frame = useCurrentFrame();
  const zoom = interpolate(frame, [0, 89], [1.18, 1.24], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      <ArchitecturalBackdrop />
      <div
        style={{
          position: 'absolute',
          top: 240,
          bottom: 430,
          left: 64,
          right: 120,
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
          fontFamily: FONT_INTER,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div
            style={{
              padding: '8px 18px',
              borderRadius: 999,
              background: COLORS.emeraldTint,
              border: '1.5px solid rgba(0, 191, 129, 0.55)',
              fontSize: 22,
              fontWeight: 800,
              color: COLORS.emerald,
            }}
          >
            OWNER DASHBOARD · CONTROL REAL
          </div>
        </div>

        <div
          style={{
            flex: 1,
            borderRadius: 28,
            overflow: 'hidden',
            border: '2px solid rgba(0, 191, 129, 0.55)',
            boxShadow: '0 24px 54px rgba(0, 0, 0, 0.5)',
            position: 'relative',
            background: '#001523',
          }}
        >
          <OffthreadVideo
            src={staticFile('video/martes08/beat2_ipad_panel.mp4')}
            muted
            startFrom={75}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: '50% 80%',
              transformOrigin: '50% 82%',
              transform: `scale(${zoom})`,
            }}
          />
          <div
            style={{
              position: 'absolute',
              bottom: 18,
              left: 18,
              padding: '8px 16px',
              borderRadius: 12,
              background: 'rgba(0, 21, 35, 0.90)',
              border: '1px solid rgba(199, 215, 226, 0.25)',
              fontSize: 22,
              fontWeight: 700,
              color: COLORS.muted,
            }}
          >
            Pantalla real · negocio de ejemplo
          </div>
        </div>

        <div style={{ fontSize: 38, fontWeight: 900, lineHeight: 1.15, color: COLORS.white }}>
          Ventas, cierres e inventario al instante.
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Beat 5 (13.93–17.57s · 109 frames): Cierre CTA único "Margen" + crossfade bucle exacto a frame 0.
 */
export const Beat5CtaLoopMargenScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 18, stiffness: 180 } });
  const scale = interpolate(enter, [0, 1], [0.95, 1]);
  const loopBlend = interpolate(frame, [101, 108], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      <ArchitecturalBackdrop />
      <div
        style={{
          position: 'absolute',
          top: 200,
          bottom: 430,
          left: 64,
          right: 120,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          gap: 28,
          fontFamily: FONT_INTER,
          transform: `scale(${scale})`,
          opacity: 1 - loopBlend,
        }}
      >
        <NhilosLogo size={108} />

        <div
          style={{
            fontSize: 36,
            fontWeight: 900,
            letterSpacing: '0.14em',
            color: COLORS.white,
          }}
        >
          NHILOS POS
        </div>

        <div
          style={{
            fontSize: 44,
            fontWeight: 900,
            lineHeight: 1.18,
            color: COLORS.white,
          }}
        >
          Dejá de adivinar cuánto te quedó libre
        </div>

        <div
          style={{
            width: '100%',
            padding: '26px 28px',
            borderRadius: 24,
            background: COLORS.emerald,
            color: '#00253B',
            fontSize: 36,
            fontWeight: 900,
            lineHeight: 1.2,
            boxShadow: '0 18px 40px rgba(0, 191, 129, 0.35)',
          }}
        >
          Escribí MARGEN al 8194 8526
        </div>

        <div style={{ fontSize: 28, fontWeight: 700, color: COLORS.muted }}>
          Demo guiada con los productos de tu negocio
        </div>
      </div>

      {loopBlend > 0.01 && (
        <AbsoluteFill style={{ opacity: loopBlend }}>
          <Beat0HookMargenScene forceFrame={0} />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
