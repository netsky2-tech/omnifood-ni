import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/models/inventory/batch_entity.dart';
import 'package:pos_app/domain/services/inventory/local_fefo_batch_allocator.dart';

void main() {
  group('LocalFefoBatchAllocator', () {
    test('deducts non-expired batches earliest expiration first', () {
      final batches = [
        BatchEntity(
          id: 'b-later',
          insumoId: 'ins-1',
          batchNumber: 'L-2026-B',
          expirationDate: '2026-12-30',
          remainingStock: 100,
          cost: 2.0,
        ),
        BatchEntity(
          id: 'b-sooner',
          insumoId: 'ins-1',
          batchNumber: 'L-2026-A',
          expirationDate: '2026-12-25',
          remainingStock: 60,
          cost: 1.5,
        ),
        BatchEntity(
          id: 'b-expired',
          insumoId: 'ins-1',
          batchNumber: 'L-2026-EXP',
          expirationDate: '2026-12-01',
          remainingStock: 50,
          cost: 1.0,
        ),
      ];

      final result = LocalFefoBatchAllocator.allocate(
        activeBatches: batches,
        quantityToDeduct: 80,
        todayIso: '2026-12-22',
      );

      expect(result.totalDeducted, 80.0);
      expect(result.updatedBatches.length, 2);
      expect(result.updatedBatches[0].id, 'b-sooner');
      expect(result.updatedBatches[0].remainingStock, 0.0);
      expect(result.updatedBatches[1].id, 'b-later');
      expect(result.updatedBatches[1].remainingStock, 80.0);
      expect(result.deductions[0].batchNumber, 'L-2026-A');
      expect(result.deductions[0].deductedQuantity, 60.0);
      expect(result.deductions[1].batchNumber, 'L-2026-B');
      expect(result.deductions[1].deductedQuantity, 20.0);
      expect(result.toDeductionsJson(), isNotNull);
    });

    test('falls back to expired positive lots only after non-expired lots run out', () {
      final batches = [
        BatchEntity(
          id: 'b-expired',
          insumoId: 'ins-1',
          batchNumber: 'L-EXP',
          expirationDate: '2026-12-01',
          remainingStock: 50,
          cost: 1.0,
        ),
        BatchEntity(
          id: 'b-fresh',
          insumoId: 'ins-1',
          batchNumber: 'L-FRESH',
          expirationDate: '2026-12-28',
          remainingStock: 30,
          cost: 1.5,
        ),
      ];

      final result = LocalFefoBatchAllocator.allocate(
        activeBatches: batches,
        quantityToDeduct: 45,
        todayIso: '2026-12-22',
      );

      expect(result.totalDeducted, 45.0);
      expect(result.updatedBatches[0].id, 'b-fresh');
      expect(result.updatedBatches[0].remainingStock, 0.0);
      expect(result.updatedBatches[1].id, 'b-expired');
      expect(result.updatedBatches[1].remainingStock, 35.0);
    });
  });
}
