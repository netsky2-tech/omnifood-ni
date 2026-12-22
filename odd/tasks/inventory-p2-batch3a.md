# Inventory P2 Batch 3A — Web Ops, UoM Flexibility & Resale Packaging

Feature: `feat/inventory-p2-batch3a`. Unblocks web-based shrinkage, physical count sessions (with R-05 printable signed PDF), initial stock / manual adjustments, friendly UoM rounding (`0.5%`) + opt-in density conversions (`mass ↔ volume`), and resale (`SIMPLE` + `DIRECT_STOCK`) packaging (`caja → unidad`).

Scope split (user decision):
- **Batch 3A (this PR)**: Web operations for shrinkage/counts/initial stock + UoM flexibility/density + resale `caja → unidad`.
- **Batch 3B (next PR)**: Warehouse transfers + POS inbound sync stock protection + POS local FEFO batch deduction + POS→cloud supplier sync.

## Specs

- **S1**: Web operations for shrinkage (`POST /inventory/shrinkage/manual`), physical count sessions (`POST /inventory/count-sessions/manual`), and initial stock / manual adjustments (`POST /inventory/adjustments/manual`) authorized for `OWNER`/`MANAGER` under `inventory.retail` without changing POS `SyncTransportGuard` routes.
- **S2**: Friendly UoM anchor tolerance (`0.5%` relative, so `454` for `lb -> g` passes while `460` still fails) + opt-in `allowDensityConversion` for `mass ↔ volume` conversions.
- **S3**: Resale (`SIMPLE` + `DIRECT_STOCK`) products accept optional `purchaseUom` + `conversionFactor` (`caja → unidad`), hydrated on product reads and propagated to backing `PRODUCT_RESALE` insumos.
- **S4**: Complete Owner Dashboard UI flows for all 3 operations (accessible from both populated and empty states), density toggle on insumo form, and resale packaging on product form.

## Normative compliance (`docs/inventario_marco_normativo.md`)

- **R-01** (Ley 822 art. 44 — lower of cost or market): `INITIAL_STOCK` and `MANUAL_IN` enforce `unitCostNio >= 0`, apply safe CPP (`P0-3` rule: never divide by zero or average negative debt), and write complete kardex entries (`unitCostNio`, `totalCostNio`, `averageCostAfterNio`).
- **R-05** (Reglamento Ley 822 art. 33 — annual physical inventory signed & dated per page): Web-authored count sessions reuse `CountSessionService.persistSessionDocument()` to freeze `insumoName`, `uom`, and `theoreticalQuantity` at count time, and immediately expose the signed per-page PDF via `GET /inventory/reports/count-sessions/:id/printable-list`.
- **R-06** (Reglamento Ley 822 art. 33 — records & periodic counts available for DGI): Persisted count sessions and adjustments are queryable in Managua local time (`-06:00`) and immutable in `inventory_kardex`.

## Real bugs caught and fixed during E2E & visual QA

1. **`CountSessionPrintableService.parseBoundaryDate` UTC bug**: `YYYY-MM-DD` filters converted to `T00:00:00.000Z` / `T23:59:59.999Z`, hiding any count session created after 18:00 America/Managua (`UTC-6`) from today's dashboard list. Fixed to use `-06:00`.
2. **`insumos-tab.tsx` modal vertical overflow**: The `"Nuevo Insumo de Materia Prima"` dialog lacked `max-h-[90vh] overflow-y-auto`, clipping the footer buttons when the error banner or density toggle was visible. Added `max-h-[90vh] overflow-y-auto`.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí | `apps/admin_backend/test/inventory/inventory-p2-batch3a.db.e2e-spec.ts` · `npx jest --config ./test/jest-e2e.json --runInBand test/inventory/inventory-p2-batch3a.db.e2e-spec.ts` · `3/3 PASS` (real `AppModule`, `createMigrationBuiltSchemaFixture()`, `NOSUPERUSER NOBYPASSRLS`, `CASHIER 403`, cross-tenant `404`, FEFO batch draw, real `%PDF`, `454`, density toggle, `caja → unidad` purchase `+24`). |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | sí | `apps/owner_dashboard/e2e/inventory-p2-batch3a.live.spec.ts` · `NHILOS_LIVE_E2E=1 NHILOS_LIVE_API=http://127.0.0.1:3000 npx playwright test -c playwright.live.config.ts e2e/inventory-p2-batch3a.live.spec.ts` · `3/3 PASS` (14.7s) + real R-05 PDF download + 12 desktop (`1440×900`) and mobile (`390×844`) screenshots visually inspected via `read_file`. |
| POS — dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart`) | N/A | Batch 3A does not modify any Dart/Flutter code in `apps/pos_app`; POS-side P2-9 items (inbound sync stock protection, local FEFO batch draw, POS→cloud supplier sync) ship in Batch 3B. |

## Tasks

- T1 — Fix 3 pre-existing unit specs on PR #1201, merge PR #1201 (`4cca30f8`), branch `feat/inventory-p2-batch3a`. Route: inline.
- T2 — Backend web-ops endpoints (`shrinkage/manual`, `count-sessions/manual`, `adjustments/manual`), `uom-catalog.ts` tolerance/density, `SIMPLE` resale packaging. Specs: S1, S2, S3.
- T3 — Owner Dashboard dialogs (`record-shrinkage-dialog.tsx`, `create-count-session-dialog.tsx`, `manual-adjustment-dialog.tsx`), density toggle in `insumos-tab.tsx`, packaging fields in `product-page.tsx`. Specs: S4.
- T4 — Zero-mock PostgreSQL E2E + live Playwright E2E + desktop/mobile visual QA + Managua date-boundary fix + modal scroll fix.
