# Feature: #492 — Secure offline-first sync of forensic-alert lifecycle events (OHAC)

- Issue: `#492` — `feat(sync): securely synchronize forensic-alert lifecycle events` (OPEN, `priority:p2`, `type:feature`, `status:approved` since 2026-09-22)
- Prerequisite on `main`: OHAC capability delivered (`apps/admin_backend/src/modules/identity/human-authorization/**`, POS `lib/domain/security/ohac_authorization_service.dart`); #491 removed the dead outbound alert API (CLOSED 2026-12-17)
- Prepared 2026-12-18 for handoff: an executing agent implements; the parent verifies. No code was written during preparation.

## Specs

- **S1 — Authorized objective (user's request, verbatim):**
  > "Bien, para avanzar mientras llega la impresora, vamos a hacer cosas de la Ola 1. Vamos con  5. #492 — Sync de alertas forenses (P2): status:approved, alcance acotado, y protege integridad/auditoría (lo local se registra pero no viaja). Es el mejor candidato de ingeniería pura para el hueco de hoy. preparamos odd y handoff para hacer la tarea en el otro agente"

- **S2 — Requested outcome (issue body, verbatim):**
  > "Define and implement secure, offline-first synchronization of forensic-alert lifecycle transitions (`acknowledged` and `resolved`) from a POS terminal to the backend without treating the Device Sync principal as human authority."

- **S3 — Authorization policy (issue body, verbatim):**
  > "- Both acknowledgement and resolution require an active `OWNER` or `MANAGER` with the dedicated `inventory.alerts.lifecycle.manage` permission.
  > - Every transition requires fresh local PIN reauthentication and an operation-bound OHAC assertion. A prior login or the Device Sync credential is insufficient.
  > - Self-authorization is allowed: operator and authorizer may be the same user after fresh PIN reauthentication. Dual custody is not required in v1.
  > - The backend derives tenant and terminal exclusively from the verified Device Sync principal and verifies the human actor through OHAC; body-supplied labels are never authority."

- **S4 — Lifecycle and conflict policy (issue body, verbatim):**
  > "- The projected state is monotonic: `active < acknowledged < resolved`. Resolution may move directly from active to resolved. No transition may regress state.
  > - `superseded` is system-only, requires a causal replacement alert reference, and cannot be requested by a human lifecycle action.
  > - Every valid authorized action is appended as an immutable lifecycle event. If an offline stale acknowledgement arrives after resolution, the event is retained as `accepted_no_effect` and the current projection remains resolved.
  > - An exact retry returns the original receipt. Reuse of an idempotency key or assertion for different canonical content is a permanent replay/conflict rejection.
  > - Concurrent events are ordered deterministically by backend acceptance sequence; client wall-clock time is evidence only and never decides precedence."

- **S5 — Canonical operation and transaction boundary (issue body, verbatim):**
  > "- Register a versioned OHAC operation contract, `forensic-alert.lifecycle.v1`, binding at minimum: lifecycle event ID, alert ID, requested transition, normalized note, POS acted-at timestamp, local monotonic sequence, operator ID, authorizer ID, and the source alert identity/version available to the terminal.
  > - Tenant ID, terminal ID, credential binding, policy epoch, authorization identity/role/permission, operation digest, and trust level come from the Device Sync principal plus verified OHAC assertion, not untrusted display fields.
  > - In one tenant-bound transaction after `app.tenant_id` is set and verified: validate alert visibility, verify OHAC, consume the assertion uniquely, append the lifecycle event, advance the monotonic projection if applicable, and persist the per-record receipt.
  > - The lifecycle event table and alert projection must have enabled and forced RLS. Tests must use a non-owner/non-bypass role."

- **S6 — Notes, visibility, and retention (issue body, verbatim):**
  > "- A trimmed, non-empty note is mandatory for both acknowledgement and resolution, normalized consistently before digesting, with a maximum of 500 characters.
  > - Notes must not contain PINs, tokens, credentials, payment data, or unnecessary personal data. Secrets and authorization verifier material must never enter payloads, logs, receipts, or telemetry.
  > - Full notes and actor details are visible only to same-tenant `OWNER`/`MANAGER` users with the lifecycle permission. Other permitted operator views receive only the projected state and non-sensitive timestamps.
  > - Lifecycle events are append-only and retained indefinitely in v1. A future archival policy may relocate immutable history but must not silently delete or rewrite it."

- **S7 — Delivery and failure policy (issue body, verbatim):**
  > "- The POS uses a durable per-event outbox. Local action and outbox insertion are atomic; selling and other sync domains continue when this domain fails.
  > - The backend returns one non-disclosing receipt per event: `applied`, `accepted_no_effect`, `retryable`, or `rejected_permanent`.
  > - Transient failures remain pending with bounded backoff. Permanent failures move to an operator-visible local quarantine and are never marked delivered automatically.
  > - Missing and cross-tenant alert IDs produce the same external rejection shape. Logs/telemetry may carry safe correlation IDs but never reveal another tenant's data.
  > - Inbound projection merges by monotonic state and acknowledged outbound receipts; it must never overwrite a newer pending or accepted local fact."

- **S8 — Acceptance criteria (issue body, verbatim):**
  > "- [ ] Product/security policy for acknowledge and resolve is documented and approved.
  > - [ ] The dependency on OHAC and its consumer-owned atomic verification boundary is satisfied.
  > - [ ] Device identity authenticates transport only; verified human authorization is required separately.
  > - [ ] POS lifecycle actions remain fully usable and durable while offline.
  > - [ ] Local transition and outbox write are atomic and survive process/device restart.
  > - [ ] Backend verification, authorization consumption, lifecycle history, and current-state projection commit in one tenant-bound transaction.
  > - [ ] Duplicate identical retries are idempotent; conflicting replay is rejected without leaking cross-tenant existence.
  > - [ ] One failed lifecycle record does not discard unrelated pending records.
  > - [ ] Inbound replay cannot overwrite a newer local pending or accepted lifecycle fact.
  > - [ ] Tests cover offline creation, restart, retry, duplicate delivery, stale/conflicting transitions, RLS isolation, forged actor labels, invalid/replayed authorization, and partial batches.
  > - [ ] No DGI invoice mutation or deletion behavior is introduced."

- **S9 — Approval boundary (issue body, verbatim):**
  > "This issue is approved for implementation planning and dependency-ready delivery. Approval does **not** waive the OHAC prerequisite and does not authorize reviving the methods removed by #491 without the versioned contract, append-only outbox, RLS, and atomic verification boundary above."

- **S10 — Handoff boundary (S1, verbatim):** "preparamos odd y handoff para hacer la tarea en el otro agente" — the implementing agent writes code + tests on a feature branch and returns evidence; the parent verifies before PR/merge.

## Tasks

- [x] `T1` (S5, S9) [implementer] Design and record the versioned operation contract `forensic-alert.lifecycle.v1`: canonical payload fields, note normalization (trim, max 500), canonical digest builder, idempotency key, local monotonic sequence; document it in `openspec/changes/forensic-alert-lifecycle-sync/` (spec + design) before any code — commit: `a935d433`
- [x] `T2` (S3, S7) [implementer, POS] Remove placeholder actor `manager-1` in `forensic_alert_view.dart`; capture the authenticated local human operator + authorizer and require fresh PIN reauthentication; mint an operation-bound OHAC assertion via `ohac_authorization_service.dart`/`ohac_assertion_emitter.dart`; register the new lifecycle outbox in `ohac_outbox_registry.dart` — commit: `bd99a7c2`
- [x] `T3` (S7) [implementer, POS] Floor migration (v93 → v94) adding durable append-only local lifecycle-event outbox + alert lifecycle projection fields (acknowledged state, note, actedAt); write the local transition + outbox insert atomically (`@transaction` DAO, positional args only) — commit: `bd99a7c2`
- [x] `T4` (S5) [implementer, backend] Migration: append-only `forensic_alert_lifecycle_events` table (RLS enabled + FORCED) plus projection columns on `forensic_alerts` (acknowledged_at/note/actor/state); register constraints in `test/db/expected-db-errors.json` and the table in `scripts/schema-rls-coverage-manifest.txt` — commit: `1114b0ba`
- [x] `T5` (S3, S4, S5, S6) [implementer, backend] Device-authenticated ingestion endpoint + service: tenant from Device Sync principal, verify OHAC through `HUMAN_AUTHORIZATION_VERIFIER_PORT` with the `forensic-alert.lifecycle.v1` expected schema/digest, consume assertion uniquely, append event, advance monotonic projection (`active < acknowledged < resolved`, `accepted_no_effect` on stale), return per-record non-disclosing receipts (`applied|accepted_no_effect|retryable|rejected_permanent`), all in one tenant-bound transaction; add permission `inventory.alerts.lifecycle.manage` (OWNER/MANAGER) and classify the route `device` in `test/support/route-transport-registry.ts` — commit: `7663744b`
- [x] `T6` (S7) [implementer, POS] Outbox drain + receipt handling: batch submit, per-record outcomes (delivered / retry with bounded backoff / local operator-visible quarantine on `rejected_permanent`), one failed record never discards others; reconcile inbound alert projection with pending/accepted local facts without overwriting newer local state — commit: `984edc26`
- [ ] `T7` (S8) [implementer, tests] Real-PG `*.db.e2e-spec.ts` (`c8589b51`, 6/6 passed) + POS unit/Floor SQLite (`984edc26`, 32/32 passed + `flutter analyze` clean); S23 hardware E2E (`forensic_alert_lifecycle_492_s23_e2e_test.dart`) blocked by `adb.exe devices` timeout (exit 124) — commit: pending S23 run
- [ ] `T8` (S8, S10) [parent, after implementer returns] Independent `gentle-ai-verify`, CI green, PR + evidence, then decide closure — commit: pending

## E2E matrix

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí | `apps/admin_backend/test/inventory/forensic-alert-lifecycle-sync.db.e2e-spec.ts` · `npm run test:e2e -- --runInBand forensic-alert-lifecycle-sync` · **6/6 passed** (`NOSUPERUSER NOBYPASSRLS`, `SyncTransportGuard` + `HumanAuthorizationVerifierService`, RLS + replay + stale + partial batch + `superseded`) + `route-transport-registry` **18/18 passed** + `tenant-rls-coverage` **5/5 passed** + `lint:ratchet` OK + `tsc --noEmit` limpio |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | N/A | Sin superficie ni cambios en `apps/owner_dashboard` |
| POS — dispositivo físico S23 (`integration_test/*_s23_e2e_test.dart`) | no | Bloqueado en esta sesión: `timeout 5 env ADB_MDNS=0 /mnt/c/Android/Sdk/platform-tools/adb.exe devices` salió con código 124 (timeout). Tests locales reales (`forensic_alert_lifecycle_contract_test.dart`, `forensic_alert_lifecycle_outbox_test.dart`, `migrations_test.dart`): **32/32 passed** + `flutter analyze` limpio; test S23 escrito en `apps/pos_app/integration_test/forensic_alert_lifecycle_492_s23_e2e_test.dart`. |

## Operational map (verified 2026-12-18 by read-only explorer)

Reality on `main` (the implementer must confirm anchors before editing):

- **OHAC exists on main.** Backend module `apps/admin_backend/src/modules/identity/human-authorization/human-authorization.module.ts:1-69` exports `HumanAuthorizationVerifierService` + `HUMAN_AUTHORIZATION_VERIFIER_PORT` (`ports/human-authorization-verifier.port.ts:18`). Verifier checks `assertion.operationSchema !== expectedOperationSchema` (`services/human-authorization-verifier.service.ts:214`) and writes `operation_schema` / `operation_digest` / `local_audit_id` (`:388-403`). Contracts in `contracts/assertion.v1.ts`; wire schema `ohac.assertion.v1`. Nine OHAC tables via migrations `1809000000000`..`1809110000000`. `OhacTenantTransaction` in `rls/ohac-tenant-transaction.ts`.
- **No operation-contract registry exists today.** A domain passes `expectedOperationSchema` + `expectedOperationDigest` to the verifier port (`ports/human-authorization-verifier.port.ts:45,74,127`). There is no registry file and no DSI-6 credit-note registration — the `forensic-alert.lifecycle.v1` contract is new work (T1).
- **No domain consumes the verifier yet.** `HUMAN_AUTHORIZATION_VERIFIER_PORT` is referenced only inside the identity module. DSI-6 credit-note sync (`sync-credit-note-auth.guard.ts:34-206`) authorizes by role/tenant transaction, **without** OHAC. #492 is the first real consumer; do not reuse DSI-6's credit-note contract.
- **POS OHAC primitives exist:** `lib/domain/security/ohac_authorization_service.dart` (digest at `:314`), `ohac_assertion_emitter.dart` (`:40,131,192`), `ohac_authorization_port.dart` (`:80,94`), `ohac_outbox_registry.dart` (**registry currently empty**, §5.1 drain gate at `:40-47`), models `data/models/human_authorization/*`, `data/daos/human_authorization/ohac_delivery_dao.dart`. Floor DB version **93** (`data/database/app_database.dart:118`) → new migration is v94.
- **Forensic alerts today:**
  - Backend entity `modules/inventory/entities/forensic-alert.entity.ts:1-50` (has `resolved_at`, `actor_role`, `change_seq`; no acknowledgement/note/acted-at/history); service `forensic-alert.service.ts` (raw SQL INSERT, tenant-bound manager required); human routes `modules/audit/audit-summary.controller.ts:316` `GET alerts` and `:328` `POST alerts/:id/resolve` (transport class `human`, registry `test/support/route-transport-registry.ts:664`); `modules/audit/audit-logs.service.ts:202-252` (`listForensicAlerts`, `resolveForensicAlert` direct `resolved_at` update).
  - RLS: `1809310000000-EnforceChangeLogForensicRls.ts:44` forces RLS on `forensic_alerts`; `1812000000000-AddForensicAlertChangeSequence.ts` adds the `change_seq` trigger/index (#489).
  - POS: `presentation/services/alert_service_impl.dart` (local-only transitions with `isSynced:false`, no backend call), `ui/features/inventory/alerts/forensic_alert_view.dart` (placeholder `manager-1`), `data/daos/inventory/forensic_alert_dao.dart`, `data/models/inventory/forensic_alert_entity.dart`.
  - Inbound cloud→POS projection: `data/services/sync_service.dart:226-236` (durable `last_forensic_alert_cursor`), `:4233-4251` (`alertCursor` param), `:4880-5014` (apply inside one SQLite tx, insert-if-absent, `UPDATE ... SET status='resolved'`). This is the surface T6 must make monotonic-safe.
- **#491 removal is present on main** (no outbound alert methods; `route-transport-registry.spec.ts:142-148` asserts the retired route stays gone).
- **RBAC gap:** `inventory.alerts.lifecycle.manage` does not exist anywhere. Existing alert permission is `inventory.boh.alerts.view` (`modules/identity/guards/roles.guard.ts:13`, `security/permissions.enum.ts:78,136`, `dto/identity.dto.ts:218`, `guards/permissions.guard.ts:56`). Role defaults are code constants (no DB seed).
- **CI gates for new routes/tables:** `apps/admin_backend/test/support/route-transport-registry.ts` (every new route classified `device|human|platform|public`), `apps/admin_backend/test/db/expected-db-errors.json`, `apps/admin_backend/scripts/schema-rls-coverage-manifest.txt`, `npm run lint:ratchet`; Owner Dashboard rbac test `apps/owner_dashboard/src/features/entitlements/rbac-premium.test.ts` if a permission surfaces there.
- **Repo rules that bite this work:** Floor `@transaction` DAO methods take positional args only; every new invoice column must be copied in `_copyInvoiceEntity` (not applicable unless alerts touch invoices — they must not); never `npm run lint` (mutating) locally — use `npx eslint --fix <file>`; backend DB/e2e serialized (`--runInBand`); WSL2 12 GiB (cap Flutter `--concurrency=2`, no full suites while subagents run).

## Open risks for the implementer

- `forensic_alerts` already has forced RLS and a `change_seq` trigger — adding a new append-only table must mirror the forced-RLS pattern and update the coverage manifest; tests need a `NOSUPERUSER NOBYPASSRLS` runtime role.
- `forensic_alert_view.dart` placeholder `manager-1` is display-only today; removing it must not break existing local-only behavior while offline (S8).
- OHAC assertion wire schema is `ohac.assertion.v1`; `operationDigest` must digest the canonical payload exactly as T1 defines (note normalization included) — a mismatch surfaces only as a verifier rejection.
- Per-record receipts must not leak existence: the error body for a missing alert and a cross-tenant alert must be identical (S7).

## Log

- **L1 (Original user request, verbatim):** "Bien, para avanzar mientras llega la impresora, vamos a hacer cosas de la Ola 1. Vamos con  5. #492 — Sync de alertas forenses (P2): status:approved, alcance acotado, y protege
    integridad/auditoría (lo local se registra pero no viaja). Es el mejor candidato de ingeniería pura
    para el hueco de hoy. preparamos odd y handoff para hacer la tarea en el otro agente"
- **L2 (Evidence reviewed 2026-12-18):** full `gh issue view 492` body (Requested outcome, Approved product and security decisions 2026-09-22, Acceptance criteria, Approval boundary) and related issues (#491 CLOSED, #489 cursor doc `odd/tasks/issue-489-forensic-alert-cursor.md`, OHAC issues #256/#283/#244 CLOSED); read-only explorer map of `main` (OHAC module/verifier/port, no contract registry, no domain consumer, POS OHAC primitives + empty `ohac_outbox_registry`, forensic alert backend/POS surfaces, RBAC gap, CI gates). No code changed.
- **L3 (Implementation on `feat/492-forensic-alert-sync`, 2026-12-18):** Commits `a935d433` (OpenSpec `forensic-alert.lifecycle.v1`), `1114b0ba` (backend migrations `1812400000000` + `1812500000000` + forced RLS + manifest), `7663744b` (RBAC `inventory.alerts.lifecycle.manage`, `POST /v1/sync/forensic-alerts/lifecycle`, OHAC verifier integration, `route-transport-registry.ts`), `c8589b51` (`forensic-alert-lifecycle-sync.db.e2e-spec.ts` 6/6 passed), `bd99a7c2` (POS Floor v94, `ForensicAlertLifecycleOutbox`, OHAC re-PIN in `ForensicAlertView` sin `manager-1`), `984edc26` (inbound monotonic merge + POS unit/Floor tests 32/32 passed). S23 hardware E2E (`forensic_alert_lifecycle_492_s23_e2e_test.dart`) quedó bloqueado por timeout de `adb.exe devices` (exit 124).
