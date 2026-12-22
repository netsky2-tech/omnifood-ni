import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/domain/services/inventory/inbound_stock_protector.dart';

void main() {
  MovementEntity movement({
    required String id,
    required String insumoId,
    required double quantity,
    String deliveryState = MovementDeliveryState.localApplied,
  }) {
    return MovementEntity(
      id: id,
      insumoId: insumoId,
      type: 'sale',
      quantity: quantity,
      previousStock: 100,
      newStock: 100 + quantity,
      timestamp: '2026-12-22T10:00:00.000Z',
      deliveryState: deliveryState,
    );
  }

  group('inbound_stock_protector', () {
    test('sums only pending local movements excluding acknowledged and quarantined', () {
      final deltas = computePendingStockDeltas([
        movement(id: 'm1', insumoId: 'ins-1', quantity: -20),
        movement(id: 'm2', insumoId: 'ins-1', quantity: -5.5),
        movement(
          id: 'm3',
          insumoId: 'ins-1',
          quantity: -100,
          deliveryState: MovementDeliveryState.cloudAcknowledged,
        ),
        movement(
          id: 'm4',
          insumoId: 'ins-1',
          quantity: -50,
          deliveryState: MovementDeliveryState.quarantined,
        ),
        movement(id: 'm5', insumoId: 'ins-2', quantity: 12),
      ]);

      expect(deltas['ins-1'], -25.5);
      expect(deltas['ins-2'], 12.0);
    });

    test('applies pending delta to cloud stock and clamps lotAvailableStock at zero', () {
      expect(
        applyPendingDeltaToCloudStock(cloudStock: 100, pendingDelta: -25.5),
        74.5,
      );
      expect(
        applyPendingDeltaToCloudLotAvailable(
          cloudLotAvailable: 10,
          pendingDelta: -25.5,
        ),
        0.0,
      );
      expect(
        applyPendingDeltaToCloudLotAvailable(
          cloudLotAvailable: null,
          pendingDelta: -10,
        ),
        isNull,
      );
    });
  });
}
