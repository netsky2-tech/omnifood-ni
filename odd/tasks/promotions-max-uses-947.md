# Límite de usos (`max_uses` / `used_count`) en convenios — issue #947 (etapa 4)

Feature: `promotions-max-uses-947`. Permite fijar un cupo máximo de usos por convenio/promoción,
bloquear su aplicación cuando el cupo se agota y mantener el incremento de `used_count` atómico en
el backend.

## Specs

- **S1** (resultado esperado): «Permitir configurar un número máximo de usos (`max_uses`) para un
  convenio/promoción y bloquear su aplicación una vez agotado (`used_count >= max_uses`). Hoy el MVP
  registra `used_count` pero no impide usos ilimitados.»
- **S2** (motivación, texto verbatim de la issue): «Un convenio corporativo con una empresa permite
  hasta 50 descuentos por mes. Una vez alcanzado el cupo, el código deja de aplicarse hasta que el
  administrador lo renueve.»
- **S3** (comportamiento esperado — campo): «Campo `max_uses` en `Promotion` (nullable; null =
  ilimitado).»
- **S4** (comportamiento esperado — validación): «Validación en backend y POS engine: si `max_uses`
  está definido y `used_count >= max_uses`, la promoción no aplica.»
- **S5** (comportamiento esperado — atomicidad): «Incremento atómico de `used_count` al aplicar el
  convenio (evitar race conditions en sincronización offline).»
- **S6** (comportamiento actual a superar): «`Promotion.used_count` existe en el modelo pero no hay
  validación que lo compare contra `max_uses` ni que bloquee la aplicación al agotarse.»
- **S7** (entorno nombrado por la issue):

  ```
  - Backend: `apps/admin_backend/src/modules/promotions/entities/promotion.entity.ts`, `services/promotions.service.ts`
  - POS: `apps/pos_app/lib/domain/services/sales/promotions_engine.dart`
  ```

- **S8** (compuerta de cierre, AGENTS.md): «Every feature ships with the three layers above covered,
  or with the missing layer declared» / «A task whose layer is `no` is NOT done: it stays open, and
  the gap is named in the report — never omitted.»

## Alcance declarado (no ampliado)

- `used_count` se incrementa hoy **sólo** para códigos portadores (`restriction_type = 'bearer'`,
  #946). Esta issue agrega el cupo y el gate atómico sobre ese camino; **no** cambia el contrato de
  `appliedPromotionCodes` del payload de venta ni agrega trazabilidad de uso para convenios
  `customer`/`global`. Esa brecha queda declarada, no silenciada.
- El POS evalúa el cupo con el espejo local de `used_count` (puede estar desactualizado offline); la
  autoridad del tope es el `UPDATE` condicional del backend en la sincronización.

## E2E matrix

| Layer | State | Proving artifact | Command / observed |
| --- | --- | --- | --- |
| Backend (real HTTP + PostgreSQL, rol `NOSUPERUSER NOBYPASSRLS`) | **yes** | `apps/admin_backend/test/promotions/max-uses-947.db.e2e-spec.ts` (8) · `promotions.service.spec.ts` (45) · `1811700000000-AddMaxUsesToPromotions.spec.ts` (4) · `inbound-sync.service.spec.ts` (80) | `npx jest --config ./test/jest-e2e.json --runInBand test/promotions/max-uses-947.db.e2e-spec.ts` → **8/8**; regresión `bearer-used-count.db.e2e-spec.ts` → **4/4**; unit → **134/134** |
| Owner Dashboard — componente | **yes** | `apps/owner_dashboard/src/features/promotions/PromotionForm.test.tsx` | `npx vitest run src/features/promotions` → **76 passed / 4 skipped**, `npm run typecheck` limpio |
| Owner Dashboard — navegador vivo (backend :3100 + PostgreSQL real + dashboard :5174) | **yes** | `apps/owner_dashboard/e2e/promociones-max-uses-947.live.spec.ts` | `NHILOS_LIVE_E2E=1 NHILOS_LIVE_BASE=http://pilot-cafe---pruebas.localhost:5174 NHILOS_LIVE_API=http://127.0.0.1:3100 NHILOS_LIVE_EMAIL=sofia@omnifood.ni NHILOS_LIVE_PASSWORD=password123 npx playwright test -c playwright.live.config.ts e2e/promociones-max-uses-947.live.spec.ts` → **4/4 passed (10.5s)** |
| POS (real Floor SQLite + engine + ViewModel real) | **yes** | `test/domain/services/sales/promotions_engine_test.dart` (32) · `test/data/daos/sales/promotion_dao_test.dart` (9) · `test/data/database/migrations_test.dart` (27) · `test/presentation/features/sales/promotions_integration_flow_test.dart` (14) · `test/data/services/sync_service_test.dart` (150) | `flutter test <file> --concurrency=1` → todo en verde; `flutter analyze` limpio |
| POS dispositivo físico (S23, taps reales) | **yes** | `apps/pos_app/integration_test/promotions_max_uses_947_s23_hardware_e2e_test.dart` | `flutter build apk --debug -t <spec>`, `adb install -r`, `am start`, `adb logcat -d \| grep E2E-947` → **16/16 [PASS], `[E2E-947][RESULT] ALL_PASSED`, 0 FlutterErrors** |

## Tasks

- T1 — Backend: campo `max_uses` nullable en `Promotion`, DTOs de create/update (`@IsOptional` `@IsInt` `@Min(1)`, null = ilimitado), migración PG idempotente + spec, y delta de sync saliente con `maxUses`. Specs: S3, S7. Route: worker. Commit: `be2a99a6`
- T2 — Backend: gate atómico del incremento de `used_count` (`recordBearerPromotionRedemptions`: `AND (max_uses IS NULL OR used_count < max_uses)`) con preservación del comportamiento ilimitado y prueba de concurrencia real. Specs: S4, S5, S6. Route: worker. Commit: `770be397`
  - Risk: item 1 (migración) en T1 y item 3 (camino compartido de apply de ventas) en T2 — cada uno en su propio commit para revisión nativa aislada.
- T3 — POS: espejo de `max_uses` (modelo freezed, entidad Floor, migración local 87→88, `SalesMapper`, parseo del delta de sync) y bloqueo en el engine (`validateCode` con rechazo `usageLimitReached`, `evaluate` excluye la promoción en los tres alcances) + copy de UI del rechazo. Specs: S1, S3, S4, S7. Route: worker. Commit: siguiente slice
- T4 — Owner Dashboard: `max_uses` en tipos, zod y formulario de convenio (nullable = ilimitado, 0/negativos rechazados, pista de consumo). Specs: S1, S2, S3. Route: worker. Commit: siguiente slice
- T5 — Pruebas reales por capa y matriz E2E actualizada con conteos observados. Specs: S8. Route: inline. Commit: último slice
- T6 — Verificación independiente (`gentle-ai-verify`): S3/S4/S5 MET; item 1 (migraciones) PASS; item 3 (camino compartido) PASS; sin hallazgos. Specs: S3, S4, S5, S8. Route: verifier.
- T7 — Dispositivo físico S23: APK de integración + taps reales. Specs: S8. Route: inline. Commit: último slice

## Slices de commit (rama `feat/947-promotions-max-uses`)

1. `be2a99a6` — backend campo + migración PG + delta de sync (Risk: item 1).
2. `770be397` — backend gate atómico + e2e real (Risk: item 3).
3. POS espejo + gate + tests + codegen (Risk: item 1, migración SQLite local).
4. Dashboard tipos + zod + formulario + tests (Risk: none; `types/promotions.ts` aditivo).
5. E2E reales (live Playwright + harness S23) + este documento.

Total ~2.400 líneas cambiadas en 5 commits: supera la rebanada de ~400 líneas por PR, así que la
forma de entrega (PR único con matriz E2E, o PRs encadenados por slice) queda a decisión del humano.

## Log

- L1: "Vamos con #947, de la etapa 4 de issues"
- L2 (cuerpo de la issue #947, fuente de la verdad de la feature):
  «## Problema / resultado esperado — Permitir configurar un número máximo de usos (`max_uses`) para un convenio/promoción y bloquear su aplicación una vez agotado (`used_count >= max_uses`). Hoy el MVP registra `used_count` pero no impide usos ilimitados. ## Ejemplo de motivación — Un convenio corporativo con una empresa permite hasta 50 descuentos por mes. Una vez alcanzado el cupo, el código deja de aplicarse hasta que el administrador lo renueve. ## Comportamiento actual — `Promotion.used_count` existe en el modelo pero no hay validación que lo compare contra `max_uses` ni que bloquee la aplicación al agotarse. ## Comportamiento esperado — Campo `max_uses` en `Promotion` (nullable; null = ilimitado). Validación en backend y POS engine: si `max_uses` está definido y `used_count >= max_uses`, la promoción no aplica. Incremento atómico de `used_count` al aplicar el convenio (evitar race conditions en sincronización offline). ## Alternativas — Control manual por el dueño desde el dashboard (desactivar el convenio cuando se agote el cupo).»
- D1 (decisión técnica, no requiere humano): se implementa el cupo sobre el camino de canje existente
  (`bearer` + `appliedPromotionCodes`); no se cambia el contrato del payload de venta ni se agrega
  trazabilidad de uso a convenios `customer`/`global`. Brecha declarada en «Alcance declarado».
- D2: el formulario del Owner Dashboard expone `max_uses` porque sin superficie de configuración el
  dueño no puede fijar el cupo que pide S1/S2 (fila dashboard de la matriz no podría ser `yes`).
- D3 (superficie ampliada por el padre): el writer del POS necesitaba `apps/pos_app/lib/data/mappers/sales_mapper.dart`,
  el único puente entidad↔dominio; se autorizó y el cambio quedó en el slice 3.
- E1 (backend, observado por el padre): e2e real 8/8 (`max-uses-947`) + 4/4 regresión (`bearer-used-count`);
  unit 134/134. El runner correcto es `npx jest --config ./test/jest-e2e.json --runInBand <spec>`
  (`test:db` usa `jest-db.json` con `rootDir: ../src` y no selecciona `test/**/*.db.e2e-spec.ts`).
- E2 (verify independiente): sin hallazgos; primera corrida de sus probes tocó el workspace (git status
  sin cambios) y cache ignorado; los resultados reportados son de su re-corrida aislada.
- E3 (POS, observado por el padre): engine 32/32, dao 9/9, migraciones 27/27, flujo de integración 14/14;
  `flutter analyze` sin issues.
- E4 (dashboard, observado por el padre): vitest 76 passed / 4 skipped; `typecheck` limpio.
- E5 (navegador vivo, observado por el padre): rig DB propia `omnifood_rig_947` creada con `CREATE DATABASE`,
  migrada (incluida `1811700000000`) y sembrada con `npm run seed:test`; el seed exige
  `LICENSE_SIGNING_PRIVATE_KEY_PEM` (se generó una clave efímera en `/tmp`), el tenant sembrado es
  `pilot-cafe---pruebas` (no `pilot-caf-…`) y su `tenant_subscription` faltaba, así que la UI mostraba
  «Función no disponible en su plan actual»: se insertó una suscripción `PRO`/`active` en esa DB de rig.
  Con eso: E2E-947-01 pasó; E2E-947-02 falló porque el test 2 no volvía a loguearse (cada test tiene
  contexto de navegador nuevo) → se agregó `performLogin(page)` y quedó **4/4 passed (10.5s)**.
- E6 (S23, observado por el padre): `flutter build apk --debug -t integration_test/promotions_max_uses_947_s23_hardware_e2e_test.dart`
  (70.8s), `adb install -r`, `am start -n com.nhilos.pos_app/.MainActivity`, logcat filtrado:
  16/16 `[PASS]`, copy exacto «El código «AGOTADO2» agotó su cupo de usos», cupo 49<50 aplica C$24.00,
  `max_uses` null sigue aplicando con `used_count` 999, `[E2E-947][RESULT] ALL_PASSED`, 0 FlutterErrors.
