# Design: Forensic Alert Lifecycle Sync (`#492`)

## 1. Architecture Overview
`forensic_alert_lifecycle_sync` connects POS local forensic-alert actions (`acknowledged`, `resolved`) to the backend via a durable, append-only outbox authenticated by Device Sync transport and authorized per-operation by OHAC (`ohac.assertion.v1`).

### 1.1 Backend Components
1. **Migrations**:
   - `1812400000000-CreateForensicAlertLifecycleEvents`: adds projection columns (`lifecycle_status`, `acknowledged_at`, `acknowledged_note`, `acknowledged_by_actor_id`, `resolved_note`, `resolved_by_actor_id`, `last_lifecycle_event_id`, `last_lifecycle_acted_at`) to `forensic_alerts` (backfilling `lifecycle_status = 'resolved'` where `resolved_at IS NOT NULL`) and creates append-only `forensic_alert_lifecycle_events` with `UNIQUE (tenant_id, idempotency_key)`, `UNIQUE (tenant_id, assertion_id)`, and `acceptance_seq bigint GENERATED ALWAYS AS IDENTITY`.
   - `1812500000000-EnforceForensicAlertLifecycleEventsRls`: enables + forces RLS on `forensic_alert_lifecycle_events` with append-only `SELECT` and `INSERT` policies (`forensic_alert_lifecycle_events|direct:SI` in `schema-rls-coverage-manifest.txt`).
2. **RBAC**:
   - Adds `inventory.alerts.lifecycle.manage` to `AppPermission` and grants it by default to `UserRole.OWNER` and `UserRole.MANAGER`.
3. **Ingestion**:
   - `ForensicAlertLifecycleSyncController` (`POST /v1/sync/forensic-alerts/lifecycle`, guarded by `SyncTransportGuard` + `@RequireSyncScopes('sync:push')`, classified `device` in `route-transport-registry.ts`).
   - `ForensicAlertLifecycleSyncService`: processes each batch record in an isolated `runInTenantTransaction(dataSource, principal.tenantId, ...)` — validates canonical payload & note normalization, checks idempotency/conflict, locks `forensic_alerts` row `FOR UPDATE`, calls `HUMAN_AUTHORIZATION_VERIFIER_PORT.verify(...)` with `expectedOperationSchema = 'forensic-alert.lifecycle.v1'` and computed `expectedOperationDigest`, appends immutable event, and advances monotonic projection.
4. **Visibility & Inbound Projection**:
   - `InboundSyncService.fetchAlertDeltas` emits `status` (`lifecycle_status`) and `acknowledgedAt` without leaking notes or human actor details.
   - `AuditLogsService` keeps `lifecycle_status` aligned when resolved via human dashboard.

### 1.2 POS Components
1. **Floor v93 → v94**:
   - `forensic_alerts` gains nullable `acknowledged_at`, `acknowledged_note`, `resolved_at`, `resolved_note`, `last_lifecycle_event_id`, `source_change_seq`.
   - New table `forensic_alert_lifecycle_outbox` stores durable append-only operations + serialized `ohac.assertion.v1` JSON + `local_monotonic_seq` + `delivery_status` (`pending` | `delivered` | `quarantined`) + `attempts` + `next_retry_at` + `last_reason_code`.
   - `ForensicAlertLifecycleOutboxDao.@transaction applyLocalTransitionAndEnqueue(updatedAlert, outboxEvent)` uses positional arguments only to atomically update the alert projection and enqueue the outbox row.
2. **OHAC Re-PIN & Outbox**:
   - `ForensicAlertView` removes the `manager-1` placeholder, requires a trimmed non-empty note (max 500 chars) and fresh local PIN, resolves the authenticated human operator (`AuthRepository.getCurrentUser()`) and `DeviceSyncCredentialStore.readCredential()`, and calls `OhacAuthorizationService.authorizeOperation(...)`.
   - `ForensicAlertLifecycleOutbox` implements `OhacAssertionBearingOutbox` and `OhacQuarantineReportingOutbox` (`outboxId = 'forensic_alert_lifecycle'`), registered in the shared `OhacOutboxRegistry`.
3. **Inbound Monotonic Merge (`SyncService`)**:
   - Ranks `active(0) < acknowledged(1) < resolved(2) < superseded(3)`.
   - Never regresses local status and never overwrites a local alert that has a `pending` or `delivered` lifecycle outbox event at equal or higher rank.
