# Specification: Online Real-Time Validation of Convenio/Promotion Codes (`#948`)

## Context
- Issue: `#948` (`feat(promotions): validación online en tiempo real de código de convenio`)
- Precedents: `#946` (bearer codes), `#947` (accumulated `max_uses`), `#1136` (windowed quota + `promotion_redemptions`), `#924` (online-at-checkout voucher pattern).
- Reference task file: `odd/tasks/issue-948-convenio-online-validation.md`.

## Decisions (D1–D9)

### D1 — Endpoint Contract
- **Route**: `POST /promotions/validate`
- **Transport classification**: `human` (`route-transport-registry.ts`), user JWT at checkout.
- **Request Body**:
  ```json
  {
    "code": "<string>",
    "customerId": "<uuid | null>"
  }
  ```
  - Code is NOT passed as a query param (`?code=`) so promotion codes do not leak into HTTP access logs.
  - Malformed body (`code` missing/empty/non-string, `customerId` non-null non-UUID) → `400 Bad Request` (0 audit rows).
  - Unauthenticated / missing capability → `401 Unauthorized` / `403 Forbidden` (0 audit rows).
- **Response (`200 OK` for every business outcome)**:
  ```json
  {
    "valid": true,
    "reasonCode": null,
    "promotion": {
      "id": "uuid",
      "code": "CORPO10",
      "name": "Convenio Empresa X",
      "type": "convenio",
      "restrictionType": "customer",
      "targetCustomerId": "uuid | null",
      "discountType": "percentage",
      "discountValue": 10,
      "minPurchase": 0,
      "startDate": 1700000000000,
      "endDate": 1800000000000,
      "isActive": true,
      "maxUses": 50,
      "maxUsesPeriod": "month",
      "usedCount": 12
    }
  }
  ```
  Optional snapshot metadata (`targetProductId`, `targetCategoryId`, `buyQuantity`, `getQuantity`, `priority`, `isStackable`, `daysOfWeek`, `startTime`, `endTime`, `maxUsesWindowStartedAt`) may also be included so the POS local engine can apply the server snapshot accurately (D7).
  When `valid` is `false`:
  - `reasonCode` is one of the closed set below.
  - `promotion` is `null` for `PROMOTION_NOT_FOUND` (and cross-tenant codes), or the promotion snapshot when the promotion exists in the caller's tenant so the POS can suppress a stale local mirror if needed.

- **Reason Codes (closed set)**:
  1. `PROMOTION_NOT_FOUND`
  2. `PROMOTION_INACTIVE`
  3. `PROMOTION_NOT_YET_VALID`
  4. `PROMOTION_EXPIRED`
  5. `CUSTOMER_REQUIRED`
  6. `CUSTOMER_MISMATCH`
  7. `USAGE_LIMIT_REACHED`

### D2 — Scope & Normalization
- Validates any tenant promotion code applied at checkout (`restriction_type` `customer` (convenio) and `bearer`, or `global` if a code is attached).
- Code normalization: `rawCode.trim().toUpperCase()`.
- Tenant is derived exclusively from the authenticated human session (`TenantInterceptor` + `runInTenantTransaction`), never from the request body.
- Unknown code and cross-tenant code return the exact same `200 { valid: false, reasonCode: "PROMOTION_NOT_FOUND", promotion: null }`.

### D3 — Authorization & Transport
- Guard stack on `PromotionsController`: `AuthGuard`, `RolesGuard`, `CapabilitiesGuard`, `TenantInterceptor`, `@RequireCapability('promotions')`.
- Allowed roles: `OWNER`, `MANAGER`, `CASHIER`, `WAITER`.
- Audit actor = JWT `sub`.

### D4 — Server-Owned Checks & Deterministic Precedence
Evaluated inside `runInTenantTransaction` directly against current PostgreSQL state (no cache, so `DELETE /promotions/:id` revokes immediately):
1. Existence in caller's tenant (`UPPER(TRIM(code)) = normalizedCode`) → `PROMOTION_NOT_FOUND`.
2. Active state (`is_active === true`) → `PROMOTION_INACTIVE`.
3. Temporal validity (evaluated in `America/Managua`, UTC-6 fixed):
   - `nowMs < start_date` → `PROMOTION_NOT_YET_VALID`
   - `nowMs > end_date` → `PROMOTION_EXPIRED`
   - `days_of_week` (ISO weekday `1..7` in America/Managua) → `PROMOTION_NOT_YET_VALID` if outside
   - `start_time`/`end_time` (`HH:mm` in America/Managua, including overnight windows) → `PROMOTION_EXPIRED` if past `end_time` on a same-day window, otherwise `PROMOTION_NOT_YET_VALID`.
4. Customer restriction:
   - `restriction_type === 'customer'` (or `type === 'convenio'` with `restriction_type !== 'bearer'`):
     - missing/empty `customerId` → `CUSTOMER_REQUIRED`
     - `customerId !== target_customer_id` → `CUSTOMER_MISMATCH`
   - `restriction_type === 'bearer'`: ignores `customerId`.
5. Quota (`max_uses`):
   - `max_uses === null`: unlimited.
   - `max_uses_period === null`: accumulated `used_count >= max_uses` → `USAGE_LIMIT_REACHED`.
   - `max_uses_period IN ('day', 'month')`: count of `promotion_redemptions` joined with non-canceled `invoices` (`i.is_canceled = false`) since `GREATEST(date_trunc(period, now() AT TIME ZONE 'America/Managua') AT TIME ZONE 'America/Managua', COALESCE(max_uses_window_started_at, '-infinity'::timestamptz))` `>= max_uses` → `USAGE_LIMIT_REACHED`.

### D5 — Advisory Validation (No Reservation)
- `POST /promotions/validate` does NOT reserve quota.
- `InvoicesService.recordPromotionRedemptions` remains the authoritative redemption + cap gate at sale sync.

### D6 — Hybrid POS Behavior
- When applying a promotion code on the POS:
  - If online and `PromotionValidationPort` is configured: call `POST /promotions/validate` with a bounded timeout (`<= 5s`).
    - `2xx valid = true` → apply code (no pending flag).
    - `2xx valid = false` → definitive rejection: show operational reason, do NOT apply, do NOT fall back to local, and suppress any stale local mirror for that promotion.
    - Transport/session failure (timeout, network error, `5xx`, `401`, `403`, `429`, unconfigured, malformed 2xx) → fall back to local `PromotionsEngine.validateCode` and mark the applied code as `validationPending: true` (visible in the cart chip).
  - If offline: run local `PromotionsEngine.validateCode`; if `PromotionValidationPort` is configured, mark applied code as `validationPending: true`.
  - Offline sale flow continues unchanged; `appliedPromotionCodes` / `appliedPromotionIds` still travel on the synced invoice.

### D7 — Local Discount Computation
- The POS computes discounts using `PromotionsEngine.evaluate(...)`.
- If the server snapshot differs from the local SQLite mirror, the POS applies the server snapshot for that sale without modifying the local mirror table.

### D8 — Append-Only Audit (`promotion_code_validations`)
- Every validation attempt (both `valid` and `rejected`) appends one row in the same tenant-bound transaction to `promotion_code_validations`:
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE`
  - `code varchar(128) NOT NULL`
  - `customer_id uuid NULL`
  - `outcome varchar(16) NOT NULL` (`'valid' | 'rejected'`)
  - `reason_code varchar(64) NULL`
  - `actor_user_id uuid NOT NULL`
  - `created_at timestamptz NOT NULL DEFAULT now()`
- RLS enabled + FORCED; SELECT and INSERT policies only (`promotion_code_validations|direct:SI`).
- `401`/`403`/`400` failures write no audit row. No secrets in payloads or logs.

### D9 — Out of Scope
- Quota reservation/locks, polling sync alternatives, multi-terminal topology (`#994`), promotion creation/edit UI, dashboard report changes, Bearer UI redesign.
