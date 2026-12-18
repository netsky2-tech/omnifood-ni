# Motor de instrumentos de valor (vales) — issue #924

Feature: `feat/924-voucher-engine`. Plantillas → emisión en lote de códigos únicos → canje online-authoritative en el POS por el camino de descuentos existente → ledger append-only auditable. Insumos de mercado: `docs/plans/sales/research_motor_vales_924_v1.0.md`.

## Specs

Valor y clase (issue):
- **S1**: «Cualquier negocio suscriptor necesita, tarde o temprano, la misma clase de capacidad: **otorgar a alguien (o a quien porte un instrumento) un derecho de valor redimible después, con reglas**.»
- **S2**: «Hoy el sistema tiene las mitades separadas: `promotions` sabe **aplicar** descuentos en checkout (`PERCENTAGE_DISCOUNT`, `FIXED_DISCOUNT`, prioridad, ventanas) pero no conoce instrumentos emitidos; el ledger de loyalty sabe **llevar saldo y trazabilidad** (unidades canónicas, cloud sync) pero no emite vales redimibles.»

Decisiones del owner (2026-10-13, verbatim de la issue):
- **S3**: «Alcance **tenant-local** con diseño general (extensión multi-tenant posterior).»
- **S4**: «Portador **anónimo** (el código es el instrumento; no se piden datos en el evento).»
- **S5**: «Valor y vigencia **configurables por el negocio**.»

Diseño del motor (issue):
- **S6** (plantillas): «`tenant_id, name, value_type (PERCENTAGE_DISCOUNT | FIXED_DISCOUNT | FREE_ITEM), value, constraints (min_purchase, scope de productos), validity_policy (días de vigencia o fecha), usage_policy (single_use | multi_use con saldo), is_active`»
- **S7** (instancias): «`id, template_id, code (opaco único por tenant, no secuencial), status (ACTIVE → REDEEMED | EXPIRED | VOID), expires_at (resuelto de la plantilla al emitir), source (BATCH | MANUAL | RULE†), batch_id, redeemed_at, redeemed_invoice_id, redeemed_terminal_id`»
- **S8** (emisión): «`POST /vouchers/issue {template_id, quantity}` genera N instrumentos únicos en lote.»
- **S9** (ledger): «ISSUED / REDEEMED / EXPIRED / VOID, con actor (terminal/usuario) y timestamps. Mismo espíritu del ledger de loyalty: trazabilidad total y reconciliable.»
- **S10** (canje): «`POST /vouchers/redeem {code}` — **validación online-authoritative** (MVP honesto: sin conectividad el vale no aplica y la venta procede sin él; nunca doble gasto ni éxito falso). La respuesta devuelve el descriptor de aplicación (tipo+valor) que el POS aplica **por el camino existente de descuentos de promotions**. La factura DGI no cambia: el descuento es dato de la compra.»
- **S11** (entrega): «MVP: código impreso — ticket no-fiscal complementario al facturar (emisión) + hojas imprimibles de códigos/QR desde el dashboard (canje).»
- **S12** (QR): «⚠️ Riesgo acotado: `EscPosBuilder` no tiene comando QR — agregar GS `( k` o MVP imprime el código alfanumérico como texto.»

No-negociables (issue):
- **S13**: «Documento fiscal DGI intacto.»
- **S14**: «Un solo uso garantizado (unique parcial + transición de estado atómica).»
- **S15**: «Auditoría de cada transición del ciclo de vida con actor.»
- **S16**: «Endpoint de canje rate-limited (throttler global).»
- **S17**: «Expiración evaluada perezosamente en validación.»

Fuera de alcance (issue):
- **S18**: «Cambios al diseño de factura · pools multi-tenant · gift cards con respaldo monetario (cumplimiento aparte) · identidad de cliente (S2/#820).»

Criterios de aceptación (issue, verbatim):
- **S19**: «Plantilla configurada por el negocio; emisión en lote de N códigos únicos opacos.»
- **S20**: «Canje dentro de vigencia aplica el valor configurado por el camino de promotions; vale queda REDEEMED con invoice/terminal en el ledger.»
- **S21**: «Un vale no se canjea dos veces (test de carrera sobre la transición atómica).»
- **S22**: «Vencido → rechazo accionable al cajero (estado EXPIRED evaluado en validación).»
- **S23**: «Sin conectividad: venta procede sin vale, mensaje honesto, cero éxito falso.»
- **S24**: «Factura DGI idéntica en diseño.»
- **S25**: «Cada transición (ISSUED/REDEEMED/EXPIRED/VOID) con entrada de ledger auditada.»
- **S26**: «Dashboard: CRUD de plantillas, emisión en lote, hoja imprimible, lista de canjes.»
- **S27** (primer caso de uso): «El evento del cliente: plantilla "Cupón de evento" + emisión en lote de códigos + canje en checkout. Cero código desechable: terminado el evento, la plantilla queda como capacidad permanente del negocio.»

Alcance confirmado por el humano:
- **S28** (2026-12-16): «lo que falta es justo lo que ofrece esta feat, por lo cual si es necesaria. Si fuera un cliente mas grande que quiere generar varios codigos por empresas, llevar la trazabilidad y control individual no podría con el producto actual.»
- **S29** (2026-12-16): «reforcemos lo que tenemos con investigación de mercado, que es lo que se suele usar, las mejores prácticas y lo que ofrece la competencia (no para copiarlo, si no para hacerlo mejor, mas llamativo y que nos prefieran).»
- **S30** (2026-12-16): «las preguntas respondelas en base a la investigación para no inventar ni crear nada especifico. Ya con toda esta información creo que si podríamos arrancar con la issue»

## Decisiones de diseño (del padre, no requieren humano)

Derivadas de la issue + `docs/plans/sales/research_motor_vales_924_v1.0.md`:

- **D1 — Corte MVP de tipos de valor**: `PERCENTAGE_DISCOUNT` y `FIXED_DISCOUNT`. `FREE_ITEM` → fase 2 (exige resolver productos concretos en el POS y no es el caso disparador). `multi_use` con saldo → fase 2 (S18: gift cards fuera de alcance).
- **D2 — Respuesta a "varios códigos por empresa" (S30/S28)**: un **lote por empresa con prefijo de campaña** (`batch_id` + prefijo, patrón Shopify `discountCodeBulkCreate` / Odoo "Generar cupones" / Stripe: N `Promotion Code` bajo un `Coupon`). No se crea entidad "empresa". Si además se exige que solo esa empresa los use → modalidad **convenio** ya existente (`restriction_type='customer'` + `target_customer_id`), no un campo nuevo.
- **D3 — Respuesta a canje parcial/saldo**: MVP **`single_use`**, sin saldo (los cupones de campaña de la industria no tienen balance; el saldo es gift card/eWallet, fuera de alcance por S18).
- **D4 — Formato de código**: 8–12 caracteres, alfabeto sin ambiguos (`ACDEFGHJKLMNPQRTUVWXY346789`), grupos con guiones para lectura, normalización de entrada en backend (mayúsculas, sin separadores), **prefijo de campaña** opcional, `CSPRNG` + índice único parcial.
- **D5 — Canje en dos pasos (research: reserva con TTL)**: `POST /vouchers/redeem {code}` valida y **reserva** (estado `RESERVED` con TTL, devuelve descriptor + `redemption_id`); el POS confirma al commitear la factura (`POST /vouchers/confirm {redemption_id, invoice_id, terminal_id}` → `REDEEMED`). Si la venta se abandona o falla, la reserva expira y el vale vuelve a `ACTIVE` — nunca se quema un cupón por un cobro fallido ni se permite doble gasto. Expiración y TTL se evalúan perezosamente (S17).
- **D6 — Migraciones**: crear tablas (`voucher_templates`, `vouchers`, `voucher_transactions`) en una migración y las **políticas RLS en otra** (patrón `1809300000000-EnforcePromotionsRls.ts`), con entrada en `scripts/schema-rls-coverage-manifest.txt`.
- **D7 — Guards y capability**: copiar el stack de `promotions.controller.ts` (`AuthGuard, RolesGuard, CapabilitiesGuard` + `TenantInterceptor`); se reutiliza `@RequireCapability('promotions')` (sin eje nuevo de entitlement). Escrituras OWNER/MANAGER; lecturas OWNER/MANAGER/CASHIER.
- **D8 — Rate limit**: throttler nombrado por ruta (`@UseGuards(ThrottlerGuard)` + `@Throttle`) siguiendo `reports.controller.ts:149-151`; errores uniformes ("El código no es válido o ya no está activo") y tiempos consistentes.
- **D9 — POS sin espejo local de vales**: el canje es online-authoritative; el POS no mirrora `vouchers` en SQLite en MVP. Se aplica el descriptor por el camino de descuento existente y se registra el `redemption_id`/código en la factura. Sin red → venta sin vale + mensaje honesto (S10/S23).
- **D10 — QR**: MVP imprime el código alfanumérico como texto (S12); `GS ( k` en ESC/POS y lectura con la cámara del S23 → fase 2.
- **D11 — Dashboard**: CRUD de plantillas, emisión en lote (con prefijo y cantidad) + hoja imprimible/CSV, lista de canjes con métricas por lote (emitidos/canjeados/vencidos/anulados) y anulación individual. Copy inline en español (sin framework de i18n, convención del repo).
- **D13 — POS (T4/T5)**: (ampliado en T4: la cola durable `voucher_confirm_outbox` es una tabla local nueva de la misma migración 92→93, porque los outbox existentes son específicos por endpoint; el vale se aplica a nivel de checkout (scope de productos/categorías viaja en el descriptor pero su filtrado por línea es fase 2).)  el descuento del vale se registra como **origen propio** en la factura local (`voucher_code`, `voucher_id`, `voucher_redemption_id`, migración POS 92→93) y **no** entra en `appliedPromotionCodes/Ids` (no existe promoción en el backend para él); la factura DGI impresa no cambia (S24). La confirmación (`POST /vouchers/confirm`) se encola en el outbox del POS tras el commit para sobrevivir una caída de red; si el canje falla o no hay red, no se aplica descuento (S23). El detalle en pantalla suma la categoría «vale».
- **D12 — Fase 2 explícita**: `multi_use` con saldo, `FREE_ITEM`, WhatsApp (entrega + recordatorios "por vencer"), `GS ( k`, emisión por reglas (#820), anulación masiva de lote.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí | `apps/admin_backend/test/vouchers/vouchers-{t2,t3,t6-reads,rls}.db.e2e-spec.ts` · `npm run test:e2e -- --runInBand vouchers` · **66/66 passed** (T6: 17, T3: 22, T2: 16, T1 RLS: 11) + `voucher-codes` unit 11/11 + `tenant-rls-coverage` 5/5 |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | sí | `apps/owner_dashboard/e2e/vales-924.live.spec.ts` · `NHILOS_LIVE_E2E=1 NHILOS_LIVE_BASE=http://pilot-cafe---pruebas.localhost:5174 NHILOS_LIVE_API=http://127.0.0.1:3100 NHILOS_LIVE_EMAIL=sofia@omnifood.ni NHILOS_LIVE_PASSWORD=password123 npx playwright test -c playwright.live.config.ts e2e/vales-924.live.spec.ts` · **5/5 passed** (rig `omnifood_rig_924`, migración 1812300000000 aplicada) + vitest `src/features/vouchers` 52/52 + typecheck/lint clean |
| POS — dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart`) | sí | `apps/pos_app/integration_test/vouchers_924_s23_hardware_e2e_test.dart` · `adb reverse tcp:3100 tcp:3100` + `flutter build apk --debug -t integration_test/vouchers_924_s23_hardware_e2e_test.dart` + `adb install -r build/app/outputs/flutter-apk/app-debug.apk` + `adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity` + `adb logcat -d \| grep E2E-924` (rig `omnifood_rig_924`, backend real :3100, backend HTTP real DESDE EL DISPOSITIVO vía adb reverse) · **`[E2E-924][RESULT] ALL_PASSED (74 assertions)`** — canje real `POST /vouchers/redeem` (descriptor 20% aplicado como origen propio «vale», factura local con `voucher_code`/`voucher_id`/`voucher_redemption_id`, confirm por el outbox durable → ledger con fila ISSUED + RESERVED + REDEEMED con factura y terminal `TERM-S23-924`), rechazo de código desconocido con el mensaje uniforme del backend verbatim, offline (endpoint inalcanzable) con venta commitida SIN vale y código aún ACTIVE en el backend, comprobante `*** NO ES FACTURA ***` / `VALE DE DESCUENTO` con el código como texto y la factura DGI (`COMPROBANTE DE VENTA`) sin cambios de diseño |

## Tasks

- T1 — Backend esquema: migración `CreateVouchers` (`voucher_templates`, `vouchers`, `voucher_transactions`) + migración RLS separada + manifest entry + db specs. Specs: S3, S6, S7, S9. Route: worker. Commit: 57c20395. Nota: RLS por clase de comando (templates SIUD, vouchers SIU, ledger SI) siguiendo la clasificación del repo y el gate de cobertura; unicidad `UNIQUE(tenant_id, code)` (un código anulado no se reutiliza); `product_scope`/`category_scope` jsonb nullable.
- T2 — Backend módulo de vales: entidades, DTOs, CRUD de plantillas y emisión en lote (`POST /vouchers/issue`) con generación CSPRNG (D4) y ledger ISSUED; guards/capability/roles (D7); e2e real PG con RLS multi-tenant. Specs: S6, S8, S19, S25. Route: worker. Commit: (esta unidad). Desviaciones aceptadas: lecturas OWNER/MANAGER/CASHIER (sin WAITER); con ambas políticas de vigencia, `expires_at` = la más temprana; prefijo como grupo propio al formatear. Nota: el worker no observó RED estricto (implementación antes del spec); el spec sirvió de loop de corrección (3 fallos nombrados y corregidos).
- T3 — Backend canje: `POST /vouchers/redeem` (reserva con TTL atómica + idempotency key + throttler + errores uniformes + expiración perezosa), `POST /vouchers/confirm`, `POST /vouchers/void`, ledger REDEEMED/EXPIRED/VOID con actor; test de carrera (dos redeem concurrentes → un solo éxito, S21). Specs: S10, S14, S15, S16, S17, S20, S21, S22, S25. Route: worker. Commit: (esta unidad). Desviaciones aceptadas: redeem/confirm abiertos a CASHIER (operación de caja) y void OWNER/MANAGER; el revert de un hold vencido no escribe fila propia (el CHECK del ledger no tiene ese tipo) y deja `previous_hold_expired: true` en la metadata del siguiente RESERVED; la idempotencia del replay cubre el hold vivo.
- T4 — POS: entrada de código en caja + canje online-authoritative + descuento como origen «vale» + migración 92→93 (3 columnas locales en `invoices` + `voucher_confirm_outbox`) + confirm encolado tras el commit + mensajes honestos offline/rechazo. Specs: S10, S22, S23, S24. Route: worker. Commit: (esta unidad). Desviaciones aceptadas: tabla de outbox propia (D13), `discount_origin_allocator_test` ampliado a 4 orígenes locales con las 3 claves del backend aún pineadas y filtro wire (`_syncSafeDiscountOrigin`) pineado en el test del mapper; vale aplicado a nivel checkout (scope por línea → fase 2).
- T5 — POS impresión: comprobante no fiscal complementario (documento separado, `isFiscalDocument: false`, banner NO ES FACTURA, código como texto con guiones, descuento y nº de factura), impreso por el mismo camino de impresora y bajo la misma bandera `autoPrintInvoice` que la factura; fallo de impresión no bloquea la venta ni re-confirma. Specs: S11, S12, S24. Route: worker. Commit: (esta unidad).
- T6 — Backend lecturas para el dashboard: `GET /vouchers/templates` (lista), `GET /vouchers?batch_id=&template_id=&status=` (listado paginado), `GET /vouchers/batches` (métricas por lote: emitidos/canjeados/vencidos/anulados, `batch_id` + prefijo), `GET /vouchers/:id/transactions` (ledger). Misma pila de guards/capability y RLS. Specs: S26, S25. Route: worker. Commit: (esta unidad). Convención `{data,total}`; métricas `*_count`; `campaign_prefix` null si el lote no tiene prefijo o los mezcla. RED observado (17/17 fallaban por rutas ausentes antes de implementar).
- T7 — Dashboard: CRUD de plantillas, emisión en lote (cantidad + prefijo), hoja imprimible/CSV, lotes y canjes con métricas, anulación con motivo, diálogo de ledger; ruta `/vouchers` + sidebar + rbac aditivo (`vouchers.write`); live e2e Playwright. Specs: S26, S11, S19. Route: worker. Commit: (esta unidad). RED observado (6 archivos vitest sin módulo).
- T8 — (en curso) E2E real POS en S23 (canje real contra backend real + comprobante) + matriz E2E completa + cierre (doc, PRs encadenados, issue). Specs: S19-S27. Route: worker. Commit: pending. **T8/POS completado (worker, 2026-12-17):** `vouchers_924_s23_hardware_e2e_test.dart` corrió en el S23 físico (R5CWB2LQJDJ) contra el backend real del rig `omnifood_rig_924` en :3100 (HTTP real desde el dispositivo vía adb reverse): `ALL_PASSED (74 assertions)`. Restante de T8: cierre (PRs encadenados, issue) — decisión del orquestador.

## Log

- L13: T8/POS completo: S23 físico (R5CWB2LQJDJ) contra el backend real del rig `omnifood_rig_924` en :3100 (HTTP real desde el dispositivo vía adb reverse) — `vouchers_924_s23_hardware_e2e_test.dart` **ALL_PASSED, 74 assertions**: canje real (redeem → descriptor 20% → origen «vale» en la factura local → confirm por el outbox → ledger ISSUED/RESERVED/REDEEMED con factura y terminal), rechazo uniforme verbatim de código desconocido, offline honesto con venta sin vale y código intacto en el backend, comprobante NO ES FACTURA impreso por el puerto capturador y factura DGI sin cambios. Datos emitidos en el rig: plantilla por corrida (sufijo de corrida) + lote de 3 códigos `S239-*` — filas permanentes del ledger por diseño. Correcciones del harness durante el ciclo: baseUrl con `/` (join de Dio), interceptor con holder compartido (el token capturado por el interceptor, no por la state), `usage_policy` wire literal `single_use`, usuario stub sin `tenantId` (camino legacy de inventario, como #954), columna `invoice_number`, y asserts de comprobante tolerantes al wrap de 32 columnas.
- L1: "Vamos con la ultima de la seccion "convenios, lealtad y vales":   #924"
- L2 (contexto del cliente, 2026-10-21): "Van a haber 3 modalidades: 1- Portador: Este es un código único que se genera, y cualquiera con dicho código obtiene el descuento, solo lo brinda al momento de facturar, con limites bien establecidos como cantidades de uso y dias de vigencia. 2- Convenio: Aqui solo aplica si el cliente seleccionado en el POS coincide... 3- Usage limit: Código general con usage limit, max uses y used count. Este código deja de funcionar al agotarse los usos disponibles, y se puede combinar con cualquiera de los anteriores. ... Esto sería aparte de los tipos de promociones que ya existe."
- L3: Investigación de mercado completada y guardada en `docs/plans/sales/research_motor_vales_924_v1.0.md` (Stripe, Shopify, Odoo, Toast, Square, Loyverse, POS de Nicaragua/Centroamérica; mejores prácticas de códigos/seguridad/idempotencia; WhatsApp LatAm). Las dos preguntas abiertas respondidas con la investigación (D2, D3).
- L12: T7 completo: vitest vouchers 52/52, playwright live 5/5 (plantilla por UI, lote de 3 con prefijo, hoja, redeem+confirm reales, métricas+ledger, anular), typecheck y lint clean; rig `omnifood_rig_924`.
- L11: T6 completo: vouchers-t6-reads.db.e2e-spec.ts 17/17, vales e2e 66/66, unit módulo 11/11, tsc clean.
- L10: T5 completo: receipt_voucher_slip_test 13/13, sale_view_model_voucher_test 16/16 (incluye gate autoPrintInvoice OFF), printer suite 240/240, flutter analyze clean. El worker del T5 no observó RED propio (cambio de gate sobre conducta ya entregada); el test es guarda de regresión.
- L9: T4 completo: 67/67 nuevos + suites compartidas (DB 280/280, repos 51/51, presentation/network/models 459/459, ui sales 403/403), build_runner ok, flutter analyze clean. RED observado (fallo de compilación contra la API inexistente).
- L8: T3 completo: vouchers-t3.db.e2e-spec.ts 22/22, vouchers e2e 49/49, voucher-codes 11/11, tsc clean.
- L7: T2 completo: vouchers-t2.db.e2e-spec.ts 16/16, voucher-codes 11/11, vouchers e2e 27/27, tsc clean, eslint 0 errores.
- L6: T1 completo (57c20395): 11 unit + 2 db specs + 11 e2e RLS + gate tenant-rls-coverage 5/5.
- L5: Decisión humana (2026-12-17): corte del MVP confirmado — «MVP del brief: 2 tipos de valor, single_use» (D1–D12).
- L4: Exploración del terreno (read-only): backend migrations+RLS separadas (`1809300000000-EnforcePromotionsRls.ts`), manifest `scripts/schema-rls-coverage-manifest.txt`, throttler global + nombrado, `promotions.controller.ts` guards + `@RequireCapability('promotions')`, ledger `promotion_redemptions` + inserción atómica `ON CONFLICT DO NOTHING` en `invoices.service.ts:1956-2020`, POS `PromotionsEngine.evaluate` (`promotions_engine.dart:236-247`) / `applyPromotionCode` (`sale_view_model.dart:1846-1873`) / feedback inline en `sale_view.dart:3632-3636`, dashboard `src/features/promotions/` + `playwright.live.config.ts` + `NHILOS_LIVE_E2E=1`, export CSV/XLSX en `src/components/export-buttons.tsx`, QR en `features/menu-qr/`.
