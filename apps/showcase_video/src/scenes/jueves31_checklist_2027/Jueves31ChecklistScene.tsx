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

type SlideKind = 'cover' | 'error' | 'step' | 'summary' | 'cta';

interface SlideData {
  readonly kind: SlideKind;
  readonly tag?: string;
  readonly num?: string;
  readonly stepIndex?: number;
  readonly accent: string;
  readonly takeaway?: string;
  readonly title: string;
  readonly body: string;
}

const SLIDES: readonly SlideData[] = [
  {
    kind: 'cover',
    tag: 'CHECKLIST 2027 · 4 PASOS',
    accent: PALETTE.amber,
    title: 'Arrancá 2027 sin depender del cuaderno.',
    body: 'Tu punto de venta listo en enero sin frenar ventas.',
  },
  {
    kind: 'summary',
    tag: 'CHECKLIST 2027 EN 1 PANTALLA',
    accent: PALETTE.emerald,
    title: 'Guardá estos 4 pasos para tu primer lunes:',
    body: 'Mandáselo a tu socio antes de arrancar enero.',
  },
  {
    kind: 'error',
    tag: 'EL ERROR MÁS COMÚN',
    accent: PALETTE.red,
    takeaway: 'Empezá con tu Top 20',
    title: 'Querer cargar todo el catálogo el día uno.',
    body: 'Frenás tus ventas una semana, te saturás y volvés al cuaderno.',
  },
  {
    kind: 'cta',
    accent: PALETTE.emerald,
    title: 'Arrancá 2027 con cuentas claras desde el día uno.',
    body: 'Demo guiada personalizada con el catálogo real de tu negocio.',
  },
];

const SUMMARY_ROWS = [
  { num: '01', text: 'Top 20 productos que más rotan', color: PALETTE.emerald },
  { num: '02', text: 'Fondo inicial + conteo al 31/12', color: PALETTE.amber },
  { num: '03', text: 'Claves separadas + vuelto C$/USD', color: PALETTE.emerald },
  { num: '04', text: 'Prueba de cobro en modo avión', color: PALETTE.emerald },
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

export const Jueves31ChecklistScene: React.FC<{ vertical: boolean }> = ({ vertical }) => {
  const frame = useCurrentFrame();
  const slide = SLIDES[Math.min(Math.max(0, frame), SLIDES.length - 1)];

  const padTop = vertical ? 172 : 64;
  const padBottom = vertical ? 320 : 64;
  const padLeft = vertical ? 68 : 72;
  const padRight = vertical ? 116 : 72;

  const isCover = slide.kind === 'cover';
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

      {/* Cohesive deep editorial background across ALL 8 slides (zero harsh white jumps) */}
      {isCover ? (
        <>
          <Img
            src={staticFile('images/jueves31/s23_ipad_cuaderno.jpg')}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: vertical ? 'center 34%' : 'center 36%',
            }}
          />
          <AbsoluteFill
            style={{
              background:
                'linear-gradient(180deg, rgba(0,21,36,0.58) 0%, rgba(0,21,36,0.34) 30%, rgba(0,21,36,0.56) 56%, rgba(0,21,36,0.90) 80%, rgba(0,21,36,0.97) 100%)',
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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span
            style={{
              padding: isCover ? '7px 16px' : 0,
              borderRadius: 999,
              backgroundColor: isCover ? 'rgba(0,21,36,0.86)' : 'transparent',
              fontSize: 22,
              fontWeight: 900,
              letterSpacing: '0.06em',
              color: slide.accent,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {frame + 1} / {SLIDES.length}
          </span>

          {isCover && (
            <span
              style={{
                padding: '7px 16px',
                borderRadius: 999,
                backgroundColor: 'rgba(0,21,36,0.88)',
                border: `2px solid ${PALETTE.emerald}`,
                color: '#FFFFFF',
                fontSize: 18,
                fontWeight: 800,
              }}
            >
              Pantalla real · negocio de ejemplo
            </span>
          )}
        </div>

        {/* Cover (real photo + giant TikTok SEO headline) */}
        {slide.kind === 'cover' && (
          <div style={{ marginTop: 'auto', marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 22 }}>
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
                boxShadow: '0 10px 26px rgba(0,0,0,0.34)',
              }}
            >
              {slide.tag}
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: vertical ? 66 : 62,
                fontWeight: 900,
                lineHeight: 1.04,
                letterSpacing: '-0.03em',
                color: PALETTE.white,
                textShadow: '0 6px 24px rgba(0,0,0,0.55)',
              }}
            >
              {slide.title}
            </h1>
            <p
              style={{
                margin: 0,
                fontSize: 32,
                fontWeight: 600,
                lineHeight: 1.28,
                color: '#E2E8F0',
              }}
            >
              {slide.body}
            </p>
            <div
              style={{
                alignSelf: 'flex-start',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 12,
                padding: '13px 24px',
                borderRadius: 999,
                border: `2px solid ${PALETTE.emerald}`,
                backgroundColor: 'rgba(0, 191, 129, 0.20)',
                color: PALETTE.emerald,
                fontSize: 24,
                fontWeight: 800,
              }}
            >
              Checklist guardable · Deslizá →
            </div>
          </div>
        )}

        {/* Error contrast slide */}
        {slide.kind === 'error' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 28,
              padding: vertical ? '56px 46px' : '52px 48px',
              borderRadius: 34,
              backgroundColor: PALETTE.glass,
              border: '1.5px solid rgba(239, 68, 68, 0.45)',
              borderTop: `8px solid ${PALETTE.red}`,
              boxShadow: '0 24px 56px rgba(0, 0, 0, 0.36)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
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
              <span style={{ fontSize: 20, fontWeight: 800, color: '#FCA5A5' }}>
                {slide.takeaway}
              </span>
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: vertical ? 56 : 52,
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

        {/* Step cards 01..04 */}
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

        {/* Saveable 1-screen summary */}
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
                fontSize: 48,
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

        {/* Closing CTA */}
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
              <span style={{ fontSize: 26, fontWeight: 800 }}>Escribí Enero al WhatsApp</span>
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
              Demo guiada con tu catálogo · nhilospos.com/#demo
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
          <span>{slide.kind === 'cta' ? 'Pulperías · Cafeterías · Comedores · Tiendas' : 'NHILOS POS'}</span>
          <span>{frame < SLIDES.length - 1 ? 'Deslizá →' : 'Guardalo'}</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
