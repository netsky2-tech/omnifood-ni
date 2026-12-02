import React from 'react';
import { useCurrentFrame } from 'remotion';
import { NHILOS_BRAND } from '../../tokens/brand';

const { colors } = NHILOS_BRAND;

const RENOGARE = 'Renogare, Poppins, sans-serif';
const AMBER = '#F59E0B';

/* ============================================================
 * Layout compartido para el Carrusel Semana 5 (Martes 24/11 · D14 DGI).
 * - Variante 4:5  (1080×1350): Instagram y Facebook (tabla 2 columnas).
 * - Variante 9:16 (1080×1920): TikTok Photo Mode nativo.
 *   Respeta zonas seguras TikTok: top >= 140px, right >= 128px, bottom >= 340px.
 *   En lámina 3 apila las 2 tarjetas verticalmente para máxima nitidez a 360px.
 * ============================================================ */

type Variant = '4x5' | '9x16';

type LayoutConfig = {
  variant: Variant;
  height: number;
  padding: string;
  headlineSize: number;
  subnoteSize: number;
  titleSize: number;
  cardTitleSize: number;
  cardBodySize: number;
  tableHeadingSize: number;
  tableItemSize: number;
  checkItemSize: number;
  closingSize: number;
  ghostSize: number;
  sectionGap: number;
};

const CONFIG_45: LayoutConfig = {
  variant: '4x5',
  height: 1350,
  padding: '74px 84px 62px 84px',
  headlineSize: 72,
  subnoteSize: 30,
  titleSize: 48,
  cardTitleSize: 30,
  cardBodySize: 27,
  tableHeadingSize: 24,
  tableItemSize: 25,
  checkItemSize: 27,
  closingSize: 27,
  ghostSize: 270,
  sectionGap: 30,
};

const CONFIG_916: LayoutConfig = {
  variant: '9x16',
  height: 1920,
  padding: '140px 128px 340px 84px',
  headlineSize: 80,
  subnoteSize: 33,
  titleSize: 45,
  cardTitleSize: 33,
  cardBodySize: 30,
  tableHeadingSize: 27,
  tableItemSize: 29,
  checkItemSize: 30,
  closingSize: 30,
  ghostSize: 310,
  sectionGap: 36,
};

const background = (c: LayoutConfig): React.CSSProperties => ({
  width: 1080,
  height: c.height,
  background: `radial-gradient(circle at 18% 8%, ${colors.navyLight} 0%, ${colors.navy} 48%, ${colors.navyDark} 100%)`,
  position: 'relative',
  overflow: 'hidden',
  fontFamily: 'Poppins, system-ui, sans-serif',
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
    <div
      style={{
        position: 'absolute',
        width: 12,
        height: 12,
        borderRadius: '50%',
        background: colors.green,
        opacity: 0.35,
        top: 250,
        right: 118,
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
        boxShadow: `0 0 12px ${colors.green}`,
      }}
    />
    <span
      style={{
        color: colors.green,
        fontSize: 21,
        fontWeight: 700,
        letterSpacing: 5,
        fontFamily: RENOGARE,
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
        color: 'rgba(255, 255, 255, 0.55)',
        fontSize: 25,
        fontWeight: 600,
        letterSpacing: 5,
        fontFamily: RENOGARE,
      }}
    >
      {`0${index} / 04`}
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

const GhostNumber: React.FC<{ n: string; size: number }> = ({ n, size }) => (
  <div
    style={{
      position: 'absolute',
      top: 22,
      right: 54,
      fontSize: size,
      fontWeight: 800,
      fontFamily: RENOGARE,
      color: 'rgba(0, 191, 129, 0.09)',
      lineHeight: 1,
      userSelect: 'none',
      pointerEvents: 'none',
    }}
  >
    {n}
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

const LaminaTitle: React.FC<{ num: string; rest: string; size: number }> = ({ num, rest, size }) => (
  <h2
    style={{
      margin: 0,
      fontSize: size,
      fontWeight: 800,
      fontFamily: RENOGARE,
      color: '#FFFFFF',
      textTransform: 'uppercase',
      letterSpacing: 1.5,
      lineHeight: 1.18,
    }}
  >
    <span style={{ color: colors.green }}>{num}</span>
    <span style={{ color: 'rgba(255,255,255,0.45)', margin: '0 12px' }}>·</span>
    <span>{rest}</span>
  </h2>
);

/* ---------- Lámina 1: Portada — Hook Contraintuitivo G2 ---------- */
const CoverLamina: React.FC<{ c: LayoutConfig }> = ({ c }) => (
  <div style={background(c)}>
    <Decor />
    <Badge label="CERTEZA FISCAL · DGI" />
    <div style={{ display: 'flex', flexDirection: 'column', gap: 38, position: 'relative', zIndex: 2 }}>
      <h1
        style={{
          margin: 0,
          fontSize: c.headlineSize,
          fontWeight: 800,
          fontFamily: RENOGARE,
          lineHeight: 1.16,
          color: '#FFFFFF',
        }}
      >
        En Nicaragua no existe factura electrónica DGI.{' '}
        <span style={{ color: colors.green }}>Esto es lo que sí te revisan.</span>
      </h1>
      <Divider />
      <div
        style={{
          padding: '24px 28px',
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
          Referencia vigente:{' '}
          <strong style={{ color: '#FFFFFF', fontWeight: 700 }}>
            Disposición Técnica{' '}
            <span style={{ whiteSpace: 'nowrap' }}>09-2007</span>
          </strong>{' '}
          y <strong style={{ color: '#FFFFFF', fontWeight: 700 }}>Ley 822 (art. 143)</strong> — Sistemas de Facturación Computarizada.
        </p>
      </div>
    </div>
    <Footer index={1} />
  </div>
);

/* ---------- Lámina 2: Norma verificable DT 09-2007 ---------- */
const RULE_ITEMS = [
  {
    idx: '1',
    title: 'Consecutivos correlativos',
    body: 'Numeración continua, sin saltos ni folios duplicados.',
  },
  {
    idx: '2',
    title: 'Inmutabilidad',
    body: 'Una factura emitida jamás se borra del sistema.',
  },
  {
    idx: '3',
    title: 'Anulación vs. Nota de Crédito',
    body: 'El mismo día se anula con motivo y rastro; en días posteriores la DT 09-2007 prohíbe anular la factura y exige Nota de Crédito con consecutivo propio.',
  },
] as const;

const RulesLamina: React.FC<{ c: LayoutConfig }> = ({ c }) => (
  <div style={background(c)}>
    <Decor />
    <GhostNumber n="01" size={c.ghostSize} />
    <Badge label="CERTEZA FISCAL · DGI" />
    <div style={{ display: 'flex', flexDirection: 'column', gap: c.sectionGap, position: 'relative', zIndex: 2 }}>
      <LaminaTitle num="01" rest={'LO QUE EXIGE LA DT 09\u20112007'} size={c.titleSize} />
      <Divider />
      <div style={{ display: 'flex', flexDirection: 'column', gap: c.variant === '9x16' ? 24 : 20 }}>
        {RULE_ITEMS.map((item) => (
          <div
            key={item.idx}
            style={{
              padding: c.variant === '9x16' ? '26px 28px' : '22px 26px',
              borderRadius: 18,
              background: 'rgba(255, 255, 255, 0.055)',
              borderLeft: `5px solid ${colors.green}`,
              borderTop: '1px solid rgba(255, 255, 255, 0.10)',
              borderRight: '1px solid rgba(255, 255, 255, 0.10)',
              borderBottom: '1px solid rgba(255, 255, 255, 0.10)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div
              style={{
                fontFamily: RENOGARE,
                fontSize: c.cardTitleSize,
                fontWeight: 700,
                color: '#FFFFFF',
                lineHeight: 1.25,
              }}
            >
              <span style={{ color: colors.green, marginRight: 10 }}>{`${item.idx}.`}</span>
              {item.title}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: c.cardBodySize,
                color: '#C7D7E2',
                lineHeight: 1.45,
                fontWeight: 400,
              }}
            >
              {item.body}
            </p>
          </div>
        ))}
      </div>
    </div>
    <Footer index={2} />
  </div>
);

/* ---------- Lámina 3: Tabla guardable T4 (POS vs Negocio ante DGI) ---------- */
const POS_RESPONSIBILITIES = [
  'Consecutivo correlativo inalterable',
  'Cero borrado de facturas',
  'Anulación mismo día con motivo y supervisor',
  'Nota de Crédito para días posteriores y reportes',
] as const;

const BUSINESS_RESPONSIBILITIES = [
  'Solicitud y carta de autorización SFC',
  'Prefijo y rango de folios autorizados',
  'Datos fiscales vigentes (RUC y pie legal)',
] as const;

const DivisionCard: React.FC<{
  heading: string;
  accent: string;
  items: readonly string[];
  c: LayoutConfig;
}> = ({ heading, accent, items, c }) => (
  <div
    style={{
      padding: c.variant === '9x16' ? '28px 28px' : '26px 24px',
      borderRadius: 20,
      background: 'rgba(255, 255, 255, 0.055)',
      borderTop: `5px solid ${accent}`,
      borderLeft: '1px solid rgba(255, 255, 255, 0.10)',
      borderRight: '1px solid rgba(255, 255, 255, 0.10)',
      borderBottom: '1px solid rgba(255, 255, 255, 0.10)',
      display: 'flex',
      flexDirection: 'column',
      gap: c.variant === '9x16' ? 18 : 16,
    }}
  >
    <div
      style={{
        fontFamily: RENOGARE,
        fontSize: c.tableHeadingSize,
        fontWeight: 800,
        color: accent,
        letterSpacing: 2.5,
        textTransform: 'uppercase',
      }}
    >
      {heading}
    </div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: c.variant === '9x16' ? 14 : 14 }}>
      {items.map((text) => (
        <div
          key={text}
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 14,
          }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              background: accent,
              marginTop: 12,
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: c.tableItemSize,
              color: '#E6EFF5',
              lineHeight: 1.4,
              fontWeight: 500,
            }}
          >
            {text}
          </span>
        </div>
      ))}
    </div>
  </div>
);

const DivisionLamina: React.FC<{ c: LayoutConfig }> = ({ c }) => (
  <div style={background(c)}>
    <Decor />
    <GhostNumber n="02" size={c.ghostSize} />
    <Badge label="CERTEZA FISCAL · DGI" />
    <div style={{ display: 'flex', flexDirection: 'column', gap: c.sectionGap, position: 'relative', zIndex: 2 }}>
      <LaminaTitle num="02" rest="QUÉ HACE TU POS VS. QUÉ TRAMITAS TÚ" size={c.titleSize} />
      <Divider />
      <div
        style={
          c.variant === '4x5'
            ? { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, alignItems: 'stretch' }
            : { display: 'flex', flexDirection: 'column', gap: 24 }
        }
      >
        <DivisionCard heading="Tu sistema POS" accent={colors.green} items={POS_RESPONSIBILITIES} c={c} />
        <DivisionCard heading="Tu negocio ante la DGI" accent={AMBER} items={BUSINESS_RESPONSIBILITIES} c={c} />
      </div>
    </div>
    <Footer index={3} />
  </div>
);

/* ---------- Lámina 4: Checklist guardable R5 + CTA CONTROL ---------- */
const CHECKLIST_ITEMS = [
  '¿Tu sistema impide borrar facturas cobradas?',
  '¿Anular en el día exige motivo formal y guarda quién autorizó?',
  '¿Bloquea anular facturas de días pasados (exigiendo Nota de Crédito)?',
  '¿Puedes exportar el reporte fiscal por turno y fecha?',
] as const;

const ChecklistLamina: React.FC<{ c: LayoutConfig }> = ({ c }) => (
  <div style={background(c)}>
    <Decor />
    <GhostNumber n="03" size={c.ghostSize} />
    <Badge label="CERTEZA FISCAL · DGI" />
    <div style={{ display: 'flex', flexDirection: 'column', gap: c.variant === '9x16' ? 30 : 24, position: 'relative', zIndex: 2 }}>
      <LaminaTitle num="03" rest="REVISA ESTO HOY EN TU CAJA" size={c.titleSize} />
      <Divider />
      <div style={{ display: 'flex', flexDirection: 'column', gap: c.variant === '9x16' ? 18 : 14 }}>
        {CHECKLIST_ITEMS.map((item) => (
          <div
            key={item}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 18,
              padding: c.variant === '9x16' ? '20px 24px' : '16px 22px',
              borderRadius: 16,
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.10)',
            }}
          >
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 7,
                border: `2.5px solid ${colors.green}`,
                background: 'rgba(0, 191, 129, 0.10)',
                marginTop: 5,
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontSize: c.checkItemSize,
                color: '#E6EFF5',
                lineHeight: 1.4,
                fontWeight: 500,
              }}
            >
              {item}
            </span>
          </div>
        ))}
      </div>
      <div
        style={{
          padding: c.variant === '9x16' ? '28px 32px' : '24px 28px',
          borderRadius: 20,
          background: 'rgba(0, 191, 129, 0.10)',
          border: '1.5px solid rgba(0, 191, 129, 0.50)',
        }}
      >
        <p
          style={{
            margin: 0,
            fontSize: c.closingSize,
            fontWeight: 600,
            color: '#FFFFFF',
            lineHeight: 1.45,
          }}
        >
          Guarda esta guía para tu contador.{' '}
          <span style={{ color: colors.green, fontWeight: 800 }}>Comenta CONTROL</span> y te enviamos la lista completa de verificación.
        </p>
      </div>
    </div>
    <Footer index={4} arrow={false} />
  </div>
);

const renderLamina = (frame: number, c: LayoutConfig): React.ReactElement => {
  switch (frame) {
    case 0:
      return <CoverLamina c={c} />;
    case 1:
      return <RulesLamina c={c} />;
    case 2:
      return <DivisionLamina c={c} />;
    default:
      return <ChecklistLamina c={c} />;
  }
};

/**
 * Semana 5 — Pieza 1 (Martes 24/11 · D14 DGI): Carrusel 4:5 (1080×1350) para Instagram y Facebook.
 * Cada frame (0..3) renderiza una lámina distinta; se exporta con `remotion still`.
 */
export const Semana5CarruselDgiScene: React.FC = () => {
  const frame = useCurrentFrame();
  return renderLamina(frame, CONFIG_45);
};

/**
 * Semana 5 — Pieza 1 (Martes 24/11 · D14 DGI): Carrusel 9:16 (1080×1920) nativo para TikTok Photo Mode.
 * Zonas seguras estrictas: top >= 140px, right >= 128px, bottom >= 340px.
 */
export const Semana5CarruselDgiVerticalScene: React.FC = () => {
  const frame = useCurrentFrame();
  return renderLamina(frame, CONFIG_916);
};
