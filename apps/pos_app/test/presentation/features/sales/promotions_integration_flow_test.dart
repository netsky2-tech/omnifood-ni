import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/services/sync_service.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/sales/promotion_entity.dart';
import 'package:pos_app/data/mappers/sales_mapper.dart';
import 'package:pos_app/domain/services/sales/promotions_engine.dart';
import 'package:pos_app/domain/models/customer/customer.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:pos_app/domain/services/config/tenant_config_service.dart';
import 'package:pos_app/domain/services/kitchen/kitchen_order_service.dart';
import 'package:pos_app/domain/services/config/printer_config_service.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/fulfillment/fulfillment_checkout_context.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';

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

/// Controllable stand-in for the real [SyncService]: the test drives the
/// inbound-sync stream directly, so no network path is exercised.
class FakeSyncService extends Mock implements SyncService {
  final _controller = StreamController<InboundSyncResult>.broadcast();

  @override
  Stream<InboundSyncResult> get onInboundSync => _controller.stream;

  void emitSync(InboundSyncResult result) => _controller.add(result);
}

void main() {
  late AppDatabase database;
  late FakeSalesRepository salesRepo;
  late FakeInventoryRepository inventoryRepo;
  late FakeAuthRepository authRepo;
  late FakeSyncService fakeSync;
  late SaleViewModel viewModel;

  final pBeer = const Product(
    id: 'prod-toña',
    name: 'Cerveza Toña 350ml',
    uom: 'UND',
    stock: 100,
    averageCost: 25,
    sellPrice: 50,
    taxRate: 0.15,
    category: 'Bebidas',
    categoryId: 'cat-bebidas',
  );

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

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'tax_regime', value: 'REGIMEN_GENERAL'),
    );
    // #67/T2a: the sale path fails closed without BOTH recorded FX rates.
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'commercial_exchange_rate', value: '36.50'),
    );
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'bcn_official_exchange_rate', value: '36.6241'),
    );
    salesRepo = FakeSalesRepository();
    inventoryRepo = FakeInventoryRepository();
    authRepo = FakeAuthRepository();
    fakeSync = FakeSyncService();

    viewModel = SaleViewModel(
      salesRepo,
      inventoryRepo,
      authRepo,
      database,
      TableOrderService(database),
      false, // disable autoLoad to control promotions load in tests
      TenantConfigService(database.localConfigDao),
      KitchenOrderService(database),
      PrinterConfigService(database.localConfigDao),
      null, // printerPort
      fakeSync,
    );
    viewModel.setCompanyTaxRegime(TaxRegime.regimenGeneral);
  });

  tearDown(() async {
    await database.close();
  });

  group('SaleViewModel - Automatic Promotions Integration Flow', () {
    test('aplica promoción 2x1 en cerveza al agregar 2 unidades al carrito', () async {
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-2x1',
          name: '2x1 en Cervezas Toña',
          type: 'buyXGetYFree',
          targetProductId: 'prod-toña',
          buyQuantity: 1,
          getQuantity: 1,
          priority: 10,
          isActive: true,
        ),
      );

      await viewModel.loadPromotions();

      // 1. Agregar 1 cerveza -> 50 C$, 0 desc
      viewModel.addToCart(pBeer);
      expect(viewModel.totalDiscounts, equals(0.0));
      expect(viewModel.subtotal, equals(50.0));

      // 2. Agregar 2da cerveza -> 2x1 se activa (50 C$ de descuento)
      viewModel.addToCart(pBeer);
      expect(viewModel.totalDiscounts, equals(50.0));
      expect(viewModel.subtotal, equals(50.0)); // 100 bruto - 50 desc = 50 neto

      // 3. Agregar hamburguesa (120 C$)
      viewModel.addToCart(pBurger);
      expect(viewModel.totalDiscounts, equals(50.0));
      expect(viewModel.subtotal, equals(170.0)); // 220 bruto - 50 desc = 170 neto
    });

    test('aplica descuento de categoría porcentual dinámico (10% en Bebidas)', () async {
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-cat-10',
          name: '10% Descuento en Bebidas',
          type: 'percentageDiscount',
          // T0.5c: strict catalog_values.id, never free text.
          targetCategoryId: 'cat-bebidas',
          discountValue: 10.0, // 10%
          priority: 5,
          isActive: true,
        ),
      );

      await viewModel.loadPromotions();

      // 4 Cervezas a C$ 50 = C$ 200 -> Descuento 10% = C$ 20
      viewModel.addToCart(pBeer, quantity: 4);

      expect(viewModel.totalDiscounts, equals(20.0));
      expect(viewModel.subtotal, equals(180.0)); // 200 - 20 = 180 neto
      expect(viewModel.totalTax, closeTo(27.0, 0.01)); // 15% de 180 = 27
      expect(viewModel.total, closeTo(207.0, 0.01)); // 180 + 27 = 207
    });

    test('recalcula y revierte descuento si los ítems son removidos del carrito', () async {
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-2x1',
          name: '2x1 en Cervezas Toña',
          type: 'buyXGetYFree',
          targetProductId: 'prod-toña',
          buyQuantity: 1,
          getQuantity: 1,
          isActive: true,
        ),
      );

      await viewModel.loadPromotions();

      viewModel.addToCart(pBeer, quantity: 2);
      expect(viewModel.totalDiscounts, equals(50.0));

      // Reducir a 1 unidad
      viewModel.updateQuantity(pBeer.id, 1);
      expect(viewModel.totalDiscounts, equals(0.0));
      expect(viewModel.subtotal, equals(50.0));
    });

    test('processSale genera factura DGI con montos netos y descuentos preservados', () async {
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-burger-20',
          name: '20% en Hamburguesas',
          type: 'percentageDiscount',
          targetProductId: 'prod-burger',
          discountValue: 20.0,
          isActive: true,
        ),
      );

      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger, quantity: 2); // 240 bruto - 48 desc = 192 neto

      await viewModel.processSale([PaymentMethod.cash]);

      expect(salesRepo.lastSavedInvoice, isNotNull);
      final invoice = salesRepo.lastSavedInvoice!;
      expect(invoice.subtotal, equals(192.0));
      expect(invoice.totalTax, closeTo(28.80, 0.01)); // 15% de 192
      expect(invoice.total, closeTo(220.80, 0.01));

      // SOHO P3: the persisted checkout lines carry the per-line
      // discount-origin breakdown. Both invariants: each line's breakdown
      // sums to THAT line's discount, and each origin sums to the order-level
      // total the promotion fixture granted through the REAL engine (48.00).
      final savedItems = salesRepo.lastSavedItems!;
      expect(savedItems, hasLength(1));
      final breakdown = savedItems.single.discountOrigin;
      expect(breakdown, isNotNull);
      expect(
        (breakdown!.values.fold<double>(0, (a, b) => a + b) * 100).round(),
        (savedItems.single.discount * 100).round(),
      );
      expect(breakdown['promotion']! * 100, 4800);
      expect(breakdown.containsKey('manual'), isFalse);
      expect(breakdown.containsKey('loyalty'), isFalse);
    });
  });

  /// SOHO P3 S2 (defect 1): the open checkout must learn about promotions
  /// that arrive through the inbound-sync stream. The cloud is authoritative;
  /// SyncService consumes the `promotions` delta into
  /// `promotionDao.savePromotions`, then announces the delivery on
  /// `onInboundSync` — and the running checkout must re-evaluate without a
  /// view-model reinitialization.
  group('SaleViewModel - promotion reload on inbound sync (SOHO P3 S2)', () {
    // The listener chain is fire-and-forget over real async SQLite I/O, so a
    // bounded wall-clock wait is the honest way to observe the reload.
    Future<void> waitUntil(bool Function() condition) async {
      for (var i = 0; i < 100 && !condition(); i++) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
      }
    }

    test('applies a promotion that arrives through the inbound sync stream',
        () async {
      // Checkout already open with items and no promotion configured.
      viewModel.addToCart(pBeer, quantity: 2);
      expect(viewModel.totalDiscounts, equals(0.0));

      // The delta lands in SQLite exactly as SyncService consumes it
      // (savePromotions upsert), then the inbound event is announced.
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-late-2x1',
          name: '2x1 Tardío en Cervezas',
          type: 'buyXGetYFree',
          targetProductId: 'prod-toña',
          buyQuantity: 1,
          getQuantity: 1,
          priority: 10,
          isActive: true,
        ),
      );
      fakeSync.emitSync(InboundSyncResult(promotionsCount: 1, timestamp: 't'));

      await waitUntil(() => viewModel.totalDiscounts > 0);
      expect(viewModel.totalDiscounts, equals(50.0));
      expect(viewModel.subtotal, equals(50.0)); // 100 bruto - 50 desc
    });

    test('drops the discount when a later delta deactivates the promotion',
        () async {
      viewModel.addToCart(pBeer, quantity: 2);
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-late-2x1',
          name: '2x1 Tardío en Cervezas',
          type: 'buyXGetYFree',
          targetProductId: 'prod-toña',
          buyQuantity: 1,
          getQuantity: 1,
          priority: 10,
          isActive: true,
        ),
      );
      fakeSync.emitSync(InboundSyncResult(promotionsCount: 1, timestamp: 't1'));
      await waitUntil(() => viewModel.totalDiscounts > 0);
      expect(viewModel.totalDiscounts, equals(50.0));

      // Cloud is authoritative: the next delta re-delivers the same row with
      // isActive=false (savePromotions is a replace-upsert).
      await database.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-late-2x1',
          name: '2x1 Tardío en Cervezas',
          type: 'buyXGetYFree',
          targetProductId: 'prod-toña',
          buyQuantity: 1,
          getQuantity: 1,
          priority: 10,
          isActive: false,
        ),
      );
      fakeSync.emitSync(InboundSyncResult(promotionsCount: 1, timestamp: 't2'));

      await waitUntil(() => viewModel.totalDiscounts == 0.0);
      expect(viewModel.totalDiscounts, equals(0.0));
      expect(viewModel.subtotal, equals(100.0));
    });
  });

  // Issue #946: alcance bearer — el código es el portador. Cualquier cliente
  // que lo presente en caja obtiene el descuento, sin cliente seleccionado.
  group('SaleViewModel - codigo portador (bearer)', () {
    PromotionEntity bearer({
      String code = 'VERANO25',
      bool isActive = true,
      int? startDate,
      int? endDate,
      double discountValue = 20.0,
    }) =>
        PromotionEntity(
          id: 'promo-bearer-$code',
          name: 'Campana $code',
          type: 'percentageDiscount',
          code: code,
          restrictionType: 'bearer',
          discountValue: discountValue,
          startDate: startDate,
          endDate: endDate,
          priority: 10,
          isActive: isActive,
        );

    test('el codigo portador aplica el 20% sin cliente seleccionado', () async {
      await database.promotionDao.savePromotion(bearer());
      await viewModel.loadPromotions();

      viewModel.addToCart(pBurger); // 120 C$ -> 24 C$
      // Sin el codigo presentado la promocion bearer no existe para la venta.
      expect(viewModel.totalDiscounts, equals(0.0));

      final error = await viewModel.applyPromotionCode('verano25');

      expect(error, isNull);
      expect(viewModel.promotionCodeError, isNull);
      expect(viewModel.totalDiscounts, equals(24.0));
      expect(viewModel.subtotal, equals(96.0));
    });

    test('un codigo inexistente se rechaza con su mensaje y no descuenta', () async {
      await database.promotionDao.savePromotion(bearer());
      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger);

      final error = await viewModel.applyPromotionCode('NOEXISTE');

      expect(error, equals('El código «NOEXISTE» no existe'));
      expect(viewModel.promotionCodeError, equals('El código «NOEXISTE» no existe'));
      expect(viewModel.totalDiscounts, equals(0.0));
    });

    test('un codigo inactivo se rechaza', () async {
      await database.promotionDao.savePromotion(bearer(code: 'APAGADO', isActive: false));
      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger);

      expect(
        await viewModel.applyPromotionCode('APAGADO'),
        equals('El código «APAGADO» está inactivo'),
      );
      expect(viewModel.totalDiscounts, equals(0.0));
    });

    test('un codigo vencido se rechaza', () async {
      final yesterday = DateTime.now()
          .subtract(const Duration(days: 1))
          .millisecondsSinceEpoch;
      await database.promotionDao.savePromotion(bearer(code: 'VIEJO', endDate: yesterday));
      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger);

      expect(
        await viewModel.applyPromotionCode('VIEJO'),
        equals('El código «VIEJO» está vencido'),
      );
      expect(viewModel.totalDiscounts, equals(0.0));
    });

    test('el codigo presentado no sobrevive al cierre del carrito', () async {
      await database.promotionDao.savePromotion(bearer());
      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger);
      expect(await viewModel.applyPromotionCode('VERANO25'), isNull);
      expect(viewModel.totalDiscounts, equals(24.0));

      viewModel.clearCart();
      viewModel.addToCart(pBurger);

      expect(viewModel.presentedPromotionCodes, isEmpty);
      expect(viewModel.totalDiscounts, equals(0.0));
    });

    test('quitar el codigo presentado retira el descuento', () async {
      await database.promotionDao.savePromotion(bearer());
      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger);
      await viewModel.applyPromotionCode('VERANO25');
      expect(viewModel.totalDiscounts, equals(24.0));

      viewModel.removePromotionCode('  verano25 ');

      expect(viewModel.totalDiscounts, equals(0.0));
      expect(viewModel.presentedPromotionCodes, isEmpty);
    });
  });

  // Issue #947: el cupo (max_uses) persistido en SQLite bloquea la promo en
  // el flujo real de venta; la misma promo con max_uses null sigue aplicando.
  group('SaleViewModel - cupo max_uses (issue #947)', () {
    PromotionEntity bearerConCupo({required int usedCount, int? maxUses}) =>
        PromotionEntity(
          id: 'promo-cupo-flow',
          name: 'Convenio Corporativo',
          type: 'percentageDiscount',
          code: 'CORPO10',
          restrictionType: 'bearer',
          usedCount: usedCount,
          maxUses: maxUses,
          discountValue: 10.0,
          priority: 10,
          isActive: true,
        );

    test('una promo agotada (used_count == max_uses) se bloquea en la venta',
        () async {
      await database.promotionDao.savePromotion(bearerConCupo(usedCount: 2, maxUses: 2));
      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger); // 120 C$ -> sin descuento esperado

      final error = await viewModel.applyPromotionCode('CORPO10');

      expect(error, equals('El código «CORPO10» agotó su cupo de usos'));
      expect(viewModel.promotionCodeError,
          equals('El código «CORPO10» agotó su cupo de usos'));
      expect(viewModel.totalDiscounts, equals(0.0));
      expect(viewModel.subtotal, equals(120.0));
    });

    test('la misma promo con max_uses null sigue aplicando (ilimitada)',
        () async {
      await database.promotionDao.savePromotion(bearerConCupo(usedCount: 2, maxUses: null));
      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger); // 120 C$ -> 12 C$

      final error = await viewModel.applyPromotionCode('CORPO10');

      expect(error, isNull);
      expect(viewModel.totalDiscounts, equals(12.0));
      expect(viewModel.subtotal, equals(108.0));
    });
  });

  // Issue #1132 (opción B, D1): las promociones aplicadas con
  // restrictionType != 'bearer' viajan en la factura como
  // `appliedPromotionIds` (los códigos portadores siguen viajando por
  // `appliedPromotionCodes`). El sync payload se construye desde filas
  // SQLite, así que los ids también deben persistirse.
  group('SaleViewModel - appliedPromotionIds (issue #1132)', () {
    test(
        'un convenio customer y una promocion global que descuentan aterrizan en invoice.appliedPromotionIds (y persisten en SQLite)',
        () async {
      await database.promotionDao.savePromotion(PromotionEntity(
        id: 'promo-conv-1',
        name: 'Convenio Corporativo',
        type: 'convenio',
        restrictionType: 'customer',
        targetCustomerId: 'c-100',
        discountValue: 10.0,
        priority: 20,
        isActive: true,
      ));
      await database.promotionDao.savePromotion(PromotionEntity(
        id: 'promo-glob-2',
        name: 'Global 10%',
        type: 'percentageDiscount',
        restrictionType: 'global',
        discountValue: 10.0,
        priority: 10,
        isActive: true,
      ));
      await viewModel.loadPromotions();

      const customer = Customer(id: 'c-100', name: 'Empresa Nicaragüense');
      viewModel.addToCart(pBurger); // 120 C$ brutos
      await viewModel.selectCustomer(customer);
      // convenio 10% + global 10% = 24 C$ de descuento
      expect(viewModel.totalDiscounts, equals(24.0));

      await viewModel.processSale([PaymentMethod.cash]);

      final invoice = salesRepo.lastSavedInvoice!;
      expect(invoice.appliedPromotionIds,
          equals(['promo-conv-1', 'promo-glob-2']));

      // Round trip through the REAL Floor database: the sync payload is
      // built from SQLite rows, so the ids must survive the entity column.
      final entity = SalesMapper.toInvoiceEntity(invoice);
      final invoiceRow = <String, Object?>{
        'id': entity.id,
        'invoice_number': entity.number,
        'created_at': entity.createdAt,
        'user_id': entity.userId,
        'subtotal': entity.subtotal,
        'total_tax': entity.totalTax,
        'total': entity.total,
        'is_canceled': 0,
        'sync_status': 'pending',
        'payment_status': 'paid',
        'payment_condition': 'CONTADO',
        'type': 'regular',
        'global_tax_override': 0,
        'bcn_official_rate': entity.bcnOfficialRate,
        'commercial_rate': entity.commercialRate,
        'total_usd': entity.totalUsd,
        'applied_promotion_codes': entity.appliedPromotionCodes,
        'applied_promotion_ids': entity.appliedPromotionIds,
      };
      await database.database.insert('invoices', invoiceRow);
      final restored = SalesMapper.toInvoiceDomain(
        (await database.invoiceDao.getInvoiceById(entity.id))!,
      );
      expect(restored.appliedPromotionIds,
          equals(['promo-conv-1', 'promo-glob-2']));
    });

    test(
        'un convenio bearer aterriza en appliedPromotionCodes y NO en appliedPromotionIds',
        () async {
      await database.promotionDao.savePromotion(PromotionEntity(
        id: 'promo-bearer-1132',
        name: 'Campana BEARER1132',
        type: 'percentageDiscount',
        code: 'BEARER1132',
        restrictionType: 'bearer',
        discountValue: 10.0,
        priority: 10,
        isActive: true,
      ));
      await viewModel.loadPromotions();

      viewModel.addToCart(pBurger);
      expect(await viewModel.applyPromotionCode('BEARER1132'), isNull);
      expect(viewModel.totalDiscounts, equals(12.0));

      await viewModel.processSale([PaymentMethod.cash]);

      final invoice = salesRepo.lastSavedInvoice!;
      expect(invoice.appliedPromotionCodes, equals(['BEARER1132']));
      expect(invoice.appliedPromotionIds, isEmpty);
    });

    test(
        'una promocion con el cupo agotado no se aplica y no entra en appliedPromotionIds',
        () async {
      await database.promotionDao.savePromotion(PromotionEntity(
        id: 'promo-capped',
        name: 'Global Agotada',
        type: 'percentageDiscount',
        restrictionType: 'global',
        usedCount: 2,
        maxUses: 2,
        discountValue: 10.0,
        priority: 10,
        isActive: true,
      ));
      await viewModel.loadPromotions();

      viewModel.addToCart(pBurger);
      expect(viewModel.totalDiscounts, equals(0.0));

      await viewModel.processSale([PaymentMethod.cash]);

      final invoice = salesRepo.lastSavedInvoice!;
      expect(invoice.appliedPromotionIds, isEmpty);
      expect(invoice.appliedPromotionCodes, isEmpty);
    });
  });

  // Issue #1136 (S8/T5): el gate del cupo con ventana evalúa el conteo de
  // facturas LOCALES dentro de la ventana vigente (D7: hora de Managua).
  // El conteo lo precarga el ViewModel en cada loadPromotions (y tras cada
  // venta commitida) con la query real del DAO de facturas. Semántica
  // offline S12/D5: el POS evalúa contra el espejo/ventana local y el
  // backend sigue siendo la autoridad del tope; una venta aplicada en el
  // terminal pero rechazada en el backend por cupo se acepta igual y no
  // registra canje — la diferencia se ve en el reporte de consumo (T4), no
  // como fallo de sync.
  group('SaleViewModel - cupo por período (issue #1136, ventana)', () {
    /// Inserta una factura regular local con [createdAt] (epoch millis) que
    /// aplicó la promo por id o por código bearer, sobre la DB Floor REAL.
    Future<void> insertInvoiceApplied({
      required String id,
      required int createdAt,
      String? appliedPromotionIds,
      String? appliedPromotionCodes,
      bool isCanceled = false,
    }) async {
      final invoiceRow = <String, Object?>{
        'id': id,
        'invoice_number': '001-001-01-$id',
        'created_at': createdAt,
        'user_id': 'cashier-1',
        'subtotal': 108.0,
        'total_tax': 16.2,
        'total': 124.2,
        'is_canceled': isCanceled ? 1 : 0,
        'sync_status': 'synced',
        'payment_status': 'paid',
        'type': 'regular',
        'global_tax_override': 0,
        'payment_condition': 'CONTADO',
        'bcn_official_rate': 36.6241,
        'commercial_rate': 36.5,
        'total_usd': 0.0,
      };
      // Not a null-aware map entry (`'k': ?v`): the floor_generator analyzer
      // cannot parse that syntax in test sources, and the lint rejects an
      // inline `if (x != null) 'k': x`, so the row is filled in place.
      if (appliedPromotionIds != null) {
        invoiceRow['applied_promotion_ids'] = appliedPromotionIds;
      }
      if (appliedPromotionCodes != null) {
        invoiceRow['applied_promotion_codes'] = appliedPromotionCodes;
      }
      await database.database.insert('invoices', invoiceRow);
    }

    /// Epoch millis del inicio de la ventana DIARIA vigente (hora de
    /// Managua, MISMA fórmula del gate del backend D7).
    int todayWindowStartMs() => PromotionsEngine.currentWindowStartMillis(
          maxUsesPeriod: 'day',
        )!;

    int thisMonthWindowStartMs() => PromotionsEngine.currentWindowStartMillis(
          maxUsesPeriod: 'month',
        )!;

    test(
        'una promo mensual cuyo cupo se agota dentro de la ventana se bloquea en la venta',
        () async {
      await database.promotionDao.savePromotion(PromotionEntity(
        id: 'promo-ventana-flow',
        name: 'Convenio Mensual',
        type: 'percentageDiscount',
        code: 'CORPO10',
        restrictionType: 'bearer',
        usedCount: 0, // espejo viejo: el conteo fresco es el que manda
        maxUses: 2,
        maxUsesPeriod: 'month',
        discountValue: 10.0,
        priority: 10,
        isActive: true,
      ));
      // Dos ventas locales dentro de la ventana mensual vigente: el cupo
      // (2) ya se agotó aunque el espejo usedCount siga en 0.
      await insertInvoiceApplied(
        id: 'inv-window-1',
        createdAt: thisMonthWindowStartMs() + 3600000,
        appliedPromotionIds: 'promo-ventana-flow',
      );
      await insertInvoiceApplied(
        id: 'inv-window-2',
        createdAt: thisMonthWindowStartMs() + 7200000,
        appliedPromotionCodes: 'CORPO10',
      );

      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger); // 120 C$ -> sin descuento esperado

      final error = await viewModel.applyPromotionCode('CORPO10');
      expect(error, equals('El código «CORPO10» agotó su cupo de usos'));
      expect(viewModel.totalDiscounts, equals(0.0));
      expect(viewModel.subtotal, equals(120.0));
    });

    test(
        'la misma promo vuelve a aplicar cuando la ventana diaria rueda (facturas de días anteriores)',
        () async {
      await database.promotionDao.savePromotion(PromotionEntity(
        id: 'promo-ventana-flow',
        name: 'Convenio Diario',
        type: 'percentageDiscount',
        code: 'CORPO10',
        restrictionType: 'bearer',
        usedCount: 2, // espejo agotado, pero la ventana ya rotó
        maxUses: 2,
        maxUsesPeriod: 'day',
        discountValue: 10.0,
        priority: 10,
        isActive: true,
      ));
      // Las dos ventas que agotaron el cupo son del día ANTERIOR (Managua):
      // dentro de la ventana vigente no cuentan.
      await insertInvoiceApplied(
        id: 'inv-yesterday-1',
        createdAt: todayWindowStartMs() - 3600000,
        appliedPromotionIds: 'promo-ventana-flow',
      );
      await insertInvoiceApplied(
        id: 'inv-yesterday-2',
        createdAt: todayWindowStartMs() - 7200000,
        appliedPromotionCodes: 'CORPO10',
      );

      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger); // 120 C$ -> 12 C$ de descuento

      final error = await viewModel.applyPromotionCode('CORPO10');
      expect(error, isNull);
      expect(viewModel.totalDiscounts, equals(12.0));
      expect(viewModel.subtotal, equals(108.0));
    });

    test(
        'la renovación auditable (maxUsesWindowStartedAt) reabre el cupo dentro del mismo calendario',
        () async {
      final renewalIso = DateTime.now().toUtc().toIso8601String();
      await database.promotionDao.savePromotion(PromotionEntity(
        id: 'promo-ventana-flow',
        name: 'Convenio Renovado',
        type: 'percentageDiscount',
        code: 'CORPO10',
        restrictionType: 'bearer',
        usedCount: 2, // espejo agotado
        maxUses: 2,
        maxUsesPeriod: 'day',
        // El admin renovó la ventana AHORA: las ventas de esta mañana
        // (antes de la renovación) quedan fuera aunque sigan en el día
        // calendario — MISMA fórmula GREATEST del backend (D7).
        maxUsesWindowStartedAt: renewalIso,
        discountValue: 10.0,
        priority: 10,
        isActive: true,
      ));
      await insertInvoiceApplied(
        id: 'inv-pre-renewal',
        createdAt: todayWindowStartMs() + 3600000,
        appliedPromotionIds: 'promo-ventana-flow',
      );
      await insertInvoiceApplied(
        id: 'inv-pre-renewal-2',
        createdAt: todayWindowStartMs() + 7200000,
        appliedPromotionCodes: 'CORPO10',
      );

      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger);

      final error = await viewModel.applyPromotionCode('CORPO10');
      expect(error, isNull);
      expect(viewModel.totalDiscounts, equals(12.0));
    });

    test(
        'una factura ANULADA no consume el cupo en ventana (S17/D10, espejo local is_canceled = 0)',
        () async {
      // Follow-up #1136: el backend re-derivó el cupo al anular la venta
      // (la fila del libro sobrevive, pero no consume); el espejo local
      // deja de contarla con el MISMO filtro is_canceled = 0, así que la
      // promo vuelve a aplicar en el terminal sin esperar el delta.
      await database.promotionDao.savePromotion(PromotionEntity(
        id: 'promo-ventana-flow',
        name: 'Convenio Mensual Voided',
        type: 'percentageDiscount',
        code: 'CORPO10',
        restrictionType: 'bearer',
        usedCount: 1, // espejo agotado: el conteo fresco es el que manda
        maxUses: 1,
        maxUsesPeriod: 'month',
        discountValue: 10.0,
        priority: 10,
        isActive: true,
      ));
      // La única factura de la ventana que aplicó la promo fue ANULADA:
      // el consumo vigente es 0 y el cupo queda libre.
      await insertInvoiceApplied(
        id: 'inv-window-voided',
        createdAt: thisMonthWindowStartMs() + 3600000,
        appliedPromotionIds: 'promo-ventana-flow',
        isCanceled: true,
      );

      await viewModel.loadPromotions();
      viewModel.addToCart(pBurger); // 120 C$ -> 12 C$ de descuento

      final error = await viewModel.applyPromotionCode('CORPO10');
      expect(error, isNull);
      expect(viewModel.totalDiscounts, equals(12.0));
      expect(viewModel.subtotal, equals(108.0));
    });
  });
}
