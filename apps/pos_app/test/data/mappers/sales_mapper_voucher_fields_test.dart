import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/mappers/sales_mapper.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';

/// Issue #924 (T4/D13): the voucher fields are a LOCAL-ONLY invoice record.
///
/// 1. They round-trip entity <-> domain so the persisted sale keeps the
///    redemption traceability (voucher_code / voucher_id /
///    voucher_redemption_id).
/// 2. They NEVER travel in [SalesMapper.toSyncJson]: D13 says the voucher is
///    its own discount origin on the local invoice, NOT an applied promotion
///    and NOT part of the sync payload (there is no promotions row for it in
///    the backend). The payload of a voucher sale must stay byte-compatible
///    with the pre-feature contract, or a retried outbox event would be
///    answered IDEMPOTENCY_MISMATCH and the document would never reach the
///    cloud mirror (the D-10 outbox-never-drains family).
Invoice _invoice({
  String? voucherCode,
  String? voucherId,
  String? voucherRedemptionId,
}) =>
    Invoice(
      id: 'inv-924',
      number: '001-001-01-00000050',
      createdAt: DateTime(2026, 12, 18),
      userId: 'cashier-1',
      subtotal: 90.0,
      totalTax: 0,
      total: 90.0,
      paymentStatus: PaymentStatus.paid,
      syncStatus: SyncStatus.pending,
      appliedPromotionCodes: const ['VERANO25'],
      voucherCode: voucherCode,
      voucherId: voucherId,
      voucherRedemptionId: voucherRedemptionId,
    );

InvoiceItem _item({Map<String, double>? discountOrigin}) => InvoiceItem(
      id: 'item-924',
      invoiceId: 'inv-924',
      productId: 'p-1',
      productName: 'Cappuccino 12oz',
      quantity: 1,
      unitPrice: 125,
      originalTaxRate: 0,
      appliedTaxRate: 0,
      taxAmount: 0,
      total: 90,
      discount: 35,
      discountOrigin: discountOrigin,
    );

void main() {
  group('SalesMapper voucher fields (D13 local-only record)', () {
    test('entity <-> domain round trip preserves the voucher fields', () {
      final domain = _invoice(
        voucherCode: 'ABCD-EFGH-JK',
        voucherId: 'voucher-uuid-1',
        voucherRedemptionId: 'redemption-uuid-1',
      );
      final entity = SalesMapper.toInvoiceEntity(domain);
      expect(entity.voucherCode, 'ABCD-EFGH-JK');
      expect(entity.voucherId, 'voucher-uuid-1');
      expect(entity.voucherRedemptionId, 'redemption-uuid-1');

      final rebuilt = SalesMapper.toInvoiceDomain(entity);
      expect(rebuilt.voucherCode, 'ABCD-EFGH-JK');
      expect(rebuilt.voucherId, 'voucher-uuid-1');
      expect(rebuilt.voucherRedemptionId, 'redemption-uuid-1');
    });

    test('a sale without a vale maps the voucher fields as null (no fabrication)',
        () {
      final entity = SalesMapper.toInvoiceEntity(_invoice());
      expect(entity.voucherCode, isNull);
      expect(entity.voucherId, isNull);
      expect(entity.voucherRedemptionId, isNull);

      final rebuilt = SalesMapper.toInvoiceDomain(entity);
      expect(rebuilt.voucherCode, isNull);
      expect(rebuilt.voucherId, isNull);
      expect(rebuilt.voucherRedemptionId, isNull);
    });

    test('toSyncJson NEVER carries the voucher keys', () {
      final payload = SalesMapper.toSyncJson(
        _invoice(
          voucherCode: 'ABCD-EFGH-JK',
          voucherId: 'voucher-uuid-1',
          voucherRedemptionId: 'redemption-uuid-1',
        ),
        [_item()],
        const [],
      );

      expect(payload.containsKey('voucherCode'), isFalse);
      expect(payload.containsKey('voucherId'), isFalse);
      expect(payload.containsKey('voucherRedemptionId'), isFalse);
      // D13: the vale is NOT an applied promotion either.
      expect(payload['appliedPromotionCodes'], ['VERANO25']);
      expect(payload.containsKey('appliedPromotionIds'), isFalse);
    });
  });

  group('SalesMapper «vale» discount origin (D13 local breakdown)', () {
    test('a vale origin amount survives the local entity round trip', () {
      final entity = SalesMapper.toItemEntity(
        _item(discountOrigin: const {'promotion': 10.0, 'vale': 25.0}),
      );
      expect(entity.discountOriginJson, isNotNull);
      expect(entity.discountOriginJson, contains('vale'));

      final rebuilt = SalesMapper.toItemDomain(entity);
      expect(rebuilt.discountOrigin?['vale'], 25.0);
      expect(rebuilt.discountOrigin?['promotion'], 10.0);
    });

    test(
        'toSyncJson filters the «vale» origin out of the per-line breakdown (backend CHECK keys)',
        () {
      // The backend stores the breakdown under a CHECK constraint limited to
      // manual | promotion | loyalty; a 'vale' key in the wire payload would
      // reject the whole sale. The vale money stays local.
      final payload = SalesMapper.toSyncJson(
        _invoice(voucherCode: 'ABCD-EFGH-JK'),
        [_item(discountOrigin: const {'promotion': 10.0, 'vale': 25.0})],
        const [],
      );

      final items = (payload['items'] as List).cast<Map<String, dynamic>>();
      final origin = items.single['discountOrigin'] as Map<String, dynamic>?;
      expect(origin, isNotNull);
      expect(origin!.containsKey('vale'), isFalse,
          reason: 'the vale key must never reach the wire payload');
      expect(origin['promotion'], 10.0);
    });

    test(
        'a breakdown that carries ONLY the vale origin is omitted from the wire entirely',
        () {
      final payload = SalesMapper.toSyncJson(
        _invoice(voucherCode: 'ABCD-EFGH-JK'),
        [_item(discountOrigin: const {'vale': 25.0})],
        const [],
      );

      final items = (payload['items'] as List).cast<Map<String, dynamic>>();
      expect(items.single.containsKey('discountOrigin'), isFalse,
          reason:
              'an empty filtered breakdown must not emit a null/empty key');
    });
  });
}
