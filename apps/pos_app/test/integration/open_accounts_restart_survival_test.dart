import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';
import 'package:path/path.dart' as p;
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/database/database_seeder.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/sales/cashier_session_entity.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';
import 'package:pos_app/data/models/sales/invoice_item_entity.dart';
import 'package:pos_app/data/models/sales/payment_entity.dart';
import 'package:pos_app/data/models/sales/restaurant_area_entity.dart';
import 'package:pos_app/data/models/sales/restaurant_table_entity.dart';
import 'package:pos_app/data/repositories/sales/sales_repository_impl.dart';
import 'package:pos_app/data/services/sales/dgi_numbering_service_impl.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/sales/cart_item.dart';
import 'package:pos_app/domain/models/sales/hold_ticket.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import '../ui/features/sales/multi_currency_checkout_e2e_test.mocks.dart';

void main() {
  late Directory tempDir;
  late String dbPath;
  AppDatabase? activeDb;
  SaleViewModel? activeVm;

  late MockAuditRepository mockAuditRepo;
  late MockInventoryRepository mockInventoryRepo;
  late MockProcessSaleInventoryUseCase mockProcessUseCase;
  late MockReverseSaleInventoryUseCase mockReverseUseCase;
  late MockMovementEngine mockMovementEngine;
  late MockAuthRepository mockAuthRepo;

  const Product burger = Product(
    id: 'prod-burger-778',
    sku: 'BRG-778',
    name: 'Hamburguesa Clasica',
    uom: 'UND',
    stock: 50,
    averageCost: 70.0,
    sellPrice: 220.0,
    taxRate: 0.15,
  );

  const Product soda = Product(
    id: 'prod-soda-778',
    sku: 'SDA-778',
    name: 'Gaseosa 355ml',
    uom: 'UND',
    stock: 100,
    averageCost: 15.0,
    sellPrice: 45.0,
    taxRate: 0.15,
  );

  const User cashierUser = User(
    id: 'u-cashier-778',
    name: 'Cajero 778',
    role: UserRole.cashier,
    isActive: true,
    tenantId: 'tenant-778',
  );

  SalesRepositoryImpl buildRealSalesRepo(AppDatabase db) {
    return SalesRepositoryImpl(
      database: db,
      invoiceDao: db.invoiceDao,
      itemDao: db.invoiceItemDao,
      paymentDao: db.paymentDao,
      transactionDao: db.salesTransactionDao,
      numberingService: DgiNumberingServiceImpl(
        db.localConfigDao,
        db.invoiceDao,
      ),
      movementEngine: mockMovementEngine,
      auditRepository: mockAuditRepo,
      processInventoryUseCase: mockProcessUseCase,
      reverseInventoryUseCase: mockReverseUseCase,
      inventoryRepository: mockInventoryRepo,
    );
  }

  SaleViewModel buildVm(AppDatabase db, {bool autoLoad = false}) {
    final vm = SaleViewModel(
      buildRealSalesRepo(db),
      mockInventoryRepo,
      mockAuthRepo,
      db,
      TableOrderService(db),
      autoLoad,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      'POS-778-01',
    );
    vm.setCompanyTaxRegime(TaxRegime.regimenGeneral);
    return vm;
  }

  /// Simulates OS-level process kill and cold restart:
  /// 1. Discards in-memory ViewModel without saving transient cart state.
  /// 2. Closes the file-backed SQLite database.
  /// 3. Reopens the same SQLite file, runs `DatabaseSeeder.seedAll(db)`
  ///    just like `main.dart` does on boot, and constructs a fresh
  ///    `SaleViewModel(..., autoLoad: true)`.
  Future<({AppDatabase db, SaleViewModel vm, TableOrderService tableOrderService})>
      simulateAppRestart({bool waitForAutoLoad = true}) async {
    activeVm?.dispose();
    activeVm = null;
    if (activeDb != null) {
      await activeDb!.close();
      activeDb = null;
    }

    final reopenedDb = await $FloorAppDatabase.databaseBuilder(dbPath).build();
    activeDb = reopenedDb;

    // Mirror main.dart startup seeder check to prove boot never wipes hold_tickets.
    await DatabaseSeeder.seedAll(reopenedDb);

    final reopenedVm = buildVm(reopenedDb, autoLoad: true);
    activeVm = reopenedVm;

    if (waitForAutoLoad) {
      // Wait for constructor's unawaited loadHoldTickets() microtask/IO to finish.
      await Future<void>.delayed(const Duration(milliseconds: 120));
    }

    return (
      db: reopenedDb,
      vm: reopenedVm,
      tableOrderService: TableOrderService(reopenedDb),
    );
  }

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('pos_issue_778_');
    dbPath = p.join(tempDir.path, 'pos_restart_test.db');

    mockAuditRepo = MockAuditRepository();
    mockInventoryRepo = MockInventoryRepository();
    mockProcessUseCase = MockProcessSaleInventoryUseCase();
    mockReverseUseCase = MockReverseSaleInventoryUseCase();
    mockMovementEngine = MockMovementEngine();
    mockAuthRepo = MockAuthRepository();

    when(mockAuditRepo.log(any)).thenAnswer((_) async {});
    when(mockInventoryRepo.getActiveProducts()).thenAnswer((_) async => []);
    when(mockInventoryRepo.getProductById(any)).thenAnswer((_) async => null);
    when(mockProcessUseCase.execute(any)).thenAnswer((_) async => []);
    when(mockAuthRepo.getCurrentUser()).thenAnswer((_) async => cashierUser);

    final db = await $FloorAppDatabase.databaseBuilder(dbPath).build();
    activeDb = db;

    await db.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'commercial_exchange_rate', value: '36.50'),
    );
    await db.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'bcn_official_exchange_rate', value: '36.6241'),
    );
    await db.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'dgi_prefix', value: '001-001-01-'),
    );
    await db.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'dgi_current_number', value: '1'),
    );

    final now = DateTime.now().millisecondsSinceEpoch;
    await db.cashierSessionDao.insertSession(
      CashierSessionEntity(
        id: 'shift-778-1',
        userId: cashierUser.id,
        terminalId: 'POS-778-01',
        openedAt: now,
        tipoModelo: 'CAJA_CENTRAL',
        openingBalanceNio: 1000.0,
        openingBalanceUsd: 0.0,
        isClosed: false,
        syncStatus: 'synced',
      ),
    );

    await db.restaurantAreaDao.insertArea(
      RestaurantAreaEntity(
        id: 'area-salon',
        name: 'Salon Principal',
        isActive: true,
      ),
    );
    await db.restaurantTableDao.insertTable(
      RestaurantTableEntity(
        id: 'table-m1',
        areaId: 'area-salon',
        tableNumber: 'Mesa 1',
        capacity: 4,
        status: 'DISPONIBLE',
      ),
    );

    final vm = buildVm(db, autoLoad: false);
    activeVm = vm;
    await vm.loadHoldTickets();
  });

  tearDown(() async {
    activeVm?.dispose();
    activeVm = null;
    if (activeDb != null) {
      await activeDb!.close();
      activeDb = null;
    }
    if (await tempDir.exists()) {
      await tempDir.delete(recursive: true);
    }
  });

  test('AC1: open account A survives process kill and restart with original items and total', () async {
    final vm = activeVm!;
    vm.addToCart(
      burger,
      quantity: 2,
      modifiers: const [
        Modifier(id: 'mod-1', name: 'Sin cebolla', extraPrice: 0.0),
      ],
    );
    vm.addToCart(soda, quantity: 1);
    final expectedTotal = vm.cart.fold<double>(0.0, (sum, i) => sum + i.grossAmount);

    await vm.holdCurrentTicket('Cuenta A');
    expect(vm.cart, isEmpty);
    expect(vm.holdTickets, hasLength(1));

    final restarted = await simulateAppRestart();

    expect(restarted.vm.holdTickets, hasLength(1));
    final recovered = restarted.vm.holdTickets.single;
    expect(recovered.name, equals('Cuenta A'));
    expect(recovered.items, hasLength(2));
    expect(recovered.items.first.productName, equals('Hamburguesa Clasica'));
    expect(recovered.items.first.quantity, equals(2.0));
    expect(recovered.items.first.selectedModifiers.map((m) => m.name), equals(['Sin cebolla']));
    final recoveredTotal = recovered.items.fold<double>(0.0, (sum, i) => sum + i.grossAmount);
    expect(recoveredTotal, closeTo(expectedTotal, 0.01));
  });

  test('AC2: multiple open accounts A + B (counter + table) survive restart with table state', () async {
    final vm = activeVm!;
    vm.addToCart(burger);
    await vm.holdCurrentTicket('Cuenta A');

    // Slight delay so created_at differs deterministically.
    await Future<void>.delayed(const Duration(milliseconds: 5));

    vm.addToCart(soda, quantity: 3);
    await vm.holdCurrentTicket('Mesa 1 - Cuenta B', tableId: 'table-m1', areaId: 'area-salon', guestCount: 2);
    expect(vm.holdTickets, hasLength(2));

    final restarted = await simulateAppRestart();

    expect(restarted.vm.holdTickets, hasLength(2));
    expect(restarted.vm.holdTickets.map((t) => t.name).toList(), equals(['Mesa 1 - Cuenta B', 'Cuenta A']));

    final table = await restarted.db.restaurantTableDao.getTableById('table-m1');
    expect(table, isNotNull);
    expect(table!.status, equals('OCUPADA'));
    expect(table.currentTicketId, equals(restarted.vm.holdTickets.first.id));
    expect(table.activeGuests, equals(2));
  });

  test('AC3: killing app while account A is recalled in cart keeps cart empty and A in open accounts', () async {
    final vm = activeVm!;
    vm.addToCart(burger);
    await vm.holdCurrentTicket('Cuenta A');
    final originalTicket = vm.holdTickets.single;

    await vm.recallTicket(originalTicket);
    expect(vm.cart, hasLength(1));
    expect(vm.activeLoadedHoldTicket?.id, equals(originalTicket.id));

    // Process dies with recalled account sitting in transient cart.
    final restarted = await simulateAppRestart();

    expect(restarted.vm.cart, isEmpty);
    expect(restarted.vm.activeLoadedHoldTicket, isNull);
    expect(restarted.vm.holdTickets, hasLength(1));
    expect(restarted.vm.holdTickets.single.id, equals(originalTicket.id));
    expect(restarted.vm.holdTickets.single.name, equals('Cuenta A'));
    expect(
      restarted.vm.holdTickets.single.items.fold<double>(0.0, (s, i) => s + i.grossAmount),
      closeTo(originalTicket.items.fold<double>(0.0, (s, i) => s + i.grossAmount), 0.01),
    );
  });

  test('AC4a: mid-flight DB failure during atomic checkout+liquidation rolls back invoice and keeps account A intact', () async {
    final vm = activeVm!;
    vm.addToCart(burger);
    await vm.holdCurrentTicket('Mesa 1 - Cuenta A', tableId: 'table-m1', areaId: 'area-salon');
    final accountA = vm.holdTickets.single;
    final now = DateTime.now().millisecondsSinceEpoch;

    await expectLater(
      activeDb!.salesTransactionDao.executeSaleWithDgiAndHoldLiquidationTransaction(
        InvoiceEntity(
          id: 'inv-fail-778',
          number: 'PENDING',
          createdAt: now,
          subtotal: 220.0,
          totalTax: 33.0,
          total: 253.0,
          commercialRate: 36.50,
          userId: cashierUser.id,
          terminalId: 'POS-778-01',
          sourceSequence: 1,
          syncStatus: 'pending',
          paymentStatus: 'paid',
          isCanceled: false,
        ),
        [
          InvoiceItemEntity(
            id: 'ii-fail-778',
            invoiceId: 'inv-fail-778',
            productId: burger.id,
            productName: burger.name,
            quantity: 1,
            unitPrice: 220.0,
            originalTaxRate: 0.15,
            appliedTaxRate: 0.15,
            taxAmount: 33.0,
            total: 253.0,
          ),
        ],
        const [],
        [
          PaymentEntity(
            id: 'pay-fail-778',
            invoiceId: 'inv-fail-778',
            method: 'CASH',
            amount: 253.0,
            currency: 'NIO',
            exchangeRate: 36.50,
            amountNio: 253.0,
            changeGiven: 0.0,
            changeCurrency: 'NIO',
          ),
        ],
        const [],
        null,
        '2',
        accountA.id,
        true, // shouldFail -> simulates crash before commit
      ),
      throwsException,
    );

    final restarted = await simulateAppRestart();

    expect(await restarted.db.invoiceDao.getAllInvoices(), isEmpty);
    expect(
      (await restarted.db.localConfigDao.getConfigByKey('dgi_current_number'))?.value,
      equals('1'),
    );
    expect(restarted.vm.holdTickets, hasLength(1));
    expect(restarted.vm.holdTickets.single.id, equals(accountA.id));

    final table = await restarted.db.restaurantTableDao.getTableById('table-m1');
    expect(table?.status, equals('OCUPADA'));
  });

  test('AC4b: crash right after saveSaleLiquidatingHoldTicket commit leaves zero phantom accounts and releases table', () async {
    final vm = activeVm!;
    vm.addToCart(burger);
    await vm.holdCurrentTicket('Mesa 1 - Cuenta A', tableId: 'table-m1', areaId: 'area-salon');
    final accountA = vm.holdTickets.single;

    final repo = buildRealSalesRepo(activeDb!);
    final now = DateTime.now();
    final invoiceItems = [
      InvoiceItem(
        id: 'ii-atomic-778',
        invoiceId: 'inv-atomic-778',
        productId: burger.id,
        productName: burger.name,
        quantity: 1,
        unitPrice: 220.0,
        originalTaxRate: 0.15,
        appliedTaxRate: 0.15,
        taxAmount: 33.0,
        total: 253.0,
      ),
    ];
    await repo.saveSaleLiquidatingHoldTicket(
      invoice: Invoice(
        id: 'inv-atomic-778',
        number: 'PENDING',
        createdAt: now,
        userId: cashierUser.id,
        subtotal: 220.0,
        totalTax: 33.0,
        total: 253.0,
        commercialRate: 36.50,
        terminalId: 'POS-778-01',
      ),
      items: invoiceItems,
      payments: const [
        Payment(
          id: 'pay-atomic-778',
          invoiceId: 'inv-atomic-778',
          method: PaymentMethod.cash,
          amount: 253.0,
          currency: 'NIO',
          exchangeRate: 36.50,
          amountNio: 253.0,
        ),
      ],
      holdTicketId: accountA.id,
    );

    // Crash IMMEDIATELY after commit — before loyalty, KDS dispatch, or liquidateOrder() runs.
    final restarted = await simulateAppRestart();

    final invoices = await restarted.db.invoiceDao.getAllInvoices();
    expect(invoices, hasLength(1));
    expect(invoices.single.id, equals('inv-atomic-778'));
    expect(invoices.single.number, equals('001-001-01-00000001'));

    expect(await restarted.db.holdTicketDao.getAllHoldTickets(), isEmpty);
    expect(await restarted.db.holdTicketDao.getItemsByHoldTicketId(accountA.id), isEmpty);
    expect(restarted.vm.holdTickets, isEmpty);

    final table = await restarted.db.restaurantTableDao.getTableById('table-m1');
    expect(table?.status, equals('DISPONIBLE'));
    expect(table?.currentTicketId, isNull);
  });

  test('AC5: account sold via SaleViewModel is gone after restart while other open accounts survive', () async {
    final vm = activeVm!;
    vm.addToCart(burger);
    await vm.holdCurrentTicket('Cuenta A');

    await Future<void>.delayed(const Duration(milliseconds: 5));

    vm.addToCart(soda, quantity: 2);
    await vm.holdCurrentTicket('Cuenta B');

    final accountA = vm.holdTickets.firstWhere((t) => t.name == 'Cuenta A');
    await vm.recallTicket(accountA);
    await vm.processSale([PaymentMethod.cash]);

    expect(vm.holdTickets, hasLength(1));
    expect(vm.holdTickets.single.name, equals('Cuenta B'));

    final restarted = await simulateAppRestart();

    expect(await restarted.db.invoiceDao.getAllInvoices(), hasLength(1));
    expect(restarted.vm.holdTickets, hasLength(1));
    expect(restarted.vm.holdTickets.single.name, equals('Cuenta B'));
    expect(restarted.vm.holdTickets.single.items.single.quantity, equals(2.0));
  });

  test('Triangulation: edited+re-parked account and abandoned account persist accurately across restart', () async {
    final vm = activeVm!;
    vm.addToCart(burger);
    await vm.holdCurrentTicket('Cuenta A');

    await Future<void>.delayed(const Duration(milliseconds: 5));

    vm.addToCart(soda);
    await vm.holdCurrentTicket('Cuenta B');

    final accountA = vm.holdTickets.firstWhere((t) => t.name == 'Cuenta A');
    final accountB = vm.holdTickets.firstWhere((t) => t.name == 'Cuenta B');

    // Recall A, add soda, re-park (version 1 -> 2), and abandon B.
    await vm.recallTicket(accountA);
    vm.addToCart(soda);
    await vm.holdCurrentTicket('Cuenta A Editada');
    await vm.abandonHoldTicket(accountB);

    final restarted = await simulateAppRestart();
    final serviceOrders = await restarted.tableOrderService.getAllOpenOrders();

    expect(restarted.vm.holdTickets, hasLength(1));
    expect(serviceOrders, hasLength(1));

    final persistedA = restarted.vm.holdTickets.single;
    expect(persistedA.id, equals(accountA.id));
    expect(persistedA.name, equals('Cuenta A Editada'));
    expect(persistedA.version, equals(2));
    expect(persistedA.items, hasLength(2));
    expect(serviceOrders.single.id, equals(persistedA.id));
  });
}
