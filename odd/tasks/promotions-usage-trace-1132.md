# Trazabilidad de uso para convenios customer/global — issue #1132 (opción B, followup de #947)

Feature: `promotions-usage-trace-1132`. Cierra la brecha D1 de #947: hoy `used_count` sólo se
incrementa para códigos portadores; los convenios `customer` y las promociones `global` aplican el
descuento y no dejan rastro, así que `max_uses` nunca los bloquea.

## Specs

- **S1** (opción B, verbatim de la issue #1132): «Agregar un campo opcional nuevo
  `appliedPromotionIds: string[]` (UUID) en `Invoice` y `SyncInvoiceDto`, **omitido cuando está
  vacío** (misma regla que `appliedPromotionCodes` para no mover el hash de los payloads ya
  receipted). El backend incrementa con el mismo `UPDATE` condicional pero por `id IN (…)` y
  tenant-scoped, sin filtro de `restriction_type`. Cubre cualquier promoción sin importar código ni
  alcance. No requiere migración.»
- **S2** (problema, verbatim): «Hoy `used_count` sólo se incrementa para códigos portadores
  (`restriction_type = 'bearer'`, #946/#947). Un convenio `restriction_type = 'customer'` o una
  promoción `global` aplican el descuento en el POS y **no dejan ningún rastro** en el backend, así
  que `max_uses` nunca bloquea esos convenios: el cupo sólo ata en el camino de canje con código
  presentado.»
- **S3** (motivación, verbatim): «Un convenio corporativo con una empresa permite hasta 50 descuentos
  por mes. Una vez alcanzado el cupo, el código deja de aplicarse hasta que el administrador lo
  renueve.»
- **S4** (DGI / hash, verbatim): «el campo nuevo de B debe omitirse del payload cuando está vacío;
  las ventas ya receipted conservan su hash y las nuevas lo calculan con el payload completo en ambos
  lados.»
- **S5** (offline, verbatim): «el POS sigue evaluando el cupo contra el espejo local de `used_count` y
  el backend sigue siendo la autoridad del tope (un sync con la promoción al tope no incrementa y la
  venta igual se acepta), igual que lo ya aceptado para bearer en #947.»
- **S6** (riesgo y verificación, verbatim): «toca el camino compartido de apply de ventas →
  `Risk: item 3` por AGENTS.md, con verificación independiente y pruebas reales por capa (backend
  HTTP + PostgreSQL, POS Floor + integración + dispositivo S23, y dashboard/navegador vivo si hay
  superficie de UI).»
- **S7** (selección del humano): se implementa **la opción B**; quedan fuera la A (por código) y la C
  (tabla `promotion_redemptions`).

## Decisiones de diseño (del padre, no requieren humano)

- D1: `appliedPromotionIds` lleva las promociones aplicadas con `restrictionType != 'bearer'`; los
  códigos portadores siguen viajando por `appliedPromotionCodes` (su camino #946/#947 queda igual).
  El backend además excluye del UPDATE por ids cualquier promoción ya alcanzada por el UPDATE por
  códigos de la misma factura, para que un cliente nuevo que mande ambas cosas no cuente doble.
- D2: el incremento por ids usa el mismo gate atómico `(max_uses IS NULL OR used_count < max_uses)`
  y la misma transacción SERIALIZABLE; una promoción en el tope no incrementa y la venta igual se
  acepta (S5).
- D3: **backend sin migración** (no hay columna nueva: sólo DTO + servicio). El POS **sí** lleva migración local SQLite 88→89 para persistir `applied_promotion_ids` en `invoices`, porque el payload de sync se arma desde las filas de SQLite (`sales_repository_impl.dart:691`) y sin la columna los ids se perderían antes de sincronizar.

## Tasks

- T1 — POS: campo `appliedPromotionIds` en `Invoice` (freezed + codegen), columna `applied_promotion_ids` + migración SQLite 88→89, poblado en `SaleViewModel` con las promociones aplicadas no-bearer, incluido en el payload de sync sólo cuando no está vacío. Specs: S1, S3. Route: worker. Commit: `7c1965ac`
- T2 — Backend: `SyncInvoiceDto.appliedPromotionIds` opcional + `UPDATE` condicional por ids tenant-scoped junto al de códigos, con exclusión anti-doble-conteo (sólo bearer) y gate de cupo. Specs: S1, S2, S4, S5. Route: worker. Commit: `838d7918`
- T3 — Pruebas reales por capa (backend e2e 11/11, POS Floor/integración, S23) y matriz E2E. Specs: S6. Route: inline. Commit: siguiente slice
- T4 — Verificación independiente (Risk: item 3 + item 4): S1/S2/S4/S5 MET; item 3 PASS; item 4 PASS; advisory de exclusión anti-doble-conteo corregido. Specs: S6. Route: verifier.
- T5 — Dispositivo físico S23 (harness + taps reales): 16/16 ALL_PASSED. Specs: S6. Route: inline. Commit: siguiente slice

## Slices de commit (rama `feat/1132-promotions-usage-trace`)

1. `838d7918` — backend: DTO + UPDATE por ids + e2e real (Risk: item 3, item 4).
2. `7c1965ac` — POS: Invoice + migración SQLite 88→89 + mapper + VM + tests (Risk: item 1, item 3).
3. Siguiente slice — harness S23 + este documento (sin código de producción).

Total ~1.500 líneas en 3 commits: la forma de entrega (PR única, cadena por slice o local) queda a decisión del humano.

## E2E matrix

| Layer | State | Proving artifact | Command / observed |
| --- | --- | --- | --- |
| Backend (real HTTP + PostgreSQL, rol `NOSUPERUSER NOBYPASSRLS`) | **yes** | `apps/admin_backend/test/promotions/usage-trace-1132.db.e2e-spec.ts` (11: incremento por id de convenio customer y global, tope, aislamiento por tenant, anti-doble-conteo, payload sin ids preservado, 400 inválido, replay, carrera por ids) · `invoices.service.spec.ts` (110) | `npx jest --config ./test/jest-e2e.json --runInBand test/promotions/usage-trace-1132.db.e2e-spec.ts` → **11/11**; regresiones `max-uses-947` **8/8** y `bearer-used-count` **4/4**; unit **110/110** |
| Owner Dashboard — navegador vivo | N/A | Sin superficie de UI en esta issue (el dashboard ya expone `max_uses` desde #947; aquí sólo cambia el payload de sync y el contador del backend). | — |
| POS (real Floor SQLite + engine + ViewModel real) | **yes** | `test/data/mappers/sales_mapper_applied_codes_test.dart` (10) · `test/data/database/applied_promotion_ids_migration_test.dart` (4) · `test/presentation/features/sales/promotions_integration_flow_test.dart` (17) · `test/data/database/migrations_test.dart` (27) · `test/data/repositories/sales/sales_repository_impl_test.dart` (#548 3, wire payloadHash 1) · `sales_mapper_test.dart` (42) · `sale_view_model_test.dart` (70) | `flutter test <archivo> --concurrency=1` → todos en verde; `flutter analyze` limpio (6 lints preexistentes en `app_database.g.dart`) |
| POS dispositivo físico (S23, taps reales) | **yes** | `apps/pos_app/integration_test/promotions_usage_trace_1132_s23_hardware_e2e_test.dart` | `flutter build apk --debug -t <spec>` + `adb install -r` + `am start` + `adb logcat -d \| grep E2E-1132` → **16/16 [PASS]**, `[E2E-1132][RESULT] ALL_PASSED`, 0 FlutterErrors (S23 SM-S918B) |

## Log

- L1: "Pasemos a implementar el followup, con la opcion B recomendada que mencionas"
- L2 (cuerpo de la issue #1132, verbatim): «## Problema / resultado esperado — Hoy `used_count` sólo se incrementa para códigos portadores (`restriction_type = 'bearer'`, #946/#947). Un convenio `restriction_type = 'customer'` o una promoción `global` aplican el descuento en el POS y no dejan ningún rastro en el backend, así que `max_uses` nunca bloquea esos convenios: el cupo sólo ata en el camino de canje con código presentado. Esta issue cierra esa brecha declarada en #947. ## Ejemplo de motivación — Un convenio corporativo con una empresa permite hasta 50 descuentos por mes. Una vez alcanzado el cupo, el código deja de aplicarse hasta que el administrador lo renueve. ... ### B — recomendada, por id — Agregar un campo opcional nuevo `appliedPromotionIds: string[]` (UUID) en `Invoice` y `SyncInvoiceDto`, omitido cuando está vacío (misma regla que `appliedPromotionCodes` para no mover el hash de los payloads ya receipted). El backend incrementa con el mismo `UPDATE` condicional pero por `id IN (…)` y tenant-scoped, sin filtro de `restriction_type`. Cubre cualquier promoción sin importar código ni alcance. No requiere migración.»
- D1..D3 (ver «Decisiones de diseño»).

- E1 (backend, observado por el padre): `usage-trace-1132.db.e2e-spec.ts` 11/11 (incluye la carrera por ids, los probes del verifier y el caso del advisory corregido); regresiones `max-uses-947` 8/8 y `bearer-used-count` 4/4; unit `invoices.service.spec.ts` 110/110.
- E2 (POS, observado por el padre): mapper 10/10 (con el pin de bytes del payload legado), migración 4/4, flujo de integración 17/17, `migrations_test` 27/27.
- E3 (verificación independiente): S1/S2/S4/S5 MET; item 3 PASS; item 4 PASS; hash baseline vs candidato idéntico para payloads sin ids (`[]` sí cambia el hash, por eso la omisión importa); mutación de `toSyncJson` emitido siempre → mapper test falla. Advisory no bloqueante: la exclusión anti-doble-conteo excluía por `code` cualquier promo, incluidas customer con código → corregido a `restriction_type IS DISTINCT FROM 'bearer' OR code IS NULL OR code NOT IN (codes)` y con test propio.
- E4 (S23, observado por el padre): primera corrida frenó en `processSale` con `FiscalExchangeRateUnconfiguredError` (el terminal de prueba no tenía tasa comercial); se agregó al seed del harness la config fiscal (`commercial_exchange_rate` 36.50, `bcn_official_exchange_rate` 36.6241, serie DGI, régimen) y la corrida final dio 16/16 `[PASS]` con `[E2E-1132][RESULT] ALL_PASSED` y 0 FlutterErrors: promo global 20% aplicada sin código ni cliente, bearer por código, factura con `appliedPromotionIds=[promo-glob-1132]` y `appliedPromotionCodes=[PORTADOR1132]`, payload con ambas keys y payload sin promos que omite las dos.
