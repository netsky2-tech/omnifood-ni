# Auditoría Honesta de Promesas (Web + Redes) y Guión E2E Real — NHILOS POS v1.0

**Fecha de corte:** 21 de diciembre de 2026  
**Alcance:**
- Sitio web publicado (`scripts/build-nhilos-web.mjs`, 13 páginas en `design/nhilos-web-foundation/`).
- Historial y planes de redes sociales (`docs/nhilos/content/registro_publicaciones.md`, `plan_semana_08_al_13_dic_2026_v1.0.md`, `plan_semana_14_al_20_dic_2026_v1.0.md`, `plan_semana_21_al_27_dic_2026_v1.0.md`, `plan_semana_28_dic_al_03_ene_2027_v1.0.md`, `guion_respuestas_cta_dm_v1.0.md`).
- Código real en `apps/pos_app`, `apps/owner_dashboard` y `apps/admin_backend`.

**Documento hermano (profundidad de inventario, compras, recetas y costos):**  
Ver [guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md](./guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md).

---

## 1. Resumen Ejecutivo de Honestidad (Cero Sorpresas)

### Leyenda de clasificación
- **`REAL Y VERIFICADO`**: existe en código, cumple el flujo prometido y está respaldado por backend/POS/web reales.
- **`PARCIAL / CON SALVEDADES`**: funciona en el caso base, pero tiene límites operativos, presets engañosos o dependencias (red, dispositivo, configuración) que pueden sorprender en una demo en vivo.
- **`BRECHA / CONTRADICCIÓN`**: no está implementado, hay un bug real, o nuestras propias páginas/publicaciones se contradicen entre sí.

### 1.1 Las 5 contradicciones internas detectadas (Web vs. Web / Web vs. Redes)

| # | Tema | Qué dice la Fuente A | Qué dice la Fuente B | Qué hace el código hoy | Acción requerida |
|---|---|---|---|---|---|
| 1 | **Dividir / unir cuentas abiertas** | `/software-pos/` (Recorrido 03): *"con opción de dividir o unir cuentas al pagar."* | `/software-pos/restaurantes/`: *"Sin división, traslado ni unión de cuentas abiertas entre mesas."* | En POS **sí existen** `SplitBillDialog` y fusión de cuentas **localmente en SQLite** (`table_order_service.dart`, `open_account_actions_dialogs.dart`). **No** se sincronizan entre varias terminales (`#993`/`#994` pendientes). | Alinear ambas páginas: aclarar que dividir/unir existe en una sola terminal y no entre varias cajas. |
| 2 | **PDF firmable de conteo físico (Ley 822 art. 44)** | `/software-pos/`, `/inventario/` ("Formatos y filtros") y `S7 Jue 10/12`: prometen PDF listo para firma y fecha por página. | `/inventario/` ("Estado actual del sistema"): dice que *"no genera las hojas firmadas del inventario físico anual."* | El backend **sí lo genera**: `count-session-printable.service.ts` (`/inventory/reports/count-sessions/:id/printable-list`). | Actualizar el párrafo desactualizado en `/inventario/` ("Estado actual"). |
| 3 | **Anulación mismo día vs. Nota de Crédito** | `/facturacion-dgi/`: describe *toda* anulación como generadora de Nota de Crédito con folio propio. | `S7 Jue 10/12`, `S9 Sáb 26/12` y `guion_respuestas_cta_dm_v1.0.md`: distinguen **mismo día = `ANULADO` + PIN** vs. **día anterior = Nota de Crédito**. | El código distingue exactamente **mismo día (`adminVoidInvoice` / `SALE_CANCEL`, fecha Managua)** vs. **días anteriores (`createAdminCreditNote` obligatorio)**. | Corregir el texto de `/facturacion-dgi/` para que coincida con DT 09-2007 y el comportamiento real. |
| 4 | **Duración y datos en la Demo** | `/demo/`: *"No publicamos una duración fija"* y *"Ningún dato real de tu negocio entra en la demo... siempre con datos de demostración."* | `/facturacion-dgi/`, `/software-pos/food-parks/`, `/pulperias-y-tiendas/`, `/cierre-de-caja/` y `DM script`: prometen *"20 min"* (`15–20 min`) y *"cargar 3–5 productos reales de tu giro"*. | No existe cuenta de prueba libre; se provisiona desde Platform Backoffice (`/platform/tenants/new`) con datos demo o catálogo cargado. | Unificar promesa: definir si la demo es siempre con datos ficticios o con 3–5 productos ejemplo, y fijar duración coherente. |
| 5 | **Impresión térmica física** | Web (`/facturacion-dgi/`, `/software-pos/`, `/sin-internet/`, `/restaurantes/`): promete impresión térmica integrada operativa en **Sunmi e iPOS** + logotipo PNG en ticket. | Redes (`S7`–`S10`): exclusión activa de **no prometer impresión física en papel** hasta cerrar `#983`. | **`#983` (BT/USB/TCP-IP ESC-POS genérico) está en 0%**. Existen adaptadores nativos Android para Sunmi V2s e iPOS Q80, pero la impresión física real en papel no quedó probada en el rig reciente (`printer-driver-honesty.md`). | Mantener la exclusión en redes y precisar en la web qué hardware está validado físicamente hoy. |

### 1.2 Trampas críticas verificadas en código (pueden arruinar una demo en vivo)

1. **Impresoras externas (`#983`) = 0% implementadas + falsos positivos en BYOD:**
   - `PrinterResolver.resolve()` (`apps/pos_app/lib/domain/services/printer/printer_resolver.dart:16-34`) solo soporta `sunmiV2s`, `iPosQ80`, `mock` ("Simulador"), `escPosNetwork` (`UnavailablePrinterAdapter`) y `none`. No hay Bluetooth ni USB.
   - En dispositivos que no son Sunmi/iPOS (como el Samsung S23), `SunmiPrinterAdapter` y `IPosPrinterAdapter` capturan `MissingPluginException` y devuelven **`PrinterResult.success()`** en `openCashDrawer()` y **`PrinterStatus.ready`** en `checkStatus()`.
   - **POS es solo Android** (no iPadOS, Windows ni Linux). El Owner Dashboard sí abre en cualquier navegador.
2. **Preset `foodparkQsr` desactiva el PIN de supervisor por defecto:**
   - En `apps/pos_app/lib/domain/models/config/supervision_policy.dart:49-62`, el preset `foodparkQsr` deja **`supervisorRequiredForVoid: false`** y **`supervisorRequiredForPartialXReport: false`**.
   - Si en una demo de Food Park/cafetería no se activa la política antes, el cajero puede anular una factura del mismo día **sin pedir PIN de supervisor**, contradiciendo el video y la web.
3. **Búsqueda rápida por código corto (`searchAndAddToCart`) tiene 3 aristas:**
   - En `apps/pos_app/lib/presentation/features/sales/view_models/sale_view_model.dart:2530-2544`:
     - Comparación exacta **sensible a mayúsculas y sin `.trim()`** (`p.sku == code || p.barcode == code`).
     - Busca en todo `_products`, incluyendo **subrecetas con `sellPrice <= 0`**.
     - Llama `addToCart(product)` directo y **salta el selector de modificadores**.
4. **Vales y cupones con límite en modo offline:**
   - Vales (`dio_voucher_redemption_port.dart:163`): **no se canjean sin internet** (rechazo honesto: *"Sin conexión con el servidor: el vale no fue canjeado y la venta continúa sin él"*).
   - Cupones con `maxUses` (`dio_promotion_validation_port.dart`): caen a validación local con `validationPending: true`.
5. **Notas de Crédito emitidas desde POS no sincronizan al backend:**
   - `sync_service.dart:700` excluye `type != 'creditNote'` (`DEC-3` / `DSI-6`). Una NC emitida en POS solo afecta SQLite local y **no** llega al Dashboard Web ni revierte COGS en la nube.
6. **Multi-terminal offline y cuentas abiertas:**
   - Cada terminal lleva su propia secuencia local y no hay sincronización entre cajas por LAN sin internet. Las cuentas abiertas viven solo en SQLite local.
7. **Sin scraper automático diario de tipo de cambio BCN:**
   - El dueño/gerente debe configurar y actualizar la tasa oficial/comercial en Configuración Fiscal (`fiscal-setup-form.tsx`) o Perfil de Negocio.
8. **Riesgo de pérdida de datos si se daña una terminal con cola pendiente:**
   - Lo ya sincronizado está en la nube; lo pendiente en cola local solo se recupera si existió respaldo previo o si el equipo vuelve a conectarse. Nunca decir *"nunca perdés una venta"*.
9. **Nota menor de horario en JSON-LD:**
   - En los metadatos estructurados (`ContactPoint`) figura `00:00–23:59` lunes–domingo, mientras que el texto visible y Términos declaran lunes–viernes 8:00 a.m. – 5:00 p.m. CST (y fines de semana solo incidentes críticos de cobro).

---

## 2. Matriz Completa: Promesa (Web + Redes) vs. Realidad en Código

| Dominio | Promesa publicada (fuente exacta) | Estado real | Evidencia en código | Salvedad / Acción |
|---|---|---|---|---|
| **1. Cobro rápido & Bimoneda** | Cobro en `C$`, `US$` o mixto con vuelto exacto en pantalla; doble tasa oficial/comercial; tarjeta/transferencia/QR; código corto + Enter (`/` `/software-pos/` `/pulperias-y-tiendas/` `S7 Sáb 12/12` `S8 Sáb 19/12` `DM script`). | `PARCIAL / CON SALVEDADES` | `sale_view.dart:1021`, `sale_view_model.dart:2530-2544`, `multi_currency_checkout_dialog.dart`, `business_profile_view_model.dart:82` | FX es manual (sin scraper BCN). Tarjeta/QR son registros manuales (no datáfono integrado). `searchAndAddToCart` es case-sensitive, sin trim y salta modificadores. Vales no se canjean offline. |
| **1b. Exclusión: sin crédito / fiado** | Cada venta exige liquidación completa; sin cartera ni abonos (`/software-pos/`, `/facturacion-dgi/`). | `REAL Y VERIFICADO` | `multi_currency_checkout_dialog.dart` | Consistente en web y producto. |
| **2. Offline-First & Sincronización** | Venta, factura, inventario y turnos sin internet; correlativo consecutivo; badge naranja de cola pendiente; sync ordenado sin duplicar; cuarentena sin atascar cola (`/` `/sin-internet/` `/food-parks/` `S7 Sáb 12/12` `S10 Jue 31/12`). | `REAL Y VERIFICADO` | `sync_service.dart`, `cloud_sync_status_badge.dart`, `sequence-gap-policy.service.ts`, `inbound-sync.service.ts` | Requiere enrolamiento y catálogo previo. Multi-terminal offline no coordina entre cajas. Destrucción física antes de sync pierde cola local. Revisar bug de sobrescritura de stock en Doc 2 (`sync_service.dart:4391`). |
| **3. Control de caja & Arqueo ciego** | Apertura con PIN y fondo inicial `C$`/`US$`; múltiples turnos; movimientos de efectivo; Corte X; Corte Z con **arqueo ciego** (`••••••`); bloqueo de Corte Z con cuentas abiertas (`/cierre-de-caja/` `S7 Jue 10/12` `S9 Jue 24/12` `S10 Sáb 02/01`). | `PARCIAL / CON SALVEDADES` | `cash_shift_view.dart`, `cash_shift_view_model.dart:179-197`, `supervision_policy.dart:49-62`, `cash-page.tsx` | En `foodparkQsr`, Corte X no pide PIN por defecto. `openCashDrawer()` simula éxito en BYOD no-Sunmi/iPOS. |
| **4. Anulaciones, PIN & Notas de Crédito** | Cero borrado físico; motivo obligatorio + PIN de supervisor; NC con folio propio total/parcial; reposición de stock (`/` `/facturacion-dgi/` `/cierre-de-caja/` `S9 Sáb 26/12` `DM script`). | `PARCIAL / CON SALVEDADES` | `sales_history_view.dart:1105-1334`, `invoices.service.ts:680-757`, `sync_service.dart:700`, `audit_chain_verifier.dart` | **3 alertas:** (a) preset `foodparkQsr` deja `supervisorRequiredForVoid: false`; (b) NC emitida desde POS no sincroniza al backend (`DEC-3`); (c) contradicción de texto en `/facturacion-dgi/`. Ver también bugs de reversión de modificadores/lotes en Doc 2. |
| **5. Facturación DGI (DT 09-2007)** | SFC (no factura electrónica); correlativo inmutable; no borrable; anulación `ANULADO` + NC; validación sintáctica cédula/RUC; libros exportables; contingencia manual (`/facturacion-dgi/` `S7 Jue 10/12`). | `REAL Y VERIFICADO` | Trigger `trg_invoice_number_immutable`, `fiscal-reports.service.ts`, `sales-export.service.ts`, `vet-exoneration-report.service.ts` | Mecánica software sólida. Nunca decir "factura electrónica" ni "autorizado por DGI". Impresión física sujeta a `#983`. |
| **6. Inventario, Compras, Recetas & Costos** | Modo simple y cocina (BOM, subrecetas, rendimiento, merma técnica, producción); modificadores `+ Extra`/`⇄ Swap`/`− Retiro`; CPP y kardex; compras con conversión UoM; lotes/vencimiento; Ley 822 art. 44 / NIC 2 (`/inventario/` `/restaurantes/` `S10 Mar 29/12`). | `BRECHA / CONTRADICCIÓN` (bugs P0 y UX) | `recipe.service.ts:236`, `inventory-purchase.service.ts:421,651`, `cost-calculator.service.ts:112`, `RecipeForm.tsx` | **Ver auditoría completa en Doc 2.** Destacan: merma técnica descuenta neto en vez de bruto, compras 1 ítem/factura, sin UI de corrección/mermas/conteos en web, `batches` desincronizados en correcciones/NC, CPP negativo/`NaN` con stock negativo, y `RecipeForm` sin costo/margen en vivo. |
| **7. Catálogo, Modificadores, Mesas & Cuentas Abiertas** | Catálogo web-first (sync ~5 min); EAN-13; cuentas en espera; mesas (`Disponible`, `Ocupada`, `Por cobrar`, `Reservada`); clientes/promos/lealtad (`/software-pos/` `/restaurantes/` `/pulperias-y-tiendas/` `/precios/`). | `PARCIAL / CON SALVEDADES` | `inventory_repository_impl.dart:148-174`, `table_layout_view.dart`, `split_bill_dialog.dart`, `promotions-page.tsx`, `vouchers-page.tsx` | Contradicción web en dividir/unir cuentas. Cuentas abiertas son solo locales (1 terminal). Editar productos en POS BOH puede sobrescribirse desde la nube. |
| **8. Hardware, Dispositivos & Impresión** | Web: Android POS, impresión térmica Sunmi/iPOS + logo PNG, sin KDS ni red a cocina. Redes: sin prometer papel físico (`#983`). | `BRECHA / CONTRADICCIÓN` | `printer_resolver.dart:16-34`, `sunmi_printer_adapter.dart`, `ipos_printer_adapter.dart`, `odd/tasks/esc-pos-generic-adapter-byod.md` | `#983` (BT/USB/TCP-IP) en 0%. Solo Android (no iPadOS). Corregir falsos positivos de `openCashDrawer()`/`checkStatus()` en BYOD. |
| **9. Dashboard Web & Reportes (15 exports)** | Libro de ventas, Reportes Z, auditoría, cajeros, valoración, kardex, compras, margen por plato, conteo físico PDF, VET exoneración, migración, convenios, menú QR PNG (`/software-pos/` `/inventario/` `/fiscal`). | `REAL Y VERIFICADO` | `apps/owner_dashboard/src/app/router.tsx` (23 features + `/platform/*`), `fiscal-api.ts`, `inventory-api.ts`, `audit-api.ts`, `sales-api.ts` | Corregir contradicción de PDF de conteo físico en `/inventario/`. No prometer integración directa con QuickBooks/ERP. Revisar bug `APPLIED_WITH_DIVERGENCE` en COGS (Doc 2). |
| **10. Roles, Onboarding & Setup Center** | 4 roles (`Propietario`, `Gerente`, `Cajero`, `Mesero`), PIN individual, Setup Center con gates fiscales/FX, plantillas/CSV/Excel, enrolamiento BYOD y revocación inmediata (`/precios/` `/settings` `DM script`). | `REAL Y VERIFICADO` | `setup-center-view.tsx`, `menu-import.controller.ts`, `import-staging.controller.ts`, `reactivation-challenges-card.tsx` | No existe ruta `/onboarding` dedicada (vive dentro de `/settings`). No hay auto-registro gratuito. |
| **11. Precios, Packs & Demo** | Esencial `US$49` / Operación `US$89` / Pro `US$149` + setups + packs Retail/Cocina `US$39`; demo guiada vía WhatsApp (`/precios/` `/demo/` `DM script`). | `PARCIAL / CON SALVEDADES` | `/precios/`, `/demo/`, `guion_respuestas_cta_dm_v1.0.md` | Unificar duración de demo (`20 min` vs sin duración) y uso de datos demo vs productos reales del prospecto. Corregir `hoursAvailable` JSON-LD si se desea coherencia con horario L–V. |

---

## 3. Guión E2E Real Completo (10 Actos — Cero Mocks)

### Precondiciones y entorno real
- **Backend + PostgreSQL locales** corriendo con migraciones reales y tenant de prueba aislado (`NHILOS QA Market & Café`).
- **Owner Dashboard Web** abierto en navegador real (sin mocks) apuntando al backend local.
- **Dispositivo físico Android:** Samsung S23 (`SM-S918B`, serial `R5CWB2LQJDJ`), conectado por `/mnt/c/Android/Sdk/platform-tools/adb.exe` con `export ADB_MDNS=0`, APK de perfil limpio instalada (sin banner DEBUG).
- **Configuración previa obligatoria a verificar en vivo:**
  - Registrar **qué preset** tiene el tenant (`foodparkQsr` vs `restaurant`/`hybrid`) y documentar el estado inicial de `supervisorRequiredForVoid` y `supervisorRequiredForPartialXReport`.
  - Crear 3 usuarios reales: `Propietario` (con PIN), `Gerente` (con PIN) y `Cajero` (sin privilegios de supervisor).
  - Evidencia por acto: captura de pantalla en S23 + captura en navegador + consulta rápida a tabla real de PostgreSQL o exportación descargada.

### Acto 1 — Onboarding, Setup Center y Enrolamiento BYOD
1. Iniciar sesión en Owner Dashboard como `Propietario` → ir a `/settings` (Setup Center).
2. Confirmar que el backend **bloquea** la activación si falta configuración fiscal o tipo de cambio (`FISCAL_CONFIGURATION_INCOMPLETE` / `FISCAL_FX_RATE_NOT_CONFIGURED`).
3. Completar perfil fiscal (SFC, rango inicial de correlativos, régimen IVA, tasa oficial y comercial explícita).
4. Cargar catálogo inicial usando una de las rutas reales: plantilla de industria o importación CSV/Excel (`plantilla_productos_oficial_v1.0.csv`) y verificar el `MigrationReportCard`.
5. Generar código de enrolamiento y vincular el S23 físico.
- **Criterio de éxito:** El S23 descarga catálogo, usuarios y tasa de cambio; el Setup Center refleja estado listo.

### Acto 2 — Apertura de Turno, Fondo Bimoneda y RBAC
1. En el S23, ingresar con PIN del `Cajero` (verificar que no pueda modificar tipo de cambio ni políticas de supervisión).
2. Intentar abrir turno sin fondo inicial → validar validación de formulario.
3. Abrir turno declarando fondo inicial separado: `C$ 1,500.00` y `US$ 20.00`.
4. Confirmar en Dashboard `/cash` que el turno aparece `ABIERTO` con los montos exactos.

### Acto 3 — Cobro Rápido en Hora Pico, Modificadores, Mesas y Promociones
1. Escribir código corto exacto en el buscador y presionar `Enter` → confirmar que se agrega al carrito.
   - **Prueba negativa honesta:** probar el mismo código en **minúsculas** o con espacio al final para evidenciar el caveat de `searchAndAddToCart` (sin `.trim()` / case-sensitive).
   - **Prueba de producto con modificadores:** confirmar si `Enter` salta el selector de modificadores.
2. Agregar bebida tocando la tarjeta para abrir modificadores: aplicar `+ Extra`, `⇄ Sustitución` y `− Retiro`.
3. Guardar una **cuenta en espera / mesa** (`Ocupada`), atender otro cliente y retomar la cuenta intacta.
4. Aplicar una promoción automática y canjear un **vale online** (con red activa) → confirmar descuento y registro.
5. En `TableLayoutView`, probar `SplitBillDialog` (dividir cuenta) y documentar que funciona localmente en esta terminal.

### Acto 4 — Cobro Bimoneda, Pago Mixto y Conciliación de Voucher
1. Cobrar venta de `C$ 100.00` con billete de `US$ 20.00` → verificar conversión al tipo de cambio configurado y vuelto exacto en `C$`.
2. Cobrar venta mixta: parte en `C$`, parte en `US$` y saldo con **Tarjeta** registrando últimos 4 dígitos y número de autorización (simulación BAC/Banpro).
3. Cobrar venta con **Transferencia / QR** → verificar desglose en ticket y en `/sales` del Dashboard.

### Acto 5 — Modo Avión Real (Offline-First & Cola de Sincronización)
1. Activar **Modo Avión** en el S23 físico (`adb shell` o panel rápido; verificar sin WiFi ni datos móviles).
2. Emitir **3 ventas consecutivas** (`C$`, `US$`, combinada con modificador) → confirmar correlativos consecutivos sin saltos ni duplicados y badge naranja (`CloudSyncStatusBadge`) con `3` operaciones pendientes.
3. Intentar canjear un **vale** en modo avión → confirmar rechazo honesto (*"Sin conexión con el servidor: el vale no fue canjeado y la venta continúa sin él"*).
4. Intentar aplicar un cupón con límite `maxUses` en modo avión → confirmar comportamiento `validationPending: true`.
5. Desactivar **Modo Avión** → esperar sincronización automática (o disparar sync manual) → verificar en `/sales` y `/fiscal` del Dashboard que las 3 ventas llegaron en orden, sin duplicarse, con el correlativo exacto y que el badge vuelve a verde/limpio.

### Acto 6 — Movimientos de Efectivo, Corte X, Bloqueo de Corte Z y Arqueo Ciego
1. Registrar un ingreso (`C$ 200.00` cambio) y un retiro/caja chica (`C$ 150.00` hielo) dentro del turno.
2. Ejecutar **Corte X** como `Cajero` → registrar si pidió PIN o no (validar contra el preset `foodparkQsr` vs `restaurant`).
3. Dejar una **cuenta abierta pendiente** e intentar ejecutar **Corte Z** → confirmar que el sistema **bloquea el cierre** hasta cobrar o cerrar con autorización.
4. Cerrar la cuenta pendiente e iniciar **Corte Z** como `Cajero` → confirmar que el saldo esperado está **oculto (`C$ ••••••` / `$ ••••`)**.
5. Ingresar intencionalmente un faltante de `C$ 50.00`, confirmar cierre y verificar que recién entonces se revela la diferencia (`-C$ 50.00`) y queda visible en `/cash` y `/audit`.

### Acto 7 — Anulación Mismo Día con PIN vs. Nota de Crédito Día Anterior
1. **Con `Cajero`**, ir al historial del S23 e intentar anular una factura del mismo día.
   - Si el tenant es `foodparkQsr`, confirmar y documentar si permitió anular **sin PIN** (`supervisorRequiredForVoid: false`).
   - Activar `supervisorRequiredForVoid: true` (o probar en modo `restaurant`), repetir y confirmar que exige **motivo obligatorio + PIN de supervisor** y queda marcada `ANULADO` con `usuarioAutorizadorId` visible en `/audit`.
2. Verificar que **no existe** botón de borrar ni editar factura emitida en POS ni en Web.
3. Intentar anular una factura de **día anterior** → confirmar que el sistema **bloquea** la anulación y exige **Nota de Crédito**.
4. Emitir **Nota de Crédito** (parcial por línea) desde **Dashboard Web (`/fiscal` / `/sales`)** → confirmar folio correlativo propio vinculado a la factura original y aparición en Libro de Ventas.
5. Emitir una **Nota de Crédito desde POS** → confirmar que funciona localmente en S23 y **documentar explícitamente la brecha `DEC-3`** (no sube al Dashboard Web).

### Acto 8 — Hardware e Impresión en S23 (Verificación Honesta `#983`)
1. Ir a Configuración → Hardware en el S23.
2. Seleccionar modo `none` (BYOD sin impresora) → confirmar flujo honesto sin crashes.
3. Seleccionar `escPosNetwork` → confirmar que falla honestamente (`UnavailablePrinterAdapter`).
4. Confirmar que **no** existe selector Bluetooth ni USB (`#983` pendiente).
5. Probar `checkStatus()` / `openCashDrawer()` en caso de seleccionar Sunmi/iPOS sobre S23 y documentar el falso positivo de `MissingPluginException`.

### Acto 9 — Dashboard Web y Descarga Real de Reportes
Desde el navegador vivo contra backend + Postgres reales, descargar y abrir realmente cada archivo (no solo verificar HTTP 200):
1. `/fiscal`: Libro de Ventas (**PDF, XLSX, CSV**) y Reportes Z (**PDF, XLSX, CSV**) — comprobar razón social, RUC, consecutivo, IVA, `ANULADO` y NC.
2. `/sales`: Desempeño de Cajeros (**CSV, XLSX**) y Baja Rotación (**CSV, XLSX**).
3. `/audit`: Eventos (**CSV, XLSX**) y POS Ledger (**CSV, XLSX**) — comprobar rastro de anulación con PIN y cierre con faltante.
4. `/inventory`: Valoración (**CSV, XLSX**), Kardex (**CSV, XLSX**), Compras (**CSV, XLSX**) y Lista de Conteo Físico (**PDF** firmable Ley 822 art. 44).
5. `/dish-margins`: Margen por Plato (**CSV, XLSX**).
6. `/menu-qr`: Generar y descargar **PNG** offline.

### Acto 10 — Seguridad, Revocación y Aislamiento Multi-Tenant
1. Desde `/users` y `/devices` del Dashboard, revocar el acceso del `Cajero` o de la terminal de prueba.
2. Intentar sincronizar o realizar acción autenticada desde el S23 → confirmar rechazo honesto de autenticación y aviso visible.
3. Intentar consultar una factura/insumo del Tenant A con sesión de otro tenant (Tenant B) → confirmar bloqueo por RLS / aislamiento multi-tenant.

---

## 4. Checklist de Decisiones Inmediatas (Antes de Escalar Ventas)

### A. Alineación de Web y Redes (Bajo esfuerzo, alto impacto comercial)
- [x] Corregir contradicción de **dividir/unir cuentas** entre `/software-pos/` y `/software-pos/restaurantes/`.
- [x] Corregir contradicción del **PDF firmable de conteo físico** en `/inventario/` ("Estado actual").
- [x] Corregir texto de **anulaciones mismo día vs. NC** en `/facturacion-dgi/` y `/software-pos/`.
- [x] Unificar **duración de demo** y **uso de datos ficticios vs. reales** entre `/demo/`, las demás landings y `guion_respuestas_cta_dm_v1.0.md`.
- [x] Revisar `hoursAvailable` en JSON-LD (9 artboards) para que coincida con el horario hábil L–V 08:00–17:00 CST.
- [x] Documentar en `guion_respuestas_cta_dm_v1.0.md` la exclusión de **iPad/iOS para POS** e **impresoras térmicas externas Bluetooth/USB/genéricas** hasta cerrar `#983`.

### B. Fixes de Código Prioritarios (Fuera de Inventario — ver Doc 2 para P0 de Inventario)
- [x] Revisar defaults de `foodparkQsr` en `supervision_policy.dart` (`supervisorRequiredForVoid` y `supervisorRequiredForPartialXReport` ahora son `true` por defecto, en paridad POS/backend).
- [x] Mejorar `searchAndAddToCart` (`sale_view_model.dart:2530`): `.trim()`, case-insensitive, excluir `sellPrice <= 0`, y abrir selector si el producto tiene modificadores.
- [x] Eliminar falso éxito de `openCashDrawer()` / `checkStatus()` ante `MissingPluginException` en adaptadores Sunmi/iPOS (y limpiar textos técnicos/marcas visibles al usuario).
- [ ] Definir plan y fecha para sincronización de **Notas de Crédito emitidas en POS** (`DEC-3`) e impresoras externas (`#983`).
