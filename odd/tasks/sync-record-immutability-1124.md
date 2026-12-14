# Sync apply path must not mutate the caller's record — issue #1124

Feature: `fix/sync-record-immutability-1124`. `classifyLegacySyncTime` stamps the resolved
inventory snapshot onto `record.invoice.items` in place; the receipt hash was computed over the
payload as received, so an in-process re-sync of the same object answers `IDEMPOTENCY_MISMATCH`.

## Specs

- **S1**: «La clasificación no debe modificar el record recibido. Debe operar sobre una copia (o devolver las marcas que hoy escribe in-place) para que el hash del receipt corresponda siempre al payload original y el objeto del llamador quede intacto.»
- **S2**: «El `payload_hash` del receipt, en cambio, se calculó sobre el record **original**.»
- **S3** (invariante que el fix NO puede romper): el snapshot resuelto (`inventorySnapshotVersion` / `inventorySnapshot`) se sigue persistiendo en la factura — es el motivo por el que la clasificación lo escribía.
- **S4**: un replay real del outbox (bytes originales) sigue respondiendo `DUPLICATE_REPLAY` y `used_count` no se incrementa dos veces.

## Tasks

- T1 — Test RED: el replay del outbox en `apps/admin_backend/test/promotions/bearer-used-count.db.e2e-spec.ts` reenvía el MISMO objeto `record` (no una copia prístina) y espera `DUPLICATE_REPLAY`. Specs: S1, S4. Route: inline. Commit: pending
- T2 — Fix: el camino de aplicación trabaja sobre una copia del invoice y de sus items. Specs: S1, S2, S3. Route: inline. Commit: pending
- T3 — Verificación (item 3: camino compartido por todos los terminales) + suites relacionadas. Specs: S1-S4. Route: gentle-ai-verify. Commit: n/a

## Log

- L1: "Vamos con el followup, antes de seguir con #947. Para no dejar deudas técnicas"
- L2 (issue #1124, verbatim): "`SaleInventoryOutcomeService.classifyLegacySyncTime` (camino legacy del batch de sync) **muta el objeto del llamador**: al clasificar una venta, escribe `inventorySnapshotVersion` / `inventorySnapshot` dentro de `record.invoice.items[*]`."
