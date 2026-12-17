# inventory-sync-topologies Specification

## Purpose
Define ordered, idempotent synchronization contracts for Topology A and Topology B.

## Requirements

### Requirement: Topology B Delta Outbox Contract
Topology B clients MUST persist stock deltas locally and SHALL sync only delta movements (never absolute stock) through an ordered outbox.

#### Scenario: Offline sales replay (UC-02)
- GIVEN 50 offline sales generated ingredient deltas locally
- WHEN connectivity is restored
- THEN the client SHALL send pending deltas in original movement order with stable idempotency keys

### Requirement: Idempotent Backend Ingestion
The backend MUST process incoming deltas idempotently and in per-source sequence order without rewriting prior kardex rows.

#### Scenario: Duplicate outbox delivery
- GIVEN the same delta message is retried by network failure
- WHEN backend receives duplicate idempotency key
- THEN the backend SHALL return success without creating extra movement rows

### Requirement: Topology A Consolidation Contract
Topology A central node MUST enqueue completed inventory transactions and SHALL batch-sync them preserving local commit order.

#### Scenario: Mixed transaction batch
- GIVEN local node committed purchases, sales, and shrinkage
- WHEN periodic sync runs
- THEN cloud ingestion SHALL preserve source commit order and resulting balances

### Requirement: Durable Forensic Alert Inbound Cursor (Issue #489)
The `alerts` projection of `GET /v1/sync/inbound/deltas` MUST use its own durable, tenant-scoped cursor with a stable total order, independent of the shared `currentVersion` / `sinceVersion` cursor used by every other delta.

#### Scenario: Cursor continuation over a unique change sequence
- GIVEN a tenant's alerts carrying distinct `change_seq` values, including several that share the same `created_at`
- WHEN the client sends `alertCursor` with the last delivered `change_seq`
- THEN the backend SHALL return alerts with `change_seq` strictly greater than the cursor ordered by `change_seq ASC`, and SHALL return the continuation `alertCursor` (echoing the request cursor when no rows match)

#### Scenario: Delayed or backfilled alert
- GIVEN the cursor has already advanced past a timestamp
- WHEN an alert is inserted later with an older `created_at` or an existing alert is resolved (`resolved_at` updated)
- THEN its `change_seq` SHALL be strictly greater than the cursor, so the next cursor pull delivers it without a `created_at` window filter

#### Scenario: Legacy client without an alert cursor
- GIVEN a request without `alertCursor`
- WHEN the backend projects alerts
- THEN it SHALL keep the legacy `created_at >= sinceVersion` inclusive filter with deterministic `created_at ASC, id ASC` order, return `alertCursor: "0"`, and leave `currentVersion` and every non-alert delta unchanged

#### Scenario: POS applies alerts and cursor atomically
- GIVEN an inbound delta response containing alerts and an `alertCursor`
- WHEN the POS applies the alerts
- THEN it SHALL persist the alert cursor in the same SQLite transaction as the alert application, SHALL send that cursor on the next pull, and SHALL NOT overwrite terminal-local acknowledgement or resolution lifecycle state
