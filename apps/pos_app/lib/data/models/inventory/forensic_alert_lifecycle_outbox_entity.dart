import 'package:floor/floor.dart';

/// Durable append-only outbox for OHAC-authorized forensic-alert lifecycle
/// transitions (#492, T3/S7).
@Entity(
  tableName: 'forensic_alert_lifecycle_outbox',
  indices: [
    Index(value: ['idempotency_key'], unique: true),
    Index(value: ['delivery_status', 'local_monotonic_seq']),
    Index(value: ['alert_id', 'delivery_status']),
  ],
)
class ForensicAlertLifecycleOutboxEntity {
  @primaryKey
  final String id;

  @ColumnInfo(name: 'idempotency_key')
  final String idempotencyKey;

  @ColumnInfo(name: 'alert_id')
  final String alertId;

  @ColumnInfo(name: 'requested_transition')
  final String requestedTransition;

  @ColumnInfo(name: 'normalized_note')
  final String normalizedNote;

  @ColumnInfo(name: 'pos_acted_at')
  final String posActedAt;

  @ColumnInfo(name: 'local_monotonic_seq')
  final int localMonotonicSeq;

  @ColumnInfo(name: 'operator_user_id')
  final String operatorUserId;

  @ColumnInfo(name: 'authorizer_user_id')
  final String authorizerUserId;

  @ColumnInfo(name: 'source_alert_version')
  final String sourceAlertVersion;

  @ColumnInfo(name: 'operation_digest')
  final String operationDigest;

  @ColumnInfo(name: 'assertion_id')
  final String assertionId;

  @ColumnInfo(name: 'local_authorization_sequence')
  final int localAuthorizationSequence;

  @ColumnInfo(name: 'assertion_json')
  final String assertionJson;

  /// `pending` | `delivered` | `quarantined`
  @ColumnInfo(name: 'delivery_status')
  final String deliveryStatus;

  final int attempts;

  @ColumnInfo(name: 'next_retry_at')
  final int? nextRetryAt;

  @ColumnInfo(name: 'last_reason_code')
  final String? lastReasonCode;

  @ColumnInfo(name: 'receipt_outcome')
  final String? receiptOutcome;

  @ColumnInfo(name: 'acceptance_seq')
  final String? acceptanceSeq;

  @ColumnInfo(name: 'created_at')
  final int createdAt;

  const ForensicAlertLifecycleOutboxEntity({
    required this.id,
    required this.idempotencyKey,
    required this.alertId,
    required this.requestedTransition,
    required this.normalizedNote,
    required this.posActedAt,
    required this.localMonotonicSeq,
    required this.operatorUserId,
    required this.authorizerUserId,
    required this.sourceAlertVersion,
    required this.operationDigest,
    required this.assertionId,
    required this.localAuthorizationSequence,
    required this.assertionJson,
    this.deliveryStatus = 'pending',
    this.attempts = 0,
    this.nextRetryAt,
    this.lastReasonCode,
    this.receiptOutcome,
    this.acceptanceSeq,
    required this.createdAt,
  });
}
