# Inventory Batch 1 (P0-1..P0-4) — Integrity, Batches, CPP & POS Reversals

Feature: `fix/inventory-p0-batch1`. Resolves all 4 P0 findings from `docs/nhilos/qa/guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md`.

## Specs

- **P0-1**: «`technicalShrinkPct` descuenta la cantidad *neta* en lugar de la *bruta* (stock fantasma y COGS roto)» — deduct `grossQuantity / yieldQuantity` so physical stock matches `CostCalculatorService.calculateRecipeTheoreticalCost()`.
- **P0-2**: «`correctPurchase()` y el restock de Notas de Crédito no actualizan `batches`» — keep `SUM(batches.remaining_stock) === insumo.stock` on purchase corrections (clamping partially consumed batches at `0`) and on Credit Note restocks (proportional `restoreBatchInflow` across `batch_outflow_traces`).
- **P0-3**: «Stock negativo antes de compra/corrección corrompe CPP (negativo en Backend, `NaN` en POS)» — guard weighted-average CPP against non-positive stock and division by zero in backend and POS.
- **P0-4**: «Reversiones locales en POS ignoran modificadores/snapshot y las NC de POS nunca sincronizan al backend» — local `voidInvoice()` and `_buildCreditNoteMovements()` on `SALE_TIME_V1` invoices reverse the exact frozen `inventory_movements` (preserving `SWAP`/`ADD` modifiers and emitting 0 phantom restock for `APPLIED_INVENTORY_PENDING` sales).
  - **Follow-up (DEC-3):** Removing the `DEC-3`/`DSI-6` sync hold for POS-issued Credit Notes is intentionally deferred to a dedicated follow-up task/PR and is **not** changed here.

## Normative compliance (`docs/inventario_marco_normativo.md` & DGI DT 09-2007)

- **R-01** (Ley 822 art. 44 — lower of cost or market): P0-1 and P0-3 protect cost integrity so theoretical cost, sale COGS, and weighted-average CPP never diverge due to shrink double-discounting, negative debt averaging, or `NaN`/`Infinity`.
- **R-04** (NIC 2 §23–24 — batch/lot parity): P0-2 preserves `SUM(batches.remaining_stock) === insumo.stock` across `correctPurchase()` and Credit Note restock paths.
- **DGI DT 09-2007**: P0-4 preserves immutable reversal lineage (`originMovementId`, `originInvoiceItemId`) on same-day voids and Credit Notes without altering original invoices.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí | `apps/admin_backend/test/inventory/inventory-p0-batch1.db.e2e-spec.ts` · `cd apps/admin_backend && npx jest --config ./test/jest-e2e.json --runInBand test/inventory/inventory-p0-batch1.db.e2e-spec.ts` · **4/4 PASS** (full `AppModule`, `createMigrationBuiltSchemaFixture()`, `NOSUPERUSER NOBYPASSRLS`, RLS cross-tenant isolation, `eslint`: 0 errors) |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | N/A | Batch 1 touches only backend domain services and POS local domain/repository logic; no Owner Dashboard UI surface was modified. |
| POS — dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart` + app oficial `lib/main.dart`) | sí | (1) `apps/pos_app/integration_test/inventory_p0_batch1_s23_hardware_e2e_test.dart` · **`[S23_E2E_INV_P0] SUMMARY: 3/3 PASS`** on SM-S918B (`R5CWB2LQJDJ`). (2) App oficial `lib/main.dart` (`com.nhilos.pos_app`) con taps reales como `Propietario Café Demo` (PIN `1234`) en S23 (`R5CWB2LQJDJ`) + verificación SQLite antes/después: **P0-1** (`Sándwich Jamón y Queso`, Factura **37**: `200g` @ `20%` merma → `Jamón` `3000.0 → 2800.0`, movimiento `-200.0`), **P0-4** (`Latte 12oz` + `SWAP Leche de Almendras` + `ADD Extra Shot Café`, Factura **38**: venta `Café 10000→9964`, `Leche Almendras 10000→9780`, `Leche Entera 20000` intacta; anulación `ANULADA` restaura `Café 10000`, `Leche Almendras 10000`, `Leche Entera 20000` intacta, ambos `reversal` con `origin_movement_id IS NOT NULL`), **P0-3** (`Azúcar Blanca` `stock=-10, CPP=100`, compra `FAC-P03-S23` `+10 @ C$ 60` → UI mostró `CPP proyectado: 60.0000`, diálogo `Confirmar registro: CPP 60.0000`, SQLite `stock=0.0, average_cost=60.0, isFinite=True`, movimiento `PURCHASE +10 -10->0 @ 60.0`). Cero excepciones de dominio/inventario en `logcat`. |

## Additional verification

- Backend unit tests (`recipe.service.spec.ts`, `batch-allocation.spec.ts`, `cost-calculator.service.spec.ts`, `inventory-purchase.service.spec.ts`): **103/103 PASS**.
- Backend build (`npm run build`): **PASS (exit 0)**.
- Backend `npm run lint:ratchet`: reported drift only on 2 pre-existing unrelated files on `main` (`src/modules/sales/dto/vet-exoneration-report.dto.ts` and `test/onboarding/vat-exoneration-campaigns-1042.db.e2e-spec.ts`), untouched by this PR.
- POS unit tests (`checkout_inventory_preparation_service_test.dart`, `resale_coexistence_offline_test.dart`, `movement_engine_test.dart`, `sales_repository_impl_test.dart`): **131/131 PASS**.
- POS void & credit note tests (`sales_repository_void_test.dart`): **16/16 PASS**.
- POS purchase view model tests (`purchase_view_model_test.dart`, including new P0-3 preview test): **18/18 PASS**.
- POS `flutter analyze` on all 5 modified files: **No issues found**.

## Tasks

- T1 — P0-1 gross quantity deduction (`recipe.service.ts`, `checkout_inventory_preparation_service.dart`, `sale_view.dart`). Commit: pending
- T2 — P0-2 batch parity (`batch-allocation.ts`, `invoices.service.ts`, `inventory-purchase.service.ts`). Commit: pending
- T3 — P0-3 CPP guards (`cost-calculator.service.ts`, `inventory-purchase.service.ts`, `movement_engine_impl.dart`). Commit: pending
- T4 — P0-4 frozen `SALE_TIME_V1` reversals (`sales_repository_impl.dart`). Commit: pending
- T5 — Real Zero-Mock E2E (Backend PostgreSQL + S23 hardware). Verified: 4/4 + 3/3 PASS.

## Log

- L1: "En la nueva sesión solo decime que arrancamos con el Batch 1 (P0) de docs/nhilos/qa/guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md en una rama nueva (fix/inventory-p0-batch1) para abrir PR."
- L2: "Recuerda E2E real zero mocks y con dispositivo para cad cosa que desarrollemos"
- L3: "Perfecto, faltaría hagas el E2E con taps en la app oficial para terminar el coverage de pruebas y ver que todo funcione bien."
- L4: "Si, es que cuando te decia que validaras con E2E real con dispositivo era justamente para evaluar el PR, osea P0-1 al P0-4, con esto garantizamos coverage y podemos mergear, si no, no." — El recorrido numérico en `lib/main.dart` (`Propietario Café Demo`, PIN `1234`) atrapó un bug real de P0-3 omitido en `PurchaseViewModel.buildPurchaseReview()` (`purchase_view_model.dart:412`, mostraba `CPP proyectado: 0.0000`), ya corregido y re-verificado en S23 (`60.0000` en pantalla y SQLite `stock=0.0, average_cost=60.0`).
- L5: "De paso ve validando el UI/UX en todas esas pantallas, necesitamos un producto de alto nivel como lo exige nhilos." — Auditoría UI/UX en vivo registrada en PR #1199 (ej. `"Fiscal authorization code"` en inglés en `Registro de Compras`, formulario sin limpiar/confirmación visual tras guardar compra, botón `REGISTRAR COMPRA` cortado parcialmente al hacer scroll, salto de línea de `(+C$ 25)` en modal de modificadores, `Carrito` con textos truncados en campos de cupón/vale, y mensaje `ESC/POS` al anular).
