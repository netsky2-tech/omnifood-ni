# Inventory P2 Batch 3C — POS UoM/Resale Packaging Closure & 3-Layer Real E2E

Feature: `feat/inventory-p2-batch3c` (branched from `main` at `4a2563be`).

## Context

Backend (`uom-catalog.ts` friendly `454` tolerance + `allowDensityConversion`, `product.service.ts` `SIMPLE` resale `purchaseUom`/`conversionFactor`, `inbound-sync.service.ts` delta fields) and Owner Dashboard (`insumos-tab.tsx`, `product-page.tsx`) were already implemented and merged in Batch 3A (`f471db43`, PR #1202). Batch 3C closes the remaining POS gap (`apps/pos_app`), fixes POS→cloud purchase conversion parity, fixes two real defects caught during live QA, and verifies all 3 layers without mocks.

## Specs

- **S1 — POS schema & sync hydration (`v95 → v96`)**: Persist `purchase_uom` and `conversion_factor` (default `1.0`) on `InsumoEntity` / `Insumo` via `migration95_96`, round-trip through `InventoryMapper`, preserve across all manual `InsumoEntity(...)` reconstructions (`InventoryRepositoryImpl.updateInsumoCost`, `SalesTransactionDao.executeSaleTransaction` / `executeVoidTransaction`), and hydrate from `rawDeltas['insumos']` in `SyncService`.
- **S2 — POS default purchase presentations & detail UI**: `PurchaseViewModel` exposes `formatUomConversionFactor` and `buildDefaultConversionsForInsumo` so operators automatically see cloud packaging (e.g. `caja (24 unidad)`, `lb (454 g)`, `lb (320 ml)`) even when local `uom_conversions` is empty. `InsumoView._InsumoAttributeGrid` renders `Empaque de compra` (`1 <purchaseUom> = <factor> <consumptionUom>`).
- **S3 — POS→cloud purchase conversion parity**: `normalizePurchaseForCloudPayload` in `sync_service.dart` converts POS base-unit `Purchase.quantity` / `unitCost` back into cloud `purchaseUom` units before calling `POST /inventory/purchases` so the backend (`input.quantity * insumo.conversionFactor`) never double-multiplies stock or divides cost twice.
- **S4 — Device sync allowlist & responsive polish**: Allowlist `'inventory/suppliers/sync'` in `DeviceSyncAuthInterceptor._deviceTransportedRoutes`, and prevent mobile `(1 LB = 454 G)` vertical wrapping in Owner Dashboard `insumos-tab.tsx`.

## Normative compliance (`docs/inventario_marco_normativo.md`)

- **R-01** (Ley 822 art. 44 — lower of cost or market): `normalizePurchaseForCloudPayload` keeps `unitCost` verbatim when already per `purchaseUom` (avoiding 4dp rounding drift) and converts base-unit entries accurately so CPP (`average_cost`) matches between POS SQLite and PostgreSQL without double-multiplication.
- **R-06** (Reglamento Ley 822 art. 33 — records available for DGI): `migration95_96` is strictly additive (preserves all existing `insumos` rows), and purchase/kardex records remain immutable.

## Real bugs & UI/UX defects caught and fixed during Batch 3C

1. **POS→cloud purchase double-multiplication risk (`sync_service.dart`)**: `POST /inventory/purchases` (`inventory-purchase.service.ts:1203`) multiplies `input.quantity * insumo.conversionFactor`, whereas POS `Purchase` stores `quantity` in base `consumptionUom`. Added `normalizePurchaseForCloudPayload()` and wired it into `_syncPurchaseDocuments()` / `_buildPurchasePayload()`.
2. **Owner Dashboard mobile wrapping defect (`insumos-tab.tsx:607`)**: At `390×844`, `(1 LB = 454 G)` wrapped vertically into 4 lines. Added `flex-wrap` + `whitespace-nowrap`; re-verified visually in `04-insumos-mobile.png`.
3. **Missing `'inventory/suppliers/sync'` in `DeviceSyncAuthInterceptor._deviceTransportedRoutes` (`device_sync_auth_interceptor.dart:35`)**: Caught in live S23 `logcat` (`Route not allowed on device sync client: /inventory/suppliers/sync`). Added to the explicit allowlist with regression unit test (`17/17 PASS`).
4. **Nicaraguan (`es-NI`) numeric & currency formatting rollout (`ni_number_format.dart`)**: Codified standard in `AGENTS.md` and `GEMINI.md` (Regla #7): 4dp for storage, calculations, inventory unit costs/CPP, UoM factors, and BCN rates; 2dp for DGI invoices/DMI, sale prices, totals, accounting, and stock lists; always `,` thousands, `.` decimals, and explicit `C$`/`US$` prefix. Audited monorepo (`admin_backend` and `owner_dashboard` already compliant) and migrated all 8 POS inventory views (`purchase_view.dart`, `insumo_view.dart`, `stock_alerts_view.dart`, `count_session_detail_view.dart`, `physical_count_view.dart`, `production_order_detail_card.dart`, `inventory_valuation_view.dart`, `cogs_report_view.dart`).

## Follow-up issue — Offline Entitlement Grace Window (Option C)

- Tracked in **https://github.com/netsky2-tech/omnifood-ni/issues/1210** (`type:feature`, `priority:p1`): Stale-While-Revalidate (`refreshAfter = 24h` + `7d`/`graceUntil` offline grace aligned with `OfflineLicenseService`), amber warning banner during grace, honest reconnect copy in `PremiumLockedView`, and Phase 2 consolidation into `SignedLicenseLease v2`.

## Why `Compras` initially showed locked on the physical S23

- In PostgreSQL, all demo tenants (`SOHO Test Fixture`, `Café Demo`, `NHILOS Market & Café`, `Café Demo NHILOS`) have `plan_code = 'PRO'`, `status = 'active'`.
- On the S23, `BohRouteGuard` checks `EntitlementSnapshotService` (`local_configs` key `entitlements:<tenantId>`), which **fails closed** (`EntitlementSnapshot.empty`) when missing or expired. The terminal's saved server URL was `http://127.0.0.1:3300` (missing `/api`, causing 404s on `/v1/health` and `/identity/device-sync/token`).
- Updating the server URL via the real UI (`Identidad de la Terminal → Servidor del Backend`) to `http://127.0.0.1:3300/api` with `adb reverse tcp:3300 tcp:3000` immediately synced `GET /api/v1/sync/inbound/entitlements` and `license-lease` (`SYNC_AUTH_MODE=DEVICE`) and unlocked `Registro de Compras`.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí | `apps/admin_backend/test/inventory/inventory-p2-batch3a.db.e2e-spec.ts` · `npx jest --config ./test/jest-e2e.json --runInBand test/inventory/inventory-p2-batch3a.db.e2e-spec.ts` · `3/3 PASS` (real `AppModule`, `createMigrationBuiltSchemaFixture()`, `NOSUPERUSER NOBYPASSRLS`, friendly `454`, density toggle `lb->ml`, `SIMPLE` resale `caja->unidad`). Unit: `uom-catalog.spec.ts` + `product.service.spec.ts` `74/74 PASS`. |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | sí | `apps/owner_dashboard/e2e/inventory-p2-batch3a.live.spec.ts` · `NHILOS_LIVE_E2E=1 NHILOS_LIVE_API=http://127.0.0.1:3000 npx playwright test -c playwright.live.config.ts e2e/inventory-p2-batch3a.live.spec.ts` · `3/3 PASS` (13.4s) + desktop (`1440×900`) & mobile (`390×844`) PNGs visually inspected (including re-verification of `04-insumos-mobile.png` fix). Lint (`oxlint src` 0 errors), build (`tsc -b && vite build` PASS), Vitest (`insumos-manage.test.tsx` `28/28 PASS`). |
| POS — SQLite real + dispositivo físico S23 (`lib/main.dart`) | sí | **Real Floor SQLite + unit**: `batch3c_uom_resale_sqlite_e2e_test.dart`, `purchase_view_model_test.dart`, `insumo_view_test.dart`, `batch3b_sqlite_e2e_test.dart` (`35/35 PASS`) + `device_sync_auth_interceptor_test.dart` (`17/17 PASS`). **Physical S23 (`R5CWB2LQJDJ`, `com.nhilos.pos_app`, DB v96)**: rebuilt & installed `app-debug.apk`, configured `http://127.0.0.1:3300/api` (`adb reverse tcp:3300 tcp:3000`), verified live device sync (`GET /api/v1/sync/inbound/entitlements` + `license-lease`, `SYNC_AUTH_MODE=DEVICE`) unlocking `Registro de Compras`, completed real purchase `FAC-S23-3C-01` (`10 g` `Granos de Café Especial` @ `C$ 20.00`, `CPP 19.0000 → 19.0010`), verified stock reloaded `9,982.00 g → 9,992.00 g` in `INSUMOS (MATERIA PRIMA)`, captured & visually inspected screenshots, `logcat -d -s flutter` returned `CLEAN_LOGCAT` (0 `FlutterError`, 0 `RenderFlex`, 0 `Unhandled Exception`, 0 `Route not allowed`). |
