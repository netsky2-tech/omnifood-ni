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

- T1 — Backend bearer scope: allow `restriction_type = 'bearer'` (no `target_customer_id`, `code` required), keep convenio/customer rule unchanged. Specs: S1, S4. Route: inline. Commit: pending
- T2 — Dashboard bearer scope: schema + form radio + list/detail label. Specs: S1. Route: inline. Commit: pending
- T3 — POS bearer redemption: engine honours presented codes, VM validates existence/vigencia/active without a customer, checkout code entry. Specs: S2, S4. Route: inline. Commit: pending
- T4 — `used_count` traceability without customer linkage: POS reports applied bearer codes on the synced sale, backend increments the code's `used_count` idempotently. Specs: S3. Route: inline. Commit: pending

## Log

- L1: "Mientras me llega el dispositivo en esta semana de la impresora PT-210, vamos a avanzar a la etapa 3 de issues, que corresponde a:  ### ETAPA 4 — Evolución, Lealtad/Convenios, Deuda Técnica y Nuevos Verticales (P3 · 19 issues). Vamos a arrancar con #946"
- L2 (issue #946 body, verbatim requirements): "Permitir una promoción de tipo código ("código portador") que cualquier cliente pueda canjear al momento de cobrar sin necesidad de estar vinculado a un Customer específico. Hoy el MVP de convenio comercial exige `target_customer_id`, lo cual no cubre el escenario de cupones abiertos distribuidos por WhatsApp, folletos o SMS."
