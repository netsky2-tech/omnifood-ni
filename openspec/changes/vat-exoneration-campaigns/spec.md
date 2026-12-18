# Specification: Scheduled Temporary VAT Exoneration Campaigns (MHCP–INTUR–DGI) & VET Report (#1042 Etapa 1)

## Context & Normative Basis
- **Issue**: `#1042` (Etapa 1)
- **Normative References**:
  - `docs/DGI/dgi_marco_normativo_dt09_2007.md` (DGI Disposición Técnica No. 09-2007; periodic MHCP–INTUR–DGI Interinstitutional Agreements for Semana Santa, Fiestas Patrias, and Navidad/Fin de Año; VET enrollment requirement; zero hardcoded fiscal literals).
  - Base already shipped (#540 / #533): POS `global_tax_override` (0% IVA per sale) and `tax_exemption_reason` on 58mm/80mm text & ESC/POS receipts.
- **Timezone**: `America/Managua` (fixed `UTC-6`, no DST).

---

## Functional & Contract Decisions (D1–D8)

### D1 — Campaign Data Model (Backend)
- New tenant-scoped table `vat_exoneration_campaigns`:
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE`
  - `acuerdo_ministerial varchar(200) NOT NULL` (trimmed, length `1..200`)
  - `starts_at timestamptz NOT NULL`
  - `ends_at timestamptz NOT NULL`
  - `vet_enrollment_confirmed boolean NOT NULL DEFAULT false` (must be `true` when creating or activating)
  - `is_active boolean NOT NULL DEFAULT true` (soft delete only; rows are never hard-deleted)
  - `created_by_user_id uuid NOT NULL`
  - `created_at timestamptz NOT NULL DEFAULT now()`
  - `updated_at timestamptz NOT NULL DEFAULT now()`
- Constraints:
  - `ends_at > starts_at`
  - Non-empty trimmed `acuerdo_ministerial`
  - No overlapping active campaigns (`is_active = true`) for the same `tenant_id` (`starts_at < existing.ends_at AND ends_at > existing.starts_at` → HTTP `400`, code `CAMPAIGN_OVERLAP`). Adjacent windows `[t0, t1)` and `[t1, t2)` do NOT overlap.
- Security:
  - RLS enabled and **FORCED** (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY` + `ALTER TABLE ... FORCE ROW LEVEL SECURITY`) in a dedicated enforcement migration.
  - Per-command policies (`select`, `insert`, `update`, `delete`) using `resolveTenantRlsPredicate`.
  - Registered in `scripts/schema-rls-coverage-manifest.txt` as `vat_exoneration_campaigns|direct:SIUD`.

### D2 — Offline POS Delivery (Existing Fiscal Config Channel)
- Extend `EffectiveFiscalPayload` and `FiscalConfigSnapshot` with:
  ```ts
  vatExonerationCampaigns: Array<{
    id: string;
    acuerdoMinisterial: string;
    startsAt: string; // ISO-8601 UTC
    endsAt: string;   // ISO-8601 UTC
  }>;
  ```
- `FiscalConfigVersionService.getEffectiveFiscalPayload` queries active campaigns (`is_active = true`) for the tenant ordered by `starts_at ASC, id ASC`.
- Every campaign mutation (`create`, `update`, `deactivate`) calls `FiscalConfigVersionService.recordRevisionChange(tenantId, manager)` inside the same tenant transaction so changes propagate through:
  - `inbound-sync` `fiscal_config` delta snapshot
  - `terminal-priming`
  - `FiscalProjectionRepairService`
- POS (`FiscalInboxHandler` / `FiscalConfigLocalDao`) projects `vatExonerationCampaigns` into `local_configs` under key `vat_exoneration_campaigns_json` with full-snapshot clearing semantics (if empty/absent, delete key) and bumps `FiscalProjectionKeys.currentVersion` to `3`.

### D3 — Window Semantics & Manual Toggle Precedence (POS)
- Window interval is half-open `[starts_at, ends_at)` in `America/Managua` (UTC-6):
  - Dashboard calendar dates (`YYYY-MM-DD`) map to:
    - `starts_at = ${startDate}T00:00:00.000-06:00`
    - `ends_at = ${nextDay(endDate)}T00:00:00.000-06:00` (exclusive end)
  - Pure evaluator `VatExonerationSchedule.activeAt(now, campaigns)` returns the campaign where `!nowUtc.isBefore(startsAtUtc) && nowUtc.isBefore(endsAtUtc)`.
- Behavior matrix:
  1. **Active window (`activeAt != null`)**:
     - Sale IVA is forced to `0%` (`globalTaxOverride = true` on `Invoice`).
     - Receipt reason printed is `campaign.acuerdoMinisterial`, taking precedence over local `tax_exemption_reason`.
     - Manual toggle is disabled in UI and ignored.
  2. **Outside window, but tenant has configured campaigns (`campaigns.isNotEmpty`)**:
     - Sale reverts automatically to normal regime IVA (15% in Régimen General, `globalTaxOverride = false`).
     - Manual exemption toggle remains **disabled** in UI and **ignored** in `SaleViewModel` (prevents accidental 0% billing after `ends_at`).
  3. **No configured campaigns (`campaigns.isEmpty`)**:
     - Existing manual behavior is preserved intact (`_isGlobalTaxExempt` toggle + local `tax_exemption_reason`).
- POS UI displays an active-window indicator (`acuerdoMinisterial` + `"hasta dd/MM"`) when active, or an upcoming-window notice when a future campaign exists.

### D4 — Regime Eligibility
- Only `FiscalRegime.REGIMEN_GENERAL` is eligible for VAT exoneration campaigns.
- Attempting to create or activate a campaign for `CUOTA_FIJA` or `CONTROL_INTERNO` fails with HTTP `400`, code `NOT_ELIGIBLE_TAX_REGIME`.

### D5 — Backend CRUD Endpoints
- Controller: `VatExonerationCampaignController` at `@Controller('onboarding/fiscal-exoneration-campaigns')`.
- Guards & Interceptors: `AuthGuard`, `RolesGuard`, `PermissionsGuard`, `TenantInterceptor`.
- Transport registry: `human`.
- Endpoints:
  - `GET /api/onboarding/fiscal-exoneration-campaigns` — `@Roles(OWNER, MANAGER)`, `@RequirePermissions(ONBOARDING_READ)`
  - `POST /api/onboarding/fiscal-exoneration-campaigns` — `@Roles(OWNER, MANAGER)`, `@RequirePermissions(ONBOARDING_FISCAL_CONFIGURE)`
  - `PATCH /api/onboarding/fiscal-exoneration-campaigns/:id` — `@Roles(OWNER, MANAGER)`, `@RequirePermissions(ONBOARDING_FISCAL_CONFIGURE)`
  - `DELETE /api/onboarding/fiscal-exoneration-campaigns/:id` — `@Roles(OWNER, MANAGER)`, `@RequirePermissions(ONBOARDING_FISCAL_CONFIGURE)` (soft delete `is_active = false`)

### D6 — VET Exoneration Report (`GET /api/sales/reports/vet-exoneration`)
- Route: `GET /api/sales/reports/vet-exoneration?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&format=csv|xlsx` on `ReportsController` (`@Roles(OWNER, MANAGER)`, `ThrottlerGuard`, no `@RequireCapabilities`, `human` transport).
- Date range `[startDate, endDate]` is interpreted in `America/Managua` via `resolveReportingBounds`:
  - `startInclusiveUtc = ${startDate}T00:00:00.000-06:00`
  - `endExclusiveUtc = ${nextDay(endDate)}T00:00:00.000-06:00`
- Only non-canceled regular invoices (`is_canceled = false AND type = 'regular'`) are included.
- Required datasets:
  1. **Last invoice issued before the fair**: most recent non-canceled regular invoice with `created_at < startInclusiveUtc` (number, Managua timestamp, total).
  2. **First and last exonerated invoice during the fair**: first and last non-canceled regular invoice in range with `global_tax_override = true`.
  3. **Complete list of exonerated invoices in range**: number, Managua date/time, customer name (default `'CONSUMIDOR FINAL'`), customer RUC/tax ID (`customer_tax_id`), subtotal (NIO), total (NIO), exonerated VAT (NIO).
  4. **Total exonerated in NIO**: sum of per-invoice exonerated VAT NIO matching `InvoiceFiscalCalculator`:
     - `pricesIncludeTax = false`: `round2(subtotal * taxRate)`
     - `pricesIncludeTax = true`: `round2(total - round2(total / (1 + taxRate)))`
     - `taxRate <= 0`: `0`
     - Verified numeric cases (15% IVA):
       - `pricesIncludeTax = false`, catalog `C$ 100.00` → stored `subtotal = 100.00, total = 100.00` → `round2(100.00 * 0.15) = C$ 15.00`.
       - `pricesIncludeTax = true`, catalog `C$ 115.00` → stored `subtotal = 115.00, total = 115.00` → `impliedBase = round2(115.00 / 1.15) = 100.00` → `round2(115.00 - 100.00) = C$ 15.00`.
- Export header metadata: Tenant name, RUC, `acuerdo_ministerial` of campaign overlapping the range (if any), Managua date range, generation timestamp, and VAT calculation mode.
- Formats: `csv` (UTF-8 BOM) and `xlsx` (ExcelJS).

### D7 — Zero Hardcoded Fiscal Literals
- Agreement numbers, exemption reasons, and tax rates always come from campaign/tenant configuration; never hardcode `'POLITICA TEMPORAL'` or agreement strings.

### D8 — Out of Scope
- Automated submission to VET/SACFI; line-item exoneration; multi-branch (#532/#994); Cuota Fija changes; retroactive invoice editing.
