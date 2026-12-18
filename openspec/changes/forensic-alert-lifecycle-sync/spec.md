# OpenSpec: Forensic Alert Lifecycle Sync (`forensic-alert.lifecycle.v1`)

- **Change**: `forensic-alert-lifecycle-sync`
- **Issue**: `#492` (`feat(sync): securely synchronize forensic-alert lifecycle events`)
- **Status**: Approved implementation contract

## 1. Versioned Operation Contract (`forensic-alert.lifecycle.v1`)

| Property | Value |
| :--- | :--- |
| `operationType` | `forensic_alert.lifecycle.transition` |
| `operationSchema` | `forensic-alert.lifecycle.v1` |
| `requiredPermission` | `inventory.alerts.lifecycle.manage` |
| `requiredRoles` | `OWNER`, `MANAGER` |
| `requiredTransportScope` | `sync:push` |
| `endpoint` | `POST /v1/sync/forensic-alerts/lifecycle` |
| `assertionSchema` | `ohac.assertion.v1` |

### 1.1 Note Normalization Rule (Identical in Backend TS & POS Dart)
1. Replace `\r\n` and `\r` with `\n`.
2. Apply `.trim()`.
3. Reject if empty (`length === 0`), exceeds `500` characters (`length > 500`), or contains ASCII control characters outside `\n` (`0x0A`) and `\t` (`0x09`).
4. Notes must not contain PINs, tokens, credentials, payment data, or unnecessary personal data.

### 1.2 Canonical Operation Payload
All fields are strings (number-free, null-free JSON) so both TypeScript and Dart pass `canonicalizeOhac` and produce identical SHA-256 digests:

```json
{
  "schema": "forensic-alert.lifecycle.v1",
  "lifecycleEventId": "<lowercase-uuid>",
  "idempotencyKey": "<lowercase-uuid>",
  "alertId": "<lowercase-uuid>",
  "requestedTransition": "acknowledged | resolved",
  "normalizedNote": "<1..500 trimmed chars>",
  "posActedAt": "<YYYY-MM-DDTHH:MM:SSZ>",
  "localMonotonicSeq": "<positive-decimal-integer-string>",
  "operatorUserId": "<lowercase-uuid>",
  "authorizerUserId": "<lowercase-uuid>",
  "sourceAlertVersion": "<decimal-change_seq-or-local>"
}
```

- `superseded` is **system-only** and MUST be rejected if requested by any human lifecycle event.
- `idempotencyKey` equals `lifecycleEventId` in v1.
- Canonical digest: `ohacDigest(canonicalizeOhac(utf8(JSON.stringify(payload))))` formatted as `sha256:<64-lowercase-hex>`.

## 2. Authorization & Trust Boundaries
- Transport authentication uses `SyncTransportGuard` (`DeviceSyncPrincipal`: `tenantId`, `deviceId` as canonical `terminalId`, `credentialId`, `credentialVersion`, `scopes`).
- Body-supplied actor/tenant/terminal display labels are NEVER authority.
- Human authorization uses `HUMAN_AUTHORIZATION_VERIFIER_PORT.verify(...)` inside the consumer's tenant-bound RLS transaction (`runInTenantTransaction`).
- Self-authorization (`operatorUserId === authorizerUserId`) is allowed after fresh local PIN reauthentication.

## 3. Monotonic State & Conflict Rules
- Projected states: `active < acknowledged < resolved < superseded`.
- Valid transitions: `active -> acknowledged`, `active -> resolved`, `acknowledged -> resolved`.
- Stale transitions (e.g. `acknowledged` arriving when projection is already `resolved` or `superseded`) are still appended as immutable history events with receipt outcome `accepted_no_effect`, without regressing projection.
- Exact retry of `(tenant_id, idempotency_key)` with matching `operationDigest` and `assertionId` returns the original stored receipt.
- Reuse of `(tenant_id, idempotency_key)` or `(tenant_id, assertion_id)` with different canonical content returns `rejected_permanent` (`REPLAY_OR_CONFLICT`).

## 4. Per-Record Non-Disclosing Receipts
Each item in a batch (1..50 records) is processed in its own tenant-bound transaction and returns:

```json
{
  "lifecycleEventId": "<uuid>",
  "idempotencyKey": "<uuid>",
  "outcome": "applied | accepted_no_effect | retryable | rejected_permanent",
  "reasonCode": "<string-or-null>",
  "projectedStatus": "active | acknowledged | resolved | superseded | null",
  "acceptanceSeq": "<decimal-string-or-null>"
}
```

- Missing alert IDs and cross-tenant alert IDs MUST return the exact same external receipt: `outcome: "rejected_permanent"`, `reasonCode: "ALERT_NOT_AVAILABLE"`, `projectedStatus: null`, `acceptanceSeq: null`.
- One failed record MUST NOT discard or roll back unrelated records in the same batch.
