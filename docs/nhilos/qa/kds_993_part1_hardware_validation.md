# KDS Issue #993 (Part 1) — Real Android Hardware Validation Report

- **Date**: 2026-12-11
- **Branch**: `feat/kds-topology-auto-dispatch-993`
- **Device**: Samsung Galaxy S23 (`SM-S918B`, `arm64-v8a`, Android 17 / API 37, Impeller Vulkan)
- **Runner**: [`apps/pos_app/integration_test/kds_993_s23_hardware_e2e_test.dart`](../../../apps/pos_app/integration_test/kds_993_s23_hardware_e2e_test.dart) (real Floor SQLite `AppDatabase`, real `TenantConfigService`, real `KitchenOrderService`, real `KitchenDisplayViewModel` & `KitchenDisplayView`, zero mocks)

---

## 1. Repeatable Execution Command

```bash
cd apps/pos_app
flutter build apk --debug --target-platform android-arm64 -t integration_test/kds_993_s23_hardware_e2e_test.dart
adb -s <device-id> push build/app/outputs/flutter-apk/app-debug.apk /data/local/tmp/kds993.apk
adb -s <device-id> shell pm install -r -t /data/local/tmp/kds993.apk
adb -s <device-id> shell rm -f /data/local/tmp/kds993.apk
adb -s <device-id> shell am start -n com.nhilos.pos_app/.MainActivity
adb -s <device-id> shell "logcat -d -t 5000 | grep KDS_993_S23_E2E"
```

---

## 2. Observed Results on Galaxy S23 (`SM-S918B`)

| Scenario | Topology | Result | Measured Latency / Observations |
|---|---|---|---|
| **A1 — 30-ticket queue & order** | `FOODPARK_QSR` | **PASS** | 30 tickets (`Buzzer #1`..`#30`) sent in **172 ms**, loaded in **43 ms** (~1.4 ms/ticket), arrival order matched creation order 1..30 |
| **A2 — Auto-dispatch on complete** | `FOODPARK_QSR` | **PASS** | All 30 tickets cleared via `completeOrder` in **1013 ms** (~33.8 ms/ticket); `active=0` (no accumulation), `completedToday=30` |
| **A3 — Item-level auto-dispatch** | `FOODPARK_QSR` | **PASS** | Multi-item order stayed active after 1st item `LISTO`, auto-dispatched to `ENTREGADO` on last item (`completedToday=31`) |
| **B — Explicit dispatch lifecycle** | `RESTAURANT` | **PASS** | `Mesa 4` transitioned `PENDIENTE -> EN_PREPARACION -> LISTO` (stayed in active queue) `-> ENTREGADO` (cleared only on `bumpOrder`) |
| **Runtime Stability** | Both | **PASS** | `0` `FlutterError` exceptions captured; `[KDS_993_S23_E2E] PASS` |

---

## 3. Automated Suite & Fiscal Independence Verification

- `flutter analyze`: **0 issues found**.
- Full `pos_app` test suite (`flutter test --concurrency=2` + isolated `--concurrency=1` re-run for 4 WSL2 `WebSocketException` toolchain flakes): **4,293 tests passing, 0 failures**.
- **Fiscal Independence (Part 2.4)**: `sale_view_model_hold_kitchen_dispatch_test.dart` verifies that when `KitchenOrderService.sendDirectSaleToKitchen` throws (`StateError('KDS unavailable / broken')`), `SaleViewModel.processSale` still commits the sale and DGI invoice.

---

## 4. Scope Boundary (Dependency #994)

This validation closes **Part 1** (topology-driven KDS flow model + single-terminal observability + fiscal independence + real S23 hardware validation). **Part 2** (separate-device LAN/cloud KDS transport, cross-device ordering, and conflict resolution) remains gated on **#994** (`feat(platform): multi-terminal topology`). Commercial claims in `docs/finance/estrategia_precios_nhilos_pos_v1.md` remain guarded until #994 and Part 2 are completed.

---

## 5. Re-run on `main` (2026-12-18, commit `af25b2e8`)

Repeatable runner re-executed on the same Samsung Galaxy S23 (`SM-S918B`, `R5CWB2LQJDJ`, Android 17 / API 37) from clean `main`:

- Build: `flutter build apk --debug --target-platform android-arm64 -t integration_test/kds_993_s23_hardware_e2e_test.dart` → `✓ Built` (19.8s).
- Install: `adb -s R5CWB2LQJDJ shell pm install -r -t …` → `Success`; launched `com.nhilos.pos_app/.MainActivity`.
- Logcat (`[KDS_993_S23_E2E]`):
  - `FOODPARK_QSR 30 tickets sent in 167ms, loaded in 48ms`
  - `FOODPARK_QSR 30 tickets auto-dispatched in 768ms; active=0, completedToday=30`
  - `FOODPARK_QSR item-level auto-dispatch verified (completedToday=31)`
  - `RESTAURANT explicit lifecycle verified (PENDIENTE -> EN_PREPARACION -> LISTO -> ENTREGADO)`
  - `PASS` (0 `FlutterError`s; the runner asserts `_capturedErrors.isEmpty` before logging `PASS`).
- Verdict: **PASS**, consistent with the 2026-12-11 run (numbers within normal device variance). Part 2 scope unchanged (blocked by #994).

