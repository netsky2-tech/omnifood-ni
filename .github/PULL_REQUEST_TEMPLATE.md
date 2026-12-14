Closes #<issue-number>

## Qué hace

<!-- 1-3 bullets: the observable change, not the file list. -->

## Matriz E2E real (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

Unit, component, in-memory or mocked specs NEVER fill a row. Each row needs the proving artifact
(test path + command + observed count), or `N/A` with a one-line reason, or `no` + the issue that
tracks it. A PR cannot claim "all green" with this table incomplete.

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`, `createMigrationBuiltSchemaFixture()`, rol `NOSUPERUSER NOBYPASSRLS`) | sí / no / N/A | |
| Owner Dashboard — navegador vivo contra backend + PostgreSQL reales (`e2e/*.live.spec.ts`, `playwright.live.config.ts`) | sí / no / N/A | |
| POS — dispositivo físico S23: instalación + taps reales de UI (`integration_test/*_s23_hardware_e2e_test.dart`) | sí / no / N/A | |

Justificación de cada fila en `no` o `N/A`:

## Cambios

| Archivo | Cambio |
| --- | --- |
| `path/to/file` | qué cambió |

## Pruebas

- [ ] Backend: comando + resultado (specs unitarios y `.db.e2e-spec.ts`)
- [ ] Owner Dashboard: `npx vitest run ...` y/o spec live de Playwright
- [ ] POS: `flutter test ...` y/o integration test en el S23
- [ ] `tsc --noEmit` / `flutter analyze` / lint sin errores

## Riesgo

`Risk: item N (motivo)` o `Risk: none` — ítems de AGENTS/gente: (1) datos o efectos irreversibles,
(2) seguridad, (3) contratos/ código compartido que otro comportamiento ya consume, (4) concurrencia,
(5) entrega o entorno, (6) ninguna prueba atraparía la regresión.

## Notas para revisión

<!-- Decisiones, límites, follow-ups fuera de alcance. -->
