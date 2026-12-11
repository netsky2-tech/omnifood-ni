# Feature: DGI Disposición Técnica 09-2007 Compliance (#539)
Branch: `feat/dgi-dt09-2007-compliance` | Scope: POS (`apps/pos_app`), Backend (`apps/admin_backend`), Dashboard (`apps/owner_dashboard`)
Normative references: DT 09-2007 (La Gaceta No. 134, 16-Jul-2007) · `docs/inventario_marco_normativo.md` (`R-03`, `R-04`)

## Specs

- **S1 (DT 09-2007 Ordinal QUINTO — Número de autorización DGI):**
  > "QUINTO: Los contribuyentes autorizados para utilizar sistema de facturación computarizado deberán registrar el número de autorización otorgado por la DGI en la parte inferior derecha de cada factura."
  - Fix remaining S1 gaps: (a) `ReceiptLayoutFormatter.fiscalAuthorizationLines` must right-align **every** line (including wrapped lines on 58mm / 32-col thermal paper, never falling back to left-indented `formatKeyValue`), and (b) `FiscalInboxHandler.isProjectionComplete` must include `dgiAuthorizationCode` so replay repairs local drift. Never fabricate a default/placeholder.

- **S2 (DT 09-2007 Ordinal TERCERO 3.4 — Anulación mismo día vs. Nota de Crédito días posteriores + reversión de inventario):**
  > "3.4 Devoluciones y/o anulaciones: Cuando se efectúen devoluciones y/o anulaciones de facturas en días posteriores al de la fecha de facturación original, es decir que no son anulaciones en el mismo día, se procederá de la siguiente manera: a. Elaboración de nota de crédito; correspondiente para efectuar anulación de factura Arto. 46 Ley de Equidad Fiscal y Arto. 102 de su Reglamento. Si el sistema de facturación está integrado al sistema de Inventario, el proceso de la nota de crédito deberá revertir el descargo del inventario y/o almacén, mediante comprobante que detalle el concepto de dicha operación con numeración consecutiva y fecha en que se efectuó. b. No hacer anulaciones en formularios de facturas computarizadas por las devoluciones que le efectuaron en días posteriores al de la fecha de facturación original."
  - Backend `voidAdminInvoice` and `syncBatch` (`SALE_CANCEL`) must reject cross-day voids (Managua calendar date) with an explicit message pointing to Credit Note.
  - Backend `createAdminCreditNote` must reverse inventory (matching original discharge quantities, consecutive voucher/sequence & date) when the origin sale discharged inventory.
  - Unblock POS `CREDIT_NOTE` sync in `SyncCreditNoteAuthGuard` when accompanied by audited supervisor authorization (`authorizedByUserId` + `authorizedByRole` in `{OWNER, MANAGER}` verified against active tenant user); fail closed otherwise.

- **S3 (DT 09-2007 Ordinal TERCERO 3.3.a / 3.3.b — Plan de contingencia / ingreso posterior de facturas manuales):**
  > "3.3 Plan de contingencia: ... a. Mantener un stop de facturas preimpresas ... la numeración correlativa del stop de facturas en existencia deberá ser diferente a la utilizada en el sistema de facturación computarizado. Debe reportar a la Dirección de Grandes Contribuyentes o Administración de Rentas, la numeración correlativa de estas facturas. b. Proceder a utilizar las facturas preimpresas ya sea a máquina de escribir o manualmente entregándole la factura original al cliente, una vez superado el problema de facturación deberá proceder a ingresar al sistema de facturación computarizado las facturas elaboradas manualmente e indicar con una nota el número de la factura manual que corresponde a esa factura elaborada, así como deberá imprimir las factura computarizada en original y copia, adjuntando como soporte la copia de la facturación manual."
  - Persist `contingency_manual_series`, `contingency_manual_number`, `contingency_manual_issued_at` on `Invoice` (POS + Backend + Sync DTO + migration with DB CHECK + unique partial index).
  - Enforce anti-collision: manual series cannot equal the computerized DGI prefix/series (DB/service validation, not UI-only).
  - POS back-entry flow prints computerized invoice in **ORIGINAL** and **COPIA** (marking the manual invoice cross-reference note on both).
  - Owner Dashboard displays contingency badge/reference and filter on sales/fiscal list; update `docs/operations/pilot-terminal-incident-procedure.md`.

- **S4 (DT 09-2007 Ordinal SEGUNDO 1.7 / 1.8 — Condición Contado/Crédito + Numeración inalterable):**
  > "1.7 Numeración de Facturas: Garantizar la continuidad numérica de las facturas, la numeración debe ser inalterable, en caso de usar formato preimpreso se debe garantizar que la numeración sea igual a la emitida por el sistema, diferenciando la factura de contado o crédito."
  > "1.8 Formalidades de Facturas: ... así mismo indicar si es factura de contado o crédito ..."
  - Persist `payment_condition` (`CONTADO` | `CREDITO`, default `'CONTADO'`) on POS & Backend `Invoice` + sync DTO + migration.
  - Always print `Condicion: Contado` (or `Condicion: Credito`) on every receipt (both text & ESC/POS), even when `payments` is non-empty.
  - Add real PostgreSQL integration test proving `trg_invoice_number_immutable` rejects `UPDATE invoices SET invoice_number = ...`.

- **S5 (Testing discipline — user requirement verbatim):**
  - "Recuerda siempre el flujo de testing TDD -> Triangulacion -> Integracion -> e2e real(sin mocks) y para casos relacionados a leyes/reglas investigar y buscar ejemplos oficiales para tener algo contra que contrastar nuestra feat"

## Tasks

- [x] **T1** (`S1, S4, S5`) | route: inline | commit: `51997151` — S1 58mm right-aligned DGI auth + `isProjectionComplete` check + S4 `paymentCondition` (`CONTADO`/`CREDITO`) POS/Backend + real PG test for `trg_invoice_number_immutable` (189 POS tests + 2 real PG DB tests green)
- [x] **T2** (`S2, S5`) | route: `gentle-ai-worker` | commit: `bddb5c43` — Backend same-day void enforcement (`voidAdminInvoice` & `SALE_CANCEL`) + `createAdminCreditNote` inventory reversal (126 unit tests + 2 real PG DB tests green)
- [x] **T3** (`S2, S5`) | route: `gentle-ai-worker` | commit: `545cfcf7` — Unblock POS `CREDIT_NOTE` sync in `SyncCreditNoteAuthGuard` with DB-verified supervisor authorization audit (40 unit/integration + 1 real PG HTTP E2E green)
- [x] **T4** (`S3, S5`) | route: `gentle-ai-worker` | commit: `a3066c94` — Backend contingency manual invoice schema, anti-collision constraints, sync DTO, list/filter API (158 unit tests + 2 real PG DB/HTTP tests green)
- [x] **T5** (`S3, S5`) | route: `gentle-ai-worker` | commit: `19e818d6` — POS contingency manual invoice back-entry flow, anti-collision check, ORIGINAL + COPIA thermal/text receipt print (129 Flutter tests green)
- [x] **T6** (`S3, S5`) | route: `gentle-ai-worker` + `gentle-ai-verify` | commit: `496d31e7` — Owner Dashboard contingency badge/filter, incident procedure doc update (`docs/operations/pilot-terminal-incident-procedure.md`), and independent verification (`gentle-ai-verify`: S1..S5 all **met**)

## Log

- **L1 (Original user request, verbatim):** "Siguiendo el camino del go-live estable (mas corto). Vamos a arrancar con ### ETAPA 0 — Bloqueantes duros de Go-Live (P0 · 14 issues), ya que Sin cerrar esto no conviene vender ni cobrar a clientes reales: hay riesgo fiscal DGI, pérdida de correlativos, fuga multi-tenant o fallos en ventas básicas. Vamos con #539 (DT 09-2007: autorización en ticket, anulaciones fuera de día, contingencia) para iniciar. Recuerda siempre el flujo de testing TDD -> Triangulacion -> Integracion -> e2e real(sin mocks) y para casos relacionados a leyes/reglas investigar y buscar ejemplos oficiales para tener algo contra que contrastar nuestra feat"
- **L2 (Scope decisions confirmed by user):**
  - S2: Backoffice + POS sync (block cross-day admin voids + inventory reversal on `createAdminCreditNote` + unblock POS `CREDIT_NOTE` sync with audited supervisor authorization).
  - S3: POS + Backend + Owner Dashboard view/filter for contingency manual invoices.
- **L3 (Official legal source & codebase audit evidence):**
  - Verbatim DT 09-2007 retrieved from Justia Nicaragua (`La Gaceta No. 134, 16-Jul-2007`).
  - `gentle-ai-explore` confirmed S1 is ~95% implemented (2 minor gaps left), S2 is ~70% implemented (3 critical gaps left), S3 is 0% implemented, S4 trigger exists (`1810000000000-EnforceInvoiceNumberImmutability.ts`) but lacks `paymentCondition` and DB test.
