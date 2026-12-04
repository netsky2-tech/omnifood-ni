# POS On-Device SQLite Retention Policy (Issue #528 / R7)

This document defines the normative per-table retention, bounded-query, and capacity-telemetry policy for the local SQLite database (`AppDatabase` in `apps/pos_app`).

## 1. Per-Table Retention Matrix

| Table(s) | Retention Policy | Prune Mechanism | Authority & Normative Basis |
|---|---|---|---|
| `invoices`, `invoice_items`, `payments` | **IMMUTABLE — NEVER PRUNED** at any age | Immune to every prune path (AC-12) | **DGI DT 09-2007** (`docs/DGI/dgi_marco_normativo_dt09_2007.md`); invoices and fiscal support must remain on-device |
| `inventory_movements`, `kardex_corrections` | **IMMUTABLE — NEVER PRUNED** at any age | DB append-only trigger + immune to prune (AC-12) | **NIC 2 / Ley 822** (`docs/inventario_marco_normativo.md` R-01, R-06); local kardex is audit-immutable |
| `cash_shifts`, `cash_movements` | **NEVER PRUNED** | No deletion path | Fiscal & cash-drawer reconciliation integrity |
| `fulfillment_records`, `print_jobs`, `fulfillment_outbox_events` | **Configurable window** (`local_configs['fulfillment_retention_days']`, default **30 days**) | `RetentionMaintenance.runOnce` → `DurablePrintService.purgeFulfillmentRetention` + `VACUUM` (boot & every 24h) | Operational print/fulfillment lifecycle; fiscal `invoices` are never touched |
| `audit_logs`, `inventory_movement_sync_state` | **DEFERRED (R3)** — retained until durable post-ack contract is formalized | None (`is_synced = 1` alone is NOT sufficient) | Issue #528 DoD & R3: pruning ahead of durable upstream acknowledgement risks data loss |

## 2. Bounded Memory & Query Guarantees (R4)

1. **`audit_logs` sync (`AuditDao.findUnsyncedLogsAfterId` + `AuditRepositoryImpl.syncLogs`)**:
   - Uses keyset pagination (`WHERE is_synced = 0 AND id > :afterId ORDER BY id ASC LIMIT :limit`, default `syncPageSize = 200`) to drain all unsynced logs in bounded batches without loading the full table into memory.
2. **`inventory_movements` (`MovementDao` + `BoundedMovementRepository`)**:
   - Point lookups (`NegativeStockRegularizationService`): use `findMovementById(id)` instead of `findAllMovements()`.
   - Seeder emptiness check (`DatabaseSeeder`): uses `countMovements()` instead of `findAllMovements()`.
   - Kardex UI (`KardexViewModel`): loads bounded pages (`getMovementsPage(limit: 200, offset: ...)` with `loadMore()`).
   - COGS Report (`CogsReportViewModel`): drains bounded date-range pages (`getMovementsByDateRange(...)`, page size `500`).
   - Outbox count & sync (`SyncService`): uses `countUnsyncedGenericOutboxMovements()` and `getUnsyncedGenericOutboxMovementsLimited(_batchEnvelopeLimit)`.

## 3. Daily Telemetry (R1) & Operator Capacity Signal (R6)

- **Daily log (`RetentionMaintenance.runOnce`)**: logs `purged`, `invoices`, `auditLogs`, `movements`, `movementSyncState`, `fulfillmentOutbox`, `unsyncedInvoices`, `unsyncedAuditLogs`, `unsyncedMovements`, `pendingOutbox`, `dbSizeBytes`, and `capacity`.
- **Operator Capacity Tiers (`DeviceCapacityLevel`)**:
  - `normal`: `dbSizeBytes < 50 MiB` and `totalUnsyncedDepth < 500`
  - `warning`: `dbSizeBytes >= 50 MiB` or `totalUnsyncedDepth >= 500`
  - `critical`: `dbSizeBytes >= 150 MiB` or `totalUnsyncedDepth >= 2000`
- **UI Surface (`CloudSyncStatusBadge`)**:
  - Displays `Base de datos local: <X.XX> MB (retención <N>d)` in the cloud status detail dialog.
  - Surfaces `warning` / `critical` capacity indicators on the status badge and detail dialog when no higher-severity sync fault is active.
