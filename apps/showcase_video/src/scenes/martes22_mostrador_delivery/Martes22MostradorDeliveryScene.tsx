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
  amber: '#F59E0B',
  red: '#EF4444',
  grid: '#D8E2EC',
  slate: '#334155',
} as const;

const SAFE = {
  top: 152,
  bottom: 330,
  left: 64,
  right: 120,
} as const;

/** Shared bright sunlit editorial backdrop (Nano Banana image + subtle 2:1 isometric grid) */
const BrightEditorialBackdrop: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: PALETTE.bg, overflow: 'hidden' }}>
    <Img
      src={staticFile('images/sabado19_editorial_bg.png')}
      style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.9 }}
    />
    <AbsoluteFill
      style={{
        background:
          'linear-gradient(180deg, rgba(246,248,250,0.72) 0%, rgba(246,248,250,0.62) 100%)',
      }}
    />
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

/** Persistent early CTA chip (enters after frame 34 so f0 has ONE dominant focal point). */
export const EarlyCtaChipDemo: React.FC = () => (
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
      <span
        style={{
          width: 11,
          height: 11,
          borderRadius: 999,
          backgroundColor: PALETTE.emerald,
          display: 'inline-block',
        }}
      />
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
        WHATSAPP · DEMO · 8194 8526
      </span>
    </div>
  </div>
);

interface PhysicalClipBeatProps {
  src: string;
  durationFrames: number;
  headline: string;
  stepLabel?: string;
  accentColor?: string;
  showDemoBadge?: boolean;
  startScale?: number;
  endScale?: number;
  children?: React.ReactNode;
}

/**
 * Full-bleed refined physical clip beat with ZERO fade-in at frame 0 of each cut,
 * ONLY top/bottom vignette scrims so the S23 screen stays crisp and 100% readable.
 */
const PhysicalClipBeat: React.FC<PhysicalClipBeatProps> = ({
  src,
  durationFrames,
  headline,
  stepLabel,
  accentColor = PALETTE.emerald,
  showDemoBadge = true,
  startScale = 1.0,
  endScale = 1.03,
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
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
        }}
      />

      {/* Top vignette only (protects Early CTA chip + headline legibility) */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 410,
          background:
            'linear-gradient(180deg, rgba(0,25,42,0.84) 0%, rgba(0,25,42,0.48) 58%, rgba(0,25,42,0) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Bottom vignette only (protects Live HUD + KineticCaptionBar WCAG contrast) */}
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

      {/* Step Header inside safe zone below EarlyCtaChipDemo (instant opacity: 1, no fade-in) */}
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
        {stepLabel && (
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
        )}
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
        {showDemoBadge && (
          <span
            style={{
              marginTop: 1,
              padding: '3px 12px',
              borderRadius: 999,
              backgroundColor: 'rgba(0, 37, 59, 0.72)',
              border: '1px solid rgba(255,255,255,0.26)',
              color: 'rgba(255,255,255,0.90)',
              fontFamily: 'Inter, sans-serif',
              fontSize: 17,
              fontWeight: 600,
              letterSpacing: '0.02em',
            }}
          >
            Pantalla real · ejemplo
          </span>
        )}
      </div>

      {/* Interactive Live Status HUD slot (bottom: 438, right above captions) */}
      {children}
    </AbsoluteFill>
  );
};

/**
 * Beat 0 — Giant centered scroll-stopping hook at frame === 0 (zero fade-in, single focal point),
 * sweeping out cleanly at f30–f36 right as the hand removes the 3 paper slips.
 */
export const Beat0HookPapelitosScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const scale = interpolate(frame, [0, durationFrames], [1.0, 1.05], {
    extrapolateRight: 'clamp',
  });

  // Giant centered hook is 100% visible at frame === 0, then exits cleanly right as papers sweep away
  const hookExit = interpolate(frame, [28, 36], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const hookScale = interpolate(frame, [28, 36], [1, 1.12], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Subtle post-sweep reveal flip
  const flipped = frame >= 30;
  const flipPop = spring({
    frame: Math.max(0, frame - 30),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });
  const pillScale = flipped ? interpolate(flipPop, [0, 1], [0.88, 1]) : 1;

  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.navy, overflow: 'hidden' }}>
      <OffthreadVideo
        src={staticFile('clips/martes22/01_papelitos.mp4')}
        muted
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
        }}
      />

      {/* Focused center scrim ONLY while giant hook is on screen (WCAG > 7:1 over bright slips) */}
      {hookExit > 0 && (
        <AbsoluteFill
          style={{
            background:
              'radial-gradient(circle at 50% 48%, rgba(0,25,42,0.72) 0%, rgba(0,25,42,0.46) 52%, rgba(0,25,42,0.22) 100%)',
            opacity: hookExit,
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Bottom vignette protects status pill + captions */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 520,
          background:
            'linear-gradient(0deg, rgba(0,25,42,0.88) 0%, rgba(0,25,42,0.52) 56%, rgba(0,25,42,0) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* GIANT CENTERED 3-LINE HOOK (frame === 0, opacity: 1, TikTok SEO pill + massive question) */}
      {hookExit > 0 && (
        <div
          style={{
            position: 'absolute',
            top: 260,
            bottom: 520,
            left: SAFE.left,
            right: SAFE.right,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 20,
            opacity: hookExit,
            transform: `scale(${hookScale})`,
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              padding: '9px 22px',
              borderRadius: 999,
              backgroundColor: 'rgba(0, 37, 59, 0.94)',
              border: `2px solid ${PALETTE.amber}`,
              color: PALETTE.amber,
              fontFamily: 'Inter, sans-serif',
              fontSize: 22,
              fontWeight: 900,
              letterSpacing: '0.07em',
              textTransform: 'uppercase',
              boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
            }}
          >
            Punto de venta · Hora pico
          </div>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 94,
              fontWeight: 900,
              lineHeight: 0.96,
              letterSpacing: '-0.04em',
              textAlign: 'center',
              textTransform: 'uppercase',
              color: '#FFFFFF',
              textShadow: '0 8px 30px rgba(0,0,0,0.72), 0 3px 0 rgba(0,25,42,0.9)',
            }}
          >
            <div>¿SE TE</div>
            <div>CRUZAN</div>
            <div style={{ color: PALETTE.amber }}>LOS PEDIDOS?</div>
          </div>
        </div>
      )}

      {/* Visual reset pill synced with the paper sweep */}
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
            gap: 12,
            padding: '13px 26px',
            borderRadius: 999,
            backgroundColor: flipped ? PALETTE.emerald : PALETTE.red,
            color: flipped ? PALETTE.emeraldDarkText : '#FFFFFF',
            fontFamily: 'Inter, sans-serif',
            fontSize: 25,
            fontWeight: 900,
            letterSpacing: '0.04em',
            fontVariantNumeric: 'tabular-nums',
            boxShadow: '0 12px 28px rgba(0,0,0,0.34)',
            transform: `scale(${pillScale})`,
            border: '2px solid rgba(255,255,255,0.4)',
          }}
        >
          <span>{flipped ? '✓' : '⚠'}</span>
          <span>
            {flipped ? '0 PAPELITOS · 1 CELULAR' : '3 PAPELITOS EN MOSTRADOR'}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Beat1EsperaScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const saved = frame >= 96;
  const pop = spring({
    frame: Math.max(0, frame - 96),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });
  const scalePop = saved ? interpolate(pop, [0, 1], [0.9, 1]) : 1;

  return (
    <PhysicalClipBeat
      src="clips/martes22/02_guardando.mp4"
      durationFrames={durationFrames}
      stepLabel="1 · CUENTAS EN ESPERA"
      headline="Guardás el pedido de WhatsApp"
      startScale={1.0}
      endScale={1.03}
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
            gap: 12,
            padding: '13px 24px',
            borderRadius: 18,
            backgroundColor: saved ? PALETTE.emerald : 'rgba(0, 37, 59, 0.92)',
            color: saved ? PALETTE.emeraldDarkText : '#FFFFFF',
            border: `2px solid ${saved ? '#FFFFFF' : PALETTE.amber}`,
            fontFamily: 'Inter, sans-serif',
            fontSize: 23,
            fontWeight: 800,
            fontVariantNumeric: 'tabular-nums',
            boxShadow: '0 12px 28px rgba(0,0,0,0.34)',
            transform: `scale(${scalePop})`,
          }}
        >
          <span>{saved ? '✓' : '●'}</span>
          <span>
            {saved
              ? 'EN ESPERA: 1 · WhatsApp Juan (C$ 160)'
              : 'WhatsApp · Juan · C$ 160 · Guardando...'}
          </span>
        </div>
      </div>
    </PhysicalClipBeat>
  );
};

export const Beat2CobroScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const paid = frame >= 104;
  const pop = spring({
    frame: Math.max(0, frame - 104),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });
  const scalePop = paid ? interpolate(pop, [0, 1], [0.9, 1]) : 1;

  return (
    <PhysicalClipBeat
      src="clips/martes22/03_cobro.mp4"
      durationFrames={durationFrames}
      stepLabel="2 · COBRO EN MOSTRADOR"
      headline="Cobrás la fila sin tocarlo"
      startScale={1.0}
      endScale={1.03}
    >
      <div
        style={{
          position: 'absolute',
          bottom: 438,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            padding: '10px 18px',
            borderRadius: 14,
            backgroundColor: 'rgba(0, 37, 59, 0.92)',
            border: `2px solid ${PALETTE.amber}`,
            color: '#FFFFFF',
            fontFamily: 'Inter, sans-serif',
            fontSize: 20,
            fontWeight: 800,
            fontVariantNumeric: 'tabular-nums',
            boxShadow: '0 10px 24px rgba(0,0,0,0.32)',
          }}
        >
          🔒 EN ESPERA: 1 (Juan intacto)
        </div>
        <div
          style={{
            padding: '10px 18px',
            borderRadius: 14,
            backgroundColor: paid ? PALETTE.emerald : 'rgba(0, 37, 59, 0.92)',
            border: `2px solid ${paid ? '#FFFFFF' : PALETTE.emerald}`,
            color: paid ? PALETTE.emeraldDarkText : '#FFFFFF',
            fontFamily: 'Inter, sans-serif',
            fontSize: 20,
            fontWeight: 900,
            fontVariantNumeric: 'tabular-nums',
            boxShadow: '0 10px 24px rgba(0,0,0,0.32)',
            transform: `scale(${scalePop})`,
          }}
        >
          {paid ? '✓ COBRADO · Vuelto C$ 85' : 'Mostrador · C$ 215'}
        </div>
      </div>
    </PhysicalClipBeat>
  );
};

export const Beat4RetomaScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const resumed = frame >= 48;
  const pop = spring({
    frame: Math.max(0, frame - 48),
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.65 },
  });
  const scalePop = resumed ? interpolate(pop, [0, 1], [0.9, 1]) : 1;

  return (
    <PhysicalClipBeat
      src="clips/martes22/04_retomando.mp4"
      durationFrames={durationFrames}
      stepLabel="3 · PEDIDO INTACTO"
      headline="Lo retomás y cobrás sin cruces"
      startScale={1.0}
      endScale={1.03}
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
            padding: '12px 22px',
            borderRadius: 18,
            backgroundColor: resumed ? PALETTE.emerald : 'rgba(0, 37, 59, 0.92)',
            color: resumed ? PALETTE.emeraldDarkText : '#FFFFFF',
            border: `2px solid ${resumed ? '#FFFFFF' : PALETTE.amber}`,
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 900,
            fontVariantNumeric: 'tabular-nums',
            boxShadow: '0 12px 28px rgba(0,0,0,0.34)',
            transform: `scale(${scalePop})`,
            textAlign: 'center',
          }}
        >
          <span>{resumed ? '✓' : '↺'}</span>
          <span>
            {resumed
              ? 'RETOMADO INTACTO · C$ 160 · EN ESPERA: 0'
              : 'EN ESPERA: 1 · Retomando WhatsApp Juan...'}
          </span>
        </div>
      </div>
    </PhysicalClipBeat>
  );
};

/** Bright sunlit editorial closing CTA card with mid-beat visual shift + loop crossfade. */
export const Beat5CtaLoopScene: React.FC<{ durationFrames: number }> = ({
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardIn = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 180, mass: 0.7 },
  });
  // Mid-beat visual pop at ~2.1s (frame 64) so closing beat never sits static > 3s
  const highlightPop = spring({
    frame: Math.max(0, frame - 64),
    fps,
    config: { damping: 12, stiffness: 220, mass: 0.7 },
  });
  const ctaPulse = frame >= 64
    ? interpolate(highlightPop, [0, 1], [1.0, 1.045])
    : interpolate(Math.sin(frame * 0.22), [-1, 1], [1.0, 1.02]);

  const loopFade = interpolate(frame, [durationFrames - 10, durationFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <BrightEditorialBackdrop />

      <div
        style={{
          position: 'absolute',
          top: 230,
          bottom: 430,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 26,
          opacity: 1,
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
            fontSize: 52,
            fontWeight: 900,
            lineHeight: 1.08,
            color: PALETTE.navy,
            textAlign: 'center',
            letterSpacing: '-0.025em',
          }}
        >
          Mostrador y WhatsApp ordenados
        </div>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 700,
            color: PALETTE.slate,
            textAlign: 'center',
            letterSpacing: '0.01em',
          }}
        >
          Cafeterías · Comedores · Pulperías · Tiendas · Nicaragua
        </div>

        <div
          style={{
            width: '100%',
            padding: '28px 26px',
            borderRadius: 26,
            backgroundColor: frame >= 64 ? PALETTE.navyMid : PALETTE.emerald,
            color: frame >= 64 ? '#FFFFFF' : PALETTE.emeraldDarkText,
            textAlign: 'center',
            boxShadow: '0 18px 42px rgba(0, 37, 59, 0.28)',
            border: `3px solid ${frame >= 64 ? PALETTE.emerald : '#FFFFFF'}`,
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
              letterSpacing: '0.02em',
              color: frame >= 64 ? PALETTE.emerald : PALETTE.emeraldDarkText,
            }}
          >
            Escribí Demo al WhatsApp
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
            textAlign: 'center',
            boxShadow: '0 10px 24px rgba(0, 37, 59, 0.18)',
          }}
        >
          Demo guiada personalizada con tu catálogo
        </div>
      </div>

      {/* Loop crossfade back to Beat 0 frame 0 */}
      {loopFade > 0 && (
        <AbsoluteFill style={{ opacity: loopFade }}>
          <Img
            src={staticFile('clips/martes22/01_papelitos_f0.jpg')}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
