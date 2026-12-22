import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:pos_app/data/models/inventory/batch_entity.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/data/models/inventory/supplier_entity.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';
import 'package:pos_app/domain/services/inventory/inbound_stock_protector.dart';

/// Real Android Hardware E2E Runner for Batch 3B (P2-9) on Samsung Galaxy S23
/// (`R5CWB2LQJDJ`), backed by real Floor SQLite v95 (zero mocks).
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2EBatch3BApp());
}

class _HardwareE2EBatch3BApp extends StatefulWidget {
  const _HardwareE2EBatch3BApp();

  @override
  State<_HardwareE2EBatch3BApp> createState() => _HardwareE2EBatch3BAppState();
}

class _HardwareE2EBatch3BAppState extends State<_HardwareE2EBatch3BApp> {
  final List<String> _logs = <String>[];
  final List<FlutterErrorDetails> _capturedErrors = <FlutterErrorDetails>[];
  void Function(FlutterErrorDetails)? _previousOnError;
  String _status = 'RUNNING';
  AppDatabase? _db;
  String? _dbPath;

  @override
  void initState() {
    super.initState();
    _previousOnError = FlutterError.onError;
    FlutterError.onError = (FlutterErrorDetails details) {
      _capturedErrors.add(details);
      debugPrint('[E2E-BATCH3B][FLUTTER_ERROR] ${details.exceptionAsString()}');
    };
    WidgetsBinding.instance.addPostFrameCallback((_) => _runE2E());
  }

  @override
  void dispose() {
    FlutterError.onError = _previousOnError;
    _db?.close();
    super.dispose();
  }

  void _log(String msg) {
    debugPrint('[E2E-BATCH3B] $msg');
    if (mounted) {
      setState(() => _logs.add(msg));
    }
  }

  void _assert(bool condition, String message) {
    if (!condition) {
      throw StateError('ASSERTION_FAILED: $message');
    }
  }

  Future<void> _runE2E() async {
    try {
      final dir = await getApplicationDocumentsDirectory();
      _dbPath = '${dir.path}/batch3b_s23_e2e_${DateTime.now().millisecondsSinceEpoch}.db';
      _db = await $FloorAppDatabase
          .databaseBuilder(_dbPath!)
          .addMigrations(allMigrations)
          .build();
      _log('DB opened v95 at $_dbPath');

      // 1. Local FEFO batch deduction on real Floor SQLite sale transaction
      const insumoId = '11111111-1111-4111-8111-111111111111';
      await _db!.insumoDao.insertInsumos([
        InsumoEntity(
          id: insumoId,
          name: 'Leche Entera S23',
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
      await _db!.batchDao.insertBatch(
        BatchEntity(
          id: 'batch-s23-1',
          insumoId: insumoId,
          batchNumber: 'L-S23-001',
          expirationDate: '2026-12-25',
          remainingStock: 200,
          cost: 0.05,
        ),
      );
      await _db!.batchDao.insertBatch(
        BatchEntity(
          id: 'batch-s23-2',
          insumoId: insumoId,
          batchNumber: 'L-S23-002',
          expirationDate: '2026-12-30',
          remainingStock: 800,
          cost: 0.06,
        ),
      );

      final invoice = InvoiceEntity(
        id: 'inv-s23-fefo-1',
        number: 'FAC-S23-FEFO-1',
        createdAt: DateTime.parse('2026-12-22T15:00:00.000Z').millisecondsSinceEpoch,
        userId: 's23-tester',
        subtotal: 110,
        totalTax: 0,
        total: 110,
      );
      final movement = MovementEntity(
        id: 'mov-s23-fefo-1',
        insumoId: insumoId,
        type: 'sale',
        quantity: -250,
        previousStock: 1000,
        newStock: 750,
        timestamp: '2026-12-22T15:00:00.000Z',
        sourceDocumentType: 'SALE',
        sourceDocumentId: 'inv-s23-fefo-1',
        saleId: 'inv-s23-fefo-1',
      );
      await _db!.salesTransactionDao.executeSaleTransaction(
        invoice,
        const [],
        const [],
        const [],
        [movement],
        null,
        false,
      );

      final updatedInsumo = await _db!.insumoDao.findInsumoById(insumoId);
      _assert(updatedInsumo != null, 'Insumo exists');
      _assert(updatedInsumo!.stock == 750.0, 'stock == 750');
      _assert(updatedInsumo.lotAvailableStock == 750.0, 'lotAvailableStock == 750');
      _assert(updatedInsumo.isBatchManaged == true, 'isBatchManaged preserved');
      _assert(updatedInsumo.stockMin == 150.0, 'stockMin preserved');
      _assert(updatedInsumo.stockMax == 2000.0, 'stockMax preserved');

      final batches = await _db!.batchDao.findBatchesByInsumoId(insumoId);
      _assert(batches[0].id == 'batch-s23-1' && batches[0].remainingStock == 0.0, 'L-S23-001 exhausted');
      _assert(batches[1].id == 'batch-s23-2' && batches[1].remainingStock == 750.0, 'L-S23-002 == 750');

      final savedMovement = await _db!.movementDao.findMovementById('mov-s23-fefo-1');
      final decodedDeductions = jsonDecode(savedMovement!.batch_deductions!) as List<dynamic>;
      _assert(decodedDeductions.length == 2, '2 FEFO deductions persisted');
      _log('CHECK 1 PASS: FEFO batch deduction + lotAvailableStock & metadata preserved');

      // 2. Inbound sync stock protection against pending unsynced movements
      final unsynced = await _db!.movementDao.findUnsyncedMovements();
      final pendingDeltas = computePendingStockDeltas(unsynced);
      _assert(pendingDeltas[insumoId] == -250.0, 'pending delta == -250');
      final protectedStock = applyPendingDeltaToCloudStock(
        cloudStock: 1000.0,
        pendingDelta: pendingDeltas[insumoId] ?? 0.0,
      );
      final protectedLot = applyPendingDeltaToCloudLotAvailable(
        cloudLotAvailable: 100.0,
        pendingDelta: pendingDeltas[insumoId] ?? 0.0,
      );
      _assert(protectedStock == 750.0, 'protectedStock == 750');
      _assert(protectedLot == 0.0, 'protectedLot clamped to 0');
      _log('CHECK 2 PASS: inbound stock & lot protection delta=-250 -> stock=750, lot=0');

      // 3. SupplierDao sync_status tracking
      const sPending = '22222222-2222-4222-8222-222222222222';
      const sSynced = '33333333-3333-4333-8333-333333333333';
      await _db!.supplierDao.insertSuppliers([
        SupplierEntity(id: sPending, name: 'Proveedor S23 Local', syncStatus: 'pending'),
        SupplierEntity(id: sSynced, name: 'Proveedor S23 Nube', syncStatus: 'synced'),
      ]);
      final pendingBefore = await _db!.supplierDao.getPendingSyncSuppliers();
      _assert(pendingBefore.length == 1 && pendingBefore.first.id == sPending, '1 pending supplier');
      await _db!.supplierDao.markSuppliersSynced([sPending]);
      final pendingAfter = await _db!.supplierDao.getPendingSyncSuppliers();
      _assert(pendingAfter.isEmpty, '0 pending suppliers after mark');
      _log('CHECK 3 PASS: SupplierDao sync_status pending -> synced');

      _assert(_capturedErrors.isEmpty, 'zero FlutterErrors');

      if (_dbPath != null) {
        final f = File(_dbPath!);
        if (f.existsSync()) f.deleteSync();
      }

      if (mounted) {
        setState(() => _status = 'PASS');
      }
      debugPrint('[E2E-BATCH3B] RESULT=PASS');
    } catch (e, st) {
      debugPrint('[E2E-BATCH3B] RESULT=FAIL error=$e\n$st');
      _log('ERROR: $e');
      if (mounted) {
        setState(() => _status = 'FAIL');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final color = _status == 'PASS'
        ? const Color(0xFF065F46)
        : _status == 'FAIL'
            ? const Color(0xFF991B1B)
            : const Color(0xFF0F172A);

    return MaterialApp(
      debugShowCheckedModeBanner: false,
      home: Scaffold(
        backgroundColor: const Color(0xFFF8FAFC),
        appBar: AppBar(
          title: const Text('NHILOS Batch 3B S23 E2E'),
          backgroundColor: color,
          foregroundColor: Colors.white,
        ),
        body: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: color,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  'RESULT: $_status',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 22,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Expanded(
                child: ListView.builder(
                  itemCount: _logs.length,
                  itemBuilder: (context, index) => Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Text(
                      _logs[index],
                      style: const TextStyle(
                        fontFamily: 'monospace',
                        fontSize: 13,
                        color: Color(0xFF0F172A),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
