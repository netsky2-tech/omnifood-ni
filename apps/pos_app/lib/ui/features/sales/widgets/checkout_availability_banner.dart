import 'package:flutter/material.dart';

import '../../../../domain/services/inventory/theoretical_availability_calculator.dart';
import '../../../design_system/nhilos_tokens.dart';

/// Non-blocking informational banner at checkout listing the insumos that
/// will run out first given the current cart's theoretical consumption (#517).
///
/// Mirrors [InventoryEnrichmentWarningBanner]: purely informational, never
/// disables `COBRAR` or blocks offline / DGI operations.
class CheckoutAvailabilityBanner extends StatelessWidget {
  const CheckoutAvailabilityBanner({
    super.key,
    required this.bottlenecks,
  });

  final List<CheckoutBottleneckItem> bottlenecks;

  @override
  Widget build(BuildContext context) {
    if (bottlenecks.isEmpty) {
      return const SizedBox.shrink();
    }

    final hasExhausted = bottlenecks.any((b) => b.projectedRemaining <= 0);
    final bgColor = hasExhausted ? Colors.red.shade50 : Colors.amber.shade50;
    final borderColor =
        hasExhausted ? Colors.red.shade300 : Colors.amber.shade400;
    final iconColor =
        hasExhausted ? Colors.red.shade800 : Colors.amber.shade800;
    final textColor =
        hasExhausted ? Colors.red.shade900 : Colors.amber.shade900;

    return Container(
      key: const Key('checkout_availability_banner'),
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      margin: const EdgeInsets.only(bottom: 6),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: borderColor, width: 1),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Icon(
                Icons.inventory_2_outlined,
                color: iconColor,
                size: 16,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Se agota primero (teórico)',
                  style: TextStyle(
                    color: textColor,
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          for (final item in bottlenecks)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                _formatLine(item),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: NhilosTextStyles.tabular(
                  base: TextStyle(
                    color: textColor,
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  static String _formatLine(CheckoutBottleneckItem item) {
    final affected = item.affectedProductNames.isEmpty
        ? ''
        : ' (${item.affectedProductNames.join(', ')})';
    if (item.projectedRemaining <= 0) {
      return '• ${item.insumoName}: agotado tras esta venta$affected';
    }
    return '• ${item.insumoName}: quedan ~${item.remainingPortionsAfterCart} porc.$affected';
  }
}
