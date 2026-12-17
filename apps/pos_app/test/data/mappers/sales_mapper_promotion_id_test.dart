import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/mappers/sales_mapper.dart';
import 'package:pos_app/data/models/sales/invoice_item_entity.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';

/// Issue #949 (T3/S5): per-line `promotionId` traceability.
///
/// Wire contract (D6): the sync payload item key `promotionId` is OMITTED
/// when null — same hash-safety rule as #1132's `appliedPromotionIds` and
/// #946's `appliedPromotionCodes`. A legacy sale (no key) must keep its
/// payload byte-identical, or a retried outbox event would be answered
/// IDEMPOTENCY_MISMATCH (CRITICAL_PAYLOAD_MISMATCH, retryable: false).
void main() {
  InvoiceItem baseItem() => const InvoiceItem(
        id: 'item-949',
        invoiceId: 'inv-949',
        productId: 'prod-burger',
        productName: 'Hamburguesa Clásica',
        quantity: 1,
        unitPrice: 120,
        originalTaxRate: 0.15,
        appliedTaxRate: 0.15,
        taxAmount: 18,
        total: 138,
        discount: 12,
        discountOrigin: {'promotion': 12.0},
      );

  group('SalesMapper — #949 promotionId mapper round trip', () {
    test('domain → entity → domain preserves a populated promotionId', () {
      final item = baseItem()
          .copyWith(promotionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

      final restored =
          SalesMapper.toItemDomain(SalesMapper.toItemEntity(item));

      expect(restored.promotionId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    });

    test('a line without promotionId round-trips as null (never fabricated)',
        () {
      final item = baseItem();

      final entity = SalesMapper.toItemEntity(item);
      expect(entity.promotionId, isNull);

      final restored = SalesMapper.toItemDomain(entity);
      expect(restored.promotionId, isNull);
    });

    test('fail-safe decode: a non-UUID promotion_id column reads as null', () {
      final entity = InvoiceItemEntity(
        id: 'item-949',
        invoiceId: 'inv-949',
        productId: 'prod-burger',
        productName: 'Hamburguesa Clásica',
        quantity: 1,
        unitPrice: 120,
        originalTaxRate: 0.15,
        appliedTaxRate: 0.15,
        taxAmount: 18,
        total: 138,
        discount: 12,
        discountOriginJson: '{"promotion":12.0}',
        promotionId: 'promo-conv-949',
      );

      final restored = SalesMapper.toItemDomain(entity);
      expect(restored.promotionId, isNull);
    });
  });

  group('SalesMapper — #949 promotionId wire contract (toSyncJson)', () {
    final invoice = Invoice(
      id: 'inv-949',
      number: '001-001-01-00000001',
      createdAt: DateTime(2026, 12, 15),
      userId: 'user-1',
      subtotal: 100,
      totalTax: 15,
      total: 115,
    );

    test(
        'toSyncJson OMITS the item promotionId key when null (hash safety, same rule as #1132 appliedPromotionIds)',
        () {
      final json = SalesMapper.toSyncJson(invoice, [baseItem()], const []);

      final itemJson = (json['items'] as List).single as Map<String, dynamic>;
      expect(itemJson.containsKey('promotionId'), isFalse,
          reason: 'a legacy/unattributed line must emit NO promotionId key '
              'so pre-existing payload hashes stay byte-identical');
    });

    test('toSyncJson emits promotionId when the line is attributed', () {
      final json = SalesMapper.toSyncJson(
        invoice,
        [baseItem().copyWith(
            promotionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')],
        const [],
      );

      final itemJson = (json['items'] as List).single as Map<String, dynamic>;
      expect(itemJson['promotionId'], 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    });

    test(
        'a legacy payload (no promotionId key) round-trips through entity+domain and stays key-free',
        () {
      // Simulate the legacy wire shape: no promotionId key at all.
      final legacyJson = <String, dynamic>{
        'id': 'item-949',
        'invoiceId': 'inv-949',
        'productId': 'prod-burger',
        'productName': 'Hamburguesa Clásica',
        'quantity': 1,
        'unitPrice': 120,
        'originalTaxRate': 0.15,
        'appliedTaxRate': 0.15,
        'taxAmount': 18,
        'total': 138,
        'discount': 12,
        'discountOrigin': {'promotion': 12.0},
      };

      final item = InvoiceItem.fromJson(legacyJson);
      expect(item.promotionId, isNull);

      final json = SalesMapper.toSyncJson(
        invoice,
        [SalesMapper.toItemDomain(SalesMapper.toItemEntity(item))],
        const [],
      );
      final itemJson = (json['items'] as List).single as Map<String, dynamic>;
      expect(itemJson.containsKey('promotionId'), isFalse);
    });
  });
}
