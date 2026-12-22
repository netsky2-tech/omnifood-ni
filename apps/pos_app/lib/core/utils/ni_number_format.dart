import 'package:intl/intl.dart';

/// Nicaraguan (`es-NI`) numeric and currency formatting helpers.
///
/// Standard:
/// - Thousands separator: comma `,` (e.g. `9,992.00`)
/// - Decimal separator: period `.` (e.g. `19.00`, `0.0475`)
/// - Explicit currency prefix (`C$`, `US$`) on financial figures
/// - 4 decimals for inventory unit costs, CPP/WAC, UoM factors, and BCN rates
/// - 2 decimals for DGI invoices, sale prices, totals, and stock lists
final NumberFormat _niQty2 = NumberFormat('#,##0.00', 'en_US');
final NumberFormat _niQty4 = NumberFormat('#,##0.0000', 'en_US');

String formatNiQuantity(double value, {int decimals = 2}) {
  if (!value.isFinite) return decimals == 4 ? '0.0000' : '0.00';
  if (decimals == 4) return _niQty4.format(value);
  if (decimals == 2) return _niQty2.format(value);
  final pattern = decimals <= 0 ? '#,##0' : '#,##0.${'0' * decimals}';
  return NumberFormat(pattern, 'en_US').format(value);
}

String formatNiCurrency(
  double value, {
  String symbol = 'C\$',
  int decimals = 2,
}) {
  return '$symbol ${formatNiQuantity(value, decimals: decimals)}';
}

String formatNiUnitCost(double value, {String symbol = 'C\$'}) {
  return formatNiCurrency(value, symbol: symbol, decimals: 4);
}
