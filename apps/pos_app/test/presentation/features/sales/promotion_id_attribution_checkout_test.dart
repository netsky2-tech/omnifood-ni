import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/sales/promotion_entity.dart';
import 'package:pos_app/data/services/sync_service.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/customer/customer.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/services/config/printer_config_service.dart';
import 'package:pos_app/domain/services/config/tenant_config_service.dart';
import 'package:pos_app/domain/services/kitchen/kitchen_order_service.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/domain/models/fulfillment/fulfillment_checkout_context.dart';

/// Issue #949 (T3/S5-S6): per-line promotion attribution at checkout.
///
/// Rule (D6): a line carries the promotion id that produced its positive
/// `promotion` discount portion, derived from the engine's per-promotion
/// output; if only one applied promotion id has positive promotion discount
/// on the line, attribute it; an ambiguous multi-promotion line without
/// per-promotion engine evidence stays NULL (never guess). Sales with no
/// convenio stay null and the payload omits the key.
class FakeSalesRepository implements SalesRepository {
  Invoice? lastSavedInvoice;
  List<InvoiceItem>? lastSavedItems;
  List<Payment>? lastSavedPayments;

  @override
  Future<void> saveSale({
    FulfillmentCheckoutContext? fulfillmentContext,
    required Invoice invoice,
    required List<InvoiceItem> items,
    required List<Payment> payments,
  }) async {
    lastSavedInvoice = invoice;
    lastSavedItems = items;
    lastSavedPayments = payments;
  }

  @override
  Future<Invoice?> getInvoiceById(String id) async => lastSavedInvoice;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeInventoryRepository implements InventoryRepository {
  @override
  Future<List<Product>> getActiveProducts() async => [];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => const User(
        id: 'cashier-001',
        name: 'Cajero Principal',
        email: 'cajero@omnifood.ni',
        role: UserRole.cashier,
        isActive: true,
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// Controllable stand-in for the real [SyncService]: no network path is
/// exercised; the stream simply stays quiet.
class FakeSyncService extends Mock implements SyncService {
  final _controller = StreamController<InboundSyncResult>.broadcast();

  @override
  Stream<InboundSyncResult> get onInboundSync => _controller.stream;

  void emitSync(InboundSyncResult result) => _controller.add(result);
}

void main() {
  late AppDatabase database;
  late FakeSalesRepository salesRepo;
  late SaleViewModel viewModel;

  final pBurger = const Product(
    id: 'prod-burger',
    name: 'Hamburguesa Clásica',
    uom: 'UND',
    stock: 50,
    averageCost: 60,
    sellPrice: 120,
    taxRate: 0.15,
    category: 'Comida',
    categoryId: 'cat-comida',
  );

  final pPizza = const Product(
    id: 'prod-pizza',
    name: 'Pizza Margarita',
    uom: 'UND',
    stock: 50,
    averageCost: 80,
    sellPrice: 200,
    taxRate: 0.15,
    category: 'Comida',
    categoryId: 'cat-comida',
  );

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'tax_regime', value: 'REGIMEN_GENERAL'),
    );
    // The sale path fails closed without BOTH recorded FX rates.
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'commercial_exchange_rate', value: '36.50'),
    );
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'bcn_official_exchange_rate', value: '36.6241'),
    );
    salesRepo = FakeSalesRepository();

    viewModel = SaleViewModel(
      salesRepo,
      FakeInventoryRepository(),
      FakeAuthRepository(),
      database,
      TableOrderService(database),
      false, // disable autoLoad to control promotions load in tests
      TenantConfigService(database.localConfigDao),
      KitchenOrderService(database),
      PrinterConfigService(database.localConfigDao),
      null, // printerPort
      FakeSyncService(),
    );
    viewModel.setCompanyTaxRegime(TaxRegime.regimenGeneral);
  });

  tearDown(() async {
    await database.close();
  });

  group('SaleViewModel — #949 per-line promotionId attribution', () {
    test(
        'a convenio checkout sets promotionId ONLY on the discounted line and omits the key on the undiscounted one',
        () async {
      // Real convenio through the REAL path: 10% for the target customer.
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          name: 'Convenio Corporativo',
          type: 'convenio',
          restrictionType: 'customer',
          targetCustomerId: 'c-100',
          discountValue: 10.0,
          priority: 20,
          isActive: true,
        ),
      );
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-other-cat-949',
          name: '10% Otra Categoría',
          type: 'percentageDiscount',
          targetCategoryId: 'cat-otra',
          discountValue: 10.0,
          priority: 5,
          isActive: true,
        ),
      );
      await viewModel.loadPromotions();

      const customer = Customer(id: 'c-100', name: 'Empresa Nicaragüense');
      viewModel.addToCart(pBurger); // 120 gross -> convenio discounts 12.
      await viewModel.selectCustomer(customer);
      expect(viewModel.totalDiscounts, equals(12.0));

      await viewModel.processSale([PaymentMethod.cash]);

      final items = salesRepo.lastSavedItems!;
      expect(items, hasLength(1));
      final item = items.single;
      expect(item.discount, greaterThan(0));
      expect(item.discountOrigin?['promotion'], isNotNull,
          reason: 'the convenio discount lands on the line as a promotion '
              'origin amount');
      expect(item.promotionId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    });

    test(
        'a sale with ONE applied promotion attributes its id to the discounted line (not convenio-only)',
        () async {
      // A non-convenio promotion that discounts, and no convenio: the engine
      // evidence names exactly ONE applied promotion covering the line, so
      // the traceability id is attributable (D6).
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          name: '10% Descuento en Comida',
          type: 'percentageDiscount',
          targetCategoryId: 'cat-comida',
          discountValue: 10.0,
          priority: 5,
          isActive: true,
        ),
      );
      await viewModel.loadPromotions();

      viewModel.addToCart(pBurger);
      expect(viewModel.totalDiscounts, equals(12.0));

      await viewModel.processSale([PaymentMethod.cash]);

      final items = salesRepo.lastSavedItems!;
      expect(items, hasLength(1));
      expect(items.single.discount, greaterThan(0));
      expect(items.single.discountOrigin?['promotion'], isNotNull);
      expect(items.single.promotionId, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          reason: 'exactly one applied promotion covers this discounted line: '
              'its id is the traceability of the discount');
    });

    test(
        'an undiscounted sale leaves promotionId NULL on every line (and the payload omits the key)',
        () async {
      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger);
      expect(viewModel.totalDiscounts, equals(0.0));

      await viewModel.processSale([PaymentMethod.cash]);

      final items = salesRepo.lastSavedItems!;
      expect(items, hasLength(1));
      expect(items.single.discount, 0.0);
      expect(items.single.promotionId, isNull);
    });

    test(
        'an ambiguous multi-promotion line with no per-promotion evidence stays NULL',
        () async {
      // TWO promotions that both hit the same line: convenio (10%) + global
      // percentage (10%). The engine aggregates itemDiscounts by productId
      // (no per-promotion breakdown over lines), so which promotion
      // discounted THIS line cannot be proven -> NULL, never guessed.
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          name: 'Convenio Corporativo',
          type: 'convenio',
          restrictionType: 'customer',
          targetCustomerId: 'c-100',
          discountValue: 10.0,
          priority: 20,
          isActive: true,
        ),
      );
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          name: 'Global 10%',
          type: 'percentageDiscount',
          restrictionType: 'global',
          discountValue: 10.0,
          priority: 10,
          isActive: true,
        ),
      );
      await viewModel.loadPromotions();

      const customer = Customer(id: 'c-100', name: 'Empresa Nicaragüense');
      viewModel.addToCart(pBurger);
      await viewModel.selectCustomer(customer);
      expect(viewModel.totalDiscounts, equals(24.0));

      await viewModel.processSale([PaymentMethod.cash]);

      final items = salesRepo.lastSavedItems!;
      final item = items.single;
      expect(item.discountOrigin?['promotion'], isNotNull);
      expect(item.promotionId, isNull,
          reason: 'two applied promotions with positive promotion weight on '
              'the same line and no per-promotion line evidence: NULL, '
              'never a guess');
    });

    test(
        'two promotions targeting distinct products attribute each line its own promotionId (no cross-attribution)',
        () async {
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          name: '10% Hamburguesa',
          type: 'percentageDiscount',
          restrictionType: 'global',
          targetProductId: 'prod-burger',
          discountValue: 10.0,
          priority: 5,
          isActive: true,
        ),
      );
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          name: '20% Pizza',
          type: 'percentageDiscount',
          restrictionType: 'global',
          targetProductId: 'prod-pizza',
          discountValue: 20.0,
          priority: 5,
          isActive: true,
        ),
      );
      await viewModel.loadPromotions();

      viewModel.addToCart(pBurger);
      viewModel.addToCart(pPizza);
      expect(viewModel.totalDiscounts, greaterThan(0));

      await viewModel.processSale([PaymentMethod.cash]);

      final items = salesRepo.lastSavedItems!;
      expect(items, hasLength(2));
      final burger = items.firstWhere((i) => i.productId == 'prod-burger');
      final pizza = items.firstWhere((i) => i.productId == 'prod-pizza');
      expect(burger.promotionId, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
      expect(pizza.promotionId, 'ffffffff-ffff-4fff-8fff-ffffffffffff');
    });
  });
}
