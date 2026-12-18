import 'package:floor/floor.dart';

import '../../models/inventory/forensic_alert_entity.dart';
import '../../models/inventory/forensic_alert_lifecycle_outbox_entity.dart';

/// Issue #492 (T3/S7): atomic local transition + durable outbox DAO.
///
/// NOTE: Floor `@transaction` methods MUST use positional arguments only.
@dao
abstract class ForensicAlertLifecycleOutboxDao {
  @Insert(onConflict: OnConflictStrategy.replace)
  Future<void> upsertAlert(ForensicAlertEntity alert);

  @Insert(onConflict: OnConflictStrategy.ignore)
  Future<void> insertOutboxEvent(ForensicAlertLifecycleOutboxEntity event);

  @transaction
  Future<void> applyLocalTransitionAndEnqueue(
    ForensicAlertEntity updatedAlert,
    ForensicAlertLifecycleOutboxEntity outboxEvent,
  ) async {
    await upsertAlert(updatedAlert);
    await insertOutboxEvent(outboxEvent);
  }

  @Query(
    "SELECT * FROM forensic_alert_lifecycle_outbox WHERE delivery_status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= :nowMs) ORDER BY local_monotonic_seq ASC",
  )
  Future<List<ForensicAlertLifecycleOutboxEntity>> getDuePendingEvents(
    int nowMs,
  );

  @Query(
    "SELECT * FROM forensic_alert_lifecycle_outbox WHERE delivery_status = 'pending' ORDER BY local_monotonic_seq ASC",
  )
  Future<List<ForensicAlertLifecycleOutboxEntity>> getAllPendingEvents();

  @Query(
    "SELECT * FROM forensic_alert_lifecycle_outbox WHERE delivery_status = 'quarantined' ORDER BY local_monotonic_seq DESC",
  )
  Future<List<ForensicAlertLifecycleOutboxEntity>> getQuarantinedEvents();

  @Query(
    "SELECT COUNT(*) FROM forensic_alert_lifecycle_outbox WHERE delivery_status = 'quarantined'",
  )
  Future<int?> countQuarantined();

  @Query(
    'SELECT MAX(local_monotonic_seq) FROM forensic_alert_lifecycle_outbox',
  )
  Future<int?> maxLocalMonotonicSeq();

  @Query(
    "SELECT MIN(local_authorization_sequence) FROM forensic_alert_lifecycle_outbox WHERE delivery_status = 'pending'",
  )
  Future<int?> lowestPendingAssertionSequence();

  @Query(
    "SELECT MIN(local_authorization_sequence) FROM forensic_alert_lifecycle_outbox WHERE delivery_status = 'quarantined'",
  )
  Future<int?> lowestQuarantinedAssertionSequence();

  @Query(
    "UPDATE forensic_alert_lifecycle_outbox SET delivery_status = 'delivered', receipt_outcome = :receiptOutcome, acceptance_seq = :acceptanceSeq, last_reason_code = :reasonCode, attempts = attempts + 1 WHERE id = :id",
  )
  Future<void> markDelivered(
    String id,
    String receiptOutcome,
    String acceptanceSeq,
    String reasonCode,
  );

  @Query(
    "UPDATE forensic_alert_lifecycle_outbox SET delivery_status = 'quarantined', receipt_outcome = 'rejected_permanent', last_reason_code = :reasonCode, attempts = attempts + 1 WHERE id = :id",
  )
  Future<void> markQuarantined(String id, String reasonCode);

  @Query(
    'UPDATE forensic_alert_lifecycle_outbox SET attempts = attempts + 1, next_retry_at = :nextRetryAt, last_reason_code = :reasonCode WHERE id = :id',
  )
  Future<void> markRetryable(String id, int nextRetryAt, String reasonCode);
}
