import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/mappers/sales_mapper.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';

/// Issue #954: the LEALTAD block snapshot is persisted on the invoice row as
/// `loyalty_feedback_json` and projected through the mapper so a reprint reads
/// the same bytes that were printed on first issuance.
///
/// Scope decision (S4): POS-only. The snapshot is deliberately NOT part of the
/// sync payload — `toSyncJson` must stay byte-identical so pre-existing payload
/// hashes and the backend contract are untouched.
void main() {
  Invoice baseInvoice({String? loyaltyFeedbackJson}) => Invoice(
        id: 'inv-954',
        number: '001-001-01-00000001',
        createdAt: DateTime(2026, 12, 17),
        userId: 'user-1',
        subtotal: 100,
        totalTax: 15,
        total: 115,
        loyaltyFeedbackJson: loyaltyFeedbackJson,
      );

  const snapshot =
      '{"programs":[{"programId":"p1","programName":"Puntos SOHO","programType":"spendPoints","unitsEarned":10,"unitsRedeemed":0,"newBalance":120,"unitsToNextReward":30,"rewardAvailable":false}]}';

  group('SalesMapper — #954 loyalty snapshot round trip', () {
    test('domain → entity → domain preserves the persisted snapshot', () {
      final entity = SalesMapper.toInvoiceEntity(
        baseInvoice(loyaltyFeedbackJson: snapshot),
      );
      expect(entity.loyaltyFeedbackJson, snapshot);

      final restored = SalesMapper.toInvoiceDomain(entity);
      expect(restored.loyaltyFeedbackJson, snapshot);
    });

    test('an invoice without a snapshot round-trips as null (never fabricated)',
        () {
      final entity = SalesMapper.toInvoiceEntity(baseInvoice());
      expect(entity.loyaltyFeedbackJson, isNull);

      final restored = SalesMapper.toInvoiceDomain(entity);
      expect(restored.loyaltyFeedbackJson, isNull);
    });

    test('a legacy invoice row reads a null snapshot', () {
      final entity = InvoiceEntity(
        id: 'inv-legacy-954',
        number: '001-001-01-00000002',
        createdAt: DateTime(2026, 10, 22).millisecondsSinceEpoch,
        userId: 'cashier-legacy',
        subtotal: 100,
        totalTax: 15,
        total: 115,
      );

      expect(entity.loyaltyFeedbackJson, isNull);
      expect(SalesMapper.toInvoiceDomain(entity).loyaltyFeedbackJson, isNull);
    });
  });

  group('SalesMapper — #954 sync contract stays untouched', () {
    test('toSyncJson never emits a loyalty snapshot key (POS-only, S4)', () {
      final json = SalesMapper.toSyncJson(
        baseInvoice(loyaltyFeedbackJson: snapshot),
        const [],
        const [],
      );

      expect(json.containsKey('loyaltyFeedbackJson'), isFalse);
      expect(json.containsKey('loyaltyFeedback'), isFalse);
    });

    test('toSyncJson is byte-identical with and without a snapshot', () {
      final without = SalesMapper.toSyncJson(baseInvoice(), const [], const []);
      final with_ = SalesMapper.toSyncJson(
        baseInvoice(loyaltyFeedbackJson: snapshot),
        const [],
        const [],
      );

      expect(with_, equals(without));
    });
  });
}
