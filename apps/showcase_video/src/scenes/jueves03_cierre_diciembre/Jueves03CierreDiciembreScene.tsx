import React from 'react';
import { Img, staticFile, useCurrentFrame } from 'remotion';
import { NHILOS_BRAND } from '../../tokens/brand';

const { colors } = NHILOS_BRAND;

const INTER = "'Inter', system-ui, sans-serif";
const AMBER = '#F59E0B';

/* ============================================================
 * Carrusel Jueves 03/12 · "Los 5 números del cierre de diciembre"
 * - Variante 4:5  (1080×1350): Instagram y Facebook Feed.
 * - Variante 9:16 (1080×1920): TikTok Photo Mode nativo.
 *   Zonas seguras TikTok: top >= 140px, right >= 128px, bottom >= 340px.
 * ============================================================ */

type Variant = '4x5' | '9x16';

type LayoutConfig = {
  variant: Variant;
  height: number;
  padding: string;
  headlineSize: number;
  subnoteSize: number;
  titleSize: number;
  rowLabelSize: number;
  rowValueSize: number;
  rowNoteSize: number;
  rowPadding: string;
  ctaTitleSize: number;
  ctaSubSize: number;
};

const CONFIG_45: LayoutConfig = {
  variant: '4x5',
  height: 1350,
  padding: '74px 84px 62px 84px',
  headlineSize: 70,
  subnoteSize: 30,
  titleSize: 42,
  rowLabelSize: 27,
  rowValueSize: 33,
  rowNoteSize: 20,
  rowPadding: '18px 26px',
  ctaTitleSize: 30,
  ctaSubSize: 24,
};

const CONFIG_916: LayoutConfig = {
  variant: '9x16',
  height: 1920,
  padding: '140px 128px 340px 84px',
  headlineSize: 76,
  subnoteSize: 33,
  titleSize: 44,
  rowLabelSize: 29,
  rowValueSize: 36,
  rowNoteSize: 21,
  rowPadding: '22px 28px',
  ctaTitleSize: 32,
  ctaSubSize: 25,
};

const InterFontStyle: React.FC = () => (
  <style>{`
    @font-face {
      font-family: 'Inter';
      src: url('${staticFile('fonts/inter-latin-var.woff2')}') format('woff2');
      font-weight: 100 900;
      font-style: normal;
      font-display: swap;
    }
  `}</style>
);

const background = (c: LayoutConfig): React.CSSProperties => ({
  width: 1080,
  height: c.height,
  background: `radial-gradient(circle at 18% 8%, ${colors.navyLight} 0%, ${colors.navy} 48%, ${colors.navyDark} 100%)`,
  position: 'relative',
  overflow: 'hidden',
  fontFamily: INTER,
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  padding: c.padding,
  boxSizing: 'border-box',
});

const Decor: React.FC = () => (
  <>
    <div
      style={{
        position: 'absolute',
        width: 620,
        height: 620,
        borderRadius: '50%',
        border: '2px solid rgba(0, 191, 129, 0.10)',
        top: -190,
        right: -170,
        pointerEvents: 'none',
      }}
    />
    <div
      style={{
        position: 'absolute',
        width: 380,
        height: 380,
        borderRadius: '50%',
        border: '2px solid rgba(255, 255, 255, 0.06)',
        bottom: -120,
        left: -110,
        pointerEvents: 'none',
      }}
    />
  </>
);

const Badge: React.FC<{ label: string }> = ({ label }) => (
  <div
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 14,
      alignSelf: 'flex-start',
      padding: '13px 28px',
      borderRadius: 999,
      background: 'rgba(0, 191, 129, 0.12)',
      border: '1.5px solid rgba(0, 191, 129, 0.45)',
      position: 'relative',
      zIndex: 2,
    }}
  >
    <span
      style={{
        width: 10,
        height: 10,
        borderRadius: '50%',
        background: colors.green,
      }}
    />
    <span
      style={{
        color: colors.green,
        fontSize: 21,
        fontWeight: 700,
        letterSpacing: 4,
        fontFamily: INTER,
      }}
    >
      {label}
    </span>
  </div>
);

const Footer: React.FC<{ index: number; arrow?: boolean }> = ({ index, arrow = true }) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      width: '100%',
      position: 'relative',
      zIndex: 2,
    }}
  >
    <div
      style={{
        color: 'rgba(255, 255, 255, 0.60)',
        fontSize: 24,
        fontWeight: 700,
        letterSpacing: 4,
        fontFamily: INTER,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {`0${index} / 03`}
    </div>
    <div
      style={{
        color: colors.green,
        fontSize: 34,
        fontWeight: 700,
        opacity: arrow ? 1 : 0,
      }}
    >
      →
    </div>
  </div>
);

const Divider: React.FC = () => (
  <div
    style={{
      width: 90,
      height: 6,
      borderRadius: 3,
      background: colors.green,
    }}
  />
);

/* ---------- Lámina 1: Gancho ---------- */
const CoverLamina: React.FC<{ c: LayoutConfig }> = ({ c }) => (
  <div style={background(c)}>
    <InterFontStyle />
    <Decor />
    <Badge label="CIERRE DE CAJA · DICIEMBRE" />
    <div style={{ display: 'flex', flexDirection: 'column', gap: 38, position: 'relative', zIndex: 2 }}>
      <h1
        style={{
          margin: 0,
          fontSize: c.headlineSize,
          fontWeight: 800,
          fontFamily: INTER,
          lineHeight: 1.14,
          letterSpacing: -1,
          color: '#FFFFFF',
        }}
      >
        El cierre de caja no es un solo número.{' '}
        <span style={{ color: colors.green }}>Son cinco.</span>
      </h1>
      <Divider />
      <div
        style={{
          padding: '26px 30px',
          borderRadius: 18,
          background: 'rgba(255, 255, 255, 0.05)',
          borderLeft: `5px solid ${AMBER}`,
          borderTop: '1px solid rgba(255, 255, 255, 0.10)',
          borderRight: '1px solid rgba(255, 255, 255, 0.10)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.10)',
        }}
      >
        <p
          style={{
            margin: 0,
            fontSize: c.subnoteSize,
            color: '#D8E5EE',
            lineHeight: 1.48,
            fontWeight: 500,
          }}
        >
          Si esa cuenta te la hace la cabeza a las nueve de la noche,{' '}
          <strong style={{ color: '#FFFFFF', fontWeight: 700 }}>ya perdiste.</strong>
        </p>
      </div>
    </div>
    <Footer index={1} />
  </div>
);

/* ---------- Lámina 2: El Artefacto (Captura Real CAJA-1) ---------- */
const ArtifactLamina: React.FC<{ c: LayoutConfig }> = ({ c }) => (
  <div style={background(c)}>
    <InterFontStyle />
    <Decor />
    <Badge label="EL ARTEFACTO · CAJA-1" />

    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: c.variant === '9x16' ? 28 : 22,
        position: 'relative',
        zIndex: 2,
      }}
    >
      <h2
        style={{
          margin: 0,
          fontSize: c.titleSize,
          fontWeight: 800,
          fontFamily: INTER,
          color: '#FFFFFF',
          letterSpacing: 0.5,
          lineHeight: 1.18,
        }}
      >
        <span style={{ color: colors.green }}>02</span>
        <span style={{ color: 'rgba(255,255,255,0.45)', margin: '0 12px' }}>·</span>
        <span>REPORTE REAL DE CIERRE</span>
      </h2>

      <div
        style={{
          background: '#FFFFFF',
          borderRadius: 24,
          padding: c.variant === '9x16' ? 18 : 16,
          border: '2px solid rgba(0, 191, 129, 0.40)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <Img
          src={staticFile('images/jueves03_cierre_caja01.png')}
          style={{
            width: '100%',
            height: 'auto',
            maxHeight: c.variant === '9x16' ? 920 : 760,
            objectFit: 'contain',
            borderRadius: 12,
            display: 'block',
          }}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 22px',
            borderRadius: 999,
            background: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            color: '#D8E5EE',
            fontSize: 22,
            fontWeight: 600,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: colors.green,
            }}
          />
          <span>Pantalla real · negocio de ejemplo · 02/12/2026</span>
        </div>
      </div>
    </div>

    <Footer index={2} />
  </div>
);

/* ---------- Lámina 3: Los 5 Números + CTA ---------- */
const FIVE_NUMBERS = [
  {
    idx: '01',
    label: 'Ventas del turno',
    value: 'C$ 1,025.00',
    note: 'Total vendido en efectivo',
    accent: false,
  },
  {
    idx: '02',
    label: 'Efectivo esperado',
    value: 'C$ 1,525.00',
    note: 'Fondo C$ 500 + ventas (+ $ 20.00)',
    accent: false,
  },
  {
    idx: '03',
    label: 'Efectivo contado',
    value: 'C$ 1,525.00',
    note: 'Arqueo ciego físico (+ $ 20.00)',
    accent: false,
  },
  {
    idx: '04',
    label: 'Diferencia',
    value: 'C$ 0.00',
    note: 'Cuadre exacto · $ 0.00 USD',
    accent: true,
  },
  {
    idx: '05',
    label: 'Documentos emitidos',
    value: '5 Notas de Venta',
    note: '0 anuladas en el turno',
    accent: false,
  },
] as const;

const NumbersCtaLamina: React.FC<{ c: LayoutConfig }> = ({ c }) => (
  <div style={background(c)}>
    <InterFontStyle />
    <Decor />
    <Badge label="LOS 5 NÚMEROS DEL CIERRE" />

    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: c.variant === '9x16' ? 26 : 18,
        position: 'relative',
        zIndex: 2,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: c.variant === '9x16' ? 14 : 10,
        }}
      >
        {FIVE_NUMBERS.map((item) => (
          <div
            key={item.idx}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              padding: c.rowPadding,
              borderRadius: 16,
              background: item.accent
                ? 'rgba(0, 191, 129, 0.14)'
                : 'rgba(255, 255, 255, 0.05)',
              border: item.accent
                ? '1.5px solid rgba(0, 191, 129, 0.55)'
                : '1px solid rgba(255, 255, 255, 0.10)',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  fontSize: c.rowLabelSize,
                  fontWeight: 700,
                  color: '#FFFFFF',
                }}
              >
                <span
                  style={{
                    color: colors.green,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {item.idx}
                </span>
                <span>{item.label}</span>
              </div>
              <div
                style={{
                  fontSize: c.rowNoteSize,
                  color: '#B8CBD9',
                  fontWeight: 500,
                  paddingLeft: 44,
                }}
              >
                {item.note}
              </div>
            </div>
            <div
              style={{
                fontSize: c.rowValueSize,
                fontWeight: 800,
                color: item.accent ? colors.green : '#FFFFFF',
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
              }}
            >
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Lockup + CTA único WhatsApp */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 20,
          marginTop: 6,
          padding: c.variant === '9x16' ? '22px 26px' : '18px 24px',
          borderRadius: 20,
          background: colors.green,
          color: colors.navyDark,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div
            style={{
              fontSize: c.ctaTitleSize,
              fontWeight: 800,
              letterSpacing: -0.3,
            }}
          >
            Escribinos Cierre
          </div>
          <div
            style={{
              fontSize: c.ctaSubSize,
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            WhatsApp +505 8194 8526
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 16px',
            borderRadius: 14,
            background: colors.navyDark,
            color: '#FFFFFF',
          }}
        >
          <Img
            src={staticFile('logo.png')}
            style={{
              width: 34,
              height: 34,
              objectFit: 'contain',
              display: 'block',
            }}
          />
          <span
            style={{
              fontSize: 20,
              fontWeight: 800,
              letterSpacing: 2,
            }}
          >
            NHILOS POS
          </span>
        </div>
      </div>
    </div>

    <Footer index={3} arrow={false} />
  </div>
);

const renderSlide = (frame: number, c: LayoutConfig) => {
  switch (frame) {
    case 0:
      return <CoverLamina c={c} />;
    case 1:
      return <ArtifactLamina c={c} />;
    case 2:
    default:
      return <NumbersCtaLamina c={c} />;
  }
};

export const Jueves03CierreDiciembreScene: React.FC = () => {
  const frame = useCurrentFrame();
  return renderSlide(frame, CONFIG_45);
};

export const Jueves03CierreDiciembreVerticalScene: React.FC = () => {
  const frame = useCurrentFrame();
  return renderSlide(frame, CONFIG_916);
};
