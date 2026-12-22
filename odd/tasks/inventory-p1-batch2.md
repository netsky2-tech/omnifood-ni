# Inventory Batch 2 (P1-5..P1-8) — Multi-Line Purchases, COGS Divergence, Pending-Recipe Isolation & RecipeForm UX

Feature: `feat/inventory-p1-batch2` (branched from `main` after `d0ab6c22` `lint:ratchet` fix). Resolves all 4 P1 findings from `docs/nhilos/qa/guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md`.

## Specs

- **P1-5**: «Compras limitadas a 1 insumo por número de factura + sin UI para corregir compras» — widens unique index to `(tenant_id, supplier_id, invoice_number, insumo_id) WHERE document_type = 'PURCHASE'`, adds atomic `POST /api/inventory/purchases/manual/batch` (`SERIALIZABLE` tx, deterministic lock ordering), refactors `PurchasesForm` into invoice header + dynamic multi-line rows (single-line preserves legacy endpoint/contract), and adds `"Corregir"` confirmation dialog + `"Corregida"` / `"Corrección"` badges in `PurchasesTab`.
- **P1-6**: «Ventas `APPLIED_WITH_DIVERGENCE` se clasifican mal como sin costo en el Dashboard» — `InventoryReportsService.getCogsReport()` now evaluates `APPLIED_WITH_DIVERGENCE` alongside `APPLIED` via `classifySaleCostEvidence()`.
- **P1-7**: «Un solo ítem `PENDING_RECIPE` bloquea el descuento de toda la factura» — isolates `PENDING_RECIPE` per line across Backend (`SaleInventoryOutcomeService`, `InvoicesService`, `SaleInventoryRemediationService`) and POS (`FrozenSaleInventoryMovementBoundary`, `SalesRepositoryImpl.acknowledgeSaleSync`), preserving resolved `DIRECT`/`RECIPE` deductions/ACKs while keeping `APPLIED_INVENTORY_PENDING` and `MISSING_PUBLISHED_RECIPE` intact for retroactive remediation. Also fixed 3 pre-existing production bugs uncovered by zero-mock PostgreSQL E2E in `SaleInventoryRemediationService` (unbound pool pre-reads under RLS, `FOR UPDATE` on nullable side of `LEFT JOIN`, and missing NOT NULL `unitCostNio`/`totalCostNio`/`averageCostAfterNio` on `inventory_kardex` insert).
- **P1-8**: «Fricción severa de UX en el armador de recetas (`RecipeForm.tsx` y `recipes-page.tsx`)» — adds live cost & gross margin summary bar (honest incomplete-cost warning), replaces flat `<Select>` with searchable `EntitySearchSelect`, populates compatible same-dimension UoMs via `usePlatformUomCatalog()` with universal backend fallback in `resolveGrossQuantityInBase()` (including `createVersion()`), removes dead version-level `technicalShrinkPct` input, compacts version metadata into collapsible `"Opciones de versión"`, and includes legacy `PREPARED` products with `"Heredado"` badge.

## Normative compliance (`docs/inventario_marco_normativo.md` & DGI DT 09-2007)

- **R-01** (Ley 822 art. 44 — lower of cost or market): P1-6 ensures costed `APPLIED_WITH_DIVERGENCE` sales report accurate COGS and gross margin; P1-8 live cost preview uses `grossQuantity` (consistent with P0-1) and flags incomplete cost basis instead of fabricating 100% margin.
- **R-04** (NIC 2 §23–25 — traceability & valuation): P1-5 executes multi-line invoices atomically in `SERIALIZABLE` transactions with deterministic lock ordering and full reversal lineage via `POST /inventory/purchases/:id/correction`; P1-7 prevents phantom over-deduction during retroactive recipe remediation.
- **DGI DT 09-2007**: Multi-line purchases support real supplier invoice numbers without synthetic suffixes (`-1`, `-2`). Corrections never delete original purchase documents.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí | `apps/admin_backend/test/inventory/inventory-p1-batch2.db.e2e-spec.ts` · `cd apps/admin_backend && npx jest --config ./test/jest-e2e.json --runInBand test/inventory/inventory-p1-batch2.db.e2e-spec.ts` · **4/4 PASS** (full `AppModule`, `createMigrationBuiltSchemaFixture()` including `1812900000000-AllowMultiLinePurchaseInvoices.ts`, `NOSUPERUSER NOBYPASSRLS`, RLS cross-tenant isolation, `npm run build` PASS, `npm run lint:ratchet` **OK: lint ratchet holds — 1419 file(s) scanned, 90 at budget**). |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | sí | `apps/owner_dashboard/e2e/inventory-p1-batch2.live.spec.ts` · `cd apps/owner_dashboard && NHILOS_LIVE_E2E=1 NHILOS_LIVE_BASE=http://soho-test-fixture.localhost:5174 NHILOS_LIVE_API=http://127.0.0.1:3300 npx playwright test -c playwright.live.config.ts e2e/inventory-p1-batch2.live.spec.ts` · **3/3 PASS (12.7s)** con flujo completo de escritura real (creación inline de proveedor → factura real de 2 líneas `POST /api/inventory/purchases/manual/batch` → corrección irreversible de 1 línea `POST /api/inventory/purchases/:id/correction` → verificación de persistencia en tabla → `RentabilidadCard` → `RecipeForm` con buscador + UoM + costo/margen) y **15 capturas visuales inspeccionadas** en desktop (`1440×900`) y mobile (`390×844`) con cero overflow horizontal. |
| POS — dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart`) | sí | `apps/pos_app/integration_test/inventory_p1_batch2_s23_hardware_e2e_test.dart` · Built (`flutter build apk --debug -t ...`, 18.2s), streamed-installed from `C:\Windows\Temp\nhilos_p1_batch2.apk` onto SM-S918B (`R5CWB2LQJDJ`), launched via `adb.exe` (`ADB_MDNS=0`) · **`[S23_E2E_INV_P1] SUMMARY: 2/2 PASS`** (Scenario 1 P1-7 mixed ticket + non-empty ACK + symmetric void; Scenario 2 P1-5 multi-line purchases sharing `invoiceNumber` in real Floor SQLite). |

## Additional verification

- **Pre-branch `lint:ratchet` fix on `main` (`d0ab6c22`)**: fixed Prettier drift solely in `vet-exoneration-report.dto.ts` and `vat-exoneration-campaigns-1042.db.e2e-spec.ts` (`npm run lint:ratchet` exit `0`).
- **Backend unit tests**: `inventory-reports.service.spec.ts` (33/33 PASS), `inventory-purchase.service.spec.ts` (PASS), `recipe.service.spec.ts` (PASS), `sale-inventory-outcome.service.spec.ts` (PASS), `sale-time-v1-sync.spec.ts` (PASS), `sale-ack-idempotency.spec.ts` (PASS), `sale-inventory-remediation.service.spec.ts` (7/7 PASS), `test/inventory/purchase-routes.e2e-spec.ts` (28/28 PASS).
- **Owner Dashboard unit & build**: Vitest **62/62 PASS** (`purchases-tab.test.tsx` 30/30, `RecipeForm.component-uom.test.tsx` 6/6, `w7-recipes.test.tsx` 26/26) + `tsc -b && vite build` **PASS (930ms)**.
- **POS analysis & unit tests**: `flutter analyze` **No issues found** on all modified/added Dart files + **54/54 PASS** (`frozen_sale_inventory_movement_boundary_test.dart`, `sales_movement_ownership_and_ack_test.dart`, `resale_coexistence_offline_test.dart`, `checkout_inventory_preparation_service_test.dart`, `sales_repository_void_test.dart`).

## Real production bugs caught & fixed during Zero-Mock E2E

1. `recipe.service.ts` (`createVersion`): did not convert `componentUom` (`1 oz`) into the insumo's `consumptionUom` (`28.3495 g`) via `resolveGrossQuantityInBase()` — only `ingestPosVersion()` did. Fixed and covered by P1-8 PostgreSQL E2E.
2. `sale-inventory-remediation.service.ts`: ran unbound pool pre-reads before `bindTenantContext` (500 `invalid input syntax for type uuid: ""` under RLS). Moved inside `SERIALIZABLE` tx after `bindTenantContext`.
3. `sale-inventory-remediation.service.ts`: used `setLock('pessimistic_write')` with `LEFT JOIN inv.items` (500 PostgreSQL `0A000 FOR UPDATE cannot be applied to the nullable side of an outer join`). Changed to `setLock('pessimistic_write', undefined, ['inv'])`.
4. `sale-inventory-remediation.service.ts`: omitted `unitCostNio`, `totalCostNio`, `averageCostAfterNio` on `inventory_kardex` insert (500 PostgreSQL `23502`). Populated from `insumo.averageCost`.

## Real bugs & UI/UX defects caught & fixed during live visual QA (Owner Dashboard `1440×900` & `390×844`)

1. **Critical UTC timezone rollover in `purchases-form.tsx`**: `todayIso()` and `entryTimestamp` used UTC (`new Date().toISOString()`), so any purchase entered after 6 PM Managua saved as `2026-12-22` and vanished from today's `2026-12-21` filter. Fixed with local `todayIso()` and `localNowIsoTimestamp()`.
2. **UTC-shifted `FECHA` column in `purchases-tab.tsx`**: `formatDate('2026-12-21')` rendered `20/12/2026` via `new Date('YYYY-MM-DD')`. Fixed by formatting ISO calendar days directly as `DD/MM/YYYY`.
3. **Invoice column overflow in `purchases-tab.tsx`**: `#CORRECTION-<uuid>` pushed `SUBTOTAL`/`TIPO`/`ACCIONES` off-screen on `1440×900`. Fixed by displaying the clean base invoice number (full string preserved in `title`). Verified in `09-purchases-after-correction-desktop.png` (all 9 columns visible).
4. **`PurchasesForm` mobile ergonomics**: added sticky footer (`Total factura` + `Cancelar | Guardar`), compact single-row `Insumo | Reventa` toggle on mobile, and compact 2-button mobile footer. Verified in `06-purchases-multiline-form-mobile.png`.
5. **`RecipeForm` stacked open listboxes**: already-selected ingredients kept full searchable listboxes permanently open. Replaced with compact `"Seleccionado: <nombre> · Cambiar"` chip when selected & not searching, and cleared the search term in `handleIngredientPick()`. Verified in `12-recipe-form-collapsed-desktop.png`.
6. **`RecipeForm` blank UoM `<Select>` on uppercase seeded units**: `'G'`/`'ML'` failed case-sensitive Radix match against catalog `'g'`/`'ml'`. Fixed with case-insensitive matching against `compatibleUoms`. Verified in `13-recipe-form-collapsed-mobile.png` and `14-recipe-form-expanded-desktop.png` (`g · gramo`, `ml · mililitro`).
7. **`RecipeForm` UTC `Fecha de Vigencia`**: switched from `toISOString().slice(0, 16)` to `localDateTimeInput()`. Verified in `14-recipe-form-expanded-desktop.png` (`12/21/2026, 07:40 PM`).

## Guidelines updated

- Added mandatory **Visual & Real-Interaction QA (NO headless-DOM-only sign-off)** for both **Owner Dashboard** (`1440×900` + `390×844` + real write/read flows + screenshot inspection) and **POS S23** (`lib/main.dart` + real taps + `adb exec-out screencap -p`) to `AGENTS.md`, `GEMINI.md`, and Engram (`qa/mandatory-visual-e2e-web-and-device`).

## Tasks

- T0 — Fix `lint:ratchet` on `main` (`d0ab6c22`). Done.
- T1 — P1-5 multi-line purchase invoices + Owner Dashboard multi-line form & correction dialog. Verified 3 layers.
- T2 — P1-6 `APPLIED_WITH_DIVERGENCE` in `getCogsReport()`. Verified backend + live dashboard.
- T3 — P1-7 isolate `PENDING_RECIPE` per line (Backend + POS + remediation scoping + 3 remediation RLS/SQL bugfixes). Verified 3 layers.
- T4 — P1-8 `RecipeForm.tsx` / `recipes-page.tsx` redesign + universal UoM catalog conversion in `recipe.service.ts`. Verified backend + live dashboard.
- T5 — Real Zero-Mock E2E (Backend PG 4/4, Owner Dashboard Playwright 3/3 + responsive `1440×900`/`390×844`, S23 hardware 2/2). Done.

## Log

- L1: "Arrancamos con el fix rápido de lint:ratchet en main (vet-exoneration-report.dto.ts y vat-exoneration-campaigns-1042.db.e2e-spec.ts) y luego con el Batch 2 (P1-5..P1-8) de docs/nhilos/qa/guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md en rama nueva, con E2E real zero-mocks (PostgreSQL + Owner Dashboard vivo + S23 físico) y validación UI/UX responsive."
