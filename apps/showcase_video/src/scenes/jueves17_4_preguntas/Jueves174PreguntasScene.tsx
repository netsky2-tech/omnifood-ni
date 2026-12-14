import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { NhilosLogo } from '../../components/NhilosLogo';

const FONT_INTER = "'Inter', system-ui, sans-serif";

const COLORS = {
  bgDeep: '#00253B',
  cardBg: 'rgba(0, 29, 48, 0.94)',
  emerald: '#00BF81',
  emeraldTint: 'rgba(0, 191, 129, 0.16)',
  emeraldBorder: 'rgba(0, 191, 129, 0.55)',
  amber: '#F59E0B',
  amberTint: 'rgba(245, 158, 11, 0.16)',
  amberBorder: 'rgba(245, 158, 11, 0.55)',
  red: '#EF4444',
  redTint: 'rgba(239, 68, 68, 0.14)',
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
        background:
          'radial-gradient(circle at 50% 35%, rgba(0, 37, 59, 0.46) 0%, rgba(0, 29, 48, 0.56) 65%, rgba(0, 21, 35, 0.66) 100%)',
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

const SlideChrome: React.FC<{
  readonly children: React.ReactNode;
  readonly vertical: boolean;
  readonly slideIndex: number;
}> = ({ children, vertical, slideIndex }) => {
  const padTop = vertical ? 160 : 72;
  const padBottom = vertical ? 320 : 72;
  const padLeft = 64;
  const padRight = vertical ? 120 : 64;
  const showBrand = slideIndex > 0;

  return (
    <AbsoluteFill>
      <ArchitecturalBackdrop />
      <style>{`
        @font-face {
          font-family: 'Inter';
          src: url('${staticFile('fonts/inter-latin-var.woff2')}') format('woff2');
          font-weight: 100 900;
          font-style: normal;
          font-display: swap;
        }
      `}</style>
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
          fontFamily: FONT_INTER,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          {showBrand ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <NhilosLogo size={44} />
              <span
                style={{
                  fontSize: 22,
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  color: COLORS.muted,
                }}
              >
                NHILOS POS · NICARAGUA
              </span>
            </div>
          ) : (
            <div
              style={{
                padding: '6px 14px',
                borderRadius: 999,
                background: 'rgba(0, 21, 35, 0.85)',
                border: '1px solid rgba(199, 215, 226, 0.28)',
                fontSize: 20,
                fontWeight: 800,
                letterSpacing: '0.05em',
                color: COLORS.muted,
              }}
            >
              GUÍA PARA NEGOCIOS · NICARAGUA
            </div>
          )}

          <div
            style={{
              padding: '6px 14px',
              borderRadius: 999,
              background: 'rgba(0, 21, 35, 0.88)',
              border: '1px solid rgba(199, 215, 226, 0.28)',
              fontSize: 22,
              fontWeight: 800,
              color: COLORS.white,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {slideIndex + 1} / 7
          </div>
        </div>

        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
          }}
        >
          {children}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** Lámina 1: Portada sin logo para tráfico frío */
const Slide1Hook: React.FC<{ readonly vertical: boolean }> = ({ vertical }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: vertical ? 36 : 28 }}>
    <div
      style={{
        alignSelf: 'flex-start',
        padding: '10px 20px',
        borderRadius: 999,
        background: 'rgba(0, 21, 35, 0.90)',
        border: `1.5px solid ${COLORS.amberBorder}`,
        fontSize: 24,
        fontWeight: 900,
        color: COLORS.amber,
        letterSpacing: '0.05em',
      }}
    >
      ANTES DE CONTRATAR UN POS
    </div>

    <h1
      style={{
        margin: 0,
        fontSize: vertical ? 64 : 60,
        fontWeight: 900,
        lineHeight: 1.1,
        color: COLORS.white,
        textShadow: '0 4px 24px rgba(0, 0, 0, 0.45)',
      }}
    >
      Un POS barato sale carísimo un <span style={{ color: COLORS.amber }}>23 de diciembre.</span>
    </h1>

    <p
      style={{
        margin: 0,
        fontSize: 34,
        fontWeight: 700,
        lineHeight: 1.35,
        color: COLORS.white,
        textShadow: '0 2px 16px rgba(0, 0, 0, 0.5)',
      }}
    >
      4 preguntas obligatorias antes de pagar cualquier sistema.
    </p>

    <div
      style={{
        alignSelf: 'flex-start',
        padding: '14px 24px',
        borderRadius: 16,
        background: 'rgba(0, 21, 35, 0.90)',
        border: `1.5px solid ${COLORS.emeraldBorder}`,
        fontSize: 28,
        fontWeight: 800,
        color: COLORS.emerald,
      }}
    >
      Deslizá →
    </div>
  </div>
);

interface QuestionSlideProps {
  readonly number: string;
  readonly tag: string;
  readonly question: string;
  readonly answer: string;
  readonly swipeLabel: string;
  readonly accent: string;
  readonly accentBg: string;
  readonly accentBorder: string;
  readonly vertical: boolean;
}

const QuestionSlideCard: React.FC<QuestionSlideProps> = ({
  number,
  tag,
  question,
  answer,
  swipeLabel,
  accent,
  accentBg,
  accentBorder,
  vertical,
}) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
    <div
      style={{
        background: COLORS.cardBg,
        borderRadius: 30,
        padding: vertical ? '46px 38px' : '40px 38px',
        border: `2px solid ${accentBorder}`,
        boxShadow: '0 24px 54px rgba(0, 0, 0, 0.5)',
        display: 'flex',
        flexDirection: 'column',
        gap: 24,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span
          style={{
            fontSize: 64,
            fontWeight: 900,
            lineHeight: 1,
            color: accent,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {number}
        </span>
        <span
          style={{
            padding: '8px 18px',
            borderRadius: 999,
            background: accentBg,
            border: `1.5px solid ${accentBorder}`,
            fontSize: 22,
            fontWeight: 900,
            color: accent,
            letterSpacing: '0.05em',
          }}
        >
          {tag}
        </span>
      </div>

      <h2
        style={{
          margin: 0,
          fontSize: vertical ? 52 : 50,
          fontWeight: 900,
          lineHeight: 1.14,
          color: COLORS.white,
        }}
      >
        {question}
      </h2>

      <p
        style={{
          margin: 0,
          fontSize: 32,
          fontWeight: 600,
          lineHeight: 1.38,
          color: COLORS.muted,
        }}
      >
        {answer}
      </p>
    </div>

    <div
      style={{
        alignSelf: 'flex-end',
        padding: '8px 16px',
        borderRadius: 999,
        background: 'rgba(0, 21, 35, 0.85)',
        border: '1px solid rgba(199, 215, 226, 0.24)',
        fontSize: 22,
        fontWeight: 800,
        color: COLORS.muted,
      }}
    >
      {swipeLabel}
    </div>
  </div>
);

interface ChecklistRow {
  readonly label: string;
  readonly ok: string;
  readonly warn: string;
}

const CHECKLIST_ROWS: readonly ChecklistRow[] = [
  { label: 'Sin internet', ok: 'Cobra local', warn: 'Solo nube' },
  { label: 'Soporte', ok: 'Local en NI', warn: 'Ticket lunes' },
  { label: 'Contador', ok: 'DT 09-2007', warn: 'Sin cierres' },
  { label: 'Tus datos', ok: 'Excel / PDF', warn: 'Atrapados' },
];

/** Lámina 6: Tabla resumen guardable de 1 vistazo */
const Slide6ChecklistSummary: React.FC<{ readonly vertical: boolean }> = ({ vertical }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <h2
        style={{
          margin: 0,
          fontSize: vertical ? 46 : 44,
          fontWeight: 900,
          lineHeight: 1.12,
          color: COLORS.white,
        }}
      >
        Filtro rápido antes de pagar
      </h2>
    </div>

    <div
      style={{
        background: COLORS.cardBg,
        borderRadius: 28,
        padding: vertical ? '28px 26px' : '24px 26px',
        border: `2px solid ${COLORS.emeraldBorder}`,
        boxShadow: '0 24px 54px rgba(0, 0, 0, 0.5)',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1.15fr 1fr 1fr',
          gap: 12,
          paddingBottom: 10,
          borderBottom: '1px solid rgba(199, 215, 226, 0.22)',
          fontSize: 22,
          fontWeight: 900,
          letterSpacing: '0.04em',
        }}
      >
        <span style={{ color: COLORS.muted }}>CRITERIO</span>
        <span style={{ color: COLORS.emerald }}>✓ EXIGÍ</span>
        <span style={{ color: COLORS.red }}>✕ ALERTA</span>
      </div>

      {CHECKLIST_ROWS.map((row, idx) => (
        <div
          key={row.label}
          style={{
            display: 'grid',
            gridTemplateColumns: '1.15fr 1fr 1fr',
            gap: 12,
            alignItems: 'center',
            padding: '12px 0',
            borderBottom:
              idx < CHECKLIST_ROWS.length - 1
                ? '1px solid rgba(199, 215, 226, 0.12)'
                : 'none',
            fontSize: 26,
            fontWeight: 800,
          }}
        >
          <span style={{ color: COLORS.white }}>{row.label}</span>
          <span
            style={{
              padding: '8px 12px',
              borderRadius: 12,
              background: COLORS.emeraldTint,
              color: COLORS.emerald,
              fontSize: 23,
              textAlign: 'center',
            }}
          >
            {row.ok}
          </span>
          <span
            style={{
              padding: '8px 12px',
              borderRadius: 12,
              background: COLORS.redTint,
              color: COLORS.red,
              fontSize: 23,
              textAlign: 'center',
            }}
          >
            {row.warn}
          </span>
        </div>
      ))}
    </div>

    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <span
        style={{
          padding: '8px 16px',
          borderRadius: 999,
          background: COLORS.amberTint,
          border: `1.5px solid ${COLORS.amberBorder}`,
          fontSize: 21,
          fontWeight: 900,
          color: COLORS.amber,
        }}
      >
        GUARDÁ ESTA TABLA
      </span>
      <span
        style={{
          padding: '8px 16px',
          borderRadius: 999,
          background: 'rgba(0, 21, 35, 0.85)',
          border: '1px solid rgba(199, 215, 226, 0.24)',
          fontSize: 22,
          fontWeight: 800,
          color: COLORS.muted,
        }}
      >
        Pedir guía completa →
      </span>
    </div>
  </div>
);

/** Lámina 7: Cierre guardable + CTA único Guia */
const Slide7Cta: React.FC<{ readonly vertical: boolean }> = ({ vertical }) => (
  <div
    style={{
      background: COLORS.cardBg,
      borderRadius: 30,
      padding: vertical ? '48px 34px' : '42px 34px',
      border: `2px solid ${COLORS.emeraldBorder}`,
      boxShadow: '0 24px 54px rgba(0, 0, 0, 0.5)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      textAlign: 'center',
      gap: vertical ? 28 : 22,
    }}
  >
    <NhilosLogo size={92} />

    <h2
      style={{
        margin: 0,
        fontSize: vertical ? 52 : 48,
        fontWeight: 900,
        lineHeight: 1.12,
        color: COLORS.white,
      }}
    >
      Guardá o pasáselo a tu socio
    </h2>

    <div
      style={{
        width: '100%',
        padding: '24px 26px',
        borderRadius: 22,
        background: COLORS.emerald,
        color: '#00253B',
        fontSize: 33,
        fontWeight: 900,
        lineHeight: 1.25,
        boxShadow: '0 18px 40px rgba(0, 191, 129, 0.35)',
      }}
    >
      Escribí GUIA al +505 8194 8526
    </div>

    <p
      style={{
        margin: 0,
        fontSize: 27,
        fontWeight: 700,
        lineHeight: 1.35,
        color: COLORS.muted,
      }}
    >
      Recibí la guía de evaluación y coordinamos tu demo personalizada.
    </p>

    <div
      style={{
        fontSize: 21,
        fontWeight: 600,
        color: COLORS.muted,
        opacity: 0.85,
      }}
    >
      Guía operativa · Confirmá todo criterio tributario con tu contador.
    </div>
  </div>
);

export const Jueves174PreguntasScene: React.FC<{ readonly vertical?: boolean }> = ({
  vertical = false,
}) => {
  const frame = useCurrentFrame();
  const slideIndex = Math.min(Math.max(frame, 0), 6);

  const renderSlide = (): React.ReactNode => {
    switch (slideIndex) {
      case 0:
        return <Slide1Hook vertical={vertical} />;
      case 1:
        return (
          <QuestionSlideCard
            number="01"
            tag="SIN INTERNET"
            question="¿Sigue cobrando si se va el internet a mediodía?"
            answer="Si depende de la nube para facturar, te frena la fila."
            swipeLabel="Siguiente pregunta →"
            accent={COLORS.emerald}
            accentBg={COLORS.emeraldTint}
            accentBorder={COLORS.emeraldBorder}
            vertical={vertical}
          />
        );
      case 2:
        return (
          <QuestionSlideCard
            number="02"
            tag="SOPORTE LOCAL"
            question="¿Quién te responde un sábado en hora pico?"
            answer="Exigí soporte real en Nicaragua, no un ticket para el lunes."
            swipeLabel="Siguiente pregunta →"
            accent={COLORS.emerald}
            accentBg={COLORS.emeraldTint}
            accentBorder={COLORS.emeraldBorder}
            vertical={vertical}
          />
        );
      case 3:
        return (
          <QuestionSlideCard
            number="03"
            tag="ORDEN FISCAL"
            question="¿Entrega reportes ordenados para tu contador?"
            answer="Folios correlativos y cierres listos para validar según DT 09-2007."
            swipeLabel="Siguiente pregunta →"
            accent={COLORS.amber}
            accentBg={COLORS.amberTint}
            accentBorder={COLORS.amberBorder}
            vertical={vertical}
          />
        );
      case 4:
        return (
          <QuestionSlideCard
            number="04"
            tag="TUS DATOS"
            question="¿Podés exportar ventas e inventario en Excel o PDF?"
            answer="Tu información es tuya, nunca rehén de un sistema."
            swipeLabel="Ver checklist resumen →"
            accent={COLORS.emerald}
            accentBg={COLORS.emeraldTint}
            accentBorder={COLORS.emeraldBorder}
            vertical={vertical}
          />
        );
      case 5:
        return <Slide6ChecklistSummary vertical={vertical} />;
      default:
        return <Slide7Cta vertical={vertical} />;
    }
  };

  return (
    <SlideChrome vertical={vertical} slideIndex={slideIndex}>
      {renderSlide()}
    </SlideChrome>
  );
};
