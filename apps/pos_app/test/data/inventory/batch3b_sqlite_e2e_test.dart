import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/batch_entity.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/data/models/inventory/supplier_entity.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';

void main() {
  late AppDatabase db;

  setUp(() async {
    db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
  });

  tearDown(() async {
    await db.close();
  });

  test('SalesTransactionDao deducts batches FEFO and preserves insumo lotAvailableStock & metadata', () async {
    const insumoId = '11111111-1111-4111-8111-111111111111';
    await db.insumoDao.insertInsumos([
      InsumoEntity(
        id: insumoId,
        name: 'Leche Entera',
        consumptionUom: 'ml',
        stock: 1000,
        averageCost: 0.05,
        isPerishable: true,
        isBatchManaged: true,
        lotAvailableStock: 1000,
        stockMin: 150,
        stockMax: 2000,
        negativeStockPolicy: 'RESTRICT',
      ),
    ]);
    await db.batchDao.insertBatch(
      BatchEntity(
        id: 'batch-1',
        insumoId: insumoId,
        batchNumber: 'L-001',
        expirationDate: '2026-12-25',
        remainingStock: 200,
        cost: 0.05,
      ),
    );
    await db.batchDao.insertBatch(
      BatchEntity(
        id: 'batch-2',
        insumoId: insumoId,
        batchNumber: 'L-002',
        expirationDate: '2026-12-30',
        remainingStock: 800,
        cost: 0.06,
      ),
    );

    final invoice = InvoiceEntity(
      id: 'inv-fefo-1',
      number: 'FAC-FEFO-1',
      createdAt: DateTime.parse('2026-12-22T15:00:00.000Z').millisecondsSinceEpoch,
      userId: 'cashier-1',
      subtotal: 110,
      totalTax: 0,
      total: 110,
    );
    final movement = MovementEntity(
      id: 'mov-fefo-1',
      insumoId: insumoId,
      type: 'sale',
      quantity: -250,
      previousStock: 1000,
      newStock: 750,
      timestamp: '2026-12-22T15:00:00.000Z',
      sourceDocumentType: 'SALE',
      sourceDocumentId: 'inv-fefo-1',
      saleId: 'inv-fefo-1',
    );

    await db.salesTransactionDao.executeSaleTransaction(
      invoice,
      const [],
      const [],
      const [],
      [movement],
      null,
      false,
    );

    final updatedInsumo = await db.insumoDao.findInsumoById(insumoId);
    expect(updatedInsumo, isNotNull);
    expect(updatedInsumo!.stock, 750.0);
    expect(updatedInsumo.lotAvailableStock, 750.0);
    expect(updatedInsumo.isBatchManaged, isTrue);
    expect(updatedInsumo.stockMin, 150.0);
    expect(updatedInsumo.stockMax, 2000.0);

    final batches = await db.batchDao.findBatchesByInsumoId(insumoId);
    expect(batches[0].id, 'batch-1');
    expect(batches[0].remainingStock, 0.0);
    expect(batches[1].id, 'batch-2');
    expect(batches[1].remainingStock, 750.0);

    final savedMovement = await db.movementDao.findMovementById('mov-fefo-1');
    expect(savedMovement?.batch_deductions, isNotNull);
    final decoded = jsonDecode(savedMovement!.batch_deductions!) as List<dynamic>;
    expect(decoded.length, 2);
  });

  test('SupplierDao tracks pending sync_status and marks synced ids', () async {
    const s1 = '22222222-2222-4222-8222-222222222222';
    const s2 = '33333333-3333-4333-8333-333333333333';
    await db.supplierDao.insertSuppliers([
      SupplierEntity(id: s1, name: 'Proveedor Local', syncStatus: 'pending'),
      SupplierEntity(id: s2, name: 'Proveedor Nube', syncStatus: 'synced'),
    ]);

    final pendingBefore = await db.supplierDao.getPendingSyncSuppliers();
    expect(pendingBefore.map((s) => s.id).toList(), [s1]);

    await db.supplierDao.markSuppliersSynced([s1]);
    final pendingAfter = await db.supplierDao.getPendingSyncSuppliers();
    expect(pendingAfter, isEmpty);
  });
}
