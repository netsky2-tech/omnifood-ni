export const NHILOS_BRAND = {
  colors: {
    green: '#00BF81', // Verde Esmeralda oficial
    greenLight: '#2FE0A4',
    greenDark: '#009665',
    navy: '#003757', // Azul Marino Profundo oficial
    navyLight: '#0A4D73',
    navyDark: '#00253B',
    gray: '#CCCCCC',
    surface: '#F8FAFC',
    border: '#E2E8F0',
  },
  typography: {
    heading: 'Achemost, Poppins, sans-serif',
    subheading: 'Renogare, Poppins, sans-serif',
    body: 'Poppins, system-ui, sans-serif',
  },
  slogan: 'CONECTAMOS LOS HILOS DE TU NEGOCIO.',
  claim: 'Un software operativo probado en condiciones reales de trabajo.',
  cta: 'Agendar Demostración Operativa',
  brandName: 'NHILOS POS',
} as const;

export const VIDEO_FPS = 30;

export const COMPOSITION_PRESETS = {
  showcaseMaster: {
    id: 'ShowcaseMaster',
    width: 1920,
    height: 1080,
    fps: VIDEO_FPS,
    durationInFrames: 1125, // 37.5 segundos (165 + 240 + 300 + 270 + 150)
  },
  metricsShowcase: {
    id: 'MetricsShowcase',
    width: 1920,
    height: 1080,
    fps: VIDEO_FPS,
    // 46.5 s: 190 + 285 + 255 + 220 + 290 + 155
    durationInFrames: 1395,
  },
  socialReel: {
    id: 'SocialReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 24 * VIDEO_FPS, // 24 segundos (720 frames)
  },
  speedReel: {
    id: 'SpeedReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 960, // 32 segundos (180 + 280 + 260 + 240 = 960 frames)
  },
  fiscalReel: {
    id: 'FiscalReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 1050, // 35 segundos (220 + 300 + 280 + 250 = 1050 frames)
  },
  offlineReel: {
    id: 'OfflineReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 1080, // 36 segundos (240 + 300 + 270 + 270 = 1080 frames)
  },
  blindAuditReel: {
    id: 'BlindAuditReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 1140, // 38 segundos (600 + 300 + 240 = 1140 frames)
  },
  holdOrdersReel: {
    id: 'HoldOrdersReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 1065, // 35.5 segundos (590 + 245 + 230 = 1065 frames)
  },
  ownerDashboardReel: {
    id: 'OwnerDashboardReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 1220, // 40.67 segundos (315 + 345 + 320 + 240 = 1220 frames)
  },
  voidAuditReel: {
    id: 'VoidAuditReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 975, // 32.5 segundos (510 + 240 + 225 = 975 frames) con locución natural (-2%)
  },
  multiCurrencyReel: {
    id: 'MultiCurrencyReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 1110, // 37.0 segundos (645 + 240 + 225 = 1110 frames) con locución natural (-2%)
  },
  kardexAuditReel: {
    id: 'KardexAuditReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 1110, // 37.0 segundos (885 + 225 = 1110 frames) con locución natural (-2%)
  },
  semana4Carrusel: {
    id: 'Semana4Carrusel',
    width: 1080,
    height: 1350,
    fps: VIDEO_FPS,
    durationInFrames: 4, // 1 frame por lámina (portada + 3 fugas); exporta con remotion still
  },
  semana4CarruselVertical: {
    id: 'Semana4CarruselVertical',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 4, // variante TikTok Photo Mode 9:16; pie sobre la UI inferior (~300px)
  },
  semana4PosScreenAsset: {
    id: 'Semana4PosScreen',
    width: 1600,
    height: 2560,
    fps: VIDEO_FPS,
    durationInFrames: 1, // asset estático: pantalla Q80 800x1280 @2x para composite
  },
  semana4Ticket80mmAsset: {
    id: 'Semana4Ticket80mm',
    width: 945,
    height: 1256,
    fps: VIDEO_FPS,
    durationInFrames: 1, // asset estático: ticket 80mm a 300 dpi imprimible/compusable
  },
  semana4OverlaysAsset: {
    id: 'Semana4Overlays',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 4, // overlays PNG alpha (f0..f3): 3 textos + cierre de marca
  },
  semana4HeroSalesScreenAsset: {
    id: 'Semana4HeroSalesScreen',
    width: 1600,
    height: 2560,
    fps: VIDEO_FPS,
    durationInFrames: 1, // web hero: pantalla de ventas real (SaleView) para montaje en dispositivo
  },
  semana4Pieza2DigitalAsset: {
    id: 'Semana4Pieza2Digital',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 540, // 18s @ 30fps: cinco tiempos de argumento (tipo a todo lo ancho, la multiplicación en ámbar, pantalla real con la tasa, resolución ámbar→esmeralda, cierre de marca); locución regenerada desde f0 (15.86s, sin loop); el cierre y el chip CTA salen en f522..f534 para que el frame final loopee al arranque (f539 == f0); sin ticket ni claims falsos
  },
  viernes20CafeteriaCodigo: {
    id: 'Viernes20CafeteriaCodigoReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 750, // 25.0s @ 30fps: hook G4 Macro-Zoom f1 (1.75x) + aritmética condicional T2 + UI real Handheld SKU 104 + cobro C$ 200 -> Vuelto C$ 100 + resolución esmeralda + cierre/loop f749==f0
  },
  semana5CarruselDgi: {
    id: 'Semana5CarruselDgi',
    width: 1080,
    height: 1350,
    fps: VIDEO_FPS,
    durationInFrames: 4, // Martes 24/11 · D14 DGI DT 09-2007 (4 láminas 4:5 IG/FB); exporta con remotion still
  },
  semana5CarruselDgiVertical: {
    id: 'Semana5CarruselDgiVertical',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 4, // Martes 24/11 · D14 DGI DT 09-2007 (4 láminas 9:16 TikTok Photo Mode)
  },
  semana5TelefonoD12: {
    id: 'Semana5TelefonoD12',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 520, // Jueves 26/11 (Plan B Digital) · D12 · G1 · T2+T4+T5 breve+T2 · 17.33s @ 30fps
  },
  semana5RoiD8: {
    id: 'Semana5RoiD8',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 500, // Sábado 28/11 · D8 · G3 · T2+T3 (Opción B sin precio fijo) · 16.67s @ 30fps
  },
  martes02Vuelto200Reel: {
    id: 'Martes02Vuelto200Reel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 561, // Martes 02/12 · D2 · T2→T5→T4→Otro · El vuelto de C$200 en diciembre (18.70s @ 30fps)
  },
  jueves03CarruselCierre: {
    id: 'Jueves03CarruselCierre',
    width: 1080,
    height: 1350,
    fps: VIDEO_FPS,
    durationInFrames: 3, // Jueves 03/12 · Los 5 números del cierre de diciembre (3 láminas 4:5 IG/FB)
  },
  jueves03CarruselCierreVertical: {
    id: 'Jueves03CarruselCierreVertical',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 3, // Jueves 03/12 · Los 5 números del cierre de diciembre (3 láminas 9:16 TikTok Photo Mode)
  },
  sabado05ModoAvionReel: {
    id: 'Sabado05ModoAvionReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 550, // Sábado 05/12 · D3 · T1→T5→T2 · Modo avión (150+250+90+60 = 550f @ 30fps)
  },
  martes08CelularIpadReel: {
    id: 'Martes08CelularIpadReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 744, // Martes 08/12 · D13 · G5 · T2→T1→T4 · Cobrás en tu celular (24.80s @ 30fps)
  },
  jueves10CarruselCierreAnio: {
    id: 'Jueves10CarruselCierreAnio',
    width: 1080,
    height: 1350,
    fps: VIDEO_FPS,
    durationInFrames: 4, // Pieza 2 S7 · 4 láminas 4:5 IG/FB
  },
  jueves10CarruselCierreAnioVertical: {
    id: 'Jueves10CarruselCierreAnioVertical',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 4, // Pieza 2 S7 · 4 láminas 9:16 TikTok Modo Foto
  },
  sabado12CuadernoAPosReel: {
    id: 'Sabado12CuadernoAPosReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 981, // Pieza 3 S7 · D11 · G1 · T1→T2→Cierre · Cuaderno a POS (32.70s @ 30fps)
  },
  martes15MargenDiciembreReel: {
    id: 'Martes15MargenDiciembreReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 527, // Pieza 1 S8 · D7×T2 · G3 · Margen real diciembre (17.57s @ 30fps)
  },
  jueves17Carrusel4Preguntas: {
    id: 'Jueves17Carrusel4Preguntas',
    width: 1080,
    height: 1350,
    fps: VIDEO_FPS,
    durationInFrames: 7, // Pieza 2 S8 · D10×T4 · 7 láminas 4:5 IG/FB
  },
  jueves17Carrusel4PreguntasVertical: {
    id: 'Jueves17Carrusel4PreguntasVertical',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 7, // Pieza 2 S8 · D10×T4 · 7 láminas 9:16 TikTok Modo Foto
  },
  sabado19FilaNavidadReel: {
    id: 'Sabado19FilaNavidadReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 520, // Pieza 3 S8 · D6×T3 · G7 · Fila sábado navideño (17.33s @ 30fps)
  },
  martes22MostradorDeliveryReel: {
    id: 'Martes22MostradorDeliveryReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 585, // Pieza 1 S9 · D15×T1 · G4 · Mostrador vs Delivery (19.50s @ 30fps)
  },
  jueves24CarruselCajero: {
    id: 'Jueves24CarruselCajero',
    width: 1080,
    height: 1350,
    fps: VIDEO_FPS,
    durationInFrames: 4, // Pieza 2 S9 · D9×T4 · 4 láminas 4:5 IG/FB (checklist al frente)
  },
  jueves24CarruselCajeroVertical: {
    id: 'Jueves24CarruselCajeroVertical',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 4, // Pieza 2 S9 · D9×T4 · 4 láminas 9:16 TikTok Modo Foto
  },
  sabado26AnulacionesDgiReel: {
    id: 'Sabado26AnulacionesDgiReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 598, // Pieza 3 S9 · D4×T2 + S23 · G3 · DT 09-2007 (19.93s @ 30fps)
  },
  martes29InventarioCierreReel: {
    id: 'Martes29InventarioCierreReel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 575, // Pieza 1 S10 · D5×T1 · G1 · Inventario cierre 31/12 (19.17s @ 30fps)
  },
  jueves31Carrusel2027: {
    id: 'Jueves31Carrusel2027',
    width: 1080,
    height: 1350,
    fps: VIDEO_FPS,
    durationInFrames: 4, // Pieza 2 S10 · D11×T4 · 4 láminas 4:5 IG/FB (checklist al frente)
  },
  jueves31Carrusel2027Vertical: {
    id: 'Jueves31Carrusel2027Vertical',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 4, // Pieza 2 S10 · D11×T4 · 4 láminas 9:16 TikTok Modo Foto
  },
  sabado02Arqueo2027Reel: {
    id: 'Sabado02Arqueo2027Reel',
    width: 1080,
    height: 1920,
    fps: VIDEO_FPS,
    durationInFrames: 648, // Pieza 3 S10 · D1×T2 + S23 · G7 · Arqueo ciego (21.60s @ 30fps)
  },
} as const;
