# Issue #956 — PostgreSQL error signatures against a versioned allowlist

Feature: `ci/956-db-error-allowlist`. `Admin Backend CI` stops trusting a green run: it extracts the
`ERROR:` signatures the Postgres container emitted, compares them against a reviewed allowlist, and
fails on undeclared signatures and on stale entries. Full logs are uploaded only when the job fails.

## Specs

- **S1**: «CI compara las firmas de error emitidas por PostgreSQL contra una **allowlist versionada** y **falla si aparece una firma nueva**.»
- **S2**: «Normalizar cada error: quitar UUIDs, números y prefijos de timestamp.» · «Clave estable: `kind + identificador` (tabla / constraint / función / texto de la guarda).»
- **S3**: «`test/db/expected-db-errors.json` con las firmas y una referencia (`file:line`) a la assertion que la produce.»
- **S4**: «Step nuevo después de `test:db` y `test:e2e`: - extrae las firmas del log del contenedor, - `diff` contra la allowlist, - falla con el listado de firmas no declaradas (y de las declaradas que ya no aparecen).» · «Regeneración con `--update` explícito, nunca automática.»
- **S5**: «Los logs completos se conservan y se suben **solo cuando el job falla**.»
- **S6 (criterios de aceptación)**: «Un run verde no muestra ningún `ERROR:` sin justificar.» · «Insertar un error nuevo en un test (sin declararlo) pone el job en rojo con un mensaje que nombra la firma.» · «Eliminar un test negativo deja la allowlist desactualizada y el job lo señala.» · «Los logs completos quedan como artifact cuando hay fallo.»

## Decisions

- **D1 — Cómo llega el log al script**: el log lo emite el contenedor `postgres` (stderr), no jest. Un
  step nuevo corre `docker logs "$POSTGRES_CONTAINER_ID" > postgres-container.log 2>&1` con
  `POSTGRES_CONTAINER_ID: ${{ job.services.postgres.id }}` e `if: always()`. El script
  (`apps/admin_backend/scripts/db-error-signatures.js`) lee ese archivo con `--log <file>` (o stdin).
  El par `--log`/`--manifest` es la costura de test: los tests alimentan logs reales guardados sin
  Docker ni Postgres.
- **D2 — Allowlist**: `apps/admin_backend/test/db/expected-db-errors.json` (ruta que nombra el issue),
  JSON con `postgresMajor` (parseado de la línea `starting PostgreSQL 15.x` del log), y
  `errors: [{ "signature": "...", "reference": "path:line" }]` ordenado por `signature`. Un
  `postgresMajor` distinto del log es un fallo de toolchain (misma idea que el pin de eslint/prettier
  del ratchet de lint). JSON malformado, entradas duplicadas o log ausente/vacío = fail-closed.
- **D3 — Normalización** (función pura `normalize(raw)`): una línea sólo cuenta como error de
  PostgreSQL si trae el prefijo de proceso por defecto (`%m [%p] `: `YYYY-MM-DD HH:MM:SS[.ms] TZ
  [pid] ERROR:`), buscado en cualquier punto de la línea — así funcionan tanto `docker logs` como el
  log descargado de GitHub y nunca se cuela una línea de aplicación (`code=PERSISTENCE_ERROR: …`) ni
  una continuación `STATEMENT:`/`DETAIL:`/`HINT:` con `ERROR:` dentro del SQL (L6). Luego: quitar
  códigos ANSI; cortar desde el marcador `ERROR:`; colapsar espacios; quitar el sufijo
  ` at character <n>`; reemplazar UUIDs por `<uuid>`;
  reemplazar números standalone (`(?<![A-Za-z_])[0-9]+(?![A-Za-z_])`) por `<n>` — un `\d+` ingenuo
  rompe identificadores como `ck_loyalty_tx_v2_shape_residual`; reemplazar literales `'...'` por
  `'<v>'`. Los prefijos de timestamp/Nivel/proceso (`2026-12-16 21:32:38.906 UTC [123]`) quedan
  fuera al cortar desde `ERROR:`. Líneas `STATEMENT:`/`DETAIL:`/`HINT:` se ignoran.
- **D4 — Clave estable `kind + identificador`** (clasificación con fallback):
  - `rls:<tabla>` para `new row violates row-level security policy for table "X"`;
    `rls_using:<tabla>` para la variante `(USING expression)`.
  - `check:<relación>.<constraint>` para `new row for relation "X" violates check constraint "C"`;
    `check_existing:<relación>.<constraint>` para `check constraint "C" of relation "X" is violated by some row`.
  - `unique:<constraint>`; `fk:<tabla>.<constraint>`; `fk_delete:<tabla>.<constraint>-><tabla>`.
  - `not_null:<relación>.<columna>`; `missing_relation:<nombre>`; `missing_column:<nombre>`;
    `missing_function:<nombre>`; `permission:<nombre>`;
    `invalid_input:uuid`; `invalid_input:enum`; `aborted_transaction`; `serialization_failure`.
  - Fallback `guard:<texto normalizado>` (cubre guardas append-only/immutability, `RAISE EXCEPTION`
    de migraciones y errores inyectados como `injected … failure` o `POISON: …`).
- **D5 — Semilla**: el manifiesto se siembra desde el log real del último run verde de `main`
  (`49908575149`, commit `57661abf`): **298 líneas `ERROR:` con prefijo de PostgreSQL, 158 textos
  distintos, 157 firmas** (las 2 líneas `ERROR:` restantes del log completo son de aplicación y se
  ignoran, L6). Las referencias `file:line` se derivan buscando en `test/`/`src/` la assertion
  (`\.toThrow(` / `.rejects`) que contiene el identificador o un fragmento normalizado (ventana de
  ±5 líneas); **93 resueltas / 64 `unresolved`**, que se reportan como tales y no se inventan.
- **D6 — Dónde corre el step**: al final del job `lint-and-test`, después de `Verify the schema builds
  from an empty database` (que ya está después de `test:db`, `migration:run:ts` y `test:e2e`), porque
  el log del contenedor cubre todos los steps previos. La subida del artifact va después, con
  `if: failure()` y `actions/upload-artifact@v4` (primer uso en el repo).
- **D8 — Entradas `optional`**: hay firmas legítimamente no deterministas (la familia que aceptan las
  aserciones `/serializ|concurrent update|40001|deadlock/i` de las pruebas de concurrencia de
  promociones: `serialization_failure`, `guard:could not serialize access due to concurrent update`,
  `guard:deadlock detected`). Una entrada con `"optional": true` se satisface aparezca o no en el
  log: su ausencia no es «obsoleta» y su presencia se acepta como cualquier declarada. Una firma no
  listada sigue fallando `UNDECLARED`; una entrada no-opcional ausente sigue fallando `STALE`.
  `--update` conserva las entradas `optional` ausentes (con su `reference`) para que regenerar en un
  run donde no ocurrió la carrera no borre la declaración.
- **D7 — `--update`**: explícito, nunca automático; reescribe `errors` y conserva las referencias
  existentes para las firmas que siguen apareciendo. El script de verificación nunca escribe.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`test/**/*.db.e2e-spec.ts`, `createMigrationBuiltSchemaFixture()`) | sí | la verificación real es el run de CI del PR: el step nuevo lee el log real del contenedor `postgres:15` tras `test:db` (109 suites) y `test:e2e` (108 suites) — ver `## Verification observed` |
| Owner Dashboard — navegador vivo | N/A | Sin cambios en la app ni en sus suites |
| POS — dispositivo físico S23 | N/A | Sin cambios en la app ni en sus suites |

## Tasks

- T1 — S2/S4: `apps/admin_backend/scripts/db-error-signatures.js` (normalize + classify + parse log
  `--log`/stdin + compare fail-closed en ambas direcciones + `--update` explícito) y el script npm
  `test:db-errors`. Route: worker. Commit: `1c135022`
- T2 — S3: `apps/admin_backend/test/db/expected-db-errors.json` sembrado desde el log real de
  `49908575149` (log disponible en `/tmp/main-run-956.log`) con referencias `file:line` derivadas y
  `postgresMajor: 15`. Route: worker. Commit: `687cc7f6`
- T3 — S4/S5: pasos de CI en `.github/workflows/admin-backend-ci.yml` (dump del log del contenedor,
  verificación, artifact con `if: failure()`) + aserciones de contrato en
  `apps/admin_backend/src/core/app/app.module.spec.ts`. Route: worker. Commit: `687cc7f6`
- T4 — S1/S2/S4/S6: tests de comportamiento del script (normalización, clasificación, drift, stale,
  log ausente, `--update`, resolución de referencias) — viven en
  `apps/admin_backend/src/core/app/db-error-signatures.spec.ts` (10 tests; el contrato script↔CI
  quedó en `app.module.spec.ts`). Route: worker. Commit: `1c135022`
- T5 — Verificación: corrida focal del script contra el log real, CI del PR (verde con el step nuevo y
  mutación roja con una firma nueva), verificador independiente (riesgo 5). Route: parent. Commit:
  pendiente de registrar en `## Verification observed`

## Slice boundaries

- **Slice 1** — `1c135022` (T1+T4): script + spec de comportamiento + script npm (≈1,020 líneas).
- **Slice 2** — `687cc7f6` (T2+T3): manifiesto sembrado (637 líneas, generado) + pasos de CI +
  aserciones de contrato (≈700 líneas).
- **Slice 3** — documentación (esta feature doc).

Declarado: el total ronda 3.9× el guard de ~400 líneas por commit. El script es una sola unidad de
comportamiento (normalizar + clasificar + comparar + derivar referencias), el manifiesto es data
generada por ese script (separarlo del script deja data muerta y el script sin su baseline), y los
pasos de CI no se pueden revisar sin el script y el manifiesto. No se tocó código de producción ni
tests existentes fuera de las aserciones de contrato.

## Verification observed

- `npx jest src/core/app/db-error-signatures.spec.ts src/core/app/app.module.spec.ts --runInBand` → exit 0, 2 suites / 42 tests.
- `node scripts/db-error-signatures.js --log /tmp/main-run-956.log` → exit 0: `OK: db error allowlist holds — 298 ERROR line(s), 158 distinct message(s), 157 signature(s), 157 declared, postgresMajor 15.`
- Camino rojo real (parent): copia del log con una línea `ERROR:` sintética añadida → exit 1, `FAIL: undeclared db error signature(s) — 1: UNDECLARED: guard:synthetic undeclared failure for parent proof (...)`, manifiesto sin cambios.
- `npx eslint src/core/app/db-error-signatures.spec.ts src/core/app/app.module.spec.ts` → exit 0 (0 errores, 0 warnings); `npx tsc --noEmit -p tsconfig.json` → exit 0; `npm run lint:ratchet` → exit 0 (`1363` archivos escaneados, mismo presupuesto 93/190/559).
- `--update` idempotente: segunda corrida reporta `0 resolved, 0 unresolved, 158 preserved` y el sha256 del manifiesto no cambia.
- CI del PR: ver L6.

## Log

- L1: "Perfecto, gracias. Ahora vamos por: #956,"
- L2: Issue #956 body (evidencia): run verde `39902471201` (6m42s, success) con «199 líneas `ERROR:`, 129 firmas distintas»; «El log aparece porque el step `Stop containers` vuelca los logs del contenedor Postgres, y `log_min_error_statement` (default) registra todo error».
- L3: Estado actual medido por el parent sobre el run verde de `main` `49908575149` (`57661abf`): **300 líneas `ERROR:`, 160 textos crudos distintos, 159 firmas normalizadas**; el contenedor arranca con `starting PostgreSQL 15.20 (Debian 15.20-1.pgdg13+1)`. Las líneas `ERROR:` vienen con ANSI (`[39m`) y con el prefijo de timestamp/pid de Postgres más el prefijo del log de GitHub.
- L4: Mapa del explorador: el workflow no tiene step `Stop containers` (es plumbing del runner que igual vuelca el log); pasos relevantes en `.github/workflows/admin-backend-ci.yml`: `:79` `Run DB-backed migration tests` (`npm run test:db`, `--runInBand`, 109 suites), `:88` `Run migrations for E2E database`, `:97` `Run E2E tests` (`npm run test:e2e`, `maxWorkers: 2`, 108 suites), `:115` `Verify the schema builds from an empty database`; ningùn `actions/upload-artifact` ni `if: failure()` en los 5 workflows; `paths` del workflow = `apps/admin_backend/**` + el propio workflow; patrón de contrato script↔CI en `src/core/app/app.module.spec.ts:135-161`; patrón de ratchet en dos direcciones y costura de test en `scripts/lint-ratchet.js`.
- L5 (worker T1–T4 + follow-up): la medición de firmas da **158**, no 159: la regla de números standalone de D3 colapsa el par `stock_before 4.0000 / stock_after 5.0000` y su gemelo invertido en una sola firma, y la variante ANSI/Nest de `cash_shift_sessions_pkey` en otra. Se mantiene D3 tal cual (la regla manda). Referencias: primera pasada 92 resueltas / 66 sin resolver; segunda pasada por fragmentos literales (`fragmentTerms`, fragmentos ≥ 12 caracteres partidos por `<n>`/`<uuid>`/`<v>`, aserción `toThrow`/`rejects` a ±5 líneas) sube a **96 resueltas / 62 unresolved**, sin inventar ninguna; el spec del propio checker queda excluido del escaneo (`SELF_SPEC_PATH`) para que no se resuelva contra su propio fixture.
- L6 (verificación real en CI): pendiente del run del PR; se registra acá con el conteo observado.
- L6 (verificador independiente + fix del blocker): el primer intento de verificación marcó **BLOCKER**: el parser cortaba desde `ERROR:` en cualquier línea, así que `code=PERSISTENCE_ERROR: invalid input value for enum type` (línea de la app, `Run unit tests` del log completo) entraba como `invalid_input:enum`; CI lee sólo `docker logs`, cuyo contenido real son 298 líneas y 157 firmas → el gate habría fallado `STALE: invalid_input:enum` en un run verde. Corregido: sólo se aceptan líneas con prefijo de proceso de PostgreSQL y nivel `ERROR` (ni `STATEMENT:`/`DETAIL:`/`HINT:` con `ERROR:` en el SQL, ni líneas de aplicación), `ASSERTION_RE` exige el token real de la assertion (`\.toThrow(` / `.rejects`, no la palabra "rejects" en el título del `it`) y el manifiesto se re-sembró con `--update`: **298 líneas / 158 mensajes distintos / 157 firmas**, 93 referencias resueltas / 64 `unresolved`; las 5 referencias que apuntaban a títulos `it(...)` ahora apuntan a las assertions reales (`ExplicitChangeLogActor.db.spec.ts:143`, `change-log-forensic-rls.db.e2e-spec.ts:399`, `promotions-rls.db.e2e-spec.ts:295`, `recipe-catalog-rls.db.e2e-spec.ts:491`, `users-rls.db.e2e-spec.ts:413`). Verificación del parent: jest focal 42/42, compare exit 0, camino rojo exit 1 nombrando la firma, eslint 0, tsc 0.
- L7 (CI real del PR #1154): run `49917441733` (`lint-and-test` 7m46s, `build` 1m8s, conformance, Cloudflare Pages y GitGuardian verdes) con el log vivo del contenedor: `OK: db error allowlist holds — 298 ERROR line(s), 158 distinct message(s), 157 signature(s), 157 declared, postgresMajor 15.` — las firmas del manifiesto coinciden exactamente con lo que emitió el contenedor `postgres:15` en el run. El run anterior (`49914992701`, manifiesto con el bug del parser) falló en el step nuevo con `FAIL: stale allowlist entry/entries — 1: / STALE: invalid_input:enum`, confirmando en CI la dirección «obsoleta» del gate.
- L8 (post-merge de #1154): el run de `main` `49920439923` falló en el step nuevo con `FAIL: stale allowlist entry/entries — 1: / STALE: serialization_failure`: esa firma (`could not serialize access due to read/write dependencies among transactions`) la emiten solo a veces las pruebas de concurrencia de promociones (`test/promotions/usage-trace-1132.db.e2e-spec.ts:648`, `test/promotions/max-uses-947.db.e2e-spec.ts:607`, cuyas aserciones aceptan la familia `/serializ|concurrent update|40001|deadlock/i`); en el run verde del PR apareció 1 vez y en el de `main` 0 (297 vs 298 líneas con prefijo PG). Corregido en la rama `fix/956-optional-db-error-signatures` con D8: `optional` en el manifiesto, `serialization_failure` marcada `optional`, y las otras dos firmas de la familia declaradas como `optional` con su `reference`; manifiesto 159 entradas / 3 opcionales. Verificado contra ambos logs reales (fallido y verde → exit 0), `UNDECLARED` y `STALE` no-opcional siguen en rojo, jest focal 44/44, eslint 0, tsc 0, `--update` idempotente.
