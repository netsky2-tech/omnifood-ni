# Design: Scheduled Temporary VAT Exoneration Campaigns & VET Report (#1042 Etapa 1)

## Architecture Overview
1. **Backend (`apps/admin_backend`)**:
   - **Schema & RLS**: Two sequential migrations (`1812700000000-CreateVatExonerationCampaigns.ts` and `1812800000000-EnforceVatExonerationCampaignsRls.ts`) + `scripts/schema-rls-coverage-manifest.txt` (`vat_exoneration_campaigns|direct:SIUD`).
   - **Onboarding Module**:
     - `VatExonerationCampaign` entity, DTOs, `VatExonerationCampaignService` (using `runInTenantTransaction`, regime check via `FiscalSetupService` / `SystemParametersConfigActiveView`, overlap check, and `FiscalConfigVersionService.recordRevisionChange`), and `VatExonerationCampaignController`.
     - `FiscalConfigVersionService.getEffectiveFiscalPayload` includes `vatExonerationCampaigns` (active campaigns ordered by `starts_at ASC, id ASC`), automatically updating the JCS SHA-256 fingerprint and revision number.
   - **Sales Reporting Module**:
     - `VetExonerationReportService` + `ReportsController.getVetExonerationReport` (`GET /api/sales/reports/vet-exoneration`).
     - Uses `resolveReportingBounds(startDate, endDate)` for `America/Managua` UTC-6 bounds, queries `invoices` inside `runInTenantTransaction`, computes per-invoice exonerated VAT NIO matching `InvoiceFiscalCalculator`, and renders CSV/XLSX via `ExcelJS` + `toExportStreamableFile`.

2. **Owner Dashboard (`apps/owner_dashboard`)**:
   - **Settings → Fiscal Tab (`settings-page.tsx`)**: `VatExonerationCampaignsCard` below `FiscalSetupForm`. Reads `useFiscalSetup()` to gate creation/editing on `FiscalRegime.REGIMEN_GENERAL` and provides create/edit/deactivate flows with Managua date pickers and mandatory VET enrollment checkbox.
   - **Fiscal → Exports Tab (`fiscal-page.tsx`)**: VET Exoneration Report card reusing the page's `<DateRangePicker>` and `<ExportButtons />` backed by `downloadBinaryFile('/sales/reports/vet-exoneration?...')`.

3. **Flutter POS (`apps/pos_app`)**:
   - **Domain**: `VatExonerationCampaign` & `VatExonerationSchedule` (`apps/pos_app/lib/domain/services/sales/vat_exoneration_schedule.dart`) — pure, clock-injectable evaluator for `[startsAt, endsAt)` in `America/Managua`.
   - **Data Projection**: `FiscalInboxHandler` projects `vatExonerationCampaigns` into `local_configs['vat_exoneration_campaigns_json']` inside `FiscalConfigLocalDao.executeFiscalEnvelopeTransaction` (positional params unchanged) with full-snapshot clearing semantics and `FiscalProjectionKeys.currentVersion = 3`, plus `isProjectionComplete` verification for `FiscalProjectionRepairRunner`.
   - **Presentation & Printing**: `SaleViewModel` reads `vat_exoneration_campaigns_json` (with live refresh, no restart required), enforces 0% IVA + `acuerdoMinisterial` receipt reason during `[startsAt, endsAt)`, disables/ignores manual toggle when campaigns exist, and `sale_view.dart` renders the active/upcoming window indicator.

## Key Design Decisions & Edge Cases
- **Date Normalization in Campaign DTO**:
  - Date-only inputs (`YYYY-MM-DD`) are normalized in `America/Managua` (`-06:00`): `startsAt` → `T00:00:00.000-06:00`, `endsAt` → exclusive `nextDay(endDate)T00:00:00.000-06:00`. Full ISO-8601 timestamps with timezone are preserved as UTC instants.
- **CSV / XLSX Export Format for VET**:
  - Single-sheet structured report containing:
    1. Metadata block (Razón Social, RUC, Acuerdo Ministerial, Período Managua, Generado, Modo de cálculo IVA).
    2. Summary block (Última factura antes de la feria, Primera factura exonerada, Última factura exonerada, Total facturas exoneradas, Total IVA exonerado NIO).
    3. Detail table (Número, Fecha/Hora Managua, Cliente, RUC/Cédula, Subtotal NIO, Total NIO, IVA Exonerado NIO).
- **POS Clock & Reprint Safety**:
  - `SaleViewModel` accepts an injectable `DateTime Function()? clock` for deterministic unit and S23 testing.
  - Reprinting an existing invoice evaluates `VatExonerationSchedule.activeAt(invoice.createdAt, _vatExonerationCampaigns)` so historical VET invoices preserve their agreement number even after the campaign expires.
- **Live Campaign Refresh Without Restart (#1042 B2)**:
  - `SaleViewModel.refreshVatExonerationCampaigns()` re-reads `local_configs['vat_exoneration_campaigns_json']` and is awaited on EVERY checkout (`_processSaleInternal`, before the sale is computed/committed) and on every receipt path that resolves the effective exemption reason from live config (checkout auto-print and `_printInvoiceCopy`). A campaign synced or deactivated while the sale screen stays open therefore governs the NEXT sale and every subsequent print without recreating the VM or restarting the app; `loadCompanyTaxRegime()` keeps reloading campaigns as well, and the no-campaign manual behavior is untouched.
- **Total Exonerado NIO Mirrors `InvoiceFiscalCalculator` Per Line (#1042 A1)**:
  - For `pricesIncludeTax = true` the per-invoice exonerated VAT is summed per `invoice_items` line (`round2(lineTotal - round2(lineTotal / (1 + original_tax_rate)))`), because the calculator extracts the IVA from EACH charged line individually; document-level extraction drifts on multi-line tickets (2 x C$10.00: per line 1.30 + 1.30 = **C$ 2.60**, document level would give **C$ 2.61**). `pricesIncludeTax = false` keeps the legacy document-level `round2(subtotal * taxRate)` (exact — no per-line extraction rounding). Invoices without item rows (legacy) fall back to the document-level formula.
- **VET Acuerdo Field Without a Covering Campaign**:
  - When no active campaign covers the requested VET range, the export's `Acuerdo Ministerial` field is left EMPTY — never backfilled from the POS-local `tax_exemption_reason`, which is terminal-local configuration and can never be a server-side fallback (D7: zero fabricated fiscal literals; the campaign is the only server source for the acuerdo).
