# Follow-ups de vales (#1179 y #1180)

Branch: `fix/vouchers-followups-1179-1180` (base `main` `a145ea22`). Resuelve las advisories **A1** y **A2** abiertas tras el cierre de #924 (`odd/tasks/vouchers-engine-924.md`, L14).

## Specs

De issue **#1179** (verbatim):
- **S1**: «Un vale con `expires_at` vencido y hold `RESERVED` vivo queda `EXPIRED` + fila `EXPIRED` de ledger en la misma petición que lo rechaza.»
- **S2**: «El mismo caso tras el revert de un hold vencido también persiste `EXPIRED` + fila de ledger.»
- **S3**: «El mensaje al cajero sigue siendo el uniforme (sin filtrar el motivo).»
- **S4**: «Test e2e real (PostgreSQL) que cubra ambos casos en `apps/admin_backend/test/vouchers/`.»

De issue **#1180** (verbatim):
- **S5**: «Política elegida (ventana de gracia / TTL / confirm por factura) definida y documentada en `odd/tasks/` o en el diseño del módulo.»
- **S6**: «Un confirm que llega después de que el hold expiró ya no deja el vale reutilizable mientras exista una factura emitida que lo consumió.»
- **S7**: «Test e2e real (PostgreSQL) del caso: redeem → el hold vence → confirm tardío con factura → el vale no puede canjearse otra vez.»
- **S8**: «El ledger registra la transición con actor y factura.»

## Decisión de diseño

- **D14 — Ventana de gracia para confirm tardío, protección de hold vivo y outbox no destructivo (#1180)**:
  1. **Backend (`VouchersService.confirm`)**:
     - Ventana de gracia: `VOUCHER_LATE_CONFIRM_GRACE_MS = 24 * 60 * 60 * 1000` (24 horas desde el vencimiento del hold).
     - `ConfirmVoucherDto` acepta `redemption_id?: string` opcional (`@IsOptional() @IsUUID()`).
     - Si el vale está `RESERVED` con hold **vivo** (`reserved_until > now`) y llega `redemption_id`: se verifica contra la última fila `RESERVED` en `voucher_transactions`; si no coincide, se rechaza con `400` (`VOUCHER_CONFIRM_HOLD_CONFLICT_MESSAGE` — nunca se roba la reserva viva de otro cajero).
     - Si el vale está `RESERVED` con hold **vencido** (`reserved_until <= now`) dentro de `VOUCHER_LATE_CONFIRM_GRACE_MS`, o volvió a `ACTIVE` tras un revert de hold vencido sin re-reservarse (validado contra la última fila `RESERVED` del ledger dentro de la ventana de gracia y coincidencia de `redemption_id` si vino): `confirm` transiciona atómicamente a `REDEEMED` y escribe la fila `REDEEMED` en `voucher_transactions` con `actor_id`, `invoice_id`, `terminal_id` y `metadata: { late_confirm: true, previous_hold_expired: true, ...(redemption_id) }`.
     - Un vale `ACTIVE` que nunca tuvo reserva (`RESERVED` ausente), o cuyo hold venció hace más de 24h, se rechaza con `400` (`VOUCHER_CONFIRM_INACTIVE_MESSAGE`).
     - Confirm idempotente por `invoice_id` intacto (`REDEEMED` con mismo `invoice_id` → `201`; otra factura → `400`).
  2. **POS (`VoucherConfirmOutbox` + `VoucherConfirmOutboxDao` + `DioVoucherRedemptionPort`)**:
     - `DioVoucherRedemptionPort.confirm` envía `redemption_id` cuando está presente.
     - En `VoucherConfirmOutbox.drainPending()`: ante `VoucherRedemptionRejected`, la fila **no** se borra silenciosamente; pasa a `sync_status = 'rejected'` (`attempts + 1`) mediante `markRejected(id)` y registra log de advertencia (`level: 900`) con `invoiceId`, `voucherId` y mensaje para reconciliación del operador, sin reintentos infinitos. Ante `VoucherRedemptionOffline`, incrementa `attempts` y permanece `'pending'`.
- **#1179 (A1)**: en `VouchersService.redeem()`, la expiración perezosa se evalúa **antes** del replay de hold vivo y cubre tanto `ACTIVE` como `RESERVED` (`status IN ('ACTIVE', 'RESERVED') AND expires_at IS NOT NULL AND expires_at <= now()`), limpiando `reserved_at`/`reserved_until`, insertando una fila `EXPIRED` con actor y terminal en `voucher_transactions`, y lanzando `VOUCHER_CODE_INVALID_MESSAGE` después del commit vía el sentinel `VOUCHER_EXPIRED_AT_VALIDATION`.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí | `apps/admin_backend/test/vouchers/vouchers-{t2,t3,t6-reads,rls}.db.e2e-spec.ts` · `npm run test:e2e -- --runInBand vouchers` · **4 suites, 72/72 passed** (incluye 2 nuevos de #1179 y 4 nuevos + 1 actualizado de #1180 en `vouchers-t3`) + `npm test -- --runInBand voucher-codes` **11/11 passed** + `npm run lint:ratchet` OK + `npx tsc --noEmit -p tsconfig.json` limpio |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | N/A | Sin superficie ni cambios en `apps/owner_dashboard` |
| POS — dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart`) | no | Bloqueado en esta sesión: `timeout 10 env ADB_MDNS=0 /mnt/c/Android/Sdk/platform-tools/adb.exe devices` salió con código 124 (timeout 10s sin respuesta). Tests de integración locales con Floor real + Dio stub (`voucher_confirm_outbox_test.dart`, `dio_voucher_redemption_port_test.dart`, `sale_view_model_voucher_test.dart`, `migrations_test.dart`): **57/57 passed** + `flutter analyze` limpio. |

## Tasks

- T1 — Backend #1179 (RED → Fix → GREEN): tests e2e en `vouchers-t3.db.e2e-spec.ts` + fix en `VouchersService.redeem()`. Specs: S1, S2, S3, S4.
- T2 — Backend #1180 (RED → Fix → GREEN, D14): `redemption_id` en `ConfirmVoucherDto`, gracia 24h + protección de hold vivo en `VouchersService.confirm()`, tests e2e en `vouchers-t3.db.e2e-spec.ts`. Specs: S5, S6, S7, S8.
- T3 — POS #1180 (RED → Fix → GREEN, D14): `redemptionId` en `VoucherRedemptionPort`/`DioVoucherRedemptionPort`, `markRejected`/`incrementAttempts`/`getRejectedConfirms`/`countRejected` en `VoucherConfirmOutboxDao`, actualización de `VoucherConfirmOutbox`, `build_runner`, tests y `flutter analyze`. Specs: S5, S6.
- T4 — S23 hardware E2E: intentado, bloqueado por timeout de `adb.exe devices` (exit 124).

## Log

- L1: TDD RED #1179 observado en `vouchers-t3.db.e2e-spec.ts`: 2/2 nuevos casos fallaron (`Expected: "EXPIRED", Received: "RESERVED"`). Tras fix en `VouchersService.redeem()`, 24/24 passed.
- L2: TDD RED #1180 observado en `vouchers-t3.db.e2e-spec.ts`: 3 nuevos casos fallaron (`late confirm RESERVED`, `late confirm ACTIVE`, `no hold stealing`). Tras D14 en `ConfirmVoucherDto` + `VouchersService.confirm()` y `tenantCId` para aislar el presupuesto del throttler (30/min), `npm run test:e2e -- --runInBand vouchers` → **4 suites, 72/72 passed**; `voucher-codes` **11/11 passed**; `lint:ratchet` OK; `tsc --noEmit` OK.
- L3: TDD RED #1180 POS observado en `voucher_confirm_outbox_test.dart` y `dio_voucher_redemption_port_test.dart`. Tras cambios en port/DAO/outbox + `flutter pub run build_runner build --delete-conflicting-outputs`, `flutter test --concurrency=1` sobre los 4 archivos → **57/57 passed**; `flutter analyze` → **No issues found**.
- L4: `timeout 10 env ADB_MDNS=0 /mnt/c/Android/Sdk/platform-tools/adb.exe devices` → exit 124 (timeout). Fila S23 marcada `no` en matriz E2E.
