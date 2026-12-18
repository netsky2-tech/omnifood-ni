import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/customer/customer_entity.dart';
import 'package:pos_app/data/models/sales/promotion_entity.dart';
import 'package:pos_app/data/services/network_connectivity_service.dart';
import 'package:pos_app/domain/models/customer/customer.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/sales/promotion.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/ports/promotion_validation_port.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _FakeSalesRepository implements SalesRepository {
  @override
  Future<void> saveSale({
    dynamic fulfillmentContext,
    required Invoice invoice,
    required List<dynamic> items,
    required List<Payment> payments,
  }) async {}

  @override
  Future<Invoice?> getInvoiceById(String id) async => null;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeInventoryRepository implements InventoryRepository {
  @override
  Future<List<Product>> getActiveProducts() async => const [];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => const User(
        id: 'cashier-948',
        name: 'Cajero Test',
        role: UserRole.cashier,
        isActive: true,
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeConnectivityService implements NetworkConnectivityService {
  _FakeConnectivityService(this._online);
  bool _online;

  @override
  bool get isOnline => _online;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakePromotionValidationPort implements PromotionValidationPort {
  _FakePromotionValidationPort(this._handler);

  final Future<PromotionValidationOutcome> Function(
    String code,
    String? customerId,
  ) _handler;

  int calls = 0;

  @override
  Future<PromotionValidationOutcome> validate({
    required String code,
    String? customerId,
  }) {
    calls += 1;
    return _handler(code, customerId);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();
  databaseFactory = databaseFactoryFfi;

  late AppDatabase database;

  const burger = Product(
    id: 'prod-1',
    name: 'Hamburguesa',
    sellPrice: 100.0,
    averageCost: 50.0,
    stock: 10.0,
    uom: 'und',
    isActive: true,
  );

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    await database.promotionDao.savePromotion(
      PromotionEntity(
        id: 'promo-local-1',
        name: 'Verano Local',
        type: 'percentageDiscount',
        code: 'VERANO10',
        restrictionType: 'bearer',
        discountValue: 10.0,
        priority: 10,
        isActive: true,
      ),
    );
    await database.customerDao.saveCustomer(
      CustomerEntity(
        id: 'cust-1',
        name: 'Empresa Alfa',
        isActive: true,
        createdAt: 1000,
        updatedAt: 1000,
      ),
    );
  });

  tearDown(() async {
    await database.close();
  });

  test('online valid=true applies code using server snapshot (D7) with validationPending=false',
      () async {
    final port = _FakePromotionValidationPort((code, customerId) async {
      expect(code, 'VERANO10');
      return const PromotionValidationValid(
        PromotionSnapshot(
          id: 'promo-local-1',
          code: 'VERANO10',
          name: 'Verano Actualizado',
          type: PromotionType.percentageDiscount,
          restrictionType: 'bearer',
          targetCustomerId: null,
          discountValue: 25.0, // server snapshot differs from local 10%
          minPurchase: 0.0,
          startDate: null,
          endDate: null,
          isActive: true,
          maxUses: null,
          maxUsesPeriod: null,
          usedCount: 0,
        ),
      );
    });
    final vm = SaleViewModel(
      _FakeSalesRepository(),
      _FakeInventoryRepository(),
      _FakeAuthRepository(),
      database,
      null,
      false,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      '',
      null,
      null,
      null,
      _FakeConnectivityService(true),
      port,
    );
    await vm.loadPromotions();
    vm.addToCart(burger);

    final error = await vm.applyPromotionCode('verano10');

    expect(error, isNull);
    expect(port.calls, 1);
    expect(vm.presentedPromotionCodes, contains('VERANO10'));
    expect(vm.isPromotionCodeValidationPending('VERANO10'), isFalse);
    expect(vm.totalDiscounts, equals(25.0)); // computed from server snapshot
    expect(vm.subtotal, equals(75.0));
  });

  test('online valid=false rejects definitively, does NOT fall back to local, and suppresses stale local mirror',
      () async {
    final port = _FakePromotionValidationPort((code, customerId) async {
      return const PromotionValidationRejected(
        reasonCode: 'PROMOTION_INACTIVE',
        promotion: PromotionSnapshot(
          id: 'promo-local-1',
          code: 'VERANO10',
          name: 'Verano Local',
          type: PromotionType.percentageDiscount,
          restrictionType: 'bearer',
          targetCustomerId: null,
          discountValue: 10.0,
          minPurchase: 0.0,
          startDate: null,
          endDate: null,
          isActive: false,
          maxUses: null,
          maxUsesPeriod: null,
          usedCount: 0,
        ),
      );
    });
    final vm = SaleViewModel(
      _FakeSalesRepository(),
      _FakeInventoryRepository(),
      _FakeAuthRepository(),
      database,
      null,
      false,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      '',
      null,
      null,
      null,
      _FakeConnectivityService(true),
      port,
    );
    await vm.loadPromotions();
    vm.addToCart(burger);

    final error = await vm.applyPromotionCode('VERANO10');

    expect(error, equals('El código «VERANO10» está inactivo'));
    expect(vm.presentedPromotionCodes, isEmpty);
    expect(vm.isPromotionCodeValidationPending('VERANO10'), isFalse);
    expect(vm.totalDiscounts, equals(0.0));
  });

  test('online unavailable (401/403/429/5xx/timeout) falls back to local with validationPending=true',
      () async {
    final port = _FakePromotionValidationPort((code, customerId) async {
      return const PromotionValidationUnavailable('HTTP 401');
    });
    final vm = SaleViewModel(
      _FakeSalesRepository(),
      _FakeInventoryRepository(),
      _FakeAuthRepository(),
      database,
      null,
      false,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      '',
      null,
      null,
      null,
      _FakeConnectivityService(true),
      port,
    );
    await vm.loadPromotions();
    vm.addToCart(burger);

    final error = await vm.applyPromotionCode('VERANO10');

    expect(error, isNull);
    expect(port.calls, 1);
    expect(vm.presentedPromotionCodes, contains('VERANO10'));
    expect(vm.isPromotionCodeValidationPending('VERANO10'), isTrue);
    expect(vm.totalDiscounts, equals(10.0));
  });

  test('offline connectivity falls back to local without calling port and marks validationPending=true',
      () async {
    final port = _FakePromotionValidationPort((code, customerId) async {
      throw StateError('Port should not be called when offline');
    });
    final connectivity = _FakeConnectivityService(false);
    final vm = SaleViewModel(
      _FakeSalesRepository(),
      _FakeInventoryRepository(),
      _FakeAuthRepository(),
      database,
      null,
      false,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      '',
      null,
      null,
      null,
      connectivity,
      port,
    );
    await vm.loadPromotions();
    vm.addToCart(burger);

    final error = await vm.applyPromotionCode('VERANO10');

    expect(error, isNull);
    expect(port.calls, 0);
    expect(vm.isPromotionCodeValidationPending('VERANO10'), isTrue);
    expect(vm.totalDiscounts, equals(10.0));

    vm.removePromotionCode('VERANO10');
    expect(vm.isPromotionCodeValidationPending('VERANO10'), isFalse);
  });

  test('online customer convenio passes selectedCustomer.id and suppresses stale local mirror when revoked',
      () async {
    await database.promotionDao.savePromotion(
      PromotionEntity(
        id: 'promo-conv-1',
        name: 'Convenio Alfa',
        type: 'convenio',
        code: 'ALFA15',
        restrictionType: 'customer',
        targetCustomerId: 'cust-1',
        discountValue: 15.0,
        priority: 20,
        isActive: true,
      ),
    );
    String? seenCustomerId;
    var revoked = false;
    final port = _FakePromotionValidationPort((code, customerId) async {
      seenCustomerId = customerId;
      if (revoked) {
        return const PromotionValidationRejected(
          reasonCode: 'PROMOTION_INACTIVE',
          promotion: PromotionSnapshot(
            id: 'promo-conv-1',
            code: 'ALFA15',
            name: 'Convenio Alfa',
            type: PromotionType.convenio,
            restrictionType: 'customer',
            targetCustomerId: 'cust-1',
            discountValue: 15.0,
            minPurchase: 0.0,
            startDate: null,
            endDate: null,
            isActive: false,
            maxUses: null,
            maxUsesPeriod: null,
            usedCount: 0,
          ),
        );
      }
      return const PromotionValidationValid(
        PromotionSnapshot(
          id: 'promo-conv-1',
          code: 'ALFA15',
          name: 'Convenio Alfa',
          type: PromotionType.convenio,
          restrictionType: 'customer',
          targetCustomerId: 'cust-1',
          discountValue: 15.0,
          minPurchase: 0.0,
          startDate: null,
          endDate: null,
          isActive: true,
          maxUses: null,
          maxUsesPeriod: null,
          usedCount: 0,
        ),
      );
    });
    final vm = SaleViewModel(
      _FakeSalesRepository(),
      _FakeInventoryRepository(),
      _FakeAuthRepository(),
      database,
      null,
      false,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      '',
      null,
      null,
      null,
      _FakeConnectivityService(true),
      port,
    );
    await vm.loadPromotions();
    vm.selectCustomer(
      Customer(
        id: 'cust-1',
        name: 'Empresa Alfa',
        isActive: true,
        createdAt: DateTime.now(),
        updatedAt: DateTime.now(),
      ),
    );
    vm.addToCart(burger);

    expect(await vm.applyPromotionCode('ALFA15'), isNull);
    expect(seenCustomerId, 'cust-1');
    expect(vm.totalDiscounts, equals(15.0));

    // Now revoke on server while local SQLite mirror is still active
    revoked = true;
    final err = await vm.applyPromotionCode('ALFA15');
    expect(err, equals('El código «ALFA15» está inactivo'));
    expect(vm.totalDiscounts, equals(0.0));
  });

  test('online valid snapshot overrides stale local schedule and validity (D7)',
      () async {
    final nowMs = DateTime.now().millisecondsSinceEpoch;
    await database.promotionDao.savePromotion(
      PromotionEntity(
        id: 'promo-sched-1',
        name: 'Verano Local',
        type: 'percentageDiscount',
        code: 'VERANO25',
        restrictionType: 'bearer',
        discountValue: 10.0,
        priority: 10,
        isActive: true,
        daysOfWeek: '1',
        startTime: '00:00',
        endTime: '00:01',
        startDate: nowMs - 10 * 24 * 3600 * 1000,
        endDate: nowMs - 24 * 3600 * 1000,
      ),
    );
    final port = _FakePromotionValidationPort((code, customerId) async {
      return const PromotionValidationValid(
        PromotionSnapshot(
          id: 'promo-sched-1',
          code: 'VERANO25',
          name: 'Verano Local',
          type: PromotionType.percentageDiscount,
          restrictionType: 'bearer',
          targetCustomerId: null,
          discountValue: 25.0,
          minPurchase: 0.0,
          startDate: null,
          endDate: null,
          isActive: true,
          maxUses: null,
          maxUsesPeriod: null,
          usedCount: 0,
        ),
      );
    });
    final vm = SaleViewModel(
      _FakeSalesRepository(),
      _FakeInventoryRepository(),
      _FakeAuthRepository(),
      database,
      null,
      false,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      '',
      null,
      null,
      null,
      _FakeConnectivityService(true),
      port,
    );
    await vm.loadPromotions();
    vm.addToCart(burger);

    // The stale local mirror (expired + bad schedule) would reject locally;
    // the authoritative server snapshot validates and prices the sale at 25%.
    expect(await vm.applyPromotionCode('VERANO25'), isNull);
    expect(vm.totalDiscounts, equals(25.0));
  });

  test('online valid snapshot usage/quota overrides stale local mirror (D7)',
      () async {
    await database.promotionDao.savePromotion(
      PromotionEntity(
        id: 'promo-usage-1',
        name: 'Cupo Local',
        type: 'percentageDiscount',
        code: 'CUPO20',
        restrictionType: 'bearer',
        discountValue: 10.0,
        priority: 10,
        isActive: true,
        maxUses: 1,
        usedCount: 999,
      ),
    );
    final port = _FakePromotionValidationPort((code, customerId) async {
      return const PromotionValidationValid(
        PromotionSnapshot(
          id: 'promo-usage-1',
          code: 'CUPO20',
          name: 'Cupo Local',
          type: PromotionType.percentageDiscount,
          restrictionType: 'bearer',
          targetCustomerId: null,
          discountValue: 20.0,
          minPurchase: 0.0,
          startDate: null,
          endDate: null,
          isActive: true,
          maxUses: 10,
          maxUsesPeriod: 'day',
          usedCount: 0,
        ),
      );
    });
    final vm = SaleViewModel(
      _FakeSalesRepository(),
      _FakeInventoryRepository(),
      _FakeAuthRepository(),
      database,
      null,
      false,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      '',
      null,
      null,
      null,
      _FakeConnectivityService(true),
      port,
    );
    await vm.loadPromotions();
    vm.addToCart(burger);

    // Local mirror says exhausted (usedCount 999 / maxUses 1); the server
    // snapshot (usedCount 0 / maxUses 10) is authoritative for this sale.
    expect(await vm.applyPromotionCode('CUPO20'), isNull);
    expect(vm.totalDiscounts, equals(20.0));
  });

  test('online PROMOTION_NOT_FOUND rejects and suppresses stale local convenio',
      () async {
    await database.promotionDao.savePromotion(
      PromotionEntity(
        id: 'promo-conv-ghost',
        name: 'Convenio Fantasma',
        type: 'convenio',
        code: 'GHOST15',
        restrictionType: 'customer',
        targetCustomerId: 'cust-1',
        discountValue: 15.0,
        priority: 20,
        isActive: true,
      ),
    );
    final port = _FakePromotionValidationPort((code, customerId) async {
      return const PromotionValidationRejected(
        reasonCode: 'PROMOTION_NOT_FOUND',
        promotion: null,
      );
    });
    final vm = SaleViewModel(
      _FakeSalesRepository(),
      _FakeInventoryRepository(),
      _FakeAuthRepository(),
      database,
      null,
      false,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      '',
      null,
      null,
      null,
      _FakeConnectivityService(true),
      port,
    );
    await vm.loadPromotions();
    vm.selectCustomer(
      Customer(
        id: 'cust-1',
        name: 'Empresa Alfa',
        isActive: true,
        createdAt: DateTime.now(),
        updatedAt: DateTime.now(),
      ),
    );
    vm.addToCart(burger);

    final error = await vm.applyPromotionCode('GHOST15');
    expect(error, equals('El código «GHOST15» no existe'));
    // The stale local convenio must not auto-apply for the selected customer.
    expect(vm.totalDiscounts, equals(0.0));
  });
}
