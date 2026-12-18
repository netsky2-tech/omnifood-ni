import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import { asQueryRows } from '../../onboarding/services/device-linking.service';
import { UserRole } from '../../identity/security/user-role.enum';
import { parseAssertionV1 } from '../../identity/human-authorization/contracts/assertion.v1';
import { OHAC_ERROR_CODE } from '../../identity/human-authorization/contracts/error-codes';
import {
  HUMAN_AUTHORIZATION_VERIFIER_PORT,
  type HumanAuthorizationVerifierPort,
  OHAC_VERIFICATION_DECISION,
} from '../../identity/human-authorization/ports/human-authorization-verifier.port';
import type { DeviceSyncPrincipal } from '../../identity/security/device-sync-principal';
import {
  buildForensicAlertLifecycleCanonicalPayload,
  FORENSIC_ALERT_LIFECYCLE_OPERATION_TYPE,
  FORENSIC_ALERT_LIFECYCLE_PERMISSION,
  FORENSIC_ALERT_LIFECYCLE_SCHEMA,
  FORENSIC_ALERT_STATUS_RANK,
  type ForensicAlertLifecycleTransition,
  type ForensicAlertProjectedStatus,
} from '../contracts/forensic-alert-lifecycle.v1';
import {
  type ForensicAlertLifecycleReceiptDto,
  type ForensicAlertLifecycleSyncBatchResponseDto,
  type ForensicAlertLifecycleSyncRecordDto,
} from '../dto/forensic-alert-lifecycle-sync.dto';
import { ForensicAlertLifecycleEvent } from '../entities/forensic-alert-lifecycle-event.entity';

const ALLOWED_ROLES = [UserRole.OWNER, UserRole.MANAGER] as const;

@Injectable()
export class ForensicAlertLifecycleSyncService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(HUMAN_AUTHORIZATION_VERIFIER_PORT)
    private readonly ohacVerifier: HumanAuthorizationVerifierPort,
  ) {}

  async ingestBatch(
    principal: DeviceSyncPrincipal,
    records: readonly ForensicAlertLifecycleSyncRecordDto[],
  ): Promise<ForensicAlertLifecycleSyncBatchResponseDto> {
    const receipts: ForensicAlertLifecycleReceiptDto[] = [];
    for (const record of records) {
      receipts.push(await this.ingestSingle(principal, record));
    }
    return { receipts };
  }

  private async ingestSingle(
    principal: DeviceSyncPrincipal,
    record: ForensicAlertLifecycleSyncRecordDto,
  ): Promise<ForensicAlertLifecycleReceiptDto> {
    const op = record.operation;
    const canonicalResult = buildForensicAlertLifecycleCanonicalPayload({
      lifecycleEventId: op.lifecycleEventId,
      idempotencyKey: op.idempotencyKey,
      alertId: op.alertId,
      requestedTransition:
        op.requestedTransition as ForensicAlertLifecycleTransition,
      note: op.note,
      posActedAt: op.posActedAt,
      localMonotonicSeq: op.localMonotonicSeq,
      operatorUserId: op.operatorUserId,
      authorizerUserId: op.authorizerUserId,
      sourceAlertVersion: op.sourceAlertVersion,
    });
    if (!canonicalResult.ok) {
      return this.rejected(
        op.lifecycleEventId,
        op.idempotencyKey,
        'INVALID_CANONICAL_OPERATION',
      );
    }

    const parsedAssertion = parseAssertionV1(
      Buffer.from(JSON.stringify(record.assertion), 'utf8'),
    );
    if (!parsedAssertion.ok) {
      return this.rejected(
        op.lifecycleEventId,
        op.idempotencyKey,
        OHAC_ERROR_CODE.MALFORMED_ASSERTION,
      );
    }
    const assertion = parsedAssertion.value;

    const { payload, digest } = canonicalResult;

    try {
      return await runInTenantTransaction(
        this.dataSource,
        principal.tenantId,
        async (manager) => {
          const eventRepo = manager.getRepository(ForensicAlertLifecycleEvent);

          // 1. Idempotency & replay/conflict check by idempotency_key.
          const existingByIdem = await eventRepo.findOne({
            where: {
              tenant_id: principal.tenantId,
              idempotency_key: payload.idempotencyKey,
            },
          });
          if (existingByIdem) {
            if (
              existingByIdem.operation_digest === digest &&
              existingByIdem.assertion_id === assertion.assertionId
            ) {
              return {
                lifecycleEventId: existingByIdem.id,
                idempotencyKey: existingByIdem.idempotency_key,
                outcome: existingByIdem.receipt_outcome as
                  | 'applied'
                  | 'accepted_no_effect',
                reasonCode:
                  existingByIdem.receipt_outcome === 'accepted_no_effect'
                    ? 'STALE_TRANSITION_ACCEPTED_NO_EFFECT'
                    : null,
                projectedStatus:
                  existingByIdem.projected_status_after as ForensicAlertProjectedStatus,
                acceptanceSeq: String(existingByIdem.acceptance_seq),
              };
            }
            return this.rejected(
              payload.lifecycleEventId,
              payload.idempotencyKey,
              'REPLAY_OR_CONFLICT',
            );
          }

          // 2. Assertion single-consumption check (different idempotency_key).
          const existingByAssertion = await eventRepo.findOne({
            where: {
              tenant_id: principal.tenantId,
              assertion_id: assertion.assertionId,
            },
          });
          if (existingByAssertion) {
            return this.rejected(
              payload.lifecycleEventId,
              payload.idempotencyKey,
              OHAC_ERROR_CODE.ASSERTION_REPLAY,
            );
          }

          // 3. Lock target alert within tenant RLS scope. Missing and
          // cross-tenant alerts produce the exact same non-disclosing receipt.
          const alertRows = asQueryRows<{
            id: string;
            lifecycle_status: string;
            resolved_at: Date | null;
          }>(
            await manager.query(
              `SELECT id, lifecycle_status, resolved_at
                 FROM forensic_alerts
                WHERE id = $1 AND tenant_id = $2
                FOR UPDATE`,
              [payload.alertId, principal.tenantId],
            ),
          );
          if (alertRows.length !== 1) {
            return this.rejected(
              payload.lifecycleEventId,
              payload.idempotencyKey,
              'ALERT_NOT_AVAILABLE',
            );
          }

          // 4. Verify OHAC assertion bound to DeviceSyncPrincipal + operation digest.
          const verification = await this.ohacVerifier.verify(
            manager,
            principal,
            {
              assertion,
              expectedTenantId: principal.tenantId,
              expectedTerminalId: principal.deviceId,
              requiredTransportScope: 'sync:push',
              expectedOperationType: FORENSIC_ALERT_LIFECYCLE_OPERATION_TYPE,
              expectedOperationSchema: FORENSIC_ALERT_LIFECYCLE_SCHEMA,
              expectedOperationDigest: digest,
              requiredRoles: ALLOWED_ROLES,
              requiredPermissions: [FORENSIC_ALERT_LIFECYCLE_PERMISSION],
              backendBuild: process.env.OMNIFOOD_BACKEND_BUILD ?? '',
              correlationId: payload.lifecycleEventId,
            },
          );

          if (verification.decision !== OHAC_VERIFICATION_DECISION.ADMITTED) {
            const code = verification.reasonCode ?? 'OHAC_DENIED';
            if (code === OHAC_ERROR_CODE.TEMPORARY_UNAVAILABLE) {
              return {
                lifecycleEventId: payload.lifecycleEventId,
                idempotencyKey: payload.idempotencyKey,
                outcome: 'retryable',
                reasonCode: code,
                projectedStatus: null,
                acceptanceSeq: null,
              };
            }
            return this.rejected(
              payload.lifecycleEventId,
              payload.idempotencyKey,
              code,
            );
          }

          // 5. Monotonic projection: active < acknowledged < resolved < superseded.
          const rawStatus = alertRows[0].lifecycle_status;
          const currentStatus: ForensicAlertProjectedStatus =
            rawStatus === 'acknowledged' ||
            rawStatus === 'resolved' ||
            rawStatus === 'superseded'
              ? rawStatus
              : alertRows[0].resolved_at
                ? 'resolved'
                : 'active';

          const currentRank = FORENSIC_ALERT_STATUS_RANK[currentStatus];
          const requestedRank =
            FORENSIC_ALERT_STATUS_RANK[payload.requestedTransition];
          const posActedAtDate = new Date(payload.posActedAt);

          let receiptOutcome: 'applied' | 'accepted_no_effect' =
            'accepted_no_effect';
          let projectedStatusAfter: ForensicAlertProjectedStatus =
            currentStatus;

          if (requestedRank > currentRank) {
            receiptOutcome = 'applied';
            projectedStatusAfter = payload.requestedTransition;
            if (payload.requestedTransition === 'acknowledged') {
              await manager.query(
                `UPDATE forensic_alerts
                    SET lifecycle_status = 'acknowledged',
                        acknowledged_at = COALESCE(acknowledged_at, $3),
                        acknowledged_note = $4,
                        acknowledged_by_actor_id = $5,
                        last_lifecycle_event_id = $6,
                        last_lifecycle_acted_at = $3
                  WHERE id = $1 AND tenant_id = $2`,
                [
                  payload.alertId,
                  principal.tenantId,
                  posActedAtDate,
                  payload.normalizedNote,
                  verification.facts.authorizerUserId,
                  payload.lifecycleEventId,
                ],
              );
            } else {
              await manager.query(
                `UPDATE forensic_alerts
                    SET lifecycle_status = 'resolved',
                        resolved_at = COALESCE(resolved_at, $3),
                        resolved_note = $4,
                        resolved_by_actor_id = $5,
                        actor_role = COALESCE(actor_role, $6),
                        last_lifecycle_event_id = $7,
                        last_lifecycle_acted_at = $3
                  WHERE id = $1 AND tenant_id = $2`,
                [
                  payload.alertId,
                  principal.tenantId,
                  posActedAtDate,
                  payload.normalizedNote,
                  verification.facts.authorizerUserId,
                  verification.facts.authorizerRole,
                  payload.lifecycleEventId,
                ],
              );
            }
          }

          // 6. Append immutable lifecycle event (authoritative identity from
          // DeviceSyncPrincipal + verified OHAC facts, never body labels).
          const inserted = asQueryRows<{ acceptance_seq: string }>(
            await manager.query(
              `INSERT INTO forensic_alert_lifecycle_events (
                 id, tenant_id, alert_id, idempotency_key, assertion_id,
                 terminal_id, device_credential_id, device_credential_version,
                 epoch_sequence, epoch_digest,
                 operator_user_id, authorizer_user_id, authorizer_role,
                 permissions_used, trust_level,
                 operation_schema, operation_digest,
                 requested_transition, normalized_note, pos_acted_at,
                 local_monotonic_seq, source_alert_version, local_audit_id,
                 receipt_outcome, projected_status_after
               ) VALUES (
                 $1, $2, $3, $4, $5,
                 $6, $7, $8,
                 $9, $10,
                 $11, $12, $13,
                 $14::jsonb, $15,
                 $16, $17,
                 $18, $19, $20,
                 $21, $22, $23,
                 $24, $25
               )
               RETURNING acceptance_seq`,
              [
                payload.lifecycleEventId,
                principal.tenantId,
                payload.alertId,
                payload.idempotencyKey,
                verification.facts.assertionId,
                verification.facts.terminalId,
                verification.facts.deviceCredentialId,
                verification.facts.deviceCredentialVersion,
                verification.facts.epochSequence,
                verification.facts.epochDigest,
                verification.facts.operatorUserId,
                verification.facts.authorizerUserId,
                verification.facts.authorizerRole,
                JSON.stringify(verification.facts.permissionsUsed),
                verification.facts.trustLevel,
                verification.facts.operationSchema,
                verification.facts.operationDigest,
                payload.requestedTransition,
                payload.normalizedNote,
                posActedAtDate,
                payload.localMonotonicSeq,
                payload.sourceAlertVersion,
                verification.facts.localAuditId,
                receiptOutcome,
                projectedStatusAfter,
              ],
            ),
          );

          return {
            lifecycleEventId: payload.lifecycleEventId,
            idempotencyKey: payload.idempotencyKey,
            outcome: receiptOutcome,
            reasonCode:
              receiptOutcome === 'accepted_no_effect'
                ? 'STALE_TRANSITION_ACCEPTED_NO_EFFECT'
                : null,
            projectedStatus: projectedStatusAfter,
            acceptanceSeq: String(inserted[0].acceptance_seq),
          };
        },
      );
    } catch {
      return {
        lifecycleEventId: op.lifecycleEventId,
        idempotencyKey: op.idempotencyKey,
        outcome: 'retryable',
        reasonCode: 'TRANSIENT_PROCESSING_ERROR',
        projectedStatus: null,
        acceptanceSeq: null,
      };
    }
  }

  private rejected(
    lifecycleEventId: string,
    idempotencyKey: string,
    reasonCode: string,
  ): ForensicAlertLifecycleReceiptDto {
    return {
      lifecycleEventId,
      idempotencyKey,
      outcome: 'rejected_permanent',
      reasonCode,
      projectedStatus: null,
      acceptanceSeq: null,
    };
  }
}
