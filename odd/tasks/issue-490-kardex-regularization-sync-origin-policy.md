# Issue #490 — Regularization sync rejects missing or tenant-invisible origins

Feature: `fix/490-regularization-sync-origin-policy`.

`POST /inventory/regularization/sync` accepted a correction whose origin movement was not
visible in the authenticated tenant: it saved a tenant-local `kardex_correction`, skipped the
movement costing update, and still incremented `syncedCount`. This change applies the approved
reject-and-retry policy atomically inside the existing tenant-bound transaction.

## Approved decision (recorded in issue #490 before implementation)

> Decision approved: reject and retry.
>
> A missing or tenant-invisible `originMovementId` must fail the batch atomically with the same
> non-disclosing result. No correction row is committed, `syncedCount` is not incremented, and
> the POS keeps the document pending until the origin is available or the document is
> remediated. This preserves eventual ordering without accepting a correction whose required
> movement transition was not applied.
>
> `triggerMovementId` must be evaluated under the same tenant-visibility rule unless
> implementation evidence proves it has no state-transition role and the issue records a
> narrower contract before writing code.

`triggerMovementId` follows the same tenant-visibility rule. Evidence: `syncCorrections` only
copies the trigger id into the correction row, and `approveRegularization` reads the trigger
movement only to derive the recalculated cost (`kardex-regularization.service.ts:157-177`). No
narrower contract is recorded; one rule keeps both movement references under a single
non-disclosing rejection.

## Specs

- **S1**: «Record the reject-versus-orphan decision before changing implementation.»
- **S2**: «Apply the policy atomically inside the existing tenant-bound transaction.»
- **S3**: «Define response/result semantics for missing and foreign origins without disclosing whether another tenant owns the id.»
- **S4**: «Cover same-tenant origin, nonexistent origin, foreign-tenant invisible origin, duplicate lineage, mixed batch rollback, and retry behavior under FORCE RLS with a non-bypass role.»
- **S5**: «Decide and test whether `triggerMovementId` follows the same visibility policy or has a different documented contract.»
- **S6**: «The API response never reports a correction as fully synced when its required state transition was not applied, unless the approved orphan contract names that distinct result.» · «Cross-tenant movement data remains invisible and immutable.» · «Batch atomicity, lineage idempotency, and append-only/DGI audit behavior remain intact.»

## Decisions

- **D1 — Rejection result**: `NotFoundException` (HTTP 404) with the message already used by the
  human approve route: `Movimiento de origen o disparador no encontrado para regularización.`
  (`kardex-regularization.service.ts:159-163`). Identical for a nonexistent id and for a
  foreign-tenant id, so the response never discloses ownership.
- **D2 — Validate before write**: per non-duplicate item, origin and trigger are resolved with
  `{ id, tenant_id }` inside the existing transaction before the correction row is created or
  saved. A missing or invisible movement throws, the transaction rolls back every earlier item
  of the batch, `syncedCount` is never returned, and no correction row is committed.
- **D3 — Duplicate lineage stays idempotent**: the `lineageHash` dedup check runs before
  movement validation, so retrying an already-synced correction still reports a duplicate
  instead of failing on history.
- **D4 — `triggerMovementId`**: same tenant-visibility rule (see above).
- **D5 — POS**: `SyncService._syncKardexCorrections` only logs on 2xx and catches `DioException`
  without clearing local `kardex_corrections` (`apps/pos_app/lib/data/services/sync_service.dart:3255`),
  so a rejected document stays pending and is retried on the next sync.
- **Inventory compliance**: no `R-01`..`R-07` requirement changes. The valuation formula is
  untouched; the change only prevents recording a regularization whose required costing
  transition could not be applied. The correction ledger stays append-only.

## E2E matrix

| Layer | State | Proving artifact |
| --- | --- | --- |
| Backend | yes | `apps/admin_backend/test/inventory/kardex-regularization-tenant-binding.db.e2e-spec.ts` — `npx jest --config ./test/jest-e2e.json test/inventory/kardex-regularization-tenant-binding.db.e2e-spec.ts` (FORCE RLS + `NOSUPERUSER NOBYPASSRLS` role; 9 tests) |
| Owner Dashboard | N/A | no UI surface: the sync route is device transport only |
| POS | N/A | no POS code change: the existing `DioException` path already leaves local corrections pending for retry |
