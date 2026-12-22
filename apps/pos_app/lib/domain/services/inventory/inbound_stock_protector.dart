import '../../../data/models/inventory/movement_entity.dart';

double _round4(double value) => (value * 10000).roundToDouble() / 10000;

/// Sums pending local stock deltas (negative for sales/shrinkage, positive for
/// local purchases/restocks) per `insumoId` from unsynced movements.
///
/// Movements that are already `CLOUD_ACKNOWLEDGED` or `QUARANTINED` are
/// excluded so inbound cloud snapshots are never double-adjusted.
Map<String, double> computePendingStockDeltas(
  List<MovementEntity> unsyncedMovements,
) {
  final deltas = <String, double>{};
  for (final movement in unsyncedMovements) {
    if (movement.deliveryState == MovementDeliveryState.cloudAcknowledged ||
        movement.deliveryState == MovementDeliveryState.quarantined) {
      continue;
    }
    if (movement.quantity == 0) continue;
    final current = deltas[movement.insumoId] ?? 0.0;
    deltas[movement.insumoId] = _round4(current + movement.quantity);
  }
  return deltas;
}

/// Applies the pending local movement delta to the pulled cloud `stock`.
double applyPendingDeltaToCloudStock({
  required double cloudStock,
  required double pendingDelta,
}) {
  return _round4(cloudStock + pendingDelta);
}

/// Applies the pending local movement delta to the pulled cloud
/// `lotAvailableStock`, clamped to `>= 0` when non-null.
double? applyPendingDeltaToCloudLotAvailable({
  required double? cloudLotAvailable,
  required double pendingDelta,
}) {
  if (cloudLotAvailable == null) return null;
  final adjusted = _round4(cloudLotAvailable + pendingDelta);
  return adjusted < 0 ? 0.0 : adjusted;
}
