import React from 'react';
import { Composition } from 'remotion';
import { ShowcaseMaster } from './compositions/ShowcaseMaster';
import { SocialReel } from './compositions/SocialReel';
import { SpeedReel } from './compositions/SpeedReel';
import { FiscalReel } from './compositions/FiscalReel';
import { OfflineReel } from './compositions/OfflineReel';
import { BlindAuditReel } from './compositions/BlindAuditReel';
import { HoldOrdersReel } from './compositions/HoldOrdersReel';
import { OwnerDashboardReel } from './compositions/OwnerDashboardReel';
import { VoidAuditReel } from './compositions/VoidAuditReel';
import { MultiCurrencyReel } from './compositions/MultiCurrencyReel';
import { KardexAuditReel } from './compositions/KardexAuditReel';
import { Semana4Carrusel } from './compositions/Semana4Carrusel';
import { Semana4CarruselVertical } from './compositions/Semana4CarruselVertical';
import { Semana4PosScreen, Semana4Ticket80mm, Semana4Overlays, Semana4HeroSalesScreen } from './compositions/Semana4AssetKit';
import { Semana4Pieza2Digital } from './compositions/Semana4Pieza2Digital';
import { Viernes20CafeteriaCodigoReel } from './compositions/Viernes20CafeteriaCodigoReel';
import { Semana5CarruselDgi } from './compositions/Semana5CarruselDgi';
import { Semana5CarruselDgiVertical } from './compositions/Semana5CarruselDgiVertical';
import { Semana5TelefonoD12 } from './compositions/Semana5TelefonoD12';
import { Semana5RoiD8 } from './compositions/Semana5RoiD8';
import { Martes02Vuelto200Reel } from './compositions/Martes02Vuelto200Reel';
import { Jueves03CarruselCierre } from './compositions/Jueves03CarruselCierre';
import { Jueves03CarruselCierreVertical } from './compositions/Jueves03CarruselCierreVertical';
import { Sabado05ModoAvionReel } from './compositions/Sabado05ModoAvionReel';
import { Martes08CelularIpadReel } from './compositions/Martes08CelularIpadReel';
import { Jueves10CarruselCierreAnio } from './compositions/Jueves10CarruselCierreAnio';
import { Jueves10CarruselCierreAnioVertical } from './compositions/Jueves10CarruselCierreAnioVertical';
import { Sabado12CuadernoAPosReel } from './compositions/Sabado12CuadernoAPosReel';
import { Martes15MargenDiciembreReel } from './compositions/Martes15MargenDiciembreReel';
import { Jueves17Carrusel4Preguntas } from './compositions/Jueves17Carrusel4Preguntas';
import { Jueves17Carrusel4PreguntasVertical } from './compositions/Jueves17Carrusel4PreguntasVertical';
import { Sabado19FilaNavidadReel } from './compositions/Sabado19FilaNavidadReel';
import { Martes22MostradorDeliveryReel } from './compositions/Martes22MostradorDeliveryReel';
import { Jueves24CarruselCajero } from './compositions/Jueves24CarruselCajero';
import { Jueves24CarruselCajeroVertical } from './compositions/Jueves24CarruselCajeroVertical';
import { Sabado26AnulacionesDgiReel } from './compositions/Sabado26AnulacionesDgiReel';
import { Martes29InventarioCierreReel } from './compositions/Martes29InventarioCierreReel';
import { Jueves31Carrusel2027 } from './compositions/Jueves31Carrusel2027';
import { Jueves31Carrusel2027Vertical } from './compositions/Jueves31Carrusel2027Vertical';
import { Sabado02Arqueo2027Reel } from './compositions/Sabado02Arqueo2027Reel';
import { MetricsShowcase } from './compositions/MetricsShowcase';
import { COMPOSITION_PRESETS } from './tokens/brand';
import './styles/global.css';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      {/* 1. Composición Master 16:9 (Horizontal para Web / Demos / YouTube) */}
      <Composition
        id={COMPOSITION_PRESETS.showcaseMaster.id}
        component={ShowcaseMaster}
        durationInFrames={COMPOSITION_PRESETS.showcaseMaster.durationInFrames}
        fps={COMPOSITION_PRESETS.showcaseMaster.fps}
        width={COMPOSITION_PRESETS.showcaseMaster.width}
        height={COMPOSITION_PRESETS.showcaseMaster.height}
      />

      {/* 2. Parte 2 del showcase: Métricas de Convenios (16:9) */}
      <Composition
        id={COMPOSITION_PRESETS.metricsShowcase.id}
        component={MetricsShowcase}
        durationInFrames={COMPOSITION_PRESETS.metricsShowcase.durationInFrames}
        fps={COMPOSITION_PRESETS.metricsShowcase.fps}
        width={COMPOSITION_PRESETS.metricsShowcase.width}
        height={COMPOSITION_PRESETS.metricsShowcase.height}
      />

      {/* 3. Composición Vertical 9:16 (Instagram Reels / TikTok / YouTube Shorts) */}
      <Composition
        id={COMPOSITION_PRESETS.socialReel.id}
        component={SocialReel}
        durationInFrames={COMPOSITION_PRESETS.socialReel.durationInFrames}
        fps={COMPOSITION_PRESETS.socialReel.fps}
        width={COMPOSITION_PRESETS.socialReel.width}
        height={COMPOSITION_PRESETS.socialReel.height}
      />

      {/* 4. Reel Vertical 9:16 - Tema A: Velocidad y Ergonomía en Mostrador */}
      <Composition
        id={COMPOSITION_PRESETS.speedReel.id}
        component={SpeedReel}
        durationInFrames={COMPOSITION_PRESETS.speedReel.durationInFrames}
        fps={COMPOSITION_PRESETS.speedReel.fps}
        width={COMPOSITION_PRESETS.speedReel.width}
        height={COMPOSITION_PRESETS.speedReel.height}
      />

      {/* 5. Reel Vertical 9:16 - Tema B: Certeza Contable y Cumplimiento DGI */}
      <Composition
        id={COMPOSITION_PRESETS.fiscalReel.id}
        component={FiscalReel}
        durationInFrames={COMPOSITION_PRESETS.fiscalReel.durationInFrames}
        fps={COMPOSITION_PRESETS.fiscalReel.fps}
        width={COMPOSITION_PRESETS.fiscalReel.width}
        height={COMPOSITION_PRESETS.fiscalReel.height}
      />

      {/* 6. Reel Vertical 9:16 - Tema C: Continuidad Real Offline */}
      <Composition
        id={COMPOSITION_PRESETS.offlineReel.id}
        component={OfflineReel}
        durationInFrames={COMPOSITION_PRESETS.offlineReel.durationInFrames}
        fps={COMPOSITION_PRESETS.offlineReel.fps}
        width={COMPOSITION_PRESETS.offlineReel.width}
        height={COMPOSITION_PRESETS.offlineReel.height}
      />

      {/* 7. Reel Vertical 9:16 - Martes: Cierre de Turno y Arqueo Ciego */}
      <Composition
        id={COMPOSITION_PRESETS.blindAuditReel.id}
        component={BlindAuditReel}
        durationInFrames={COMPOSITION_PRESETS.blindAuditReel.durationInFrames}
        fps={COMPOSITION_PRESETS.blindAuditReel.fps}
        width={COMPOSITION_PRESETS.blindAuditReel.width}
        height={COMPOSITION_PRESETS.blindAuditReel.height}
      />

      {/* 8. Reel Vertical 9:16 - Cuentas en Espera y Variantes en Mostrador */}
      <Composition
        id={COMPOSITION_PRESETS.holdOrdersReel.id}
        component={HoldOrdersReel}
        durationInFrames={COMPOSITION_PRESETS.holdOrdersReel.durationInFrames}
        fps={COMPOSITION_PRESETS.holdOrdersReel.fps}
        width={COMPOSITION_PRESETS.holdOrdersReel.width}
        height={COMPOSITION_PRESETS.holdOrdersReel.height}
      />

      {/* 9. Reel Vertical 9:16 - Owner Dashboard y Navegación Contextual */}
      <Composition
        id={COMPOSITION_PRESETS.ownerDashboardReel.id}
        component={OwnerDashboardReel}
        durationInFrames={COMPOSITION_PRESETS.ownerDashboardReel.durationInFrames}
        fps={COMPOSITION_PRESETS.ownerDashboardReel.fps}
        width={COMPOSITION_PRESETS.ownerDashboardReel.width}
        height={COMPOSITION_PRESETS.ownerDashboardReel.height}
      />

      {/* 10. Reel Vertical 9:16 - Semana 3 Martes: Anulaciones con PIN y Auditoría DGI */}
      <Composition
        id={COMPOSITION_PRESETS.voidAuditReel.id}
        component={VoidAuditReel}
        durationInFrames={COMPOSITION_PRESETS.voidAuditReel.durationInFrames}
        fps={COMPOSITION_PRESETS.voidAuditReel.fps}
        width={COMPOSITION_PRESETS.voidAuditReel.width}
        height={COMPOSITION_PRESETS.voidAuditReel.height}
      />

      {/* 11. Reel Vertical 9:16 - Semana 3 Jueves: Cobro Multimoneda y Vuelto Exacto */}
      <Composition
        id={COMPOSITION_PRESETS.multiCurrencyReel.id}
        component={MultiCurrencyReel}
        durationInFrames={COMPOSITION_PRESETS.multiCurrencyReel.durationInFrames}
        fps={COMPOSITION_PRESETS.multiCurrencyReel.fps}
        width={COMPOSITION_PRESETS.multiCurrencyReel.width}
        height={COMPOSITION_PRESETS.multiCurrencyReel.height}
      />

      {/* 12. Reel Vertical 9:16 - Semana 3 Viernes: Kardex y Movimiento de Stock */}
      <Composition
        id={COMPOSITION_PRESETS.kardexAuditReel.id}
        component={KardexAuditReel}
        durationInFrames={COMPOSITION_PRESETS.kardexAuditReel.durationInFrames}
        fps={COMPOSITION_PRESETS.kardexAuditReel.fps}
        width={COMPOSITION_PRESETS.kardexAuditReel.width}
        height={COMPOSITION_PRESETS.kardexAuditReel.height}
      />

      {/* 13. Carrusel Estático 4:5 - Semana 4 Martes: 3 Fugas de Efectivo (4 láminas) */}
      <Composition
        id={COMPOSITION_PRESETS.semana4Carrusel.id}
        component={Semana4Carrusel}
        durationInFrames={COMPOSITION_PRESETS.semana4Carrusel.durationInFrames}
        fps={COMPOSITION_PRESETS.semana4Carrusel.fps}
        width={COMPOSITION_PRESETS.semana4Carrusel.width}
        height={COMPOSITION_PRESETS.semana4Carrusel.height}
      />

      {/* 14. Carrusel Estático 9:16 - Semana 4 Martes: variante nativa TikTok Photo Mode */}
      <Composition
        id={COMPOSITION_PRESETS.semana4CarruselVertical.id}
        component={Semana4CarruselVertical}
        durationInFrames={COMPOSITION_PRESETS.semana4CarruselVertical.durationInFrames}
        fps={COMPOSITION_PRESETS.semana4CarruselVertical.fps}
        width={COMPOSITION_PRESETS.semana4CarruselVertical.width}
        height={COMPOSITION_PRESETS.semana4CarruselVertical.height}
      />

      {/* 15. Asset Kit Video Físico - Semana 4 Jueves: pantalla Q80, ticket 80mm y overlays alpha */}
      <Composition
        id={COMPOSITION_PRESETS.semana4PosScreenAsset.id}
        component={Semana4PosScreen}
        durationInFrames={COMPOSITION_PRESETS.semana4PosScreenAsset.durationInFrames}
        fps={COMPOSITION_PRESETS.semana4PosScreenAsset.fps}
        width={COMPOSITION_PRESETS.semana4PosScreenAsset.width}
        height={COMPOSITION_PRESETS.semana4PosScreenAsset.height}
      />
      <Composition
        id={COMPOSITION_PRESETS.semana4Ticket80mmAsset.id}
        component={Semana4Ticket80mm}
        durationInFrames={COMPOSITION_PRESETS.semana4Ticket80mmAsset.durationInFrames}
        fps={COMPOSITION_PRESETS.semana4Ticket80mmAsset.fps}
        width={COMPOSITION_PRESETS.semana4Ticket80mmAsset.width}
        height={COMPOSITION_PRESETS.semana4Ticket80mmAsset.height}
      />
      <Composition
        id={COMPOSITION_PRESETS.semana4OverlaysAsset.id}
        component={Semana4Overlays}
        durationInFrames={COMPOSITION_PRESETS.semana4OverlaysAsset.durationInFrames}
        fps={COMPOSITION_PRESETS.semana4OverlaysAsset.fps}
        width={COMPOSITION_PRESETS.semana4OverlaysAsset.width}
        height={COMPOSITION_PRESETS.semana4OverlaysAsset.height}
      />

      {/* 16. Web Hero - pantalla de ventas real para montaje en dispositivo (referencia PayOne) */}
      <Composition
        id={COMPOSITION_PRESETS.semana4HeroSalesScreenAsset.id}
        component={Semana4HeroSalesScreen}
        durationInFrames={COMPOSITION_PRESETS.semana4HeroSalesScreenAsset.durationInFrames}
        fps={COMPOSITION_PRESETS.semana4HeroSalesScreenAsset.fps}
        width={COMPOSITION_PRESETS.semana4HeroSalesScreenAsset.width}
        height={COMPOSITION_PRESETS.semana4HeroSalesScreenAsset.height}
      />

      {/* 17. Demo 100% Digital - Cobro Bimoneda (Jueves 19/11): argumento de cinco tiempos, 18s (tipo a todo lo ancho, la multiplicación en ámbar, pantalla real con la tasa, resolución ámbar→esmeralda, cierre de marca); loop; sin ticket ni claims falsos */}
      <Composition
        id={COMPOSITION_PRESETS.semana4Pieza2DigitalAsset.id}
        component={Semana4Pieza2Digital}
        durationInFrames={COMPOSITION_PRESETS.semana4Pieza2DigitalAsset.durationInFrames}
        fps={COMPOSITION_PRESETS.semana4Pieza2DigitalAsset.fps}
        width={COMPOSITION_PRESETS.semana4Pieza2DigitalAsset.width}
        height={COMPOSITION_PRESETS.semana4Pieza2DigitalAsset.height}
      />

      {/* 18. Viernes 20/11 - Cafetería Búsqueda por Código + Venta Rápida (25s): hook G4 Macro-Zoom f1 + aritmética T2 + UI real Handheld SKU 104 + Cobro rápido C$ 100.00 vuelto */}
      <Composition
        id={COMPOSITION_PRESETS.viernes20CafeteriaCodigo.id}
        component={Viernes20CafeteriaCodigoReel}
        durationInFrames={COMPOSITION_PRESETS.viernes20CafeteriaCodigo.durationInFrames}
        fps={COMPOSITION_PRESETS.viernes20CafeteriaCodigo.fps}
        width={COMPOSITION_PRESETS.viernes20CafeteriaCodigo.width}
        height={COMPOSITION_PRESETS.viernes20CafeteriaCodigo.height}
      />

      {/* 19. Carrusel Estático 4:5 - Semana 5 Martes 24/11: D14 Certeza Fiscal DGI (DT 09-2007) */}
      <Composition
        id={COMPOSITION_PRESETS.semana5CarruselDgi.id}
        component={Semana5CarruselDgi}
        durationInFrames={COMPOSITION_PRESETS.semana5CarruselDgi.durationInFrames}
        fps={COMPOSITION_PRESETS.semana5CarruselDgi.fps}
        width={COMPOSITION_PRESETS.semana5CarruselDgi.width}
        height={COMPOSITION_PRESETS.semana5CarruselDgi.height}
      />

      {/* 20. Carrusel Estático 9:16 - Semana 5 Martes 24/11: variante nativa TikTok Photo Mode */}
      <Composition
        id={COMPOSITION_PRESETS.semana5CarruselDgiVertical.id}
        component={Semana5CarruselDgiVertical}
        durationInFrames={COMPOSITION_PRESETS.semana5CarruselDgiVertical.durationInFrames}
        fps={COMPOSITION_PRESETS.semana5CarruselDgiVertical.fps}
        width={COMPOSITION_PRESETS.semana5CarruselDgiVertical.width}
        height={COMPOSITION_PRESETS.semana5CarruselDgiVertical.height}
      />

      {/* 21. Video 9:16 - Semana 5 Jueves 26/11 (Plan B Digital): D12 Teléfono/Tablet Android */}
      <Composition
        id={COMPOSITION_PRESETS.semana5TelefonoD12.id}
        component={Semana5TelefonoD12}
        durationInFrames={COMPOSITION_PRESETS.semana5TelefonoD12.durationInFrames}
        fps={COMPOSITION_PRESETS.semana5TelefonoD12.fps}
        width={COMPOSITION_PRESETS.semana5TelefonoD12.width}
        height={COMPOSITION_PRESETS.semana5TelefonoD12.height}
      />

      {/* 22. Video 9:16 - Semana 5 Sábado 28/11: D8 C$60/día ROI (T2 + T3, Opción B sin precio fijo) */}
      <Composition
        id={COMPOSITION_PRESETS.semana5RoiD8.id}
        component={Semana5RoiD8}
        durationInFrames={COMPOSITION_PRESETS.semana5RoiD8.durationInFrames}
        fps={COMPOSITION_PRESETS.semana5RoiD8.fps}
        width={COMPOSITION_PRESETS.semana5RoiD8.width}
        height={COMPOSITION_PRESETS.semana5RoiD8.height}
      />

      {/* 23. Video 9:16 - Martes 02/12: El vuelto de C$200 (T1 + T5 + T1 + Otro, 15s) */}
      <Composition
        id={COMPOSITION_PRESETS.martes02Vuelto200Reel.id}
        component={Martes02Vuelto200Reel}
        durationInFrames={COMPOSITION_PRESETS.martes02Vuelto200Reel.durationInFrames}
        fps={COMPOSITION_PRESETS.martes02Vuelto200Reel.fps}
        width={COMPOSITION_PRESETS.martes02Vuelto200Reel.width}
        height={COMPOSITION_PRESETS.martes02Vuelto200Reel.height}
      />

      {/* 24. Carrusel Estático 4:5 - Jueves 03/12: Los 5 números del cierre de diciembre (3 láminas) */}
      <Composition
        id={COMPOSITION_PRESETS.jueves03CarruselCierre.id}
        component={Jueves03CarruselCierre}
        durationInFrames={COMPOSITION_PRESETS.jueves03CarruselCierre.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves03CarruselCierre.fps}
        width={COMPOSITION_PRESETS.jueves03CarruselCierre.width}
        height={COMPOSITION_PRESETS.jueves03CarruselCierre.height}
      />

      {/* 25. Carrusel Estático 9:16 - Jueves 03/12: variante nativa TikTok Photo Mode (3 láminas) */}
      <Composition
        id={COMPOSITION_PRESETS.jueves03CarruselCierreVertical.id}
        component={Jueves03CarruselCierreVertical}
        durationInFrames={COMPOSITION_PRESETS.jueves03CarruselCierreVertical.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves03CarruselCierreVertical.fps}
        width={COMPOSITION_PRESETS.jueves03CarruselCierreVertical.width}
        height={COMPOSITION_PRESETS.jueves03CarruselCierreVertical.height}
      />

      {/* 26. Video 9:16 - Sábado 05/12: Modo avión / venta sin red (T1→T5→T2, 16.67s) */}
      <Composition
        id={COMPOSITION_PRESETS.sabado05ModoAvionReel.id}
        component={Sabado05ModoAvionReel}
        durationInFrames={COMPOSITION_PRESETS.sabado05ModoAvionReel.durationInFrames}
        fps={COMPOSITION_PRESETS.sabado05ModoAvionReel.fps}
        width={COMPOSITION_PRESETS.sabado05ModoAvionReel.width}
        height={COMPOSITION_PRESETS.sabado05ModoAvionReel.height}
      />

      {/* 27. Video 9:16 - Martes 08/12: Cobrás en tu celular, lo ves en tu iPad (T2→T1→T4, 21.00s) */}
      <Composition
        id={COMPOSITION_PRESETS.martes08CelularIpadReel.id}
        component={Martes08CelularIpadReel}
        durationInFrames={COMPOSITION_PRESETS.martes08CelularIpadReel.durationInFrames}
        fps={COMPOSITION_PRESETS.martes08CelularIpadReel.fps}
        width={COMPOSITION_PRESETS.martes08CelularIpadReel.width}
        height={COMPOSITION_PRESETS.martes08CelularIpadReel.height}
      />

      {/* 28. Carrusel 4:5 - Pieza 2 S7: Cierre de año para tu contador (4 láminas IG/FB) */}
      <Composition
        id={COMPOSITION_PRESETS.jueves10CarruselCierreAnio.id}
        component={Jueves10CarruselCierreAnio}
        durationInFrames={COMPOSITION_PRESETS.jueves10CarruselCierreAnio.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves10CarruselCierreAnio.fps}
        width={COMPOSITION_PRESETS.jueves10CarruselCierreAnio.width}
        height={COMPOSITION_PRESETS.jueves10CarruselCierreAnio.height}
      />

      {/* 29. Carrusel 9:16 - Pieza 2 S7: Cierre de año para tu contador (4 láminas TikTok Modo Foto) */}
      <Composition
        id={COMPOSITION_PRESETS.jueves10CarruselCierreAnioVertical.id}
        component={Jueves10CarruselCierreAnioVertical}
        durationInFrames={COMPOSITION_PRESETS.jueves10CarruselCierreAnioVertical.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves10CarruselCierreAnioVertical.fps}
        width={COMPOSITION_PRESETS.jueves10CarruselCierreAnioVertical.width}
        height={COMPOSITION_PRESETS.jueves10CarruselCierreAnioVertical.height}
      />

      {/* 30. Video 9:16 - Pieza 3 S7: Del cuaderno a un POS en una tarde (32.70s @ 30fps) */}
      <Composition
        id={COMPOSITION_PRESETS.sabado12CuadernoAPosReel.id}
        component={Sabado12CuadernoAPosReel}
        durationInFrames={COMPOSITION_PRESETS.sabado12CuadernoAPosReel.durationInFrames}
        fps={COMPOSITION_PRESETS.sabado12CuadernoAPosReel.fps}
        width={COMPOSITION_PRESETS.sabado12CuadernoAPosReel.width}
        height={COMPOSITION_PRESETS.sabado12CuadernoAPosReel.height}
      />

      {/* 31. Video 9:16 - Pieza 1 S8: Margen real en diciembre (18.00s @ 30fps) */}
      <Composition
        id={COMPOSITION_PRESETS.martes15MargenDiciembreReel.id}
        component={Martes15MargenDiciembreReel}
        durationInFrames={COMPOSITION_PRESETS.martes15MargenDiciembreReel.durationInFrames}
        fps={COMPOSITION_PRESETS.martes15MargenDiciembreReel.fps}
        width={COMPOSITION_PRESETS.martes15MargenDiciembreReel.width}
        height={COMPOSITION_PRESETS.martes15MargenDiciembreReel.height}
      />

      {/* 32. Carrusel 4:5 - Pieza 2 S8: 4 preguntas antes de pagar un POS (6 láminas IG/FB) */}
      <Composition
        id={COMPOSITION_PRESETS.jueves17Carrusel4Preguntas.id}
        component={Jueves17Carrusel4Preguntas}
        durationInFrames={COMPOSITION_PRESETS.jueves17Carrusel4Preguntas.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves17Carrusel4Preguntas.fps}
        width={COMPOSITION_PRESETS.jueves17Carrusel4Preguntas.width}
        height={COMPOSITION_PRESETS.jueves17Carrusel4Preguntas.height}
      />

      {/* 33. Carrusel 9:16 - Pieza 2 S8: 4 preguntas antes de pagar un POS (6 láminas TikTok Modo Foto) */}
      <Composition
        id={COMPOSITION_PRESETS.jueves17Carrusel4PreguntasVertical.id}
        component={Jueves17Carrusel4PreguntasVertical}
        durationInFrames={COMPOSITION_PRESETS.jueves17Carrusel4PreguntasVertical.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves17Carrusel4PreguntasVertical.fps}
        width={COMPOSITION_PRESETS.jueves17Carrusel4PreguntasVertical.width}
        height={COMPOSITION_PRESETS.jueves17Carrusel4PreguntasVertical.height}
      />

      {/* 34. Video 9:16 - Pieza 3 S8: Fila en sábado navideño (D6×T3 · 17.33s @ 30fps) */}
      <Composition
        id={COMPOSITION_PRESETS.sabado19FilaNavidadReel.id}
        component={Sabado19FilaNavidadReel}
        durationInFrames={COMPOSITION_PRESETS.sabado19FilaNavidadReel.durationInFrames}
        fps={COMPOSITION_PRESETS.sabado19FilaNavidadReel.fps}
        width={COMPOSITION_PRESETS.sabado19FilaNavidadReel.width}
        height={COMPOSITION_PRESETS.sabado19FilaNavidadReel.height}
      />

      {/* 34b. Video 9:16 - Pieza 1 S9: Mostrador vs Delivery (D15×T1 · 21.30s @ 30fps) */}
      <Composition
        id={COMPOSITION_PRESETS.martes22MostradorDeliveryReel.id}
        component={Martes22MostradorDeliveryReel}
        durationInFrames={COMPOSITION_PRESETS.martes22MostradorDeliveryReel.durationInFrames}
        fps={COMPOSITION_PRESETS.martes22MostradorDeliveryReel.fps}
        width={COMPOSITION_PRESETS.martes22MostradorDeliveryReel.width}
        height={COMPOSITION_PRESETS.martes22MostradorDeliveryReel.height}
      />

      {/* 35–36. Carrusel S9 Jue 24/12: Cajero temporal en 15 min */}
      <Composition
        id={COMPOSITION_PRESETS.jueves24CarruselCajero.id}
        component={Jueves24CarruselCajero}
        durationInFrames={COMPOSITION_PRESETS.jueves24CarruselCajero.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves24CarruselCajero.fps}
        width={COMPOSITION_PRESETS.jueves24CarruselCajero.width}
        height={COMPOSITION_PRESETS.jueves24CarruselCajero.height}
      />
      <Composition
        id={COMPOSITION_PRESETS.jueves24CarruselCajeroVertical.id}
        component={Jueves24CarruselCajeroVertical}
        durationInFrames={COMPOSITION_PRESETS.jueves24CarruselCajeroVertical.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves24CarruselCajeroVertical.fps}
        width={COMPOSITION_PRESETS.jueves24CarruselCajeroVertical.width}
        height={COMPOSITION_PRESETS.jueves24CarruselCajeroVertical.height}
      />

      {/* 37. Video 9:16 - Pieza 3 S9: Anulaciones DT 09-2007 */}
      <Composition
        id={COMPOSITION_PRESETS.sabado26AnulacionesDgiReel.id}
        component={Sabado26AnulacionesDgiReel}
        durationInFrames={COMPOSITION_PRESETS.sabado26AnulacionesDgiReel.durationInFrames}
        fps={COMPOSITION_PRESETS.sabado26AnulacionesDgiReel.fps}
        width={COMPOSITION_PRESETS.sabado26AnulacionesDgiReel.width}
        height={COMPOSITION_PRESETS.sabado26AnulacionesDgiReel.height}
      />

      {/* 37b. Video 9:16 - Pieza 1 S10: Inventario cierre 31/12 */}
      <Composition
        id={COMPOSITION_PRESETS.martes29InventarioCierreReel.id}
        component={Martes29InventarioCierreReel}
        durationInFrames={COMPOSITION_PRESETS.martes29InventarioCierreReel.durationInFrames}
        fps={COMPOSITION_PRESETS.martes29InventarioCierreReel.fps}
        width={COMPOSITION_PRESETS.martes29InventarioCierreReel.width}
        height={COMPOSITION_PRESETS.martes29InventarioCierreReel.height}
      />

      {/* 38–39. Carrusel S10 Jue 31/12: Checklist 2027 */}
      <Composition
        id={COMPOSITION_PRESETS.jueves31Carrusel2027.id}
        component={Jueves31Carrusel2027}
        durationInFrames={COMPOSITION_PRESETS.jueves31Carrusel2027.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves31Carrusel2027.fps}
        width={COMPOSITION_PRESETS.jueves31Carrusel2027.width}
        height={COMPOSITION_PRESETS.jueves31Carrusel2027.height}
      />
      <Composition
        id={COMPOSITION_PRESETS.jueves31Carrusel2027Vertical.id}
        component={Jueves31Carrusel2027Vertical}
        durationInFrames={COMPOSITION_PRESETS.jueves31Carrusel2027Vertical.durationInFrames}
        fps={COMPOSITION_PRESETS.jueves31Carrusel2027Vertical.fps}
        width={COMPOSITION_PRESETS.jueves31Carrusel2027Vertical.width}
        height={COMPOSITION_PRESETS.jueves31Carrusel2027Vertical.height}
      />

      {/* 40. Video 9:16 - Pieza 3 S10: Arqueo ciego 2027 */}
      <Composition
        id={COMPOSITION_PRESETS.sabado02Arqueo2027Reel.id}
        component={Sabado02Arqueo2027Reel}
        durationInFrames={COMPOSITION_PRESETS.sabado02Arqueo2027Reel.durationInFrames}
        fps={COMPOSITION_PRESETS.sabado02Arqueo2027Reel.fps}
        width={COMPOSITION_PRESETS.sabado02Arqueo2027Reel.width}
        height={COMPOSITION_PRESETS.sabado02Arqueo2027Reel.height}
      />
    </>
  );
};
