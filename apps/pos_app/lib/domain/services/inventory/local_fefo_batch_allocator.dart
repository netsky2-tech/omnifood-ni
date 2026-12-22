import 'dart:convert';
import '../../../data/models/inventory/batch_entity.dart';

double _round4(double value) => (value * 10000).roundToDouble() / 10000;

class LocalBatchDeductionRecord {
  final String batchId;
  final String batchNumber;
  final String expirationDate;
  final double deductedQuantity;
  final double remainingAfter;
  final double unitCostNio;

  const LocalBatchDeductionRecord({
    required this.batchId,
    required this.batchNumber,
    required this.expirationDate,
    required this.deductedQuantity,
    required this.remainingAfter,
    required this.unitCostNio,
  });

  Map<String, dynamic> toJson() => {
    'batchId': batchId,
    'batchNumber': batchNumber,
    'expirationDate': expirationDate,
    'quantity': deductedQuantity,
    'remainingAfter': remainingAfter,
    'unitCostNio': unitCostNio,
  };
}

class LocalFefoAllocationResult {
  final List<BatchEntity> updatedBatches;
  final List<LocalBatchDeductionRecord> deductions;
  final double totalDeducted;

  const LocalFefoAllocationResult({
    required this.updatedBatches,
    required this.deductions,
    required this.totalDeducted,
  });

  String? toDeductionsJson() {
    if (deductions.isEmpty) return null;
    return jsonEncode(deductions.map((d) => d.toJson()).toList(growable: false));
  }
}

/// Pure FEFO (First Expired, First Out) local batch allocator.
///
/// Practice note (`docs/inventario_marco_normativo.md` §5): FEFO is a declared
/// operational practice for physical rotation, not a statutory valuation rule.
///
/// Non-expired lots (`expirationDate >= todayIso`) are drawn first in ascending
/// `(expirationDate, id)` order; if more quantity is still needed, remaining
/// positive lots are drawn in ascending `(expirationDate, id)` order.
class LocalFefoBatchAllocator {
  const LocalFefoBatchAllocator._();

  static LocalFefoAllocationResult allocate({
    required List<BatchEntity> activeBatches,
    required double quantityToDeduct,
    required String todayIso,
  }) {
    final normalizedNeed = _round4(quantityToDeduct);
    if (normalizedNeed <= 0 || activeBatches.isEmpty) {
      return const LocalFefoAllocationResult(
        updatedBatches: [],
        deductions: [],
        totalDeducted: 0.0,
      );
    }

    final normalizedToday = todayIso.length >= 10
        ? todayIso.substring(0, 10)
        : todayIso;

    int compareBatch(BatchEntity a, BatchEntity b) {
      final expCmp = a.expirationDate.compareTo(b.expirationDate);
      if (expCmp != 0) return expCmp;
      return a.id.compareTo(b.id);
    }

    final nonExpired = <BatchEntity>[];
    final expired = <BatchEntity>[];
    for (final batch in activeBatches) {
      if (batch.remainingStock <= 0) continue;
      final expDate = batch.expirationDate.length >= 10
          ? batch.expirationDate.substring(0, 10)
          : batch.expirationDate;
      if (expDate.compareTo(normalizedToday) >= 0) {
        nonExpired.add(batch);
      } else {
        expired.add(batch);
      }
    }

    nonExpired.sort(compareBatch);
    expired.sort(compareBatch);
    final ordered = <BatchEntity>[...nonExpired, ...expired];

    var remaining = normalizedNeed;
    var totalDeducted = 0.0;
    final updatedBatches = <BatchEntity>[];
    final deductions = <LocalBatchDeductionRecord>[];

    for (final batch in ordered) {
      if (remaining <= 0) break;
      final available = _round4(batch.remainingStock);
      if (available <= 0) continue;
      final draw = remaining < available ? remaining : available;
      final roundedDraw = _round4(draw);
      final remainingAfter = _round4(available - roundedDraw);

      updatedBatches.add(
        BatchEntity(
          id: batch.id,
          insumoId: batch.insumoId,
          batchNumber: batch.batchNumber,
          receivedDate: batch.receivedDate,
          expirationDate: batch.expirationDate,
          remainingStock: remainingAfter,
          cost: batch.cost,
          isSynced: batch.isSynced,
        ),
      );
      deductions.add(
        LocalBatchDeductionRecord(
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          expirationDate: batch.expirationDate,
          deductedQuantity: roundedDraw,
          remainingAfter: remainingAfter,
          unitCostNio: batch.cost,
        ),
      );

      totalDeducted = _round4(totalDeducted + roundedDraw);
      remaining = _round4(remaining - roundedDraw);
    }

    return LocalFefoAllocationResult(
      updatedBatches: updatedBatches,
      deductions: deductions,
      totalDeducted: totalDeducted,
    );
  }
}
