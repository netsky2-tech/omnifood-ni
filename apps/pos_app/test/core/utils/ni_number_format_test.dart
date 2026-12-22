import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/core/utils/ni_number_format.dart';

void main() {
  group('ni_number_format (Nicaragua es-NI standard)', () {
    test('formats quantities with comma thousands and period decimals', () {
      expect(formatNiQuantity(9992), '9,992.00');
      expect(formatNiQuantity(10000), '10,000.00');
      expect(formatNiQuantity(12.5), '12.50');
      expect(formatNiQuantity(453.5924, decimals: 4), '453.5924');
    });

    test('formats currency with explicit prefix and 2 decimals by default', () {
      expect(formatNiCurrency(1234.5), 'C\$ 1,234.50');
      expect(formatNiCurrency(35), 'C\$ 35.00');
      expect(formatNiCurrency(100, symbol: 'US\$'), 'US\$ 100.00');
    });

    test('formats inventory unit costs / CPP with explicit prefix and 4 decimals', () {
      expect(formatNiUnitCost(19.001), 'C\$ 19.0010');
      expect(formatNiUnitCost(0.0475), 'C\$ 0.0475');
      expect(formatNiUnitCost(1250.0475), 'C\$ 1,250.0475');
    });
  });
}
