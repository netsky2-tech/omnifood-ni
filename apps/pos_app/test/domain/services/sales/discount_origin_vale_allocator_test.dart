import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/services/sales/discount_origin_allocator.dart';

/// Issue #924 (T4/D13): the voucher's own discount origin «vale».
///
/// The vale is a FOURTH origin of the LOCAL per-line breakdown (its own
/// category in the invoice detail), allocated with the same exact-cents
/// invariants as promotion/manual/loyalty. Unlike the three backend CHECK
/// keys, «vale» is LOCAL-ONLY: the sync payload filters it out (pinned by
/// sales_mapper_voucher_fields_test.dart).
void main() {
  group('DiscountOrigin.vale — wire literal', () {
    test('the local origin is serialized as «vale»', () {
      expect(DiscountOrigin.vale.wire, 'vale');
    });
  });

  group('allocateDiscountOrigins with voucherDiscount', () {
    test('the vale lands proportionally by gross and stays exact', () {
      final result = allocateDiscountOrigins(
        lineGrosses: [4.00, 6.00],
        lineDiscounts: [2.00, 3.00],
        lineProductIds: ['A', 'B'],
        promotionDiscount: 0.0,
        manualDiscount: 0.0,
        loyaltyDiscount: 0.0,
        voucherDiscount: 5.00,
      );

      expect(result[0][DiscountOrigin.vale], 2.0,
          reason: '4/10 of 5.00');
      expect(result[1][DiscountOrigin.vale], 3.0,
          reason: '6/10 of 5.00');
    });

    test('invariant 1: each line breakdown sums exactly to its discount', () {
      // Vale 12 + manual 3 over caps 7/8: the greedy fixed order fills
      // promotion (0), manual (3 by gross), then vale fills the rest.
      final result = allocateDiscountOrigins(
        lineGrosses: [10.00, 10.00],
        lineDiscounts: [7.00, 8.00],
        lineProductIds: ['A', 'B'],
        promotionDiscount: 0.0,
        manualDiscount: 3.00,
        loyaltyDiscount: 0.0,
        voucherDiscount: 12.00,
      );

      var line0Cents = ((result[0].values.fold<double>(0, (s, v) => s + v) +
              1e-9) *
          100)
          .round();
      var line1Cents = ((result[1].values.fold<double>(0, (s, v) => s + v) +
              1e-9) *
          100)
          .round();
      expect(line0Cents, 700);
      expect(line1Cents, 800);
    });

    test('vale is the LAST origin: earlier origins are never displaced', () {
      // Caps total 5.00; manual 3.00 + vale 4.00: manual (first) keeps its
      // 3.00, vale places only the remaining 2.00.
      final result = allocateDiscountOrigins(
        lineGrosses: [10.00],
        lineDiscounts: [5.00],
        lineProductIds: ['A'],
        promotionDiscount: 0.0,
        manualDiscount: 3.00,
        loyaltyDiscount: 0.0,
        voucherDiscount: 4.00,
      );

      expect(result[0][DiscountOrigin.manual], 3.0);
      expect(result[0][DiscountOrigin.vale], 2.0,
          reason: 'the vale fills only the capacity the earlier origins left');
    });

    test('a zero voucher grant allocates nothing (legacy sales unchanged)', () {
      final result = allocateDiscountOrigins(
        lineGrosses: [10.00],
        lineDiscounts: [2.00],
        lineProductIds: ['A'],
        promotionDiscount: 2.00,
        manualDiscount: 0.0,
        loyaltyDiscount: 0.0,
      );

      expect(result[0].containsKey(DiscountOrigin.vale), isFalse);
      expect(result[0].keys.toList(), [DiscountOrigin.promotion]);
    });
  });
}
