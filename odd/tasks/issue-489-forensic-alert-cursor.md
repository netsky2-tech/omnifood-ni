# Issue #489 — Durable forensic-alert inbound cursor

Feature: `fix/489-forensic-alert-cursor`. Branch: `fix/489-forensic-alert-cursor`.

`GET /v1/sync/inbound/deltas` filters the `alerts` projection with
`forensic_alerts.created_at >= sinceVersion` and returns no alert-specific cursor. This change gives
alert delivery its own durable, backfill-safe cursor without touching the shared
`currentVersion` / `last_inbound_sync_version` cursor used by every other delta.

## Specs

Verbatim from issue #489 (Expected behavior + Acceptance criteria + Non-goals):

- **S1**: «Alert delivery has a durable, tenant-scoped cursor with a stable total ordering and explicit continuation semantics.»
- **S2**: «Rows sharing a timestamp are neither skipped nor dependent on unbounded replay.»
- **S3**: «Restart and retry remain idempotent and cannot overwrite terminal-local lifecycle state.»
- **S4**: «A delayed/backfilled alert cannot become permanently invisible solely because its `created_at` predates the shared inbound timestamp.»
- **S5**: «Existing non-alert delta cursor behavior remains unchanged unless an explicit shared-cursor migration is approved.»
- **S6**: «Define and document the alert cursor contract, including ordering, boundary inclusion, restart, and backfill behavior.»
- **S7**: «Backend queries use a deterministic tenant-scoped order and return the continuation cursor required by that contract.»
- **S8**: «POS persists and sends the alert cursor atomically with successful alert application.»
- **S9**: «Tests cover multiple alerts with the same timestamp, retry/restart, an inserted-later backfilled row, cross-tenant isolation, and no lifecycle overwrite.»
- **S10**: «Migration/index changes, if required, are idempotent and verified against the migration-built PostgreSQL schema.»
- **S11 (non-goals)**: «Uploading terminal-local alert acknowledgement/resolution state to the cloud; that lifecycle remains a separate DSI-6-dependent workstream.» · «Reintroducing the retired standalone `/inventory/alerts` transport.»

## Decisions (alert cursor contract — recorded before implementation)

- **D1 — Durable identity is an assignment sequence, not a timestamp.** Migration
  `1812000000000-AddForensicAlertChangeSequence.ts` adds
  `forensic_alerts.change_seq bigint NOT NULL DEFAULT nextval('forensic_alerts_change_seq')` with
  `BEFORE INSERT OR UPDATE` trigger `forensic_alerts_assign_change_seq` that always sets
  `NEW.change_seq := nextval('forensic_alerts_change_seq')`. Existing rows are backfilled in
  `(created_at, id)` order before `SET NOT NULL`. Every insert — including a row inserted later with
  an older `created_at` — and every update (including `resolved_at` resolution) receives a strictly
  greater unique value, so backfilled and resolved alerts can never fall behind the cursor.
  Index: `idx_forensic_alerts_tenant_change_seq (tenant_id, change_seq)`.
- **D2 — Ordering.** The alert projection is always ordered `change_seq ASC` in cursor mode and
  `created_at ASC, id ASC` in legacy mode. `change_seq` is unique, so the order is a stable total
  order; rows sharing a timestamp have distinct `change_seq` values and are neither skipped nor
  replayed. Tenant isolation stays the explicit `tenant_id = :tenantId` predicate on the
  tenant-bound transaction manager plus FORCED RLS.
- **D3 — Boundary inclusion is strict.** Cursor mode selects `change_seq > :alertCursor` (strict,
  because `change_seq` is unique). `alertCursor = "0"` means “from the beginning of this tenant's
  alerts”.
- **D4 — Continuation semantics (wire contract).**
  - Request: optional query param `alertCursor` on `GET /v1/sync/inbound/deltas`, declared in
    `InboundSyncQueryDto` (global `ValidationPipe` has `forbidNonWhitelisted: true`, so undeclared
    params are 400). Must match `^\d{1,19}$`; malformed → 400. Absent → legacy mode.
  - Response: top-level `alertCursor: string` (decimal) next to `currentVersion`, always present
    from the new backend. `deltas.alerts` keeps its current item shape.
  - Cursor mode (`alertCursor` present): alerts are
    `tenant_id = :tenantId AND change_seq > :cursor ORDER BY change_seq ASC`; no `sinceVersion`
    filtering on alerts. Returned `alertCursor` = last returned `change_seq`, or the request cursor
    echoed when no rows matched.
  - Legacy mode (`alertCursor` absent, for not-yet-updated POS): alerts keep the existing
    `created_at >= sinceVersion` inclusive filter, now with deterministic
    `ORDER BY created_at ASC, id ASC`; returned `alertCursor` is `"0"` so the client's next
    cursor pull replays the tenant's alert history once, losslessly (insert-if-absent and the
    lifecycle guards make the replay idempotent).
  - `currentVersion`, `last_inbound_sync_version` and every non-alert delta are unchanged (S5).
- **D5 — Resolution propagation.** Because every UPDATE bumps `change_seq`, a cloud
  `resolvedAt` change is redelivered on the next cursor pull. POS keeps its existing guard: only
  rows with local status `active` are promoted to `resolved`; local `acknowledged` / `note` /
  `acted_at` / `actor_label` are never overwritten.
- **D6 — POS persistence and rollout.** POS stores the cursor in `local_configs` under key
  `last_forensic_alert_cursor`, sends it as the `alertCursor` query param only when stored, and
  applies alert rows + saves the cursor inside one SQLite transaction: the cursor is not persisted
  when alert application fails. If the response has no `alertCursor` (older backend), the stored
  cursor stays unchanged. Rollout order: backend first, POS second.
- **D7 — Migration is idempotent.** Up uses `CREATE SEQUENCE IF NOT EXISTS`,
  `CREATE OR REPLACE FUNCTION`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`,
  `DROP TRIGGER IF EXISTS` + `CREATE TRIGGER`, backfills only `change_seq IS NULL` rows, then sets
  default + `NOT NULL`; `CREATE INDEX IF NOT EXISTS`. Down drops index, trigger, function, column,
  sequence with `IF EXISTS`.
- **Inventory compliance**: no `R-01`..`R-07` requirement changes; this is alert delivery
  plumbing, not valuation, cost, lot or count behavior.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S1, S6, S10 (D1, D7) | backend writer (gentle-ai-worker): migration, entity, migration spec | `25713de6` |
| T2 | S2, S4, S6, S7, S9 (D2, D3, D4, D5) | backend writer: service, DTO, unit spec + FORCE-RLS db e2e | `4c76515b`, `f70e888f` |
| T3 | S3, S8, S9 (D6) | POS writer: sync_service, transaction, Flutter Floor tests | `967359b8` |
| T4 | S6, S10 | parent: OpenSpec + amendment note + evidence + E2E matrix | this commit |

## E2E matrix

| Layer | State | Proving artifact |
| --- | --- | --- |
| Backend | yes | `apps/admin_backend/test/sales/inbound-sync-forensic-alert-cursor.db.e2e-spec.ts` (real migration-built PostgreSQL schema, FORCE RLS, `NOSUPERUSER NOBYPASSRLS` role, real controller + ValidationPipe; 11 passed) · `npx jest --config ./test/jest-e2e.json --runInBand test/sales/inbound-sync-forensic-alert-cursor.db.e2e-spec.ts` · also migration + unit specs `npx jest src/migrations/1812000000000-AddForensicAlertChangeSequence.spec.ts src/modules/sales/services/inbound-sync.service.spec.ts --runInBand` → 100 passed |
| Owner Dashboard | N/A | no UI surface: device inbound transport only |
| POS | yes | Real Floor SQLite host tests: `flutter test test/data/services/sync_service_test.dart --concurrency=1` → 156 passed (6 new, RED observed first by neutralizing wiring/transaction: 6 failed). Physical S23 (`R5CWB2LQJDJ`) device run: `integration_test/forensic_alert_cursor_s23_hardware_e2e_test.dart` (real on-device Floor SQLite + real Dio against a real loopback `HttpServer`; 3/3 cases) built with `flutter build apk --debug -t integration_test/forensic_alert_cursor_s23_hardware_e2e_test.dart`, installed and launched; logcat `[S23_E2E_ALERT_CURSOR] E2E_RESULT: 3/3 ALL_TESTS_PASSED` (legacy pull stores cursor 1042; cursor pull inserts backfilled older alert and preserves local acknowledged/note; restarted SyncService sends 1050 and empty page is idempotent). No UI surface: background sync path. |

## Slice boundary

Branch `fix/489-forensic-alert-cursor` totals 2117 authored changed lines across 4 commits:
T1 migration slice ~493, T2 service+unit ~405, T2 FORCE-RLS e2e 580, T3 POS 675, plus this
record and docs. Suggested delivery shape: chained PRs — backend (T1+T2, with the e2e proof) first,
then POS (T3) + docs, or one atomic PR with an explicit size exception.

## Log

- **L1**: «#489,»
- **L2**: Decision D1–D7 recorded in this document before any source write (2026-12-17), per S6.
- **L3**: Implementation and evidence (2026-12-17): backend writer completed T1+T2 (unit 100/100, FORCE-RLS e2e 11/11, lint ratchet OK, nest build OK); POS writer completed T3; parent fixed the `DatabaseExecutor.transaction` compile error (cast to `sqflite.Database`, same as Floor-generated code), observed POS RED with the wiring/transaction neutralized (6 failures), then GREEN 156/156. `flutter analyze` clean on both POS files.
- **L4**: S23 device validation (2026-12-17): device attached (`R5CWB2LQJDJ`); `integration_test/forensic_alert_cursor_s23_hardware_e2e_test.dart` built, installed and run on the physical S23 with real Floor SQLite + real loopback HTTP → `E2E_RESULT: 3/3 ALL_TESTS_PASSED`. POS E2E row closed.
