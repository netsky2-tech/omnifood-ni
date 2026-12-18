import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/security/forensic_alert_lifecycle_contract.dart';

void main() {
  const eventId = '11111111-1111-4111-8111-111111111111';
  const alertId = '22222222-2222-4222-8222-222222222222';
  const operatorId = '33333333-3333-4333-8333-333333333333';
  const authorizerId = '44444444-4444-4444-8444-444444444444';

  group('forensic-alert.lifecycle.v1 contract (#492)', () {
    test('normalizes CRLF/CR and trims notes within 1..500 chars', () {
      expect(normalizeForensicAlertLifecycleNote('   '), isNull);
      expect(normalizeForensicAlertLifecycleNote('a' * 501), isNull);
      expect(normalizeForensicAlertLifecycleNote('bad\x00note'), isNull);
      expect(
        normalizeForensicAlertLifecycleNote('  Linea 1\r\nLinea 2\tOK  '),
        'Linea 1\nLinea 2\tOK',
      );
      expect(
        normalizeForensicAlertLifecycleNote('a' * 500),
        'a' * 500,
      );
    });

    test('computes deterministic SHA-256 digest sensitive to bound fields', () {
      final a = buildForensicAlertLifecycleCanonicalPayload(
        lifecycleEventId: eventId,
        idempotencyKey: eventId,
        alertId: alertId,
        requestedTransition: 'acknowledged',
        note: '  Revisado\r\n',
        posActedAt: '2026-12-18T03:00:00Z',
        localMonotonicSeq: '1',
        operatorUserId: operatorId,
        authorizerUserId: authorizerId,
        sourceAlertVersion: 'local',
      );
      final b = buildForensicAlertLifecycleCanonicalPayload(
        lifecycleEventId: eventId,
        idempotencyKey: eventId,
        alertId: alertId,
        requestedTransition: 'acknowledged',
        note: 'Revisado',
        posActedAt: '2026-12-18T03:00:00Z',
        localMonotonicSeq: '1',
        operatorUserId: operatorId,
        authorizerUserId: authorizerId,
        sourceAlertVersion: 'local',
      );
      final c = buildForensicAlertLifecycleCanonicalPayload(
        lifecycleEventId: eventId,
        idempotencyKey: eventId,
        alertId: alertId,
        requestedTransition: 'resolved',
        note: 'Revisado',
        posActedAt: '2026-12-18T03:00:00Z',
        localMonotonicSeq: '1',
        operatorUserId: operatorId,
        authorizerUserId: authorizerId,
        sourceAlertVersion: 'local',
      );

      expect(a, isNotNull);
      expect(b, isNotNull);
      expect(c, isNotNull);
      expect(a!.digest, startsWith('sha256:'));
      expect(a.digest, b!.digest);
      expect(a.digest, isNot(c!.digest));
    });

    test('rejects system-only superseded transition', () {
      final res = buildForensicAlertLifecycleCanonicalPayload(
        lifecycleEventId: eventId,
        idempotencyKey: eventId,
        alertId: alertId,
        requestedTransition: 'superseded',
        note: 'No permitido',
        posActedAt: '2026-12-18T03:00:00Z',
        localMonotonicSeq: '1',
        operatorUserId: operatorId,
        authorizerUserId: authorizerId,
        sourceAlertVersion: '1',
      );
      expect(res, isNull);
    });
  });
}
