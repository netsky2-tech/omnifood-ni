# Snapshot de feedback LEALTAD para reimpresión fiel — issue #954

Feature: `feat/954-loyalty-reprint-snapshot`. Persiste el snapshot del bloque LEALTAD en `invoices.loyalty_feedback_json` para que la reimpresión y la pantalla lo reproduzcan exactamente como se emitió, sin recalcular saldos.

## Specs

- **S1** (issue, Problema): «El bloque **LEALTAD** del pie del ticket (puntos ganados/canjeados, saldo resultante) solo se imprime en la **primera emisión**. La reimpresión de ese mismo comprobante nunca lo incluye.»
- **S2** (issue, Decisión aceptada 2026-10-22): «se documenta el comportamiento actual y **no se recalcula** el saldo. Recomputarlo con el saldo *actual* del cliente imprimiría una cifra falsa sobre un documento histórico.»
- **S3** (issue, comportamiento esperado): «Persistir el snapshot al emitir: `loyalty_feedback_json` (columna JSON en `invoices`) o tabla `invoice_loyalty_feedback`.»
- **S4** (decisión humana 2026-12-17, alcance elegido): «Solo POS: columna loyalty_feedback_json en invoices» — «No toca el contrato de sync ni el backend.»
- **S5** (issue, comportamiento esperado): «La reimpresión lo renderiza **idéntico a la emisión**.»
- **S6** (issue, comportamiento esperado): «Facturas previas (sin snapshot) siguen omitiéndolo: nunca un saldo recalculado.»
- **S7** (issue, comportamiento esperado): «Migración local con bump de `user_version` y caso de rollback probado.»
- **S8** (issue, criterios de aceptación): «La reimpresión de una venta con lealtad reproduce el bloque exactamente como se emitió.»
- **S9** (issue, criterios de aceptación): «Las facturas sin snapshot no inventan ni recalculan saldos.»
- **S10** (issue, criterios de aceptación): «Paridad pantalla/papel (§24.2) para el bloque persistido.»
- **S11** (`docs/nhilos/nhilos_pos_experience_standard_v1.0.md` L1007, §24.2): «El detalle en pantalla debe coincidir 1:1 con el ticket de 80 mm (§45.1): mismas líneas, mismos totales, mismo orden. Toda divergencia entre pantalla y papel es **BLOCKER** (falsa certeza fiscal).»
- **S12** (issue, comportamiento actual): «El bloque no es fiscal: no altera líneas, descuentos ni totales.»
- **S13** (issue, entorno): «`reprintInvoice` → `printInvoiceFromSnapshot` no recibe feedback: la copia sale sin bloque LEALTAD.»

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

Every row names the proving artifact (test path · command · observed count). Unit, component,
in-memory or mocked specs NEVER fill a row. A layer that is `no` keeps its task OPEN and is named
in the PR body — never omitted.

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | N/A | Cambio local POS-only (S4): sin cambio de contrato de sync ni columna espejo. |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | N/A | Sin superficie de UI en el dashboard (S4). |
| POS — dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart`) | sí | `apps/pos_app/integration_test/loyalty_reprint_954_s23_hardware_e2e_test.dart` · `flutter build apk --debug -t integration_test/loyalty_reprint_954_s23_hardware_e2e_test.dart` + `adb -s R5CWB2LQJDJ install -r` + `am start` · **46/46 aserciones, `[E2E-954][RESULT] ALL_PASSED`**, 0 FlutterError; bloque reimpreso byte-idéntico a la primera emisión, factura sin snapshot reimpresa sin bloque, detalle de producción == papel 80 mm (§24.2), y tras la anulación la copia ANULADO y la reimpresión conservan el bloque byte-idéntico |

## Tasks

- T1 — Migración local 91→92: `ALTER TABLE invoices ADD COLUMN loyalty_feedback_json TEXT` (guarded) + bump de `AppDatabase` a 92 + registro en `allMigrations` + test de migración (columna añadida, filas previas legibles, re-ejecución segura, caso de rollback). Specs: S3, S7. Route: inline. Commit: 87372d3a
- T2 — Serialización JSON de `PostPaidFeedback`/`ProgramFeedback` (toJson/fromJson) + campo `loyaltyFeedbackJson` en `Invoice` (Freezed) + proyección en `SalesMapper` (`toInvoiceEntity`/`toInvoiceDomain`) sin tocar `toSyncJson`. Specs: S3, S4, S12. Route: inline. Commit: 87372d3a
- T3 — Persistencia en el camino de cobro: guardar el snapshot computado en la factura emitida (set `_lastPostPaidFeedback` → `loyalty_feedback_json`) y limpiarlo en el reset. Specs: S3, S5. Route: inline. Commit: d6769423
- T4 — Reimpresión fiel: `reprintInvoice`/`_printInvoiceCopy` leen `loyalty_feedback_json` de la factura y lo pasan al `ReceiptDocument`; render idéntico a la emisión; actualizar comentarios de decisión en `receipt_layout_formatter.dart` (L1023-1029, L1787-1789) y `receipt_document.dart` (L222-226). Specs: S5, S6, S8, S13. Route: inline. Commit: d6769423
- T5 — Pantalla: paridad 1:1 (§24.2) del bloque persistido en el detalle de una factura emitida; facturas sin snapshot no muestran bloque. Specs: S10, S11, S9. Route: inline. Commit: d6769423
- T6 — Tests: reemplazar el test que fija la conducta vieja (`test/domain/services/printer/receipt_tip_print_test.dart:325` "the loyalty block is never rendered on a reprint (not persisted)") por el nuevo contrato; cubrir S5/S6/S8/S9 (bloque idéntico byte a byte, sin snapshot no hay bloque ni recálculo). Specs: S5, S6, S8, S9. Route: inline. Commit: d6769423
- T7 — E2E real POS: integración SQLite real y `integration_test/*_s23_hardware_e2e_test.dart` en S23 física; llenar la fila POS de la matriz. Specs: S8, S10. Route: worker. Commit: (esta unidad)
- T8 — Cierre: PR con matriz E2E en el cuerpo, docs actualizadas, issue cerrada. Specs: S1-S13. Route: inline. Commit: (esta unidad)

Slice boundary (delivery shape): commit 1 `87372d3a` = esquema v92 + modelo/mapper/DAO + tests de migración y mapper (464 líneas); commit 2 `d6769423` = códec + persistencia en cobro + reimpresión + pantalla + tests (≈370 líneas propias, mocks regenerados); commit 3 = prueba en S23 + matriz + este documento.

## Log

- L1: "Vamos a partir de la ultima sesion,, terminó con esto: Quedan solo advisories menores anotados (sin tope duro de 10 filas en el ranking, validación de versión de UUID en el mapper POS, título del spec de migración). Buen cierre — nos vemos en la próxima. :) y vamos para la issue #954,"
- L2: Issue #954 leída (OPEN, `type:feature`, `status:needs-review`): «feat(loyalty): persistir snapshot de feedback post-venta para reimpresión fiel». Deja abierta la alternativa de mantener el comportamiento actual.
- L3: Decisión humana (2026-12-17): alcance «Solo POS: columna loyalty_feedback_json en invoices»; sin `toSyncJson` ni espejo en backend.
- L4: S7 «caso de rollback probado»: el repo no tiene mecanismo de downgrade (Floor solo migra hacia adelante; Android no soporta rollback de esquema). Se cubre como el resto de migraciones del repo: ADD COLUMN guardado + re-ejecución segura tras upgrade interrumpido, filas previas intactas con NULL, y tabla ausente = no-op. Documentado aquí y en el PR.
- L8: Segunda corrida en S23 con el fix `a14e49fd`: 46/46 aserciones ALL_PASSED, cubriendo la ruta de PRODUCCIÓN `InvoiceDetailScreen`/`InvoiceDetailsPanel` (mismas líneas canónicas que el papel 80 mm) y el camino ANULADO (la reescritura preserva `loyalty_feedback_json` byte a byte; copia ANULADO, detalle de la anulada y reimpresión posterior conservan el bloque).
- L7: Verificación independiente (Risk item 1 + item 3) halló 2 blockers y 1 gap de alcance, corregidos en el commit de fix: (a) `_copyInvoiceEntity` en `sales_repository_impl.dart` reconstruía `InvoiceEntity` sin `loyaltyFeedbackJson`, así que la anulación (void/applyRemoteVoid/markAsFailed) borraba el snapshot → la copia ANULADO y toda reimpresión posterior perdían el bloque; (b) el tripwire #548 `seededRow` de `sales_repository_impl_test.dart` quedaba rojo por la columna nueva (no se corrió `test/data/repositories` en la regresión inicial); (c) §24.2 no era alcanzable en producción: `InvoiceDetailsPanel` no mostraba el bloque → ahora renderiza las MISMAS líneas canónicas de `ReceiptLayoutFormatter.formatLoyaltyBlock` desde el snapshot persistido (nunca recalculado), con test de widget nuevo.
- L6: T7 ejecutado en S23 física (R5CWB2LQJDJ): 28/28 aserciones, `[E2E-954][RESULT] ALL_PASSED`; evidencia en la matriz E2E. Único boundary del harness: `_CapturingPrinterPort` (hardware térmico externo); la DB es Floor real (schema v92).
- L5: T1-T6 implementados: migration91_92 + AppDatabase v92 + InvoiceEntity.loyaltyFeedbackJson + Invoice.loyaltyFeedbackJson + SalesMapper (sin toSyncJson) + `InvoiceDao.updateLoyaltyFeedbackJson` + persistencia en el cobro + `_printInvoiceCopy` decodifica el snapshot + `ReceiptPreviewDialog` (§24.2) + tests nuevos y reemplazo del pin viejo.
