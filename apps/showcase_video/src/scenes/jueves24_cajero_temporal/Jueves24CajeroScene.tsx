import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';

const PALETTE = {
  navyDeep: '#001524',
  navyMid: '#00263D',
  glass: 'rgba(0, 29, 48, 0.78)',
  glassBorder: 'rgba(255, 255, 255, 0.16)',
  emerald: '#00BF81',
  emeraldDarkText: '#001B12',
  amber: '#F59E0B',
  red: '#EF4444',
  muted: '#CBD5E1',
  white: '#FFFFFF',
} as const;

type SlideKind = 'cover' | 'error' | 'step' | 'photo' | 'summary' | 'cta';

interface SlideData {
  readonly kind: SlideKind;
  readonly tag?: string;
  readonly num?: string;
  readonly stepIndex?: number;
  readonly accent: string;
  readonly takeaway?: string;
  readonly title: string;
  readonly body: string;
  readonly bodyAccent?: string;
}

const SLIDES: readonly SlideData[] = [
  {
    kind: 'cover',
    tag: '4 PASOS · 15 MINUTOS',
    accent: PALETTE.amber,
    title: 'Capacitar un cajero temporal',
    body: 'no toma una semana.',
  },
  {
    kind: 'summary',
    tag: 'CHECKLIST EN 15 MIN',
    accent: PALETTE.emerald,
    title: 'Guardá estos 4 pasos para tu próximo turno:',
    body: 'Mandáselo a tu encargado antes de abrir caja.',
  },
  {
    kind: 'photo',
    num: 'REAL',
    accent: PALETTE.emerald,
    title: 'Así cobra en 15 min desde tu celular.',
    body: 'Código corto o toque directo al carrito, sin compartir tu clave de dueño.',
  },
  {
    kind: 'cta',
    accent: PALETTE.emerald,
    title: 'Delegá tu caja con orden desde el primer turno.',
    body: 'Demo guiada con el catálogo real de tu negocio.',
  },
];

const SUMMARY_ROWS = [
  { num: '01', text: 'Usuario propio sin permiso de borrar', color: PALETTE.emerald },
  { num: '02', text: 'Top 10 productos (código o toque)', color: PALETTE.emerald },
  { num: '03', text: 'Vuelto en pantalla + PIN para anular', color: PALETTE.amber },
  { num: '04', text: 'Arqueo ciego al cerrar turno', color: PALETTE.emerald },
] as const;

const IsometricGridOverlay: React.FC = () => (
  <svg
    viewBox="0 0 1080 1920"
    style={{
      position: 'absolute',
      inset: 0,
      width: '100%',
      height: '100%',
      opacity: 0.12,
      pointerEvents: 'none',
    }}
  >
    {Array.from({ length: 16 }).map((_, i) => {
      const y = 160 + i * 110;
      return (
        <React.Fragment key={i}>
          <line x1={-80} y1={y} x2={1160} y2={y - 620} stroke="#FFFFFF" strokeWidth={2} />
          <line x1={-80} y1={y - 620} x2={1160} y2={y} stroke="#FFFFFF" strokeWidth={2} />
        </React.Fragment>
      );
    })}
  </svg>
);

const StepProgressBars: React.FC<{ current: number; accent: string }> = ({ current, accent }) => (
  <div style={{ display: 'flex', gap: 10, width: '100%' }}>
    {[1, 2, 3, 4].map((idx) => (
      <div
        key={idx}
        style={{
          flex: 1,
          height: 8,
          borderRadius: 999,
          backgroundColor: idx <= current ? accent : 'rgba(255,255,255,0.18)',
        }}
      />
    ))}
  </div>
);

export const Jueves24CajeroScene: React.FC<{ vertical: boolean }> = ({ vertical }) => {
  const frame = useCurrentFrame();
  const slide = SLIDES[Math.min(Math.max(0, frame), SLIDES.length - 1)];

  const padTop = vertical ? 172 : 64;
  const padBottom = vertical ? 320 : 64;
  const padLeft = vertical ? 68 : 72;
  const padRight = vertical ? 116 : 72;

  const isPhoto = slide.kind === 'photo';
  const glowColor =
    slide.kind === 'error'
      ? 'rgba(239, 68, 68, 0.20)'
      : slide.accent === PALETTE.amber
        ? 'rgba(245, 158, 11, 0.18)'
        : 'rgba(0, 191, 129, 0.18)';

  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.navyDeep, overflow: 'hidden' }}>
      <style>{`
        @font-face {
          font-family: 'Inter';
          src: url('${staticFile('fonts/inter-latin-var.woff2')}') format('woff2');
          font-weight: 100 900;
          font-style: normal;
          font-display: swap;
        }
      `}</style>

      {/* Cohesive deep editorial background across ALL 8 slides (zero harsh white flashes) */}
      {isPhoto ? (
        <>
          <Img
            src={staticFile('images/jueves24/s23_cobro_rapido.jpg')}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: vertical ? 'center 40%' : 'center 42%',
            }}
          />
          <AbsoluteFill
            style={{
              background:
                'linear-gradient(180deg, rgba(0,21,36,0.52) 0%, rgba(0,21,36,0.08) 18%, rgba(0,21,36,0.06) 44%, rgba(0,21,36,0.84) 68%, rgba(0,21,36,0.96) 100%)',
            }}
          />
        </>
      ) : (
        <>
          <Img
            src={staticFile('images/jueves24/editorial_counter_bg.jpg')}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: 'center center',
            }}
          />
          <AbsoluteFill
            style={{
              background:
                'linear-gradient(180deg, rgba(0,21,36,0.76) 0%, rgba(0,29,48,0.84) 52%, rgba(0,17,30,0.94) 100%)',
            }}
          />
          <AbsoluteFill
            style={{
              background: `radial-gradient(circle at 80% 18%, ${glowColor} 0%, rgba(0,0,0,0) 54%)`,
            }}
          />
          <IsometricGridOverlay />
        </>
      )}

      <div
        style={{
          position: 'absolute',
          top: padTop,
          bottom: padBottom,
          left: padLeft,
          right: padRight,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          fontFamily: 'Inter, sans-serif',
        }}
      >
        {/* Top bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span
            style={{
              padding: isPhoto ? '7px 16px' : 0,
              borderRadius: 999,
              backgroundColor: isPhoto ? 'rgba(0,21,36,0.86)' : 'transparent',
              fontSize: 22,
              fontWeight: 900,
              letterSpacing: '0.06em',
              color: slide.accent,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {frame + 1} / {SLIDES.length}
          </span>

          {slide.kind === 'cover' && (
            <span
              style={{
                padding: '7px 16px',
                borderRadius: 999,
                backgroundColor: 'rgba(255,255,255,0.10)',
                border: `1px solid ${PALETTE.glassBorder}`,
                fontSize: 19,
                fontWeight: 800,
                letterSpacing: '0.06em',
                color: '#F8FAFC',
                textTransform: 'uppercase',
              }}
            >
              Punto de venta · Caja
            </span>
          )}

          {isPhoto && (
            <span
              style={{
                padding: '7px 16px',
                borderRadius: 999,
                backgroundColor: 'rgba(0,21,36,0.88)',
                border: `2px solid ${PALETTE.emerald}`,
                color: '#FFFFFF',
                fontSize: 19,
                fontWeight: 800,
              }}
            >
              Pantalla real · negocio de ejemplo
            </span>
          )}
        </div>

        {/* Slide Content */}
        {slide.kind === 'cover' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
            <div
              style={{
                alignSelf: 'flex-start',
                padding: '10px 22px',
                borderRadius: 999,
                backgroundColor: PALETTE.amber,
                color: '#111827',
                fontSize: 22,
                fontWeight: 900,
                letterSpacing: '0.06em',
              }}
            >
              {slide.tag}
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: vertical ? 72 : 68,
                fontWeight: 900,
                lineHeight: 1.04,
                letterSpacing: '-0.03em',
                color: PALETTE.white,
              }}
            >
              {slide.title}{' '}
              <span style={{ color: PALETTE.amber }}>{slide.body}</span>
            </h1>
            <div
              style={{
                alignSelf: 'flex-start',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 12,
                padding: '14px 26px',
                borderRadius: 999,
                border: `2px solid ${PALETTE.emerald}`,
                backgroundColor: 'rgba(0, 191, 129, 0.16)',
                color: PALETTE.emerald,
                fontSize: 25,
                fontWeight: 800,
              }}
            >
              Checklist guardable · Deslizá →
            </div>
          </div>
        )}

        {slide.kind === 'error' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 28,
              padding: vertical ? '56px 46px' : '52px 48px',
              borderRadius: 34,
              backgroundColor: PALETTE.glass,
              border: `1.5px solid rgba(239, 68, 68, 0.45)`,
              borderTop: `8px solid ${PALETTE.red}`,
              boxShadow: '0 24px 56px rgba(0, 0, 0, 0.36)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
              <span
                style={{
                  padding: '9px 20px',
                  borderRadius: 999,
                  backgroundColor: PALETTE.red,
                  color: '#FFFFFF',
                  fontSize: 20,
                  fontWeight: 900,
                  letterSpacing: '0.06em',
                }}
              >
                ⚠ {slide.tag}
              </span>
              <span
                style={{
                  fontSize: 20,
                  fontWeight: 800,
                  color: '#FCA5A5',
                }}
              >
                {slide.takeaway}
              </span>
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: vertical ? 58 : 54,
                fontWeight: 900,
                lineHeight: 1.07,
                color: PALETTE.white,
                letterSpacing: '-0.025em',
              }}
            >
              {slide.title}
            </h1>
            <p
              style={{
                margin: 0,
                fontSize: 33,
                fontWeight: 600,
                lineHeight: 1.32,
                color: PALETTE.muted,
              }}
            >
              {slide.body}
            </p>
          </div>
        )}

        {slide.kind === 'step' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 28,
              padding: vertical ? '58px 46px' : '54px 48px',
              borderRadius: 34,
              backgroundColor: PALETTE.glass,
              border: `1.5px solid ${PALETTE.glassBorder}`,
              borderTop: `8px solid ${slide.accent}`,
              boxShadow: '0 24px 56px rgba(0, 0, 0, 0.34)',
            }}
          >
            <StepProgressBars current={slide.stepIndex ?? 1} accent={slide.accent} />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
              <div
                style={{
                  fontSize: 88,
                  fontWeight: 900,
                  lineHeight: 1,
                  color: slide.accent,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {slide.num}
              </div>
              {slide.takeaway && (
                <div
                  style={{
                    padding: '9px 18px',
                    borderRadius: 999,
                    backgroundColor: 'rgba(255,255,255,0.09)',
                    border: `1.5px solid ${slide.accent}`,
                    color: '#FFFFFF',
                    fontSize: 20,
                    fontWeight: 800,
                    textAlign: 'right',
                  }}
                >
                  {slide.takeaway}
                </div>
              )}
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: vertical ? 54 : 52,
                fontWeight: 900,
                lineHeight: 1.08,
                color: PALETTE.white,
                letterSpacing: '-0.02em',
              }}
            >
              {slide.title}
            </h1>
            <p
              style={{
                margin: 0,
                fontSize: 33,
                fontWeight: 600,
                lineHeight: 1.32,
                color: PALETTE.muted,
              }}
            >
              {slide.body}
            </p>
          </div>
        )}

        {slide.kind === 'photo' && (
          <div
            style={{
              marginTop: 'auto',
              marginBottom: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span
                style={{
                  padding: '8px 18px',
                  borderRadius: 999,
                  backgroundColor: PALETTE.emerald,
                  color: PALETTE.emeraldDarkText,
                  fontSize: 22,
                  fontWeight: 900,
                  letterSpacing: '0.06em',
                }}
              >
                {slide.num ?? 'REAL'}
              </span>
              <span
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: '#E2E8F0',
                  textShadow: '0 2px 10px rgba(0,0,0,0.45)',
                }}
              >
                Top 10 productos · toque directo o código
              </span>
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: 50,
                fontWeight: 900,
                lineHeight: 1.06,
                color: PALETTE.white,
                letterSpacing: '-0.02em',
                textShadow: '0 4px 16px rgba(0,0,0,0.45)',
              }}
            >
              {slide.title}
            </h1>
            <p
              style={{
                margin: 0,
                fontSize: 29,
                fontWeight: 600,
                lineHeight: 1.3,
                color: '#E2E8F0',
              }}
            >
              {slide.body}
            </p>
          </div>
        )}

        {slide.kind === 'summary' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 24,
              padding: vertical ? '50px 40px' : '46px 42px',
              borderRadius: 34,
              backgroundColor: PALETTE.glass,
              border: `1.5px solid ${PALETTE.glassBorder}`,
              borderTop: `8px solid ${PALETTE.emerald}`,
              boxShadow: '0 24px 56px rgba(0, 0, 0, 0.36)',
            }}
          >
            <div
              style={{
                alignSelf: 'flex-start',
                padding: '8px 18px',
                borderRadius: 999,
                backgroundColor: 'rgba(0, 191, 129, 0.18)',
                border: `1.5px solid ${PALETTE.emerald}`,
                color: PALETTE.emerald,
                fontSize: 20,
                fontWeight: 900,
                letterSpacing: '0.06em',
              }}
            >
              {slide.tag}
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: vertical ? 48 : 48,
                fontWeight: 900,
                lineHeight: 1.08,
                color: PALETTE.white,
                letterSpacing: '-0.02em',
              }}
            >
              {slide.title}
            </h1>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {SUMMARY_ROWS.map((row) => (
                <div
                  key={row.num}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 18,
                    padding: '18px 20px',
                    borderRadius: 18,
                    backgroundColor: 'rgba(255,255,255,0.07)',
                    border: '1px solid rgba(255,255,255,0.12)',
                  }}
                >
                  <span
                    style={{
                      fontSize: 28,
                      fontWeight: 900,
                      color: row.color,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {row.num}
                  </span>
                  <span
                    style={{
                      fontSize: 28,
                      fontWeight: 700,
                      color: '#FFFFFF',
                      lineHeight: 1.2,
                    }}
                  >
                    {row.text}
                  </span>
                </div>
              ))}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: 28,
                fontWeight: 600,
                color: PALETTE.emerald,
              }}
            >
              {slide.body}
            </p>
          </div>
        )}

        {slide.kind === 'cta' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 26,
            }}
          >
            <div
              style={{
                padding: '22px 34px',
                borderRadius: 28,
                backgroundColor: '#FFFFFF',
                boxShadow: '0 20px 46px rgba(0, 0, 0, 0.32)',
              }}
            >
              <Img
                src={staticFile('logo.png')}
                style={{ height: 92, width: 'auto', objectFit: 'contain' }}
              />
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: vertical ? 54 : 52,
                fontWeight: 900,
                lineHeight: 1.08,
                color: PALETTE.white,
                letterSpacing: '-0.025em',
              }}
            >
              {slide.title}
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: 31,
                fontWeight: 600,
                lineHeight: 1.32,
                color: PALETTE.muted,
              }}
            >
              {slide.body}
            </p>

            <div
              style={{
                width: '100%',
                marginTop: 6,
                padding: '28px 32px',
                borderRadius: 26,
                backgroundColor: PALETTE.emerald,
                color: PALETTE.emeraldDarkText,
                border: '3px solid #FFFFFF',
                boxShadow: '0 18px 44px rgba(0,191,129,0.34)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <span style={{ fontSize: 26, fontWeight: 800 }}>Escribí Cajero al WhatsApp</span>
              <span
                style={{
                  fontSize: 52,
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
                backgroundColor: 'rgba(255,255,255,0.12)',
                border: `1.5px solid ${PALETTE.glassBorder}`,
                color: '#FFFFFF',
                fontSize: 23,
                fontWeight: 700,
              }}
            >
              nhilospos.com/#demo
            </div>
          </div>
        )}

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 21,
            fontWeight: 700,
            color: PALETTE.muted,
          }}
        >
          <span>{slide.kind === 'cta' ? 'Cafeterías · Comedores · Pulperías · Tiendas' : 'NHILOS POS'}</span>
          <span>{frame < SLIDES.length - 1 ? 'Deslizá →' : 'Guardalo'}</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
