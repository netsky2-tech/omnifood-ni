import React from 'react';
import { AbsoluteFill, staticFile, useCurrentFrame } from 'remotion';
import { NhilosLogo } from '../../components/NhilosLogo';

const FONT_INTER = "'Inter', system-ui, sans-serif";

const COLORS = {
  bgDeep: '#00253B',
  bgMid: '#003757',
  bgEdge: '#001B2C',
  cardBg: 'rgba(0, 31, 51, 0.90)',
  emerald: '#00BF81',
  emeraldTint: 'rgba(0, 191, 129, 0.15)',
  emeraldBorder: 'rgba(0, 191, 129, 0.48)',
  amber: '#F59E0B',
  amberTint: 'rgba(245, 158, 11, 0.14)',
  amberBorder: 'rgba(245, 158, 11, 0.48)',
  white: '#FFFFFF',
  muted: '#C7D7E2',
} as const;

const ArchitecturalBackdrop: React.FC = () => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(circle at 50% 35%, ${COLORS.bgMid} 0%, ${COLORS.bgDeep} 68%, ${COLORS.bgEdge} 100%)`,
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

const SlideChrome: React.FC<{
  children: React.ReactNode;
  vertical: boolean;
  slideIndex: number;
}> = ({ children, vertical, slideIndex }) => {
  const padTop = vertical ? 160 : 72;
  const padBottom = vertical ? 320 : 72;
  const padLeft = 64;
  const padRight = vertical ? 120 : 64;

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
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <NhilosLogo size={46} />
            <span
              style={{
                fontSize: 24,
                fontWeight: 800,
                letterSpacing: '0.06em',
                color: COLORS.muted,
              }}
            >
              NHILOS POS · NICARAGUA
            </span>
          </div>
          <div
            style={{
              padding: '6px 14px',
              borderRadius: 999,
              background: 'rgba(0, 21, 35, 0.85)',
              border: '1px solid rgba(199, 215, 226, 0.25)',
              fontSize: 22,
              fontWeight: 800,
              color: COLORS.white,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {slideIndex + 1} / 4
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

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid rgba(199, 215, 226, 0.16)',
            paddingTop: 18,
            fontSize: 22,
            fontWeight: 700,
            color: COLORS.muted,
          }}
        >
          <span>{slideIndex < 3 ? 'Guardá este post · Deslizá →' : 'nhilospos.com'}</span>
          <span style={{ color: COLORS.emerald, fontVariantNumeric: 'tabular-nums' }}>
            WhatsApp 8194 8526
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const KardexUiCard: React.FC = () => {
  const rows = [
    { item: 'Vaso Descartable 8oz', uom: 'unidad', cant: '500', costo: 'C$19.00', antes: '0', despues: '500' },
    { item: 'Servilletas', uom: 'unidad', cant: '2,000', costo: 'C$12.00', antes: '0', despues: '2,000' },
    { item: 'Queso Amarillo', uom: 'g', cant: '3,000', costo: 'C$43.50', antes: '0', despues: '3,000' },
    { item: 'Pan de Sándwich', uom: 'unidad', cant: '100', costo: 'C$40.00', antes: '0', despues: '100' },
    { item: 'Leche de Almendras', uom: 'ml', cant: '10,000', costo: 'C$33.00', antes: '0', despues: '10,000' },
  ];

  return (
    <div
      style={{
        marginTop: 20,
        borderRadius: 18,
        background: '#FFFFFF',
        border: `2px solid ${COLORS.emeraldBorder}`,
        boxShadow: '0 16px 36px rgba(0, 0, 0, 0.45)',
        padding: '22px 24px',
        color: '#0F172A',
        fontFamily: FONT_INTER,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: 28, fontWeight: 900, color: '#00253B' }}>Inventario</div>
          <div style={{ fontSize: 17, fontWeight: 600, color: '#64748B', marginTop: 2 }}>
            Valoración de existencias, kardex y conteos
          </div>
        </div>
        <div
          style={{
            padding: '7px 14px',
            borderRadius: 8,
            border: '1px solid #CBD5E1',
            background: '#F8FAFC',
            fontSize: 16,
            fontWeight: 700,
            color: '#334155',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          01/12/2026 — 09/12/2026
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          gap: 18,
          marginTop: 14,
          borderBottom: '1px solid #E2E8F0',
          paddingBottom: 8,
          fontSize: 17,
          fontWeight: 700,
          color: '#64748B',
        }}
      >
        <span>Valoración</span>
        <span>COGS / Margen</span>
        <span style={{ color: '#003757', borderBottom: '2.5px solid #003757', paddingBottom: 6 }}>
          Kardex
        </span>
        <span>Alertas</span>
        <span>Conteos</span>
      </div>

      <div
        style={{
          marginTop: 12,
          border: '1px solid #E2E8F0',
          borderRadius: 12,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '2.2fr 0.9fr 0.9fr 1fr 1.1fr',
            padding: '10px 14px',
            background: '#F8FAFC',
            borderBottom: '1px solid #E2E8F0',
            fontSize: 15,
            fontWeight: 800,
            color: '#475569',
          }}
        >
          <span>Ítem</span>
          <span>UOM</span>
          <span style={{ textAlign: 'right' }}>Cant.</span>
          <span style={{ textAlign: 'right' }}>Costo Unit.</span>
          <span style={{ textAlign: 'right' }}>Antes → Desp.</span>
        </div>
        {rows.map((r, i) => (
          <div
            key={r.item}
            style={{
              display: 'grid',
              gridTemplateColumns: '2.2fr 0.9fr 0.9fr 1fr 1.1fr',
              padding: '11px 14px',
              borderBottom: i < rows.length - 1 ? '1px solid #F1F5F9' : 'none',
              fontSize: 16,
              fontWeight: 700,
              color: '#0F172A',
              fontVariantNumeric: 'tabular-nums',
              alignItems: 'center',
            }}
          >
            <span>{r.item}</span>
            <span style={{ color: '#64748B', fontWeight: 600 }}>{r.uom}</span>
            <span style={{ textAlign: 'right' }}>{r.cant}</span>
            <span style={{ textAlign: 'right' }}>{r.costo}</span>
            <span style={{ textAlign: 'right', color: '#059669' }}>
              {r.antes} → {r.despues}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

const FiscalExportUiCard: React.FC = () => (
  <div
    style={{
      marginTop: 16,
      borderRadius: 16,
      background: '#FFFFFF',
      border: `1.5px solid ${COLORS.amberBorder}`,
      boxShadow: '0 14px 32px rgba(0, 0, 0, 0.40)',
      padding: '18px 22px',
      color: '#0F172A',
      fontFamily: FONT_INTER,
    }}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <div>
        <div style={{ fontSize: 25, fontWeight: 900, color: '#00253B' }}>Fiscal</div>
        <div style={{ fontSize: 15, fontWeight: 600, color: '#64748B' }}>
          Cumplimiento DGI, correlatividad de facturas y libros de ventas
        </div>
      </div>
      <div
        style={{
          fontSize: 15,
          fontWeight: 800,
          color: '#003757',
          borderBottom: '2.5px solid #003757',
          paddingBottom: 4,
        }}
      >
        Exportaciones
      </div>
    </div>

    <div
      style={{
        marginTop: 12,
        padding: '14px 16px',
        borderRadius: 12,
        border: '1px solid #E2E8F0',
        background: '#F8FAFC',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 16, fontWeight: 800, color: '#334155' }}>LIBRO DE VENTAS</span>
        <div style={{ display: 'flex', gap: 8 }}>
          {['Excel', 'PDF', 'CSV', 'JSON'].map((fmt) => (
            <span
              key={fmt}
              style={{
                padding: '4px 10px',
                borderRadius: 6,
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                fontSize: 14,
                fontWeight: 700,
                color: '#0F172A',
              }}
            >
              {fmt}
            </span>
          ))}
        </div>
      </div>
      <div
        style={{
          marginTop: 8,
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 16,
          fontWeight: 700,
          color: '#334155',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <span>Total Registros: 2</span>
        <span>Total Bruto (NIO): C$280.00</span>
      </div>
    </div>

    <div
      style={{
        marginTop: 10,
        padding: '12px 16px',
        borderRadius: 12,
        border: '1px solid #E2E8F0',
        background: '#F8FAFC',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
      }}
    >
      <span style={{ fontSize: 16, fontWeight: 800, color: '#334155' }}>REPORTES Z</span>
      <div style={{ display: 'flex', gap: 8 }}>
        {['Excel', 'PDF', 'CSV', 'JSON'].map((fmt) => (
          <span
            key={fmt}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              fontSize: 14,
              fontWeight: 700,
              color: '#0F172A',
            }}
          >
            {fmt}
          </span>
        ))}
      </div>
    </div>
  </div>
);

const CarouselBody: React.FC<{ vertical: boolean }> = ({ vertical }) => {
  const frame = useCurrentFrame();
  const slideIndex = Math.max(0, Math.min(3, frame));

  if (slideIndex === 0) {
    return (
      <SlideChrome vertical={vertical} slideIndex={0}>
        <div
          style={{
            display: 'inline-block',
            alignSelf: 'flex-start',
            padding: '10px 20px',
            borderRadius: 999,
            background: COLORS.amberTint,
            border: `1.5px solid ${COLORS.amberBorder}`,
            fontSize: 24,
            fontWeight: 800,
            letterSpacing: '0.07em',
            color: COLORS.amber,
            marginBottom: 24,
          }}
        >
          CIERRE DE AÑO · 31 DE DICIEMBRE
        </div>
        <div
          style={{
            fontSize: vertical ? 62 : 60,
            fontWeight: 900,
            lineHeight: 1.08,
            color: COLORS.white,
            letterSpacing: '-0.025em',
          }}
        >
          4 cosas que tu POS debe entregarle a tu contador
        </div>
        <div
          style={{
            marginTop: 26,
            padding: '22px 26px',
            borderRadius: 18,
            background: COLORS.cardBg,
            border: `1.5px solid ${COLORS.emeraldBorder}`,
            fontSize: 32,
            fontWeight: 700,
            lineHeight: 1.32,
            color: COLORS.muted,
          }}
        >
          Antes del inventario físico anual: ventas sin huecos, arqueos reales, conteo firmable y respaldos en Excel o PDF.
        </div>
      </SlideChrome>
    );
  }

  if (slideIndex === 1) {
    return (
      <SlideChrome vertical={vertical} slideIndex={1}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: vertical ? 28 : 24 }}>
          <div
            style={{
              padding: '28px 30px',
              borderRadius: 20,
              background: COLORS.cardBg,
              border: `1.5px solid ${COLORS.emeraldBorder}`,
            }}
          >
            <div
              style={{
                fontSize: 23,
                fontWeight: 800,
                letterSpacing: '0.06em',
                color: COLORS.emerald,
                marginBottom: 8,
              }}
            >
              1 · FACTURACIÓN Y ANULACIONES (DT 09-2007)
            </div>
            <div style={{ fontSize: 36, fontWeight: 900, lineHeight: 1.15, color: COLORS.white }}>
              Libro de ventas sin huecos
            </div>
            <div style={{ marginTop: 12, fontSize: 26, fontWeight: 600, lineHeight: 1.32, color: COLORS.muted }}>
              Folios correlativos, cero borrado, anulación del día con motivo y Notas de Crédito para días previos.
            </div>
          </div>

          <div
            style={{
              padding: '28px 30px',
              borderRadius: 20,
              background: COLORS.cardBg,
              border: `1.5px solid ${COLORS.amberBorder}`,
            }}
          >
            <div
              style={{
                fontSize: 23,
                fontWeight: 800,
                letterSpacing: '0.06em',
                color: COLORS.amber,
                marginBottom: 8,
              }}
            >
              2 · CONTROL DE EFECTIVO
            </div>
            <div style={{ fontSize: 36, fontWeight: 900, lineHeight: 1.15, color: COLORS.white }}>
              Cierres de turno con diferencia real
            </div>
            <div style={{ marginTop: 12, fontSize: 26, fontWeight: 600, lineHeight: 1.32, color: COLORS.muted }}>
              Arqueo ciego por cajero sin saldo esperado maquillado en pantalla antes de contar la gaveta.
            </div>
          </div>
        </div>
      </SlideChrome>
    );
  }

  if (slideIndex === 2) {
    return (
      <SlideChrome vertical={vertical} slideIndex={2}>
        <div
          style={{
            fontSize: 23,
            fontWeight: 800,
            letterSpacing: '0.06em',
            color: COLORS.emerald,
            marginBottom: 8,
          }}
        >
          3 · INVENTARIO ANUAL (LEY 822 ART. 44 / REGL. ART. 33)
        </div>
        <div style={{ fontSize: 38, fontWeight: 900, lineHeight: 1.14, color: COLORS.white }}>
          Kardex y conteo físico firmable
        </div>
        <div style={{ marginTop: 10, fontSize: 25, fontWeight: 600, lineHeight: 1.3, color: COLORS.muted }}>
          Listas fechadas y firmadas por página por quienes contaron, valuadas al menor entre costo y mercado.
        </div>

        <KardexUiCard />
        <div style={{ marginTop: 10, fontSize: 21, fontWeight: 600, color: COLORS.muted }}>
          Vista del panel · negocio de ejemplo
        </div>
      </SlideChrome>
    );
  }

  return (
    <SlideChrome vertical={vertical} slideIndex={3}>
      <div
        style={{
          fontSize: 23,
          fontWeight: 800,
          letterSpacing: '0.06em',
          color: COLORS.amber,
          marginBottom: 8,
        }}
      >
        4 · RESPALDO PARA TU CONTADOR
      </div>
      <div style={{ fontSize: 38, fontWeight: 900, lineHeight: 1.14, color: COLORS.white }}>
        Exportación en Excel y PDF sin excusas
      </div>
      <div style={{ marginTop: 8, fontSize: 25, fontWeight: 600, lineHeight: 1.28, color: COLORS.muted }}>
        Libros de ventas y Reportes Z listos para entregar, incluso tras operar sin internet.
      </div>

      <FiscalExportUiCard />
      <div style={{ marginTop: 8, fontSize: 20, fontWeight: 600, color: COLORS.muted }}>
        Vista del panel · negocio de ejemplo
      </div>

      <div
        style={{
          marginTop: 22,
          padding: '22px 26px',
          borderRadius: 18,
          background: COLORS.emerald,
          color: '#00253B',
        }}
      >
        <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: '0.05em' }}>
          WHATSAPP DIRECTO
        </div>
        <div style={{ marginTop: 4, fontSize: 36, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>
          Escribinos LISTA al 8194 8526
        </div>
        <div style={{ marginTop: 4, fontSize: 23, fontWeight: 700 }}>
          Te enviamos la lista de verificación imprimible.
        </div>
      </div>

      <div style={{ marginTop: 12, fontSize: 20, fontWeight: 500, color: COLORS.muted }}>
        Guía operativa; confirmá todo criterio tributario con tu contador.
      </div>
    </SlideChrome>
  );
};

export const Jueves10CierreAnioScene: React.FC = () => <CarouselBody vertical={false} />;
export const Jueves10CierreAnioVerticalScene: React.FC = () => <CarouselBody vertical={true} />;
