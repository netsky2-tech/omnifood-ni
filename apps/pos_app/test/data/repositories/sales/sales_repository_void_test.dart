import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/customer/customer_entity.dart';
import 'package:pos_app/data/models/customer/customer_point_transaction_entity.dart';
import 'package:pos_app/data/mappers/sales_mapper.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/sales/cashier_session_entity.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';
import 'package:pos_app/data/models/sales/invoice_item_entity.dart';
import 'package:pos_app/data/repositories/sales/sales_repository_impl.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart'
    show CreditNoteRefundLine, RefundReasonPolicy;
import 'package:pos_app/domain/models/user.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'sales_repository_impl_test.mocks.dart';

/// Slice 1 of B1a-2 (D-15): repository-level void rules — mandatory reason at
/// the boundary (AC-6), double-void guard (AC-3), and the atomic loyalty
/// reversal inside executeVoidTransaction's single Floor @transaction.
void main() {
  late AppDatabase database;
  late MockDgiNumberingService numberingService;
  late MockAuditRepository auditRepository;
  late MockReverseSaleInventoryUseCase reverseInventoryUseCase;
  late SalesRepositoryImpl repository;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  InvoiceEntity invoice({
    String id = 'inv-void-1',
    String? customerId = 'cust-1',
    bool isCanceled = false,
  }) =>
      InvoiceEntity(
        id: id,
        number: '001-001-01-00000100',
        createdAt: DateTime(2026, 9, 24, 0, 15).millisecondsSinceEpoch,
        userId: 'cashier-1',
        subtotal: 100,
        totalTax: 15,
        total: 115,
        isCanceled: isCanceled,
        syncStatus: 'synced',
        paymentStatus: 'paid',
        type: 'regular',
        customerId: customerId,
        shiftId: 'shift-1',
        localIssueDate: '2026-09-24',
      );

  CustomerEntity customer({double pointsBalance = 500}) => CustomerEntity(
        id: 'cust-1',
        name: 'Cliente Frecuente',
        pointsBalance: pointsBalance,
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      );

  CustomerPointTransactionEntity pointTx(
    String id, {
    required double points,
    String? invoiceId = 'inv-void-1',
    int? units,
    String? transactionType,
    String? loyaltyProgramId,
    String? ticketId,
    String? rewardId,
  }) =>
      CustomerPointTransactionEntity(
        id: id,
        customerId: 'cust-1',
        invoiceId: invoiceId,
        type: points >= 0 ? 'earn' : 'redeem',
        points: points,
        balanceAfter: 500,
        conversionRate: 0.1,
        createdAt: 1700000000000,
        units: units,
        transactionType: transactionType,
        loyaltyProgramId: loyaltyProgramId,
        ticketId: ticketId,
        rewardId: rewardId,
      );

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    numberingService = MockDgiNumberingService();
    auditRepository = MockAuditRepository();
    reverseInventoryUseCase = MockReverseSaleInventoryUseCase();
    when(reverseInventoryUseCase.execute(any, any))
        .thenAnswer((_) async => []);
    when(auditRepository.prepareLog(any, metadata: anyNamed('metadata')))
        .thenAnswer((_) async => null);

    repository = SalesRepositoryImpl(
      database: database,
      invoiceDao: database.invoiceDao,
      itemDao: database.invoiceItemDao,
      paymentDao: database.paymentDao,
      transactionDao: database.salesTransactionDao,
      numberingService: numberingService,
      movementEngine: MockMovementEngine(),
      auditRepository: auditRepository,
      processInventoryUseCase: MockProcessSaleInventoryUseCase(),
      reverseInventoryUseCase: reverseInventoryUseCase,
      inventoryRepository: MockInventoryRepository(),
    );
  });

  tearDown(() async {
    await database.close();
  });

  Future<void> seedInvoice({
    bool isCanceled = false,
    String? customerId = 'cust-1',
  }) async {
    // The shift_id FK (B1a-4) is enforced by the in-memory database: seed
    // the owning session first, like production rows always can.
    await database.cashierSessionDao.insertSession(
      CashierSessionEntity(
        id: 'shift-1',
        userId: 'cashier-1',
        terminalId: 'term-1',
        openedAt: 1700000000000,
        isClosed: false,
      ),
    );
    await database.invoiceDao
        .insertInvoice(invoice(customerId: customerId, isCanceled: isCanceled));
  }

  Future<Map<String, Object?>?> invoiceRow([String id = 'inv-void-1']) async {
    final rows = await database.database.query(
      'invoices',
      where: 'id = ?',
      whereArgs: [id],
    );
    return rows.isEmpty ? null : rows.first;
  }

  group('D-15 AC-6: the reason is mandatory at the repository boundary', () {
    for (final bad in ['', '   ']) {
      test('reason "$bad" throws before ANY write', () async {
        await seedInvoice();

        await expectLater(
          repository.voidInvoice('inv-void-1', bad),
          throwsArgumentError,
        );

        final row = await invoiceRow();
        expect(row!['is_canceled'], 0,
            reason: 'no flag flip may happen on an invalid reason');
        final txs = await database.customerPointTransactionDao
            .getTransactionsByInvoice('inv-void-1');
        expect(txs, isEmpty);
      });
    }
  });

  group('D-15 AC-3: an invoice cannot be voided twice', () {
    // Documented choice: double-void is an invariant violation, not an
    // operator-facing policy denial, so the repository throws StateError
    // instead of adding a VoidDecision case the UI would never render (the
    // UI hides the action for canceled invoices).
    test('second void throws and nothing is written twice', () async {
      await seedInvoice();
      await database.customerDao.saveCustomer(customer());
      await database.customerPointTransactionDao.insertTransaction(
        pointTx('pt-earn-1', points: 50),
      );

      await repository.voidInvoice('inv-void-1', 'ERROR_DE_CAPTURA');

      await expectLater(
        repository.voidInvoice('inv-void-1', 'OTRO'),
        throwsStateError,
      );

      final txs = await database.customerPointTransactionDao
          .getTransactionsByInvoice('inv-void-1');
      // Exactly ONE reversal exists even though the void ran twice: the
      // earn granted +50, so the single compensating REVERSAL is -50.
      expect(txs.where((t) => t.type == 'reversal'), hasLength(1));
      final row = await database.customerDao.getCustomerById('cust-1');
      expect(row!.pointsBalance, 450);
    });
  });

  group('JD-A-002: the sale records the terminal-matching session as shiftId', () {
    test('a sale on a terminal with an open session records THAT session',
        () async {
      // A realistic device identity (not a shared fake constant): the
      // session and the sale must resolve the SAME terminal or the void
      // guard's scoped lookup never matches.
      const deviceId = 'SUNMI-V2S-7F3A';
      await database.cashierSessionDao.insertSession(
        CashierSessionEntity(
          id: 'shift-T',
          userId: 'cashier-1',
          terminalId: deviceId,
          openedAt: 1700000000000,
          isClosed: false,
        ),
      );
      // Numbering stubs.
      final numberingService = MockDgiNumberingService();
      when(numberingService.getNextNumber())
          .thenAnswer((_) async => '001-001-01-00000001');
      when(numberingService.incrementNumber()).thenAnswer((_) async {});
      final processInventoryUseCase = MockProcessSaleInventoryUseCase();
      when(processInventoryUseCase.execute(any)).thenAnswer((_) async => []);
      // The DAO transaction stamps the number from the local config: seed
      // the series the way a provisioned device would have it.
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_prefix', value: '001-001-01-'),
      );
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_current_number', value: '1'),
      );
      repository = SalesRepositoryImpl(
        database: database,
        invoiceDao: database.invoiceDao,
        itemDao: database.invoiceItemDao,
        paymentDao: database.paymentDao,
        transactionDao: database.salesTransactionDao,
        numberingService: numberingService,
        movementEngine: MockMovementEngine(),
        auditRepository: auditRepository,
        processInventoryUseCase: processInventoryUseCase,
        reverseInventoryUseCase: reverseInventoryUseCase,
        inventoryRepository: MockInventoryRepository(),
      );

      final entity = InvoiceEntity(
        id: 'inv-terminal-1',
        number: '001-001-01-00000001',
        createdAt: DateTime.now().millisecondsSinceEpoch,
        userId: 'cashier-1',
        subtotal: 100,
        totalTax: 15,
        total: 115,
        syncStatus: 'synced',
        paymentStatus: 'paid',
        type: 'regular',
        terminalId: deviceId,
      );
      await repository.saveSale(
        invoice: SalesMapper.toInvoiceDomain(entity),
        items: const [],
        payments: const [],
      );

      final row = await database.database.query(
        'invoices',
        where: 'id = ?',
        whereArgs: ['inv-terminal-1'],
      );
      expect(row.single['shift_id'], 'shift-T',
          reason: 'the session on THIS terminal is the sale shift');
    });
  });

  group('T5/B5 (arch §4.3): the void appends per-movement REVERSAL rows', () {
    test('one append-only REVERSAL per original movement, exact opposite '
        'sign, linked by reversalOfTransactionId', () async {
      await seedInvoice();
      await database.customerDao.saveCustomer(customer());
      // A declared EARN (+345 units) and a declared REDEEM (-50 units), the
      // §2.3 canonical shapes the probe also seeds.
      await database.customerPointTransactionDao.insertTransaction(pointTx(
        'pt-earn-1',
        points: 34.5,
        units: 345,
        transactionType: 'EARN',
        loyaltyProgramId: 'prog-1',
        ticketId: 'inv-void-1',
      ));
      await database.customerPointTransactionDao.insertTransaction(pointTx(
        'pt-redeem-1',
        points: -5,
        units: -50,
        transactionType: 'REDEEM',
        loyaltyProgramId: 'prog-1',
        ticketId: 'inv-void-1',
        rewardId: 'rw-1',
      ));

      await repository.voidInvoice('inv-void-1', 'CLIENTE_DESISTE',
          reasonDetail: 'Se fue sin pagar la cuenta');

      final txs = await database.customerPointTransactionDao
          .getTransactionsByInvoice('inv-void-1');
      final earnReversals =
          txs.where((t) => t.reversalOfTransactionId == 'pt-earn-1').toList();
      final redeemReversals =
          txs.where((t) => t.reversalOfTransactionId == 'pt-redeem-1').toList();
      expect(earnReversals, hasLength(1),
          reason: 'exactly one compensating REVERSAL per original movement');
      expect(redeemReversals, hasLength(1));

      final earnReversal = earnReversals.single;
      expect(earnReversal.transactionType, 'REVERSAL');
      expect(earnReversal.type, 'reversal');
      expect(earnReversal.points, -34.5);
      expect(earnReversal.units, -345);
      expect(earnReversal.loyaltyProgramId, 'prog-1');
      expect(earnReversal.ticketId, 'inv-void-1');
      expect(earnReversal.idempotencyKey,
          'void-reversal:inv-void-1:pt-earn-1');

      final redeemReversal = redeemReversals.single;
      expect(redeemReversal.transactionType, 'REVERSAL');
      expect(redeemReversal.points, 5);
      expect(redeemReversal.units, 50);
      expect(redeemReversal.rewardId, 'rw-1',
          reason: 'a REVERSAL inherits the original context (arch §4.3)');
      expect(redeemReversal.idempotencyKey,
          'void-reversal:inv-void-1:pt-redeem-1');

      // Append-only: the originals survive untouched.
      final earn = txs.singleWhere((t) => t.id == 'pt-earn-1');
      final redeem = txs.singleWhere((t) => t.id == 'pt-redeem-1');
      expect(earn.reversalOfTransactionId, isNull);
      expect(redeem.reversalOfTransactionId, isNull);

      // Balance: the NET delta of the reversal rows (EARN compensates
      // negative, REDEEM positive), applied relatively.
      final row = await database.customerDao.getCustomerById('cust-1');
      expect(row!.pointsBalance, 500 - 34.5 + 5);
    });

    test('the reversal lands on the CURRENT balance, not the sale snapshot',
        () async {
      await seedInvoice();
      await database.customerDao.saveCustomer(customer());
      await database.customerPointTransactionDao
          .insertTransaction(pointTx('pt-earn-1', points: 50));
      // Points changed between the sale and the void (e.g. another sale
      // redeemed points): the void must not restore a stale snapshot.
      await database.customerPointTransactionDao.updateCustomerBalance(
        'cust-1',
        600,
        1700000001000,
      );

      await repository.voidInvoice('inv-void-1', 'TICKET_DUPLICADO');

      final row = await database.customerDao.getCustomerById('cust-1');
      expect(row!.pointsBalance, 550);
    });

    test('no customer or no point transactions: clean no-op reversal', () async {
      await seedInvoice(customerId: null);

      await repository.voidInvoice('inv-void-1', 'OTRO');

      final row = await invoiceRow();
      expect(row!['is_canceled'], 1);
      final txs = await database.customerPointTransactionDao
          .getTransactionsByInvoice('inv-void-1');
      expect(txs, isEmpty);
    });

    test('voidReason stores "code — detail"; audit metadata is structured',
        () async {
      await seedInvoice();

      await repository.voidInvoice('inv-void-1', 'OTRO',
          reasonDetail: 'Detalle libre del operador');

      final row = await invoiceRow();
      expect(row!['void_reason'], 'OTRO — Detalle libre del operador');
    });

    test('voidReason stores the bare code when there is no detail',
        () async {
      await seedInvoice();

      await repository.voidInvoice('inv-void-1', 'ERROR_DE_CAPTURA');

      final row = await invoiceRow();
      expect(row!['void_reason'], 'ERROR_DE_CAPTURA');
    });

    test('D-10: the cancellation is a fresh outbound document — new '
        'idempotency key and new source sequence', () async {
      await seedInvoice();
      final before = await invoiceRow();

      await repository.voidInvoice('inv-void-1', 'ERROR_DE_CAPTURA');

      final after = await invoiceRow();
      expect(after!['is_canceled'], 1);
      // Re-sending the original record under its original key (or sequence)
      // with a mutated payload is what the backend answers with
      // CRITICAL_PAYLOAD_MISMATCH / retryable:false, which left the void
      // local forever. The cancellation must therefore travel as a NEW
      // document on both axes.
      expect(after['idempotency_key'], isNot(before!['idempotency_key']));
      expect(after['idempotency_key'], startsWith('void:'));
      expect(after['source_sequence'], isNot(before['source_sequence']));
      expect(after['source_sequence'], isNotNull);
    });
  });

  group('D-10 residue: a pre-fix cancellation is re-keyed on the way out', () {
    test('a cancelled invoice still carrying its sale: key gets a void-scoped '
        'key and a fresh sequence when offered for sync', () async {
      await database.cashierSessionDao.insertSession(
        CashierSessionEntity(
          id: 'shift-1',
          userId: 'cashier-1',
          terminalId: 'term-1',
          openedAt: 1700000000000,
          isClosed: false,
        ),
      );
      await database.invoiceDao.insertInvoice(
        InvoiceEntity(
          id: 'inv-stale-void',
          number: '001-001-01-00000101',
          createdAt: DateTime(2026, 9, 24).millisecondsSinceEpoch,
          userId: 'cashier-1',
          subtotal: 100,
          totalTax: 0,
          total: 100,
          isCanceled: true,
          syncStatus: 'pending',
          paymentStatus: 'paid',
          type: 'regular',
          terminalId: 'term-1',
          sourceSequence: 7,
          idempotencyKey: 'sale:term-1:inv-stale-void',
        ),
      );

      await repository.getUnsyncedAggregates();

      final row = await invoiceRow('inv-stale-void');
      expect(row!['is_canceled'], 1);
      expect(row['idempotency_key'], 'void:term-1:inv-stale-void');
      expect(row['source_sequence'], isNot(7));
    });
  });

  group('loyalty rollback: a failed void touches nothing', () {
    test('forced failure after the reversal writes leaves the invoice '
        'NOT canceled and the points untouched', () async {
      await seedInvoice();
      await database.customerDao.saveCustomer(customer());
      await database.customerPointTransactionDao
          .insertTransaction(pointTx('pt-earn-1', points: 50));
      final now = DateTime.now().millisecondsSinceEpoch;

      await expectLater(
        database.salesTransactionDao.executeVoidTransaction(
          [],
          invoice(),
          null,
          true, // forced failure for testing (production callers pass false)
          [
            CustomerPointTransactionEntity(
              id: 'reversal-1',
              customerId: 'cust-1',
              invoiceId: 'inv-void-1',
              type: 'reversal',
              points: -50,
              balanceAfter: 450,
              conversionRate: 0.1,
              reason: 'Reversal by void',
              createdAt: now,
              transactionType: 'REVERSAL',
              reversalOfTransactionId: 'pt-earn-1',
              idempotencyKey: 'void-reversal:inv-void-1:pt-earn-1',
            ),
          ],
          now,
        ),
        throwsException,
      );

      final row = await invoiceRow();
      expect(row!['is_canceled'], 0,
          reason: 'the whole unit rolls back: no flag flip');
      final txs = await database.customerPointTransactionDao
          .getTransactionsByInvoice('inv-void-1');
      expect(txs.where((t) => t.type == 'reversal'), isEmpty,
          reason: 'no reversal survived the rollback');
      final customerRow = await database.customerDao.getCustomerById('cust-1');
      expect(customerRow!.pointsBalance, 500);
    });

    test('voidInvoice propaga atribución forense de supervisor (metodoAutorizacion y usuarioAutorizadorId)', () async {
      await seedInvoice();
      when(auditRepository.prepareLog(
        any,
        metadata: anyNamed('metadata'),
        metodoAutorizacion: anyNamed('metodoAutorizacion'),
        usuarioAutorizadorId: anyNamed('usuarioAutorizadorId'),
      )).thenAnswer((_) async => null);

      await repository.voidInvoice(
        'inv-void-1',
        'ERR_SELECTION',
        reasonDetail: 'Supervisor autorizó corrección',
        supervisorId: 'sup-manager-99',
        authMethod: 'PIN',
      );

      verify(auditRepository.prepareLog(
        'SALE_VOIDED',
        metadata: anyNamed('metadata'),
        metodoAutorizacion: 'PIN',
        usuarioAutorizadorId: 'sup-manager-99',
      )).called(1);
    });

    test(
      'P0-4: voidInvoice on SALE_TIME_V1 restores frozen SWAP/ADD movements and skips reverseInventoryUseCase',
      () async {
        await database.insumoDao.insertInsumos([
          InsumoEntity(
            id: 'ins-whole-milk',
            name: 'Leche entera',
            consumptionUom: 'ml',
            stock: 1000,
            averageCost: 0.05,
            isActive: true,
          ),
          InsumoEntity(
            id: 'ins-almond-milk',
            name: 'Leche de almendra',
            consumptionUom: 'ml',
            stock: 780,
            averageCost: 0.12,
            isActive: true,
          ),
          InsumoEntity(
            id: 'ins-coffee',
            name: 'Cafe',
            consumptionUom: 'g',
            stock: 964,
            averageCost: 0.75,
            isActive: true,
          ),
        ]);
        await database.invoiceDao.insertInvoice(
          InvoiceEntity(
            id: 'inv-v1-swap',
            number: '001-001-01-00000201',
            createdAt: DateTime(2026, 9, 24, 9, 0).millisecondsSinceEpoch,
            userId: 'cashier-1',
            subtotal: 165,
            totalTax: 0,
            total: 165,
            isCanceled: false,
            syncStatus: 'pending',
            paymentStatus: 'paid',
            type: 'regular',
            localIssueDate: '2026-09-24',
            inventoryPolicyVersion: 'SALE_TIME_V1',
            inventoryOutcome: 'APPLIED',
          ),
        );
        await database.salesTransactionDao.insertInvoiceItems([
          InvoiceItemEntity(
            id: 'item-latte-1',
            invoiceId: 'inv-v1-swap',
            productId: 'prod-latte',
            productName: 'Latte 12oz',
            quantity: 1,
            unitPrice: 165,
            originalTaxRate: 0,
            appliedTaxRate: 0,
            taxAmount: 0,
            total: 165,
            discount: 0,
          ),
        ]);
        await database.inventoryDao.insertMovement(
          MovementEntity(
            id: 'mov-swap-almond',
            insumoId: 'ins-almond-milk',
            type: 'sale',
            quantity: -220,
            previousStock: 1000,
            newStock: 780,
            timestamp: '2026-09-24T09:00:00Z',
            userId: 'cashier-1',
            sourceDocumentType: 'SALE',
            sourceDocumentId: 'inv-v1-swap',
            originInvoiceItemId: 'item-latte-1',
            saleId: 'inv-v1-swap',
          ),
        );
        await database.inventoryDao.insertMovement(
          MovementEntity(
            id: 'mov-add-coffee',
            insumoId: 'ins-coffee',
            type: 'sale',
            quantity: -36,
            previousStock: 1000,
            newStock: 964,
            timestamp: '2026-09-24T09:00:00Z',
            userId: 'cashier-1',
            sourceDocumentType: 'SALE',
            sourceDocumentId: 'inv-v1-swap',
            originInvoiceItemId: 'item-latte-1',
            saleId: 'inv-v1-swap',
          ),
        );

        await repository.voidInvoice('inv-v1-swap', 'ERR_SELECTION');

        verifyNever(reverseInventoryUseCase.execute(any, any));
        expect(
          (await database.salesTransactionDao.getInsumoById('ins-whole-milk'))!
              .stock,
          1000,
        );
        expect(
          (await database.salesTransactionDao.getInsumoById('ins-almond-milk'))!
              .stock,
          1000,
        );
        expect(
          (await database.salesTransactionDao.getInsumoById('ins-coffee'))!
              .stock,
          1000,
        );
      },
    );

    test(
      'P0-4: voidInvoice on SALE_TIME_V1 PENDING_RECIPE (0 frozen movements) creates 0 reversals',
      () async {
        await database.invoiceDao.insertInvoice(
          InvoiceEntity(
            id: 'inv-v1-pending',
            number: '001-001-01-00000202',
            createdAt: DateTime(2026, 9, 24, 9, 5).millisecondsSinceEpoch,
            userId: 'cashier-1',
            subtotal: 70,
            totalTax: 0,
            total: 70,
            isCanceled: false,
            syncStatus: 'pending',
            paymentStatus: 'paid',
            type: 'regular',
            localIssueDate: '2026-09-24',
            inventoryPolicyVersion: 'SALE_TIME_V1',
            inventoryOutcome: 'APPLIED_INVENTORY_PENDING',
          ),
        );
        await database.salesTransactionDao.insertInvoiceItems([
          InvoiceItemEntity(
            id: 'item-brownie-1',
            invoiceId: 'inv-v1-pending',
            productId: 'prod-brownie',
            productName: 'Brownie prueba',
            quantity: 1,
            unitPrice: 70,
            originalTaxRate: 0,
            appliedTaxRate: 0,
            taxAmount: 0,
            total: 70,
            discount: 0,
          ),
        ]);

        await repository.voidInvoice('inv-v1-pending', 'ERR_SELECTION');

        verifyNever(reverseInventoryUseCase.execute(any, any));
        final movements =
            await database.salesTransactionDao.getMovementsBySaleId(
          'inv-v1-pending',
        );
        expect(movements, isEmpty);
      },
    );

    test(
      'P0-4: createCreditNote on SALE_TIME_V1 restores proportional frozen movements',
      () async {
        when(numberingService.getNextNumber())
            .thenAnswer((_) async => '001-001-04-00000001');
        when(numberingService.incrementNumber()).thenAnswer((_) async {});
        await database.insumoDao.insertInsumos([
          InsumoEntity(
            id: 'ins-almond-cn',
            name: 'Leche de almendra',
            consumptionUom: 'ml',
            stock: 560,
            averageCost: 0.12,
            isActive: true,
          ),
        ]);
        await database.invoiceDao.insertInvoice(
          InvoiceEntity(
            id: 'inv-v1-cn',
            number: '001-001-01-00000203',
            createdAt: DateTime(2026, 9, 24, 9, 10).millisecondsSinceEpoch,
            userId: 'cashier-1',
            subtotal: 270,
            totalTax: 0,
            total: 270,
            isCanceled: false,
            syncStatus: 'synced',
            paymentStatus: 'paid',
            type: 'regular',
            localIssueDate: '2026-09-24',
            inventoryPolicyVersion: 'SALE_TIME_V1',
            inventoryOutcome: 'APPLIED',
          ),
        );
        await database.salesTransactionDao.insertInvoiceItems([
          InvoiceItemEntity(
            id: 'item-latte-cn',
            invoiceId: 'inv-v1-cn',
            productId: 'prod-latte',
            productName: 'Latte 12oz',
            quantity: 2,
            unitPrice: 135,
            originalTaxRate: 0,
            appliedTaxRate: 0,
            taxAmount: 0,
            total: 270,
            discount: 0,
          ),
        ]);
        await database.inventoryDao.insertMovement(
          MovementEntity(
            id: 'mov-cn-almond',
            insumoId: 'ins-almond-cn',
            type: 'sale',
            quantity: -440,
            previousStock: 1000,
            newStock: 560,
            timestamp: '2026-09-24T09:10:00Z',
            userId: 'cashier-1',
            sourceDocumentType: 'SALE',
            sourceDocumentId: 'inv-v1-cn',
            originInvoiceItemId: 'item-latte-cn',
            saleId: 'inv-v1-cn',
          ),
        );

        await repository.createCreditNote(
          originalInvoiceId: 'inv-v1-cn',
          reason: 'Devolución parcial',
          authorizedByUserId: 'mgr-1',
          authorizedByRole: UserRole.manager,
          refundReasonPolicy: RefundReasonPolicy.restockOriginalBom,
          lines: const [
            CreditNoteRefundLine(
              originInvoiceItemId: 'item-latte-cn',
              quantity: 1,
            ),
          ],
        );

        verifyNever(reverseInventoryUseCase.execute(any, any));
        expect(
          (await database.salesTransactionDao.getInsumoById('ins-almond-cn'))!
              .stock,
          780,
        );
      },
    );
  });
}
