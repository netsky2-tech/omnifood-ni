import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/mappers/sales_mapper.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';

/// Issue #946 (T4/S3): códigos portadores canjeados viajan en la venta
/// sincronizada como `appliedPromotionCodes`.
///
/// The hash-safety contract is the same one `customerName`/`customerTaxId`
/// already pin (odd/factura-con-nombre): the backend idempotency receipt
/// hashes the payload, so a sale that redeemed NO code must emit NO key at
/// all — an unconditional `"appliedPromotionCodes": []` would change the
/// payload hash of every sale already receipted before this feature shipped,
/// and a retried outbox event would be answered IDEMPOTENCY_MISMATCH
/// (CRITICAL_PAYLOAD_MISMATCH, retryable: false).
void main() {
  group('SalesMapper — #946 appliedPromotionCodes wire contract', () {
    final baseInvoice = Invoice(
      id: 'inv-codes',
      number: '001-001-01-00000005',
      createdAt: DateTime(2026, 10, 6),
      userId: 'user-1',
      subtotal: 100,
      totalTax: 15,
      total: 115,
    );

    test(
        'toSyncJson OMITS the appliedPromotionCodes key for a sale without codes (hash safety)',
        () {
      // Built WITHOUT appliedPromotionCodes: the Freezed default makes the
      // list empty, exactly like a legacy sale that never redeemed a code.
      final json = SalesMapper.toSyncJson(baseInvoice, const [], const []);

      expect(json.containsKey('appliedPromotionCodes'), isFalse,
          reason: 'an empty redemption must emit NO key so pre-existing '
              'receipts stay byte-identical');
    });

    test('toSyncJson emits appliedPromotionCodes when codes were redeemed', () {
      final json = SalesMapper.toSyncJson(
        baseInvoice.copyWith(appliedPromotionCodes: ['VERANO25']),
        const [],
        const [],
      );

      expect(json['appliedPromotionCodes'], ['VERANO25']);
    });

    test(
        'round trip preserves the redeemed codes entity → domain (entity → domain)',
        () {
      final domain = baseInvoice.copyWith(
        appliedPromotionCodes: ['VERANO25'],
      );

      final restored = SalesMapper.toInvoiceDomain(
        SalesMapper.toInvoiceEntity(domain),
      );

      expect(restored.appliedPromotionCodes, ['VERANO25']);
    });

    test(
        'round trip maps an empty code list to a NULL column and back to an empty list',
        () {
      final domain = baseInvoice.copyWith(appliedPromotionCodes: const []);

      final entity = SalesMapper.toInvoiceEntity(domain);
      // Null is the persisted representation of "redeemed nothing" — never
      // an empty string — so legacy rows and new codeless sales read alike.
      expect(entity.appliedPromotionCodes, isNull);

      final restored = SalesMapper.toInvoiceDomain(entity);
      expect(restored.appliedPromotionCodes, isEmpty);
    });
  });
}
