# Feature: #948 — Online real-time validation of convenio/promotion code (POS checkout)

- Issue: `#948` — `feat(promotions): validación online en tiempo real de código de convenio` (OPEN, `type:feature`, `priority:p2`, `status:needs-review`)
- Precedents to follow: `odd/tasks/promotions-bearer-946.md` (S2 local validation), `promotions-max-uses-947.md` (POS mirror non-authoritative; backend cap authority), `promotions-redemptions-1136.md`, `promotions-usage-trace-1132.md`, `convenio-report-949.md`; voucher online redeeming pattern (#924) in `apps/pos_app/lib/data/network/dio_voucher_redemption_port.dart`
- Prepared 2026-12-18 for handoff: the implementing agent writes code + tests on a feature branch and returns evidence; the parent runs the S23 hardware E2E and independent verification before PR/merge.

## Specs

- **S1 — Authorized objective (user's request, verbatim):**
  > "Vamos con  6. #948 — Validación online en tiempo real del código de convenio (P2): es la última abierta de la
  >     familia loyalty/convenios/vales y nace de un pedido concreto de cliente (revocar convenio al
  >     instante). Cierra la promesa comercial completa. Mismo ejercicio, preparamos handoff y odd para que mi otro agente lo implemente y tu verificas y validas que esté todo bien hecho antes de PR y merge"

- **S2 — Problem / expected outcome (issue body, verbatim):**
  > "Validar el código de convenio contra el backend en tiempo real al momento de aplicarlo en el POS, no solo contra la copia local de SQLite. Hoy el flujo es offline-first: la promoción se valida localmente y se sincroniza después."

- **S3 — Motivating example (issue body, verbatim):**
  > "Un comercio quiere revocar un código de convenio inmediatamente (ej. cliente dejó de ser corporativo) y que esa revocación se refleje al instante en el POS, sin esperar a la próxima sincronización."

- **S4 — Expected behavior (issue body, verbatim):**
  > "- Endpoint backend `POST /promotions/validate?code=...` (o similar) que verifique existencia, vigencia, restricción de cliente y cupo.
  > - Opcional: modo híbrido donde el POS intente validación online y, si falla por conectividad, caiga a la validación local con bandera de \"pendiente de confirmación\".
  > - Auditoría de cada intento de canje (éxito/fallo) con timestamp y usuario."

- **S5 — Environment anchors (issue body, verbatim):**
  > "- Backend: `apps/admin_backend/src/modules/promotions/controllers/promotions.controller.ts`, `services/promotions.service.ts`
  > - POS: `apps/pos_app/lib/presentation/features/sales/view_models/sale_view_model.dart`"

- **S6 — Decisions recorded for this delivery (fixes the `status:needs-review` ambiguity; implementer must follow unless parent overrides):**
  - **D1 — Endpoint contract:** `POST /promotions/validate` with body `{ "code": "<string>", "customerId": "<uuid|null>" }` (not `?code=` in the URL, so codes do not leak into access logs). Response `200` for every business outcome: `{ "valid": boolean, "reasonCode": string|null, "promotion": { id, code, name, type, restrictionType, targetCustomerId, discountType, discountValue, minPurchase, startDate, endDate, isActive, maxUses, maxUsesPeriod, usedCount } | null }`. Malformed body → 400; auth/capability → 401/403. Reason codes: `PROMOTION_NOT_FOUND`, `PROMOTION_INACTIVE`, `PROMOTION_NOT_YET_VALID`, `PROMOTION_EXPIRED`, `CUSTOMER_REQUIRED`, `CUSTOMER_MISMATCH`, `USAGE_LIMIT_REACHED`.
  - **D2 — Scope of codes:** validates any tenant promotion code applied at checkout (`restriction_type` `customer` (convenio) and `bearer`); tenant comes from the authenticated human session + RLS, never from the body. Unknown code and cross-tenant code return the exact same `PROMOTION_NOT_FOUND` shape.
  - **D3 — Authorization/transport:** reuse the existing promotions guard stack (`AuthGuard`, `RolesGuard`, `CapabilitiesGuard`, `TenantInterceptor`, capability `promotions`) — transport class `human` (user JWT at checkout), like `PromotionsController` and `VouchersController` redeem. Allowed roles: `OWNER`, `MANAGER`, `CASHIER`, `WAITER` (whoever can sell). Actor for audit = JWT `sub`.
  - **D4 — Checks the server owns:** existence, `is_active` (revocation = soft delete `DELETE /promotions/:id` sets `is_active=false`), vigencia (`start_date`/`end_date` epoch ms + `start_time`/`end_time`/`days_of_week`), customer restriction (`restriction_type` `customer` requires `customerId` matching `target_customer_id`; `bearer` ignores customer), quota (`max_uses` + `max_uses_period` day/month with the same America/Managua window semantics already used by `invoices.service.ts` cap gate). Extract the shared validity/cap checks into one helper used by both `promotions.service` validation and the sale-sync gate so they cannot diverge.
  - **D5 — No reservation:** validation is advisory. It does not reserve quota; the authoritative redemption + cap gate remains `recordPromotionRedemptions` at sale sync. Two tills validating the same code simultaneously is allowed; the sync gate decides.
  - **D6 — Hybrid POS behavior:** on applying a code, if online and the port is configured, the POS calls `POST /promotions/validate` with a bounded timeout (≤5s). Outcomes: `2xx valid=true` → apply; `2xx valid=false` → definitive rejection (show reason, do not apply, do NOT fall back to local); transport failure (timeout, network, 5xx, 401/403/429) → fall back to local validation and mark the applied code as **pending confirmation** (`validationPending: true`), visible in the cart chip; existing offline sale flow keeps working and the invoice keeps carrying `appliedPromotionCodes`/`appliedPromotionIds` so the backend gate applies at sync.
  - **D7 — Discount computation stays local:** the server returns the promotion snapshot for eligibility; the POS keeps computing the discount with the local engine (no duplicate pricing logic on the server response path). If the snapshot differs from the local mirror, the POS updates the applied promotion from the snapshot for that sale.
  - **D8 — Audit:** every validation attempt (valid and rejected) appends one row in the same tenant-bound transaction to a new append-only table `promotion_code_validations` (`id`, `tenant_id`, `code`, `customer_id` nullable, `outcome` = `valid` | `rejected`, `reason_code` nullable, `actor_user_id`, `created_at`), RLS enabled + FORCED, SELECT/INSERT only (same pattern as `promotion_redemptions` / migration `1811800000000`, manifest `promotion_code_validations|direct:SI`). Auth failures (401/403) write no row. No secrets in payloads/logs.
  - **D9 — Out of scope:** quota reservation/locks; polling sync alternative; multi-terminal topology changes (#994); promotion creation/edit UI; dashboard report changes; Bearer UI redesign.

- **S7 — Acceptance criteria (derived from S2–S6):**
  - Backend endpoint validates existence, vigencia, customer restriction and cupo and returns the D1 contract.
  - Revoking a convenio (`DELETE /promotions/:id`) makes the very next online validation reject it immediately (no sync wait).
  - Every validation attempt is audited (valid/rejected, reason, actor, timestamp) in an append-only RLS-forced table.
  - POS applies/rejects based on the online answer when online; on transport failure it falls back to local validation with a visible pending-confirmation flag; the offline flow is unchanged.
  - Backend real-PG e2e (non-owner/non-bypass role) covers: valid convenio, revoked immediately, not-yet-valid/expired/outside time window, customer mismatch/required, quota reached (max_uses and period window), bearer code, cross-tenant identical rejection, audit rows on success & failure, RBAC/capability/401/403.
  - POS tests cover: adapter outcomes (200 valid, 200 invalid with reason, timeout/5xx/401 offline), view-model online accept / definitive reject / offline fallback with pending flag.
  - Real S23 hardware E2E proving online apply + revoked-at-once rejection + offline fallback flag (parent runs it).
  - CI gates updated: route registry (`human`), `expected-db-errors.json` if new constraints, `schema-rls-coverage-manifest.txt`, `lint:ratchet`, `npx tsc --noEmit`, Flutter analyze.

## Tasks

- [x] `T1` (S4, S6) [implementer] Record the D1–D9 contract in `openspec/changes/promotion-code-online-validation/` (spec + design) before code, including the reason-code table and the shared validity/cap helper plan — commit: `e51b589c`
- [x] `T2` (S4, S6) [implementer, backend] Extract shared promotion validity/restriction/quota checks (used by the new validate service and by `invoices.service` cap gate); add `POST /promotions/validate` to `PromotionsController` (or a new controller classified `human` in `route-transport-registry.ts`) returning the D1 contract — commit: `933c0a17`
- [x] `T3` (S6) [implementer, backend] Migration: append-only `promotion_code_validations` table with FORCED RLS (SELECT/INSERT), constraints, manifest entry + `expected-db-errors.json`; write one audit row per validation attempt in the same tenant-bound transaction — commit: `933c0a17`
- [x] `T4` (S7) [implementer, backend] Real-PG e2e `*.db.e2e-spec.ts` with `NOSUPERUSER NOBYPASSRLS` covering all S7 backend cases (incl. immediate revocation, quota windows, cross-tenant identical rejection, audit rows, RBAC) — commit: `933c0a17`
- [x] `T5` (S6, S7) [implementer, POS] Add `PromotionValidationPort` + Dio adapter (human-authenticated Dio, like `DioVoucherRedemptionPort`); wire `applyPromotionCode` in `sale_view_model.dart` with D6 outcomes (online valid/invalid/offline fallback + `validationPending` flag); UI chip shows pending confirmation; tests for adapter + view model — commit: `4e451a6e`
- [x] `T6` (S7) [implementer, POS] Add S23 harness `apps/pos_app/integration_test/promotion_online_validation_948_s23_e2e_test.dart` (online valid, revoked-at-once rejection, offline fallback pending flag, real Floor SQLite) and fill `## E2E matrix` in this doc; `flutter analyze` + focused tests — commit: `b2c42954`
- [ ] `T7` (S7, S1) [parent, after implementer returns] Run the S23 hardware harness on `R5CWB2LQJDJ`, re-run backend e2e + gates + POS focused tests, independent `gentle-ai-verify`, then decide PR chain + merge — commit: pending

## E2E matrix

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí | `apps/admin_backend/test/promotions/online-validation-948.db.e2e-spec.ts` · `npx jest --config ./test/jest-e2e.json test/promotions/ --runInBand` · `11 suites, 89 passed (9/9 in online-validation-948.db.e2e-spec.ts)` |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | N/A | D9 out of scope (sin cambios de UI en dashboard/backoffice) |
| POS — dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart`) | sí | `apps/pos_app/integration_test/promotion_online_validation_948_s23_e2e_test.dart` en `R5CWB2LQJDJ` (SM-S918B, Android 17/API 37): `[E2E-948] ALL_CHECKS_PASSED` (online valid con snapshot 20%, revocado rechazado al instante pese al espejo local activo, fallback offline con badge "Pendiente de confirmación" + 10% local, 0 FlutterErrors); POS focalizados 77/77 + `flutter analyze` limpio |

## Operational map (verified 2026-12-18 by read-only explorer)

- **Backend promotions module:** `PromotionsController` (`modules/promotions/controllers/promotions.controller.ts`) — guards `AuthGuard, RolesGuard, CapabilitiesGuard` + `TenantInterceptor`, class-level `@RequireCapability('promotions')`; routes: GET list/id (OWNER/MANAGER/CASHIER/WAITER), `GET /:id/usage` (#1136), POST/PATCH/DELETE (OWNER/MANAGER), `POST /:id/renew-window`; **no validate-code route exists**. Service `promotions.service.ts` (all in `runInTenantTransaction`; `create`/`update` run `assertValidTargetCategory`, `assertValidTargetCustomer`, `assertUniqueCode`, `assertConvenioIsCoherent`; `remove` = soft delete `is_active=false`; convenio gated by `EntitlementsService` + `assertCapabilitiesGranted(['promotions.convenio'])`).
- **Entity `promotion.entity.ts`:** table `promotions`, unique `(tenant_id, code)`, fields `type` (incl. `CONVENIO`), `code`, `target_customer_id`, `restriction_type` `global|customer|bearer`, `used_count`, `max_uses`, `max_uses_period` `day|month` + `max_uses_window_started_at`, `is_active`, validity `start_date`/`end_date` epoch ms + `start_time`/`end_time`/`days_of_week`.
- **Ledger/audit precedent:** `entities/promotion-redemption.entity.ts` table `promotion_redemptions` (append-only, RLS SELECT/INSERT, unique `(tenant_id, invoice_id, promotion_id)` and `(tenant_id, idempotency_key, promotion_id)`), migration `1811800000000`, manifest `promotion_redemptions|direct:SI`. Recorded in `sales/services/invoices.service.ts:1808` during sale sync; cap gate `:1964-1985` (Managua window, joined to non-canceled invoices); void rewinds quota (`:692`); renewal audit `PROMOTION_CAP_WINDOW_RENEWED` (:352-400). Reports `GET /promotions/:id/usage`, `reporting/convenios-949.db.e2e-spec.ts`.
- **POS promotions today (all local):** model `domain/models/sales/promotion.dart` + entity + `data/daos/sales/promotion_dao.dart`; engine `domain/services/sales/promotions_engine.dart` (`validateCode`, `evaluate`, convenio scoped to `targetCustomerId`, `usageLimitReached` non-authoritative); `sale_view_model.dart:1945` `applyPromotionCode(rawCode)` (synchronous, purely local: engine.validateCode → `_presentedPromotionCodes` → `_applyPromotions()`), `:1976` `removePromotionCode`, `:2028` `applyVoucherCode` (online precedent); `_appliedBearerCodes`/`_appliedPromotionIds` ride on the synced invoice; UI entry `ui/features/sales/sale_view.dart:3612` (+ chips `:3672`); inbound sync `data/services/sync_service.dart:5170-5249` (camelCase fields incl. `isActive`; no tombstones — soft delete arrives as `isActive:false`), backend `inbound-sync.service.ts:1810` `fetchPromotionDeltas`.
- **Online-at-checkout precedent (#924 vouchers):** port `domain/ports/voucher_redemption_port.dart`, Dio adapter `data/network/dio_voucher_redemption_port.dart` (human-authenticated Dio via CloudAuthInterceptor; named outcomes: 2xx accepted, 4xx rejected verbatim, network/timeout/5xx/unconfigured → OFFLINE, never fabricated success), view-model gating on `_connectivityService?.isOnline`, wiring in `sale_view_model_wiring.dart`/`main.dart:605`, backend `VouchersController` guard stack copied from PromotionsController, transport `human` (`route-transport-registry.ts:698`).
- **CI gates:** `apps/admin_backend/test/support/route-transport-registry.ts` (entry for any new controller; spec `src/core/http/route-transport-registry.spec.ts`), `test/db/expected-db-errors.json`, `scripts/schema-rls-coverage-manifest.txt`, `scripts/lint-baseline-manifest.txt` (`lint:ratchet`), RBAC assertions inside `test/promotions/*.db.e2e-spec.ts` (`NOSUPERUSER NOBYPASSRLS`), `apps/owner_dashboard/src/features/entitlements/rbac-premium.test.ts` if a permission surfaces there.
- **Repo rules that bite:** `runInTenantTransaction` for all tenant DB access; forced RLS on new tables; never `npm run lint` (use `npx eslint --fix <file>`); DB/e2e serialized `--runInBand`; WSL2 12 GiB (`flutter test --concurrency=2` or focused `--concurrency=1`); Floor `@transaction` positional args only; no secrets in logs/payloads.

## Open risks for the implementer

- Revocation path: `remove` sets `is_active=false`; the online check must read current DB state inside the tenant transaction (no cache) so revocation is immediate.
- Quota window logic exists only inside `invoices.service`; extracting it must not change sale-sync behavior (#1136/#947 regressions) — pinned by existing `test/promotions/*.db.e2e-spec.ts`.
- `applyPromotionCode` is currently synchronous; making it async must not break existing callers/tests (keep the local path available when offline and preserve existing offline tests).
- Voucher adapter treats 4xx as definitive rejection; for promotions a 401/403/429 is a transport/session problem, not a code rejection — keep those in the "unavailable → local fallback with pending flag" bucket per D6.
- Audit rows on every attempt can grow; keep the row minimal per D8.

## Log

- **L1 (Original user request, verbatim):** "Vamos con  6. #948 — Validación online en tiempo real del código de convenio (P2): es la última abierta de la
    familia loyalty/convenios/vales y nace de un pedido concreto de cliente (revocar convenio al
    instante). Cierra la promesa comercial completa. Mismo ejercicio, preparamos handoff y odd para que mi otro agente lo implemente y tu verificas y validas que esté todo bien hecho antes de PR y merge"
- **L2 (Evidence reviewed 2026-12-18):** `gh issue view 948` (body, labels `type:feature`/`status:needs-review`/`priority:p2`, no comments); memory obs `10339` (convenio commercial MVP deferred items incl. online validation) and `10937` (backlog classification); read-only explorer map of `main` (promotions backend controller/service/entity, redemptions ledger + cap gate, POS engine/view-model/inbound sync, voucher #924 online pattern, CI gates). No code changed.
- **L3 (Implementation, 2026-12-18):** commits `e51b589c` (OpenSpec contract), `933c0a17` (backend endpoint `POST /promotions/validate` + audit table `promotion_code_validations` RLS FORCED + shared eligibility helper + e2e 9/9), `4e451a6e` (POS `PromotionValidationPort` + Dio adapter + hybrid `applyPromotionCode` + pending badge + tests), `b2c42954` (S23 harness), `fae5afd0` (ODD matrix).
- **L4 (Parent verification, 2026-12-18):** re-ran backend: `test:e2e test/promotions/` 89/89 (11 suites, 9/9 in `online-validation-948`), `route-transport-registry` 18/18, `verify-schema-build.sh` PASS, `tsc --noEmit` OK; POS focused 77/77 + `flutter analyze` clean. Found and fixed 2 verification findings: (1) `DioPromotionValidationPort` posted relative `'promotions/validate'` → Dio 5 concatenates `baseUrl ... /api` literally into `/apipromotions/validate` (404 → always Unavailable → online validation never ran in production); fixed to `'/promotions/validate'` and the adapter test now asserts the full resolved URI against the production baseUrl (note: `DioVoucherRedemptionPort` still uses the same relative style — flagged to the human as separate follow-up); (2) S23 harness offline step reused the code rejected online in step 3, which is suppressed by `_onlineRejectedPromotionIds` on purpose; harness now uses a second active local mirror code `BETA10` for the offline fallback scenario. Re-ran S23 on `R5CWB2LQJDJ`: `[E2E-948] ALL_CHECKS_PASSED`.
