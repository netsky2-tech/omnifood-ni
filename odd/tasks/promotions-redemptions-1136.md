# Canjes por factura (`promotion_redemptions`) y cupos por período — issue #1136

Feature: `promotions-redemptions-1136`. Cierra las dos brechas residuales de #947/#1132: registra
*qué factura usó qué promoción* en una tabla `promotion_redemptions` con RLS y hace que el cupo
`max_uses` pueda tener ventana (`month`/`day`) con renovación auditable, más reportes de canjes.

## Specs

- **S1** (brecha 1, verbatim de la issue #1136): «**Sin registro por factura**: `used_count` se
  mantiene sólo como contador agregado (UPDATE condicional atómico). No existe una tabla que
  registre *qué factura usó qué promoción*, así que la idempotencia depende por completo del filtro
  de replay por `idempotencyKey`/`sourceSequence` del apply, no hay forma de auditar/reportar
  canjes y un error de ese filtro se traduce en conteo doble o perdido.»
- **S2** (brecha 2, verbatim): «**Cupo sin período**: `max_uses` es un tope global acumulado. El
  caso de la issue original («hasta 50 descuentos **por mes**; una vez alcanzado el cupo, el
  administrador lo renueva») se resuelve hoy reseteando `used_count` a mano; no existe ventana
  mensual ni renovación con trazabilidad.»
- **S3** (ejemplo de motivación, verbatim): «Un convenio corporativo con una empresa permite hasta
  50 descuentos por mes. Hoy: (a) el administrador renueva manualmente reseteando `used_count` (se
  pierde el histórico de cuántos se usaron cada mes), (b) no se puede responder «¿qué ventas
  consumieron el convenio?» sin reconstruir nada, (c) el tope sólo es exacto cuando la
  sincronización entra en orden; dos terminales offline pueden aplicar de más y el backend sólo deja
  de contar al llegar al tope.»
- **S4** (comportamiento esperado — tabla, verbatim): «Tabla `promotion_redemptions` con, como
  mínimo: `id`, `tenant_id` (FK y RLS), `promotion_id` (FK a `promotions`), `invoice_id` (FK a
  `invoices`), `source_device_id`, `source_sequence`, `idempotency_key`, `created_at`,
  `UNIQUE (tenant_id, invoice_id, promotion_id)` y `UNIQUE (tenant_id, idempotency_key,
  promotion_id)`.»
- **S5** (migración y RLS, verbatim): «Migración PostgreSQL con el mismo bracket de `FORCE ROW LEVEL
  SECURITY` (`promotions`/`invoices`) y política RLS por `app.tenant_id`, siguiendo
  `1810100000000-AddConvenioScopeToPromotions.ts` y `1811700000000-AddMaxUsesToPromotions.ts`.»
- **S6** (escritura transaccional, verbatim): «Escritura dentro de la MISMA transacción SERIALIZABLE
  del apply: `INSERT ... ON CONFLICT DO NOTHING` por cada promoción aplicada (códigos bearer + ids
  no-bearer) y el incremento de `used_count` atado a que el `INSERT` haya insertado fila (o derivado
  de la tabla), manteniendo el gate atómico de cupo.»
- **S7** (contador materializado, verbatim): «`used_count` puede seguir siendo el contador
  materializado del espejo del POS, pero la fuente de verdad del conteo pasa a ser la tabla; un
  job/reconciliación opcional (o una vista) permite recalcularlo.»
- **S8** (ventanas de cupo, verbatim): «Definir en `promotions` (o en una tabla hija) la ventana del
  cupo: `max_uses_period` (`null` = acumulado, `'month'`/`'day'`), y opcionalmente
  `max_uses_resets_at` / renovación explícita; el gate y el espejo del POS deben evaluar el conteo
  dentro de la ventana vigente.»
- **S9** (dashboard, verbatim): «El dashboard debe mostrar consumo del período y permitir renovar
  (acción auditada) o configurar la ventana.»
- **S10** (reportes, verbatim): «Consulta/endpoint por tenant y promoción: canjes por período,
  ventas que usaron el convenio, consumo vs cupo (para el dashboard y para el dueño).»
- **S11** (DGI / hash, verbatim): «**DGI / hash**: nada de esto cambia el payload de venta ya
  receipted (`appliedPromotionCodes` / `appliedPromotionIds` siguen omitiéndose si están vacíos);
  los hashes de payloads existentes no se mueven.»
- **S12** (offline, verbatim): «**Offline**: el POS sigue evaluando contra el espejo; la ventana y el
  tope siguen siendo autoridad del backend. Documentar la semántica de «aplicado en terminal pero
  rechazado en backend por cupo» (¿alerta? ¿excepción operativa?).»
- **S13** (riesgo y verificación, verbatim): «**Riesgo**: `Risk: item 1` (migración nueva con RLS) +
  `Risk: item 3` (camino compartido de apply de ventas) + `Risk: item 4` (transacción y doble
  conteo) → verificación independiente y matriz E2E real por capa (backend HTTP + PostgreSQL con
  RLS real, POS Floor + dispositivo S23 y dashboard en navegador vivo si hay UI de período/
  renovación).»
- **S14** (referencias, verbatim): «**Referencias**: #946 (código portador), #947
  (`max_uses`/`used_count`), #1132 (opción B implementada: `appliedPromotionIds`),
  `odd/tasks/promotions-max-uses-947.md`, `odd/tasks/promotions-usage-trace-1132.md`.»
- **S15** (compuerta de cierre, AGENTS.md): «Every feature ships with the three layers above
  covered, or with the missing layer declared» / «A task whose layer is `no` is NOT done: it stays
  open, and the gap is named in the report — never omitted.»
- **S17** (follow-up 1, decisión del humano tras los advisories): el consumo de cupo (gate y
  reporte) se cuenta sólo sobre facturas **vigentes**: un canje de una factura anulada
  (`invoices.is_canceled = true`) **no consume cupo ni cuenta como consumo**; el libro
  `promotion_redemptions` sigue append-only y conserva la fila histórica, que el reporte expone con
  `invoice_is_canceled`.
- **S18** (follow-up 2): `sync-batch.dto.ts` valida `sourceSequence` como entero (`@IsInt`) — el
  recibo y el libro lo guardan en `bigint`, así que un valor fraccionario hoy pasa la validación y
  falla al castear.
- **S16** (selección del humano): se implementa **la opción C** — tabla `promotion_redemptions`,
  ventanas de cupo por período con renovación auditable, y reportes de canjes.

## Decisiones de diseño (del padre, no requieren humano)

- D1: la fuente de verdad del conteo es `promotion_redemptions`. `used_count` se sigue
  incrementando en el mismo `UPDATE` condicional (gate `(max_uses IS NULL OR used_count < max_uses)`
  para acumulado; conteo dentro de la ventana vigente para `month`/`day`) y sólo cuando el `INSERT`
  del canje efectivamente insertó fila (`ON CONFLICT DO NOTHING` + `RETURNING`), para que el replay
  y el doble camino (código bearer + id no-bearer de la misma factura) no cuenten dos veces.
- D2: la ventana vive en `promotions` (`max_uses_period` nullable + `max_uses_window_started_at`
  nullable, migración aditiva) en vez de una tabla hija: el cálculo del conteo dentro de la ventana
  se resuelve con `COUNT(*)` sobre `promotion_redemptions` desde el inicio de la ventana vigente
  (sin job de reseteo), y la renovación auditable escribe el nuevo inicio de ventana + entrada en
  auditoría.
- D3: `max_uses_period = null` conserva exactamente el comportamiento de #947/#1132 (tope
  acumulado); ninguna promoción existente cambia de semántica.
- D4: el payload de venta no cambia (S11): ni `appliedPromotionCodes`/`appliedPromotionIds` ni
  `payloadHash` se mueven; los `source_device_id`/`source_sequence`/`idempotency_key` del canje se
  derivan del propio registro de sync que el apply ya tiene en la mano.
- D5: la semántica offline de S12 se documenta (no se inventa UI nueva de alertas salvo que la
  tarea de reportes la necesite): «aplicado en terminal pero rechazado en backend por cupo» = la
  venta se acepta igual y el canje no se registra (`no incrementa`), igual que #947/#1132; la
  diferencia se expone en el reporte de consumo.
- D6 (T1): `promotion_redemptions` es un libro append-only: políticas RLS sólo `select`/`insert`
  (`promotion_redemptions|direct:SI` en `scripts/schema-rls-coverage-manifest.txt`), sin UPDATE ni
  DELETE, coherente con la regla DGI de no destruir facturas. Los FKs a `promotions` e `invoices`
  son **compuestos** `(tenant_id, id)` (patrón del repo, p. ej. `1809960000000-CreateCountSessions`),
  lo que exige `UNIQUE (tenant_id, id)` en ambas tablas padre: la migración lo agrega de forma
  idempotente (ninguna lo tenía) y `down()` lo revierte junto con la tabla.
- D7 (T3): la ventana vigente empieza en
  `GREATEST(date_trunc(periodo, now() AT TIME ZONE 'America/Managua') AT TIME ZONE
  'America/Managua', COALESCE(max_uses_window_started_at, '-infinity'))`: ventana de calendario en
  hora de Managua que se renueva sola al cambiar el día/mes, y la renovación auditable la mueve
  hacia adelante. Gate dual: con `max_uses_period IS NULL` se conserva exactamente el gate
  acumulado `used_count < max_uses` de #947/#1132 (los e2e siembran el contador sin filas de
  canje), y con `'day'`/`'month'` se cuenta la tabla `promotion_redemptions` dentro de la ventana;
  `used_count` se re-deriva de la tabla en modo período (S7, se auto-corrige en el rollover). Un
  período inválido lo rechaza el CHECK nombrado en la base y el `@IsIn` del DTO con 400. El endpoint
  `POST /promotions/:id/renew-window` (rol OWNER/MANAGER, actor del JWT) resetea `used_count` en
  ambos modos, mueve el inicio de ventana, y escribe la fila `AuditLog`
  (`PROMOTION_CAP_WINDOW_RENEWED`, `device_id='BACKOFFICE'`) en la MISMA transacción tenant; falla
  cerrado (401) si no hay actor atribuíble.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`, rol `NOSUPERUSER NOBYPASSRLS`) | **yes** | T1: `1811800000000-CreatePromotionRedemptions.db.spec.ts` 1/1, `tenant-rls-coverage.db.spec.ts` 5/5. T2: `test/promotions/redemptions-1136.db.e2e-spec.ts` **6/6**. T3: `test/promotions/window-1136.db.e2e-spec.ts` **12/12** (día/mes, rollover con inicio viejo, 400 período inválido, GET expone campos, 404 cross-tenant, gate acumulado preservado, renovación con auditoría y reapertura, renovación de acumulado) + `1811900000000-AddMaxUsesPeriodToPromotions.spec.ts` 5/5 y `.db.spec.ts` 1/1; regresiones de promociones 30/30 (`bearer-used-count` 4, `max-uses-947` 8, `usage-trace-1132` 11, `redemptions-1136` 6) + unit 160/160 (`invoices.service.spec` 110, `modules/promotions` 50). T4: `test/promotions/reports-1136.db.e2e-spec.ts` **8/8** (buckets diarios/mensuales en hora local, rango `from`/`to`, consumo vs cupo y tras renovación, ventas con `invoice_number` sin promociones ajenas, 400 de validación, 404 cross-tenant, `window:null` en acumulado) + unit 168/168 (`invoices.service.spec` 110 + `modules/promotions` 58). Fila backend cerrada. |
| Owner Dashboard — componente + navegador vivo (`e2e/*.live.spec.ts`) | **yes** | `npx vitest run src/features/promotions` → **97 passed / 4 skipped (101)**, `npm run typecheck` limpio. Live: `e2e/promociones-redemptions-1136.live.spec.ts` → **7/7 passed (16.1s)** contra backend :3100 + PostgreSQL `omnifood_rig_1136` + dashboard :5174 (`NHILOS_LIVE_E2E=1 NHILOS_LIVE_BASE=http://pilot-cafe---pruebas.localhost:5174 NHILOS_LIVE_API=http://127.0.0.1:3100 NHILOS_LIVE_EMAIL=sofia@omnifood.ni NHILOS_LIVE_PASSWORD=password123 NHILOS_LIVE_DEVICE_JWT_SECRET=<backend JWT_SECRET> npx playwright test -c playwright.live.config.ts e2e/promociones-redemptions-1136.live.spec.ts`): form «Por mes» persistido tras re-login, 2 canjes REALES por `/v1/sync/batch` con DeviceSyncCredential → «2 / 10 este mes» + reporte (consumo, buckets, facturas, terminal), estados vacíos, renovación desde la UI → «0 / 10 este mes», auditoría `PROMOTION_CAP_WINDOW_RENEWED` verificada en `audit_logs` del rig, limpieza de fixtures. |
| POS — Floor SQLite + integración (`flutter test`) y dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart`) | **yes** | **Flutter: yes.** `promotions_engine_test.dart` 41, `invoice_dao_promotion_window_test.dart` 5, `promotion_window_migration_test.dart` 4, `sales_mapper_test.dart` 45, `sync_service_test.dart` 150, `promotions_integration_flow_test.dart` 20, `sale_view_model_test.dart` 70, `promotion_dao_test.dart` 9, `migrations_test.dart` 27, `sales_mapper_applied_codes_test.dart` 10, `applied_promotion_ids_migration_test.dart` 4 (385 en 11 archivos con `--concurrency=1`) + `flutter analyze` limpio + backend `inbound-sync.service.spec.ts` 82/82. **S23: yes.** `integration_test/promotions_redemptions_1136_s23_hardware_e2e_test.dart`: `flutter build apk --debug -t <spec>` → `adb install -r` → `am start -n com.nhilos.pos_app/.MainActivity` → `adb logcat -d \| grep E2E-1136` → **45 [PASS] / 0 [FAIL]**, `[E2E-1136][RESULT] ALL_PASSED`, 0 FlutterErrors (S23 SM-S918B, serial R5CWB2LQJDJ; re-corrido por el padre: build 7.8s, 45 PASS, ALL_PASSED). Pasos: primer canje bearer aplica 20% (C$24 sobre C$120) y registra `applied_promotion_codes`; segundo intento en la ventana rechazado con «El código «MENSUAL1136» agotó su cupo de usos» y sin descuento; rollover (factura retrodateada fuera de ventana) → contador 0 → vuelve a aplicar; renovación explícita (`max_uses_window_started_at` posterior al canje) reabre dentro del mismo mes; promo global por id (`applied_promotion_ids`) aplica y al segundo intento se bloquea; pin D3 (período null agotado por `used_count`) sigue rechazando. |

## Tasks

- T1 — Backend: migración PostgreSQL `promotion_redemptions` (tabla con `UNIQUE (tenant_id, invoice_id, promotion_id)` y `UNIQUE (tenant_id, idempotency_key, promotion_id)`, FKs, `FORCE ROW LEVEL SECURITY` bracket y política por `app.tenant_id`) + entidad `PromotionRedemption` + spec de migración idempotente up/down. Specs: S4, S5. Route: inline. Commit: `277162cc`
  - Risk: item 1 (migración nueva con RLS) — commit propio.
- T2 — Backend: escritura de canjes en la MISMA transacción SERIALIZABLE del apply (`ON CONFLICT DO NOTHING` por promoción aplicada: códigos bearer + ids no-bearer) con `used_count` atado a fila insertada y el gate de cupo preservado. Specs: S1, S6, S7. Route: inline. Commit: `5614592d`
  - Risk: item 3 (camino compartido de apply) + item 4 (transacción / doble conteo) — commit propio.
- T3 — Backend: ventana de cupo (`max_uses_period` null/'month'/'day' + inicio de ventana, migración aditiva, DTOs de create/update, gate por conteo dentro de la ventana vigente) y renovación auditable (endpoint + auditoría). Specs: S2, S3, S8. Route: worker. Commit: `7bc23d98`
  - Risk: item 1 (migración) + item 3/4 (gate compartido) — commit propio.
- T4 — Backend: consulta/endpoint de reportes por tenant y promoción (`GET /promotions/:id/usage`: buckets por período en `America/Managua`, lista de ventas con `invoice_number`, consumo vs cupo con la ventana del gate). Specs: S10. Route: worker. Commit: `43168bf1`
- T5 — POS: espejo/engine evaluando el conteo dentro de la ventana vigente (`Promotion.maxUsesPeriod`/inicio de ventana, migración SQLite local 89→90, `invoice_dao.countInvoicesInPromotionWindow`, `promotions_engine` con resolver `WindowUsageCounter`, `SalesMapper`, parseo del delta de sync + delta backend `maxUsesPeriod`/`maxUsesWindowStartedAt`). Specs: S8, S12. Route: worker. Commit: `f8e70f7a`
- T6 — Owner Dashboard: consumo del período, renovación auditable con confirmación, configuración de la ventana en `PromotionForm` y vista de reportes de canjes (`PromotionUsageReport`). Specs: S9, S10. Route: worker. Commit: `b989a2db`
- T7 — Pruebas reales por capa y matriz E2E actualizada con conteos observados. Specs: S13, S15. Route: inline. Commit: slice de este documento
- T8 — Verificación independiente (`gentle-ai-verify`): items 1, 3 y 4. Specs: S13. Route: verifier. Resultado: item 1 PASS, item 4 PASS, item 3 FAIL→PASS tras fix `f63ece0d` (rebase de `e73970ad`); S4–S11 MET. Commit del fix: `f63ece0d`
- T9 — Dispositivo físico S23: APK de integración + taps reales. Specs: S12, S15. Route: worker. Commit: `346a1b83`
- T10 — Follow-ups (rama `fix/1136-followups`): consumo sólo sobre facturas vigentes (gate por período, `used_count` re-derivado, decremento en acumulado al anular, reporte con `invoice_is_canceled`, espejo local del POS con `is_canceled = 0`) + `@IsInt()` en `sourceSequence`. Specs: S17, S18. Route: worker (padre: codegen Floor + verificación). Commits: `7ac750e0` + fix `f3956671` (anulación del backoffice)

## Slices de commit (rama `feat/1136-promotions-redemptions`)

1. T1 — migración + entidad `promotion_redemptions` (Risk: item 1) — `277162cc`, 824 líneas
   cambiadas (incluye unit spec + db spec real): supera la rebanada de ~400 líneas, se registra
   como frontera de slice.
2. T2 — escritura transaccional de canjes + e2e real (Risk: item 3, item 4) — `5614592d`,
   1653 líneas acumuladas en 2 commits; frontera de slice registrada.
3. T3 — ventana de cupo + renovación auditable + e2e real (Risk: item 1, item 3, item 4) —
   `7bc23d98`, 1532 líneas; 3185 líneas acumuladas en 3 commits.
4. T4 — reportes de canjes — `43168bf1`, 1444 líneas; 4629 líneas acumuladas en 4 commits.
5. T5 — POS espejo/engine + delta backend + tests — `f8e70f7a`, 1339 líneas; 5968 líneas acumuladas en 5 commits.
6. T6 — dashboard: consumo/renovación/ventana + tests + live Playwright — `b989a2db`, 1780 líneas;
   7748 líneas acumuladas en 6 commits.
7. T9 — harness S23 + taps reales — `346a1b83`, 930 líneas.
8. T7 — este documento con la matriz E2E cerrada (commit de la slice final).

Total estimado > rebanada de ~400 líneas por PR: la forma de entrega (PR único con matriz E2E, o
PRs encadenados por slice) queda a decisión del humano.

## Log

- L1: "Vamos con el followup que dejamos aabierto ayer, arrancamos leyendo odd/tasks/promotions-max-uses-947.md y odd/tasks/promotions-usage-trace-1132.md (o el resumen en Engram) y abrimos odd/tasks/promotions-redemptions-1136.md con el mismo esquema: Specs verbatim, Tasks, matriz E2E y Log."
- L2 (cuerpo de la issue #1136, fuente de la verdad de la feature): «## Problema / resultado esperado — Cerrar las dos brechas residuales que dejaron #947 (límite de usos) y #1132 (trazabilidad de uso por id): 1. **Sin registro por factura**: `used_count` se mantiene sólo como contador agregado (UPDATE condicional atómico). No existe una tabla que registre *qué factura usó qué promoción*, así que la idempotencia depende por completo del filtro de replay por `idempotencyKey`/`sourceSequence` del apply, no hay forma de auditar/reportar canjes y un error de ese filtro se traduce en conteo doble o perdido. 2. **Cupo sin período**: `max_uses` es un tope global acumulado. El caso de la issue original («hasta 50 descuentos **por mes**; una vez alcanzado el cupo, el administrador lo renueva») se resuelve hoy reseteando `used_count` a mano; no existe ventana mensual ni renovación con trazabilidad. … ## Comportamiento esperado (opción C, ya esbozada en #1132) ### Núcleo (idempotencia y auditoría por factura) - Tabla `promotion_redemptions` con, como mínimo: `id`, `tenant_id` (FK y RLS), `promotion_id` (FK a `promotions`), `invoice_id` (FK a `invoices`), `source_device_id`, `source_sequence`, `idempotency_key`, `created_at`, `UNIQUE (tenant_id, invoice_id, promotion_id)` y `UNIQUE (tenant_id, idempotency_key, promotion_id)`. - Migración PostgreSQL con el mismo bracket de `FORCE ROW LEVEL SECURITY` (`promotions`/`invoices`) y política RLS por `app.tenant_id`, siguiendo `1810100000000-AddConvenioScopeToPromotions.ts` y `1811700000000-AddMaxUsesToPromotions.ts`. - Escritura dentro de la MISMA transacción SERIALIZABLE del apply … - `used_count` puede seguir siendo el contador materializado del espejo del POS, pero la fuente de verdad del conteo pasa a ser la tabla … ### Ventanas de cupo (período) - Definir en `promotions` (o en una tabla hija) la ventana del cupo: `max_uses_period` (`null` = acumulado, `'month'`/`'day'`), y opcionalmente `max_uses_resets_at` / renovación explícita; el gate y el espejo del POS deben evaluar el conteo dentro de la ventana vigente. - El dashboard debe mostrar consumo del período y permitir renovar (acción auditada) o configurar la ventana. ### Reportes …»
- L3: "Procede, y cuando toque  la publicacion haces PRs encadenados"
- D8 (decisión del humano, L3): la forma de entrega es **PRs encadenados** (stacked-to-main) por
  slice, como en #947/#1132 — no un PR único.
- D10 (follow-ups, decisión del humano L4): «el cupo se consume por canjes de facturas vigentes».
  El libro no se toca (append-only): el gate por período y el reporte cuentan con `JOIN invoices`
  filtrando `is_canceled = false`; en modo acumulado (`max_uses_period IS NULL`) la anulación que
  transiciona la factura a anulada decrementa `used_count` en la cantidad de canjes de esa factura
  (`GREATEST(..., 0)`), y en modo período re-deriva `used_count` del conteo vigente; ambas
  ajustan una sola vez (sólo si la factura no estaba ya anulada antes del apply). El espejo local
  del POS agrega `is_canceled = 0` a la consulta de ventana. Además `sourceSequence` pasa a
  `@IsInt()`.
- D9 (T5, semántica offline de S12 — documentada en `promotions_engine.dart` y `sale_view_model.dart`):
  el POS espeja `max_uses_period` y `max_uses_window_started_at` del delta de sync y evalúa el cupo
  contra el conteo de facturas LOCALES dentro de la ventana vigente (`invoices.created_at >=
  windowStart`, promoción en `applied_promotion_ids` o su `code` en `applied_promotion_codes`), con
  el mismo inicio de ventana del backend (Managua UTC-6 fijo, `GREATEST` con el inicio de
  renovación). `max_uses_period = null` conserva exactamente el gate de espejo `usedCount`. El
  backend sigue siendo la autoridad del tope: una venta aplicada en el terminal pero rechazada en
  el backend por cupo se **acepta igual** y **no registra canje** (no hay fila en
  `promotion_redemptions` ni incremento), y esa diferencia se ve en `GET /promotions/:id/usage
  (consumo vs cupo), nunca como un fallo de sincronización. El conteo local no filtra facturas
  anuladas porque el libro del backend tampoco las quita: el canje de una venta anulada permanece
  en el libro — **actualizado por D10/S17**: desde los follow-ups la anulada no consume cupo ni
  cuenta como consumo, y el espejo local filtra `is_canceled = 0`.
- D1..D7 (ver «Decisiones de diseño»).
- E2 (T2, observado por el padre): `recordPromotionRedemptions` reemplaza los dos UPDATE agregados
  de #946/#947 y #1132 en `applyExpectedRecord`: resuelve las promociones aplicadas con las dos
  consultas equivalentes a los caminos históricos (bearer por `code`; ids no-bearer con la exclusión
  anti-doble-conteo de #1132), inserta con `INSERT ... SELECT ... WHERE (max_uses IS NULL OR
  used_count < max_uses) AND EXISTS (factura del tenant) ON CONFLICT DO NOTHING RETURNING
  promotion_id` y solo incrementa `used_count` de los ids efectivamente insertados, con el gate
  atómico otra vez en el UPDATE. `redemptions-1136.db.e2e-spec.ts` 6/6; regresiones de promociones
  24/24 (bearer 4, max-uses 8, usage-trace 11); unit `invoices.service.spec.ts` 110/110; `tsc` y
  eslint limpios. Nota: una promoción en/sobre el tope no registra fila de canje ni incremento (S12 +
  D5).
- E9 (T9, observado por el padre): `promotions_redemptions_1136_s23_hardware_e2e_test.dart` (930 líneas,
  `dart analyze` sin issues) re-corrido por el padre en el S23 SM-S918B (`R5CWB2LQJDJ`): build 7.8s,
  `adb install -r` Success, `am start` OK, logcat: **45 [PASS] / 0 [FAIL]**, `[E2E-1136][RESULT] ALL_PASSED`,
  0 FlutterErrors (el único match de «FlutterError» en logcat es la línea `[E2E-1136-99][PASS] Zero
  FlutterErrors captured`). La base del harness es in-memory: la DB persistente del dispositivo no se
  tocó. Nota de incidente git: otra sesión había commiteado `3ec68e60 docs(content): close Week 7…`
  sobre esta rama; se preservó en la rama `docs/content-week7-close` y la rama de la feature se
  rebaseó a `b989a2db` (fix `f63ece0d`, harness `346a1b83`).
- E8 (T8 re-verificación acotada tras el fix de anchuras): **item 3 PASS**; probado con probe propio independiente
  (HTTP real + PostgreSQL migrado + rol NOSUPERUSER NOBYPASSRLS) 4/4 en candidato: key 300/device 150
  con ids → ACCEPTED + fila completa + used_count +1, con código bearer → ACCEPTED + fila completa,
  frontera 256/129 → ACCEPTED, control sin promoción → ACCEPTED 0 filas; replay con key larga →
  DUPLICATE, 1 fila, sin segundo incremento. Baseline `3ec68e60`: 3 failed / 1 passed (RED
  reproducido). Suites: e2e de promociones 6 suites 51/51, db specs 6/6, unit 168/168. Items 1 y 4
  PASS sin cambios; S4–S11 y S13 MET; advisory `source_sequence bigint` documentado y aceptado.
  Scratch del verifier borrado por el padre.
- L4: "Hagamoslo ambos para ya dejar limpia la feat y poder avanzar a otra."
- E10 (T10 follow-ups, observado por el padre): `void-quota-1136.db.e2e-spec.ts` **7/7** (venta/venta
  bloqueada → `SALE_CANCEL` real por `/v1/sync/batch` → fila del libro intacta, `used_count`
  re-derivado a 0, la venta bloqueada entra; acumulada 2→1 con libro intacto; replay del cancel →
  `DUPLICATE` sin doble decremento; re-apply con key nueva sobre ya anulada → no-op; reporte: consumo y
  buckets excluyen la anulada, la lista la conserva con `invoice_is_canceled: true`, `total_redemptions`
  no baja; `sourceSequence` 5.5 → 400 sin persistir). Regresiones de promociones **51/51** (6 suites)
  y unit **250/250**. POS: `app_database.g.dart` regenerado con `flutter pub run build_runner build
  --delete-conflicting-outputs` (25 outputs, sólo cambió el g.dart), tests de ventana y flujo
  **28/28**, `promotions_engine` + `sync_service` **191/191**, `flutter analyze` limpio. `tsc --noEmit`
  y eslint limpios en backend.
- E11 (T10, verificación independiente): S18 PASS; item 3 PASS en el camino de sync; item 4 PASS
  (rewind en la misma SERIALIZABLE, single-fire en la transición, replay DUPLICATE, libro intacto,
  clamp); **S17 FAIL con 1 blocker**: la anulación administrativa del backoffice
  (`POST /sales/admin/invoices/:id/void` → `voidAdminInvoice`, `invoices.service.ts:647`) también
  pone `is_canceled = true` pero no llamaba al rewind, así que en modo acumulado el cupo no se
  liberaba por esa vía (reproducido con probe P1: `used_count` quedaba en 1 y la venta siguiente
  bloqueada). **Fix f3956671**: `voidAdminInvoice` llama a `rewindPromotionQuotaForVoidedInvoice`
  dentro de su transacción; test durable nuevo
  `test/promotions/void-admin-quota-1136.db.e2e-spec.ts` (5/5: P1 acumulada, P2 período, S18
  entero/400, P9 anulada no acuña canjes; `void-quota` 7/7). Advisories del verifier: (a)
  re-publicar una SALE con `isCanceled:false` sobre una factura ya anulada la revive (comportamiento
  preexistente del apply, ajeno a #1136); (b) el `used_count` del reporte tras la anulación
  administrativa queda corregido por el mismo fix.
- E7 (T8, verificación independiente `gentle-ai-verify`): item 1 PASS (bracket FORCE RLS correcto,
  idempotencia, CHECK, FKs compuestos, UNIQUEs, manifiesto y entidad sin drift), item 4 PASS
  (INSERT+UPDATE en la misma SERIALIZABLE, atado a RETURNING, replay/doble camino una sola vez,
  fórmula Managua exacta, período desconocido falla cerrado, renovación atómica con auditoría);
  S4/S5/S6/S7/S8/S10/S11 MET. **Item 3 FAIL con 1 blocker**: las columnas `idempotency_key
  varchar(255)` / `source_device_id varchar(128)` del libro eran más angostas que el recibo de sync
  (`varchar` sin límite), así que una venta con key/device largos que antes aplicaba quedaba
  `REJECTED retryable` (`value too long for type character varying(255)`) al traer promoción.
  Verificado contra baseline: en main ambos casos son ACCEPTED. **Fix f63ece0d** (`varchar` sin
  límite en ambas columnas, entidad sin `length`, unit spec actualizado) + regresión permanente en
  `redemptions-1136.db.e2e-spec.ts` (key de 300 chars y device de 150 con promoción → ACCEPTED y
  fila con los valores completos; control sin promoción → ACCEPTED). Advisory aceptado:
  `source_sequence` queda `bigint` porque el DTO valida `@IsNumber()` y la secuencia es un contador
  POS que nunca se acerca al rango; se documenta acá como decisión. Re-verificación acotada del
  item 3 lanzada tras el fix.
- E6 (T6, observado por el padre tras la entrega del worker): vitest 97/97 (+4 skipped)
  `PromotionsList` 24, `PromotionForm` 73; `typecheck` limpio; Playwright live **7/7** re-corrido por el padre contra el
  rig `omnifood_rig_1136` (backend :3100 levantado para la corrida y detenido después; puerto libre).
  Superficies: `types/promotions.ts`, `features/promotions/{schema.ts,PromotionForm.tsx,PromotionsList.tsx,
  PromotionUsageReport.tsx,cap-label.ts}`, `hooks/use-promotions.ts` (`useRenewPromotionWindow`,
  `usePromotionUsage`), `e2e/promociones-redemptions-1136.live.spec.ts`. Desviación honesta: el worker
  escribió los tests nuevos después de la implementación (sin RED observado para S9/S10); se acepta
  porque la capa se valida en navegador vivo real y el baseline de 76 tests preexistentes sigue verde.
  Nota: el working tree tenía además cambios sin relación en `docs/nhilos/content/*` (trabajo de
  contenido de otra sesión) que NO se commitearon en esta slice.
- E5 (T5, observado por el padre tras la entrega del worker): backend `inbound-sync.service.spec.ts`
  82/82, `tsc --noEmit` limpio, eslint sin errores (1 warning preexistente de `any`); POS 385 tests en
  11 archivos verdes con `--concurrency=1` (engine 41, DAO ventana 5, migración ventana 4, mapper 45,
  sync 150, integración 20, sale_view_model 70, promotion_dao 9, migrations 27, applied codes 10,
  applied ids migration 4) y `flutter analyze` sin issues.
- E4 (T4, observado por el padre tras la entrega del worker): `reports-1136.db.e2e-spec.ts` 8/8;
  regresiones de promociones 42/42 (bearer 4, max-uses 8, usage-trace 11, redemptions 6, window 12);
  unit 168/168 (`invoices.service.spec` 110 + `modules/promotions` 58); `tsc --noEmit` limpio; eslint limpio
  en los 6 archivos tocados. Contrato: `GET /promotions/:id/usage?from=&to=&groupBy=` con
  `promotion`/`window`/`consumption`/`total_redemptions`/`buckets`/`redemptions` (límite 200, orden
  `redeemed_at DESC`), todo dentro de `runInTenantTransaction` y con 400 previo a la transacción.
- E3 (T3, observado por el padre tras la entrega del worker): `window-1136.db.e2e-spec.ts`
  12/12 sobre PostgreSQL migrado + rol `NOSUPERUSER NOBYPASSRLS` + HTTP real; regresiones de
  promociones 30/30; unit 160/160 (`invoices.service.spec` 110 + `modules/promotions` 50);
  migración unit 5/5 y db 1/1 (up+up idempotente, CHECK, down, replay); `tenant-rls-coverage` 5/5;
  `tsc --noEmit` limpio; eslint limpio en los 10 archivos tocados. Revisión del padre: el UPDATE
  con CASE conserva la rama acumulada `used_count + 1` con gate y la rama período re-derivada de la
  tabla; un período desconocido no matchea ninguna rama (falla cerrado).
- E1 (T1, observado por el padre): `1811800000000-CreatePromotionRedemptions.spec.ts` 6/6 (shape
  unitario: dos UNIQUE verbatim, FKs compuestos, RLS sólo select/insert, bracket lift/restore de
  `promotions`+`invoices` y lift parcial); `1811800000000-CreatePromotionRedemptions.db.spec.ts`
  1/1 sobre PostgreSQL real en schema aislado con rol `NOSUPERUSER NOBYPASSRLS`: up+up idempotente,
  `relrowsecurity`/`relforcerowsecurity` true, policies `['INSERT','SELECT']`, ambos UNIQUE rechazan
  duplicados (`uq_promotion_redemptions_tenant_invoice_promotion`,
  `uq_promotion_redemptions_tenant_idempotency_promotion`), FKs compuestos rechazan canje
  cross-tenant por ambos lados (`fk_promotion_redemptions_promotion`,
  `fk_promotion_redemptions_invoice`), rol runtime ve 0 filas sin binding y sólo las del tenant
  atado, INSERT forjado falla por RLS, UPDATE/DELETE afectan 0 filas (append-only), `down()` revierte
  tabla y UNIQUE de padres y `up()` es replayable; `tenant-rls-coverage.db.spec.ts` 5/5 con la entrada
  nueva del manifiesto; regresión `max-uses-947.db.e2e-spec.ts` 8/8 con la migración nueva en el
  schema; `tsc --noEmit` limpio; eslint limpio en los archivos tocados.

## PRs (cadena stacked-to-main, sin mergear — decisión del humano)

1. #1137 — `feat/1136-1-backend-redemptions` → `main` (T1+T2+T3) — https://github.com/netsky2-tech/omnifood-ni/pull/1137
2. #1138 — `feat/1136-2-usage-report` → `feat/1136-1-backend-redemptions` (T4) — https://github.com/netsky2-tech/omnifood-ni/pull/1138
3. #1139 — `feat/1136-3-pos-cap-window` → `feat/1136-2-usage-report` (T5) — https://github.com/netsky2-tech/omnifood-ni/pull/1139
4. #1140 — `feat/1136-4-dashboard-usage` → `feat/1136-3-pos-cap-window` (T6) — https://github.com/netsky2-tech/omnifood-ni/pull/1140
5. #1141 — `feat/1136-5-e2e-matrix` → `feat/1136-4-dashboard-usage` (fix `f63ece0d` + S23 `346a1b83` + este doc, `Closes #1136`) — https://github.com/netsky2-tech/omnifood-ni/pull/1141
