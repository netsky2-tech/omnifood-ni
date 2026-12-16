# Issue #499 residue — the fixture lease does not serialize fixture-vs-fixture DDL

Feature: `fix/499-e2e-fixture-lease-residue`. `test:e2e` stays parallel, but no parallel suite can
write the shared catalog rows another suite is writing, and the worker count stays inside the
WSL2 memory cap.

## Specs

- **S1**: El teardown del fixture de esquema por migraciones no debe escribir en un catálogo compartido: `dropAll` (`apps/admin_backend/test/support/migration-built-schema.helper.ts:307-318`) deja de ejecutar `REVOKE CONNECT ON DATABASE "<db>" FROM "<role>"` porque el helper nunca otorga CONNECT (CONNECT viene de PUBLIC, `:365-367`), de modo que `tuple concurrently updated` ya no puede originarse en `dropAll` por dos teardowns en paralelo.
- **S2**: `CREATE EXTENSION IF NOT EXISTS "uuid-ossp"` (`:360`) deja de correr sin serialización: se ejecuta bajo un lock exclusivo (clave propia del lease) para que dos suites no compitan por crear la extensión en una base nueva.
- **S3**: Los helpers de test que hacen DDL de roles/esquemas fuera del lease participan del mismo protocolo: `test/support/rls-test-shape.helper.ts` (`createRlsTestRole`/`dropRlsTestRole`, `:94-110`), `test/support/entitlements-fixture.ts` (`:122`/`:164`) y `test/inventory/sync-down-contract.db.e2e-spec.ts:290-291`.
- **S4**: `npm run test:e2e` queda con tope de workers (`maxWorkers: 2` en `test/jest-e2e.json`, igual que la config unitaria) para no cruzar el cap de memoria de 12 GiB en WSL2 (AGENTS.md, `docs/devex/wsl2-memory-limits.md`).
- **S5**: El e2e sigue corriendo en paralelo: no se reintroduce `--runInBand` en `test:e2e` ni en el paso `Run E2E tests` de `.github/workflows/admin-backend-ci.yml`.

## Verbatim decisions

- L2 (ask_user_choice): "Fix completo ahora" — «Rama nueva + PR con los cuatro puntos: quitar REVOKE, serializar CREATE EXTENSION, lease en helpers sin lock y maxWorkers en test:e2e».

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`test/**/*.db.e2e-spec.ts`, `createMigrationBuiltSchemaFixture()`) | sí | `npx jest --config ./test/jest-e2e.json test/support/migration-built-schema-lease.e2e-spec.ts test/audit/audit-logs-read-rls.db.e2e-spec.ts test/inventory/sync-down-contract.db.e2e-spec.ts test/loyalty/customer-loyalty-rls.db.e2e-spec.ts` → 4 suites / 28 tests passed (paralelo, `maxWorkers: 2`); `test/support/migration-built-schema-lease.e2e-spec.ts` aislado → 1 suite / 1 test passed; `test/promotions/promotions.e2e-spec.ts` → 1 suite / 5 tests; `test/inventory/kardex-regularization-tenant-binding.db.e2e-spec.ts` + `test/inventory/count-session-tenant-binding.db.e2e-spec.ts` → 2 suites / 10 tests |
| Owner Dashboard — navegador vivo | N/A | Sin superficie de dashboard |
| POS — dispositivo físico S23 | N/A | Sin superficie POS |

## Verification observed

- RED del test de regresión (código sin el fix): `npx jest --config ./test/jest-e2e.json test/support/migration-built-schema-lease.e2e-spec.ts` → 1 failed (`Expected "1620161", Received "1620197"` en `xmin` de la fila de `pg_database`). GREEN tras el fix: 1 passed.
- `npx eslint` sobre los 6 archivos tocados → 0 errores, 11 warnings preexistentes de `sync-down-contract.db.e2e-spec.ts` (mismo presupuesto del manifiesto).
- `npx tsc --noEmit -p tsconfig.json` → exit 0.
- `npm run lint:ratchet` → exit 0 (ver L8).
- S5: `git diff .github/workflows/admin-backend-ci.yml apps/admin_backend/package.json` vacío; `test:e2e` sigue `jest --config ./test/jest-e2e.json`, sin `--runInBand`.

## Tasks

- T1 — S1: quitar el `REVOKE CONNECT` defensivo de `dropAll` (y revisar el de `staleCleanup`, `:291`, que corre bajo lock exclusivo) + test de regresión. Route: worker. Commit: `173d8273`
- T2 — S2: serializar `CREATE EXTENSION IF NOT EXISTS "uuid-ossp"` bajo lock exclusivo de clave propia. Route: worker. Commit: `173d8273` + hardening en el commit siguiente (lock en `lockAdmin`, ver L9)
- T3 — S3: lease compartido en `rls-test-shape.helper.ts`, `entitlements-fixture.ts` y el teardown de `sync-down-contract.db.e2e-spec.ts`. Route: worker. Commit: `173d8273`
- T4 — S4: `maxWorkers: 2` en `test/jest-e2e.json`. Route: worker. Commit: `173d8273`
- T5 — S5: confirmar que `test:e2e` y el workflow siguen en paralelo; evidencia en la doc. Route: inline. Commit: the documentation slice of this branch — `git log -1 -- odd/tasks/issue-499-e2e-fixture-lease-residue.md`

## Log

- L1: "Revisemoslo ese flaje entonces, para ver que no queden residuos de algo qeu una issue daba por eliminado"
- L3 (explorer map, read-only): el lease de #499/#1143 es un advisory lock de sesión `(955,1)`: **shared** por fixture viva (`migration-built-schema.helper.ts:213-218`) desde antes del `CREATE SCHEMA` hasta después de `dropAll` (`:543` → `:549`), y **exclusivo** solo para `staleCleanup` (`:199`, `:343-350`). Dos fixtures vivas son *shared* entre sí, así que su DDL de teardown corre concurrente.
- L4 (root cause confirmado en código): `dropAll` (`:307-318`) ejecuta `REVOKE CONNECT ON DATABASE "<db>" FROM "<role>"` tres veces por fixture sobre la MISMA fila de `pg_database`; el grant nunca existió (`:365-367` "CONNECT is PUBLIC by default; an explicit grant would create a pg_shdepend entry ... that blocks DROP ROLE") y `DROP ROLE` después reescribe la misma fila para quitar la entrada negativa. Dos `afterAll` en paralelo → `tuple concurrently updated` exactamente en `dropAll` desde `close`. El `REVOKE` viene de `cc711812` (era previa al lease).
- L5 (evidencia de CI): run `49881610092` (PR #1151, commit `44705765`): `Fail audit/audit-logs-read-rls.db.e2e-spec.ts — Test suite failed to run — QueryFailedError: tuple concurrently updated at dropAll (support/migration-built-schema.helper.ts:312:9) at Object.close (:543:9) at Object.<anonymous> (audit/audit-logs-read-rls.db.e2e-spec.ts:238:18)`; `Test Suites: 1 failed, 106 passed, 107 total`, `Tests: 860 passed, 860 total` (falló el teardown, no una aserción). Rerun: verde. En `main`, los últimos 20 runs de `Admin Backend CI` están en verde (20/20): la carrera es rara pero real.
- L6 (gaps adicionales mapeados): `CREATE EXTENSION IF NOT EXISTS "uuid-ossp"` (`:360`) bajo lock *shared* (documentado como carrera en `odd/tasks/issue-493-systemic-rls-coverage.md:150-151`); helpers sin lease alguno (`rls-test-shape.helper.ts:94-110`, `entitlements-fixture.ts:122/164`, `sync-down-contract.db.e2e-spec.ts:290-291`); `test/jest-e2e.json` sin `maxWorkers` y `test:e2e` sin `--runInBand` (`package.json:31`), a diferencia de la config unitaria que fija `maxWorkers: 2` (`package.json:98`).
- L7 (worker, T1–T4): probado en PostgreSQL 16 que un `REVOKE` no-op igual sube el `xmin` de la fila compartida de `pg_database` (1620158→1620161) y que `DROP ROLE` de un rol sin grants no la toca. Decisiones: (a) el `REVOKE` de `staleCleanup` (`:295`) **se queda**: corre bajo el lease exclusivo `(955,1)`, nunca es concurrente con otro teardown, y sirve a roles legacy que sí tienen grant CONNECT (sin él `DROP ROLE` falla con "privileges for database"); (b) `CREATE EXTENSION` se serializa con lock exclusivo de sesión sobre la clave propia `(955,2)` dentro de `admin.transaction`, con unlock en `finally` (fail-closed, sin deadlock con el try-lock no bloqueante de `staleCleanup`); (c) el protocolo del lease vive ahora en un solo módulo `test/support/migbuilt-lease.ts` (`withSharedLease` sobre una conexión dedicada de vida corta) que reusan `rls-test-shape.helper.ts`, `entitlements-fixture.ts` y el teardown de `sync-down-contract.db.e2e-spec.ts`, sin cambiar firmas públicas; (d) `isAlreadyGone` se elimina del helper (quedó sin uso).
- L8 (parent, hardening del tripwire): la medición de `xmin`/`datacl` del test de regresión corre sosteniendo el lease *shared* `(955,1)`, así el único `REVOKE` que queda (`staleCleanup`, exclusivo) no puede intercalarse y dar un falso positivo en paralelo; y se corrigió el formato prettier del spec nuevo (`npx eslint --fix` sobre ese archivo).
- L9 (verificador independiente + hardening de S2): veredicto S1–S5 *met*, sin regresiones ni fugas (`migbuilt_%` schemas/roles = 0, advisory locks = 0 tras las corridas focales). Advisory de S2: el unlock en `finally` corría dentro de la misma transacción que el `CREATE EXTENSION`, así que una transacción abortada reemplazaba el error real por `current transaction is aborted, commands ignored until end of transaction block` y la clave `(955,2)` quedaba retenida hasta destruir la sesión. Corregido: el lock exclusivo `(955,2)` se toma y libera en la sesión pineada `lockAdmin` (otra conexión) y solo el DDL corre en `admin.transaction`; re-verificado con eslint 0, `tsc` 0, 3 suites / 18 tests y ratchet verde.
