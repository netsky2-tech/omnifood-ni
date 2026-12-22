import 'package:flutter/material.dart';
import '../../../../core/utils/ni_number_format.dart';

import '../../../../../domain/models/inventory/production_order_document.dart';

class ProductionOrderDetailCard extends StatelessWidget {
  const ProductionOrderDetailCard({
    super.key,
    required this.order,
    this.onPrintLabel,
  });

  final ProductionOrderDocument order;
  final VoidCallback? onPrintLabel;

  @override
  Widget build(BuildContext context) {
    final canPrint = order.outcome == 'COMPLETED' && order.actualQuantity > 0;

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        side: BorderSide(color: Theme.of(context).colorScheme.outline),
        borderRadius: BorderRadius.circular(4),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    order.recipeProductName,
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                  ),
                ),
                if (canPrint && onPrintLabel != null)
                  IconButton(
                    icon: const Icon(Icons.print),
                    tooltip: 'Imprimir viñeta FIFO',
                    onPressed: onPrintLabel,
                  ),
                Chip(
                  label: Text(
                    order.isSynced ? 'Synced' : 'Pending',
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text('Versión ${order.recipeVersionId} • Lote ${order.producedBatchNumber}'),
            Text(
              'Plan ${formatNiQuantity(order.plannedQuantity)} • Real ${formatNiQuantity(order.actualQuantity)} • Variación ${formatNiQuantity(order.varianceQuantity)}',
              style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]),
            ),
            Text('Salida: ${order.producedInsumoName}'),
            if (order.varianceReason != null && order.varianceReason!.isNotEmpty)
              Text('Motivo: ${order.varianceReason}'),
            Text(
              'Movimientos ligados: ${order.movementReferences.length}',
              style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]),
            ),
          ],
        ),
      ),
    );
  }
}
