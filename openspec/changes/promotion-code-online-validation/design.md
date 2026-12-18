# Design: Online Real-Time Validation of Convenio/Promotion Codes (`#948`)

## Architecture Overview

### 1. Shared Backend Eligibility & Quota Helper
To prevent divergence between `POST /promotions/validate` and the sale-sync redemption gate (`InvoicesService.recordPromotionRedemptions` / `PromotionsService.getUsageReport`), the eligibility and quota rules are centralized in:
- `apps/admin_backend/src/modules/promotions/helpers/promotion-eligibility.helper.ts`

Exports:
- `normalizePromotionCode(raw: string): string`
- `evaluatePromotionTemporalValidity(promotion, now?: Date): PromotionValidationReasonCode | null`
- `evaluatePromotionCustomerRestriction(promotion, customerId?: string | null): PromotionValidationReasonCode | null`
- `PROMOTION_ACTIVE_WINDOW_START_SQL`: canonical PostgreSQL expression for the `America/Managua` window start (`GREATEST(date_trunc(...), COALESCE(max_uses_window_started_at, '-infinity'::timestamptz))`).
- `PROMOTION_WINDOW_CAP_PREDICATE_SQL`: canonical subquery/predicate counting non-canceled redemptions in the active window.
- `resolvePromotionUsageStatus(manager, tenantId, promotion): Promise<{ effectiveUsedCount: number; isQuotaReached: boolean }>`

Both `PromotionsService.validateCode`, `PromotionsService.getUsageReport`, and `InvoicesService.recordPromotionRedemptions` consume these shared primitives so `#947` (accumulated) and `#1136` (windowed day/month + void exclusion) remain 100% consistent.

### 2. Backend Endpoint & Audit Transaction
- `PromotionsController.validate` (`@Post('validate')`, `@HttpCode(HttpStatus.OK)`) delegates to `PromotionsService.validateCode(tenantId, dto, actorUserId)`.
- Inside `runInTenantTransaction`:
  1. Query `promotions` by `(tenant_id, UPPER(TRIM(code)))` directly (no cache).
  2. Evaluate existence → `is_active` → temporal validity → customer restriction → quota.
  3. Insert one row into `promotion_code_validations` via `EntityManager` (same transaction).
  4. Return `{ valid, reasonCode, promotion }`.
- Table `promotion_code_validations` is created by migration `1812600000000-CreatePromotionCodeValidations` with:
  - `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`
  - `SELECT` and `INSERT` policies only (append-only, `direct:SI`)
  - CHECK constraints on `outcome` and `(outcome, reason_code)` consistency.

### 3. POS Hybrid Flow (`apps/pos_app`)
- `PromotionValidationPort` (`lib/domain/ports/promotion_validation_port.dart`) defines `PromotionSnapshot`, `PromotionValidationOutcome` (`Valid`, `Rejected`, `Unavailable`), and `validate({required String code, String? customerId})`.
- `DioPromotionValidationPort` (`lib/data/network/dio_promotion_validation_port.dart`) uses the human-authenticated `Dio` client (`promotions/validate`, 5s send/receive timeout) and maps `401`/`403`/`429`/`5xx`/network/timeout/`UnconfiguredBackendException` to `PromotionValidationUnavailable` (triggering D6 local fallback).
- `SaleViewModel.applyPromotionCode` becomes `Future<String?>` with D6 + D7:
  - Online + port configured → calls `port.validate(...)`.
  - Valid → stores snapshot override in `_onlineValidatedPromotions`, clears any pending/rejected state, applies via `_applyPromotions()`.
  - Rejected → records rejected promotion id (if snapshot present) to suppress stale local mirror, clears pending, does NOT fall back to local.
  - Unavailable or offline → falls back to `PromotionsEngine.validateCode(..., selectedCustomerId: _selectedCustomer?.id, allowCustomerConvenio: true)` and marks `validationPending: true` when a port is configured.
- `_PromotionCodeEntry` in `sale_view.dart` awaits `applyPromotionCode` and renders a visible `'Pendiente de confirmación'` badge on the code chip when `isPromotionCodeValidationPending(code)` is true.
