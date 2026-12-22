# Inventory P2 Batch 3B — Warehouse Transfers, POS Stock Protection, Local FEFO & Supplier Sync

Feature: `feat/inventory-p2-batch3b`. Completes the remaining P2-9 items from `docs/nhilos/qa/guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md`:
1. **Warehouse management & stock transfers** (backend + Owner Dashboard).
2. **POS inbound sync stock protection** (preserve pending unsynced local movements/deltas on pull).
3. **POS local FEFO batch deduction** (deduct `batches.remaining_stock` on local sales and shrinkage).
4. **POS → cloud supplier sync** (idempotent UUID-preserving sync before purchase sync).

## Specs

- **S1**: Warehouse CRUD (`GET/POST /inventory/warehouses`, `PUT /inventory/warehouses/:id`), per-warehouse balances (`GET /inventory/warehouses/balances`), and atomic inter-warehouse transfers (`POST /inventory/warehouses/transfers`, `GET /inventory/warehouses/transfers`) gated by `OWNER`/`MANAGER` + `inventory.retail` with FORCE RLS. Total `insumos.stock` and `averageCost` remain conserved via paired `WAREHOUSE_TRANSFER_OUT` / `WAREHOUSE_TRANSFER_IN` kardex entries.
- **S2**: Owner Dashboard `"Bodegas"` tab with warehouse creation dialog, transfer dialog (available in both populated and empty states), balances table with bodega filter, and transfer history table.
- **S3**: POS inbound sync computes pending local deltas from unsynced `inventory_movements` (excluding `CLOUD_ACKNOWLEDGED` and `QUARANTINED`), applies them to pulled `insumos.stock` / `lotAvailableStock`, and allocates negative pending deltas FEFO against pulled cloud `batches`.
- **S4**: POS deducts `batches.remaining_stock` in FEFO order (non-expired earliest expiration first) during local sales (`SalesTransactionDao`) and local shrinkage (`MovementEngineImpl`), persisting `batch_deductions` on the movement and keeping `lotAvailableStock` aligned.
- **S5**: POS creates/updates suppliers with `sync_status = 'pending'`, pushes them to `POST /inventory/suppliers/sync` before `_syncPurchaseDocuments`, marks accepted ids `'synced'`, and skips overwriting pending local suppliers during inbound pull.

## Normative compliance (`docs/inventario_marco_normativo.md`)

- **R-01** (Ley 822 art. 44 — lower of cost or market): Inter-warehouse transfers conserve total quantity and weighted-average cost (`unitCostNio = insumo.averageCost`, no re-averaging or revaluation).
- **R-06** (Reglamento Ley 822 art. 33 — records available for DGI): Every warehouse transfer persists an immutable `warehouse_transfers` record and paired `WAREHOUSE_TRANSFER_OUT` / `WAREHOUSE_TRANSFER_IN` rows in `inventory_kardex`.
- **§5 Practice (FEFO)**: Local POS batch deduction rotates non-expired lots by earliest `expiration_date` first (declared operational practice, not a legal mandate).

## Real bugs & UI/UX fixes completed during E2E

1. **Missing explicit TypeORM entity registration in `AppModule`**: Registered `WarehouseInsumoBalance` and `WarehouseTransfer` in `apps/admin_backend/src/core/app/app.module.ts`.
2. **Decimal string return from `balanceRepo.save()`**: Coerced `fromBalanceStock` / `toBalanceStock` to numbers via `round4(Number(...))` in `warehouse.service.ts`.
3. **Missing `MovementEntity` import in `sync_service.dart`**: Caught by `lib/main.dart` build; added `import '../models/inventory/movement_entity.dart';`.
4. **POS UI/UX contrast on operator role subtitles**: `lock_screen_view.dart` switched from `colorScheme.outline` to `colorScheme.onSurfaceVariant` with `FontWeight.w500`.
5. **POS UI/UX raw capability key leak**: `premium_locked_view.dart` removed `"$capability"` from user-facing upgrade copy (and updated `premium_locked_view_test.dart`, `5/5 PASS`).
6. **POS UI/UX `Nuevo Almacén` field spacing**: `warehouse_view.dart` added `SizedBox(height: 12)` between `Nombre` and `Descripción` fields.
7. **POS UI/UX `Cobro y Facturación` truncation & chip overlap**: `multi_currency_checkout_dialog.dart` changed label to `Buzzer` / `Buzzer *` with `flex: 5 / 6` and set `showCheckmark: false` + white active icon tint on payment method `ChoiceChip`s (`multi_currency_checkout_dialog_test.dart`, `18/18 PASS`).

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí | `apps/admin_backend/test/inventory/inventory-p2-batch3b.db.e2e-spec.ts` · `npx jest --config ./test/jest-e2e.json --runInBand test/inventory/inventory-p2-batch3b.db.e2e-spec.ts` · `2/2 PASS` (real `AppModule`, `createMigrationBuiltSchemaFixture()`, `NOSUPERUSER NOBYPASSRLS`, `CASHIER 403`, conserved stock/CPP + paired kardex `WAREHOUSE_TRANSFER_OUT`/`IN`, RLS cross-tenant isolation, `POST /inventory/suppliers/sync` with real device token + purchase against synced supplier). Unit: `warehouse.service.spec.ts` `4/4 PASS`. `lint:ratchet` & `nest build`: PASS. |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | sí | `apps/owner_dashboard/e2e/inventory-p2-batch3b.live.spec.ts` · `NHILOS_LIVE_E2E=1 NHILOS_LIVE_API=http://127.0.0.1:3000 npx playwright test -c playwright.live.config.ts e2e/inventory-p2-batch3b.live.spec.ts` · `2/2 PASS` (7.8s) + 5 desktop (`1440×900`) and mobile (`390×844`) screenshots visually inspected via `read_file` with zero horizontal overflow. Unit/lint/build: `oxlint` 0 errors, `tsc -b && vite build` PASS, inventory Vitest `89/89 PASS`. |
| POS — dispositivo físico S23 (`lib/main.dart` + Floor SQLite) | sí | **Real write-and-verify flows with real taps on physical Samsung Galaxy S23 (`R5CWB2LQJDJ`, `1080×2316`, DB v95)**: (1) Created warehouse `Bodega S23 QA` in `Gestión de Almacenes` and verified it saved to SQLite and rendered in list; (2) Completed real cash sale of `1 Latte 12oz (C$ 110.00)`: cart auto-closed with green `"Venta procesada con éxito"`, offline badge `8 → 9`, `Latte 12oz` availability `90 → 89`, **`Granos de Café Especial`: `10000.00 g (OK) → 9982.00 g (BAJO PAR)` (`-18 g`)**, **`Leche Entera`: `20000.00 ml (OK) → 19780.00 ml (BAJO PAR)` (`-220 ml`)**. `logcat -d -s flutter`: **0** `FlutterError`, **0** `RenderFlex` overflow, **0** `Unhandled Exception`. Real Floor SQLite + unit/widget tests: `11/11 PASS` (`batch3b_sqlite_e2e_test.dart`, `local_fefo_batch_allocator_test.dart`, `inbound_stock_protector_test.dart`, `premium_locked_view_test.dart`). |

## Tasks

- T1 — Branch `feat/inventory-p2-batch3b` from `main` + task doc.
- T2 — Backend: migration `1813000000000-CreateWarehouseTransfers`, entities, DTOs, `WarehouseService`, `WarehouseController`, `POST /inventory/suppliers/sync`. Specs: S1, S5.
- T3 — Owner Dashboard: `warehouses-tab.tsx`, `transfer-warehouse-dialog.tsx`, API/hooks/types, tab in `inventory-page.tsx`. Specs: S2.
- T4 — POS: `inbound_stock_protector.dart`, `local_fefo_batch_allocator.dart`, `sales_transaction_dao.dart`, `movement_engine_impl.dart`, `SupplierEntity.syncStatus` + migration 94→95, `sync_service.dart`, UI/UX fixes in `lock_screen_view.dart` and `premium_locked_view.dart`. Specs: S3, S4, S5.
- T5 — Real zero-mock 3-layer verification + real write-and-verify flows on physical S23 complete.
