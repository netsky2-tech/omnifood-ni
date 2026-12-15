import 'dart:convert';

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

  /// Issue #1132 (opción B, S1/S4): ids de las promociones aplicadas
  /// no-bearer viajan como `appliedPromotionIds` bajo el MISMO contrato
  /// hash-safe de `appliedPromotionCodes`: omitido cuando está vacío para no
  /// mover el hash de los payloads ya receipted.
  group('SalesMapper — #1132 appliedPromotionIds wire contract', () {
    final baseInvoice = Invoice(
      id: 'inv-ids',
      number: '001-001-01-00000006',
      createdAt: DateTime(2026, 10, 6),
      userId: 'user-1',
      subtotal: 100,
      totalTax: 15,
      total: 115,
    );

    test(
        'toSyncJson OMITS the appliedPromotionIds key for a sale without ids (hash safety)',
        () {
      final json = SalesMapper.toSyncJson(baseInvoice, const [], const []);

      expect(json.containsKey('appliedPromotionIds'), isFalse,
          reason: 'an empty id list must emit NO key so pre-existing '
              'receipts stay byte-identical');
    });

    test(
        'a sale created WITHOUT ids that round-trips through an entity still emits NO key',
        () {
      final restored = SalesMapper.toInvoiceDomain(
        SalesMapper.toInvoiceEntity(baseInvoice),
      );

      final json = SalesMapper.toSyncJson(restored, const [], const []);
      expect(json.containsKey('appliedPromotionIds'), isFalse);
    });

    test('toSyncJson emits appliedPromotionIds with the exact values', () {
      final json = SalesMapper.toSyncJson(
        baseInvoice.copyWith(appliedPromotionIds: ['promo-conv-1', 'promo-glob-2']),
        const [],
        const [],
      );

      expect(json['appliedPromotionIds'], ['promo-conv-1', 'promo-glob-2']);
    });

    test(
        'round trip preserves the applied ids entity → domain (value and null)',
        () {
      final domain = baseInvoice.copyWith(
        appliedPromotionIds: ['promo-conv-1', 'promo-glob-2'],
      );

      final restored = SalesMapper.toInvoiceDomain(
        SalesMapper.toInvoiceEntity(domain),
      );

      expect(restored.appliedPromotionIds, ['promo-conv-1', 'promo-glob-2']);
    });

    test(
        'round trip maps an empty id list to a NULL column and back to an empty list',
        () {
      final entity = SalesMapper.toInvoiceEntity(baseInvoice);
      expect(entity.appliedPromotionIds, isNull);

      final restored = SalesMapper.toInvoiceDomain(entity);
      expect(restored.appliedPromotionIds, isEmpty);
    });

    test('verifier S4: legacy sale without ids serializes byte-identically to pre-#1132 payload', () {
      final invoice = Invoice(
        id: 'inv-verifier-legacy',
        number: '001-001-01-00000113',
        createdAt: DateTime.utc(2026, 11, 3, 15),
        userId: 'user-1',
        subtotal: 100,
        totalTax: 15,
        total: 115,
      );
      final payload = SalesMapper.toSyncJson(invoice, const [], const []);
      expect(payload.containsKey('appliedPromotionIds'), isFalse);
      expect(
        jsonEncode(payload),
        '{"id":"inv-verifier-legacy","number":"001-001-01-00000113","createdAt":"2026-11-03T15:00:00.000Z","userId":"user-1","subtotal":100.0,"totalTax":15.0,"total":115.0,"bcnOfficialRate":36.6241,"commercialRate":36.5,"totalUsd":0.0,"isCanceled":false,"voidReason":null,"syncStatus":"pending","paymentStatus":"pending","type":"regular","customerId":null,"globalTaxOverride":false,"relatedInvoiceId":null,"shiftId":null,"localIssueDate":null,"tipAmountNio":null,"tipAmountUsd":null,"tipPercentage":null,"tipEligibleBaseNio":null,"terminalId":"term-main","documentType":"SALE","sourceSequence":1,"idempotencyKey":"sale:term-main:inv-verifier-legacy","payloadHash":null,"items":[],"payments":[]}',
      );
    });
  });
}
