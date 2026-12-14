# Real E2E for the bearer promotion scope — issue #946 (verification debt)

Feature: `test/e2e-real-bearer-946`. Closes the real-layer gap left by #946 (`5b29d677`,
`eee5a5a4`): the backend was covered with real HTTP + PostgreSQL specs, but the Owner Dashboard
live browser layer and the POS physical-device layer were not.

## Specs

- **S1**: «Real Zero-Mock E2E (Mandatory for every `feat:` — 100% layer coverage)»: backend real HTTP +
  PostgreSQL, POS real local SQLite + **physical device installation with real UI taps**, and
  Owner Dashboard **real live-browser verification** against a running backend + PostgreSQL
  («never mocks alone»).
- **S2**: #946 observable behaviour on the real layers: «Un comercio lanza una campaña "20% de descuento
  con el código VERANO25". Cualquier persona que presente el código en caja obtiene el descuento,
  independientemente de si tiene cuenta registrada en el sistema.»
- **S3** (rechazos reales): bearer sin código → 400 con el mensaje de coherencia; bearer con
  `target_customer_id` → 400; en la UI el formulario bloquea el envío antes de llamar al backend.

## E2E matrix

| Layer | #946 state | Where | Covered |
| --- | --- | --- | --- |
| Backend (real HTTP + PostgreSQL, rol `NOSUPERUSER NOBYPASSRLS`) | ✅ already merged with #946 | `apps/admin_backend/test/promotions/bearer-used-count.db.e2e-spec.ts` (4), `promotions-rls.db.e2e-spec.ts` (12) | yes |
| Owner Dashboard (live browser, real backend + Postgres) | ⚠️ missing at #946 merge | `apps/owner_dashboard/e2e/promociones-bearer-946.live.spec.ts` | yes — 5/5 |
| POS (physical S23 device, real Floor SQLite, real taps) | ⚠️ missing at #946 merge | pending — blocked on the device exposing ADB | **no — pending** |

## Tasks

- T1 — Dashboard live spec: real browser, real backend on :3100, real PostgreSQL, seeded fixture tenant. Specs: S1, S2, S3. Route: inline. Commit: pending
- T2 — POS device spec on the S23 (install + real taps on the cart code entry + 20% discount with no customer + error for an unknown code). Specs: S1, S2. Route: worker. Commit: pending — **blocked**: Windows sees the phone as MTP/modem but not the ADB interface (`adb devices` / `adb mdns` empty), so the device must enable USB debugging and accept the RSA prompt.

## Log

- L1: "En el PR mergeado y este followup, estamos incluyendo E2E real tanto web como POS? Si es necesario conectar el dispositivo móvil me avisas para que pueads hacer todas las pruebas"
- L2: "Listo, S23 Conectadi, procede. Y segun los lineamientos del proyecto están requeridas este tpo de pruebas, por que no las habias hecho? No están bien descritas en los archivos que lee el agente?"
