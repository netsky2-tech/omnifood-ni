# Promotions bearer (code carrier without a linked customer) — issue #946

Feature: `feat/promotions-bearer-946`. Adds a `bearer` scope to `Promotion` so a code can be
redeemed at the till by any customer, with traceability on `used_count`.

## Specs

- **S1**: «Nuevo `restriction_type` o modo `bearer` donde `target_customer_id` sea opcional/no requerido.»
- **S2**: «Al aplicar el código en el POS, validar existencia, vigencia y estado activo, sin exigir cliente seleccionado.»
- **S3**: «Trazabilidad de uso del código (`used_count`) sin necesidad de vincular a un customer.»
- **S4**: «Un comercio lanza una campaña "20% de descuento con el código VERANO25". Cualquier persona que presente el código en caja obtiene el descuento, independientemente de si tiene cuenta registrada en el sistema.»
- **S5** (surfaces named by the issue): «Backend: `apps/admin_backend/src/modules/promotions/`», «Dashboard: `apps/owner_dashboard/src/features/promotions/`», «POS: `apps/pos_app/lib/domain/services/sales/promotions_engine.dart`».

Existing contract that must keep holding (regression pins):
- `A convenio/customer-restricted promotion requires a target_customer_id` for `type: 'convenio'` and `restriction_type: 'customer'`.

## Tasks

- T1 — Backend bearer scope: allow `restriction_type = 'bearer'` (no `target_customer_id`, `code` required), keep convenio/customer rule unchanged. Specs: S1, S4. Route: inline. Commit: 9d8109b2
- T2 — Dashboard bearer scope: schema + form radio + list/detail label. Specs: S1. Route: inline. Commit: ca2fc96a
- T3 — POS bearer redemption: engine honours presented codes, VM validates existence/vigencia/active without a customer, checkout code entry. Specs: S2, S4. Route: inline. Commit: 03053a21
- T4 — `used_count` traceability without customer linkage: POS reports applied bearer codes on the synced sale (`appliedPromotionCodes`), backend increments the code's `used_count` idempotently inside the sale-apply transaction. Specs: S3. Route: inline + worker for the backend test. Commit: c82fcc86
- T5 — Independent verification (items 1 and 3 named): verdict Met for S1-S5, 40/40 backend promotions specs, 4/4 + 12/12 real-PostgreSQL db e2e, 25/25 + 12/12 POS suites, 64/64 dashboard, tsc clean, flutter analyze clean; differential probe of `toSyncJson` against base efa69db7 showed no difference. Route: gentle-ai-verify. Commit: n/a
- T6 — Durable pins for the two high-risk contracts: `sales_mapper_applied_codes_test.dart` (key omitted when empty, present with codes, entity round-trip) and `bearer_promotion_codes_migration_test.dart` (single nullable column, double migrate, legacy nulls, missing table). Specs: S3. Route: worker. Commit: f48379bd

## Delivery notes

- Slice boundary (recorded per the slice-size guard): T1+T2+T3 = 878 authored changed lines in 3
  commits; T4 = 624 more lines (12 files, incl. regenerated freezed/g.dart). T5/T6 add the verification record
  and the durable pins: 1766 authored changed lines in 5 commits. When publishing, choose the delivery shape (chained PRs vs one PR) before
  opening the PR — natural boundary: backend+dashboard (2 commits) vs POS (2 commits).
- Open follow-up found while testing T4 (NOT part of #946): SaleInventoryOutcomeService
  .classifyLegacySyncTime mutates the CALLER's record.invoice.items (stamps inventorySnapshotVersion
  /inventorySnapshot), so an in-process retry of the same object yields IDEMPOTENCY_MISMATCH while
  real outbox replays (original bytes) match. Needs its own ticket.
- High-risk items named by this diff: **item 1** (a new persisted invoice column + Floor migration
  86→87, and a new field on the synced invoice wire contract) and **item 3** (the sale-sync apply
  path in `invoices.service.ts` is shared by every terminal's sales). Both require an independent
  verifier before delivery.
- Hash-safety contract: `appliedPromotionCodes` is emitted ONLY when non-empty, so a sale that
  redeemed no code keeps a byte-identical payload (same rule as `customerName`).

## Log

- L1: "Mientras me llega el dispositivo en esta semana de la impresora PT-210, vamos a avanzar a la etapa 3 de issues, que corresponde a:  ### ETAPA 4 — Evolución, Lealtad/Convenios, Deuda Técnica y Nuevos Verticales (P3 · 19 issues). Vamos a arrancar con #946"
- L2 (issue #946 body, verbatim requirements): "Permitir una promoción de tipo código ("código portador") que cualquier cliente pueda canjear al momento de cobrar sin necesidad de estar vinculado a un Customer específico. Hoy el MVP de convenio comercial exige `target_customer_id`, lo cual no cubre el escenario de cupones abiertos distribuidos por WhatsApp, folletos o SMS."
