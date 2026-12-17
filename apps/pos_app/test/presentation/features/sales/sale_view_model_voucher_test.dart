import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/services/network_connectivity_service.dart';
import 'package:pos_app/data/services/sync_service.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/models/fulfillment/fulfillment_checkout_context.dart';
import 'package:pos_app/domain/ports/voucher_redemption_port.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/services/config/printer_config_service.dart';
import 'package:pos_app/domain/services/config/tenant_config_service.dart';
import 'package:pos_app/domain/services/kitchen/kitchen_order_service.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #924 (T4): the voucher redemption flow on the sale screen.
///
/// D9/D13: the redemption is ONLINE-AUTHORITATIVE — the POS never mirrors the
/// voucher locally; the descriptor rides the existing discount path as its
/// own «vale» origin; the confirm is enqueued AFTER the invoice commits and
/// NEVER on a rollback; and offline the sale continues WITHOUT the voucher
/// (S23: honest message, cero éxito falso).
class FakeSalesRepository implements SalesRepository {
  FakeSalesRepository({this.failSave = false, this.eventLog});

  final bool failSave;
  final List<String>? eventLog;

  Invoice? lastSavedInvoice;
  List<InvoiceItem>? lastSavedItems;

  @override
  Future<void> saveSale({
    FulfillmentCheckoutContext? fulfillmentContext,
    required Invoice invoice,
    required List<InvoiceItem> items,
    required List<Payment> payments,
  }) async {
    eventLog?.add('saveSale');
    if (failSave) {
      throw StateError('DB commit failed');
    }
    lastSavedInvoice = invoice;
    lastSavedItems = items;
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
}

class FakeConnectivityService implements NetworkConnectivityService {
  FakeConnectivityService(this._isOnline);

  bool _isOnline;

  @override
  bool get isOnline => _isOnline;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeVoucherPort implements VoucherRedemptionPort {
  FakeVoucherPort({this.redeemOutcome, this.confirmOutcome});

  VoucherRedemptionOutcome? redeemOutcome;
  VoucherRedemptionOutcome? confirmOutcome;

  int redeemCalls = 0;
  int confirmCalls = 0;
  String? lastIdempotencyKey;
  String? lastTerminalId;

  @override
  Future<VoucherRedemptionOutcome> redeem(
    String rawCode, {
    required String idempotencyKey,
    String? terminalId,
  }) async {
    redeemCalls++;
    lastIdempotencyKey = idempotencyKey;
    lastTerminalId = terminalId;
    final outcome = redeemOutcome;
    if (outcome == null) {
      throw StateError('FakeVoucherPort has no scripted redeem outcome');
    }
    return outcome;
  }

  @override
  Future<VoucherRedemptionOutcome> confirm({
    required String voucherId,
    required String invoiceId,
    String? terminalId,
  }) async {
    confirmCalls++;
    final outcome = confirmOutcome;
    if (outcome == null) {
      throw StateError('FakeVoucherPort has no scripted confirm outcome');
    }
    return outcome;
  }
}

class FakeVoucherConfirmQueue implements VoucherConfirmQueue {
  FakeVoucherConfirmQueue(this.eventLog);

  final List<String>? eventLog;

  final List<Map<String, String?>> enqueued = [];

  @override
  Future<void> enqueueAndSend({
    required String voucherId,
    required String invoiceId,
    String? voucherCode,
    String? redemptionId,
    String? terminalId,
  }) async {
    eventLog?.add('voucher-confirm-enqueue');
    enqueued.add({
      'voucherId': voucherId,
      'invoiceId': invoiceId,
      'voucherCode': voucherCode,
      'redemptionId': redemptionId,
      'terminalId': terminalId,
    });
  }
}

VoucherDescriptor _descriptor({
  double value = 10.0,
  VoucherValueType valueType = VoucherValueType.percentageDiscount,
  double? minPurchase = 100.0,
}) =>
    VoucherDescriptor(
      voucherId: 'voucher-uuid-1',
      code: 'ABCD-EFGH-JK',
      valueType: valueType,
      value: value,
      minPurchase: minPurchase,
      productScope: null,
      categoryScope: null,
      expiresAt: DateTime(2026, 12, 31),
      reservedUntil: DateTime(2026, 12, 18, 21, 0),
      redemptionId: 'redemption-uuid-1',
    );

void main() {
  late AppDatabase database;
  late FakeSalesRepository salesRepo;
  late SaleViewModel viewModel;
  late FakeVoucherPort port;
  late FakeVoucherConfirmQueue queue;
  late FakeConnectivityService connectivity;
  final eventLog = <String>[];

  const pBurger = Product(
    id: 'prod-burger',
    name: 'Hamburguesa Clásica',
    uom: 'UND',
    stock: 50,
    averageCost: 60,
    sellPrice: 120,
    taxRate: 0.0,
    category: 'Comida',
    categoryId: 'cat-comida',
  );

  const pPizza = Product(
    id: 'prod-pizza',
    name: 'Pizza Margarita',
    uom: 'UND',
    stock: 50,
    averageCost: 80,
    sellPrice: 200,
    taxRate: 0.0,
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
      LocalConfigEntity(key: 'tax_regime', value: 'CUOTA_FIJA'),
    );
    // The sale path fails closed without BOTH recorded FX rates.
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'commercial_exchange_rate', value: '36.50'),
    );
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'bcn_official_exchange_rate', value: '36.6241'),
    );
    eventLog.clear();
    salesRepo = FakeSalesRepository(eventLog: eventLog);
    port = FakeVoucherPort(redeemOutcome: VoucherRedemptionAccepted(_descriptor()))
      ..confirmOutcome = VoucherRedemptionAccepted(_descriptor());
    queue = FakeVoucherConfirmQueue(eventLog);
    connectivity = FakeConnectivityService(true);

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
      null, // promotionsEngine -> default engine
      null, // loyaltyService -> default
      'TERM-01',
      null, // identificationService
      port, // voucherPort (#924)
      queue, // voucherConfirmQueue (#924)
      connectivity, // connectivityService (#924)
    );
    viewModel.setCompanyTaxRegime(TaxRegime.cuotaFija);
  });

  tearDown(() async {
    await database.close();
  });

  group('applyVoucherCode — connectivity first (S23)', () {
    test(
        'offline: honest message, redeem is NEVER attempted, the sale continues without the voucher',
        () async {
      connectivity._isOnline = false;
      viewModel.addToCart(pBurger);

      final message = await viewModel.applyVoucherCode('ABCD-EFGH-JK');

      expect(message, isNotNull);
      expect(message, contains('venta continúa sin él'));
      expect(port.redeemCalls, 0,
          reason: 'offline must not touch the backend reservation');
      expect(viewModel.appliedVoucher, isNull);
      expect(viewModel.voucherDiscount, 0.0);
      expect(viewModel.totalDiscounts, 0.0);
    });

    test(
        'the port reporting offline mid-request: honest message and nothing applied',
        () async {
      port.redeemOutcome = const VoucherRedemptionOffline(
        'Sin conexión con el servidor',
      );
      viewModel.addToCart(pBurger);

      final message = await viewModel.applyVoucherCode('ABCD-EFGH-JK');

      expect(message, contains('Sin conexión'));
      expect(viewModel.appliedVoucher, isNull);
      expect(viewModel.voucherDiscount, 0.0);
    });
  });

  group('applyVoucherCode — acceptance and the min_purchase guard', () {
    test(
        'accepted descriptor within min_purchase applies the discount as the «vale» origin',
        () async {
      viewModel.addToCart(pBurger); // gross 120 >= min 100

      final message = await viewModel.applyVoucherCode('abcd-efgh-jk');

      expect(message, isNull);
      expect(port.redeemCalls, 1);
      expect(port.lastIdempotencyKey, isNotEmpty,
          reason: 'each redeem attempt carries a fresh idempotency key');
      expect(viewModel.appliedVoucher?.voucherId, 'voucher-uuid-1');
      expect(viewModel.appliedVoucher?.redemptionId, 'redemption-uuid-1');
      // 10% of 120.
      expect(viewModel.voucherDiscount, closeTo(12.0, 0.001));
      expect(viewModel.totalDiscounts, closeTo(12.0, 0.001));
    });

    test(
        'a fixed-amount vale applies its configured value, clamped to what the customer still pays',
        () async {
      port.redeemOutcome = VoucherRedemptionAccepted(_descriptor(
        valueType: VoucherValueType.fixedDiscount,
        value: 50.0,
        minPurchase: null,
      ));
      viewModel.addToCart(pBurger);

      final message = await viewModel.applyVoucherCode('ABCD-EFGH-JK');

      expect(message, isNull);
      expect(viewModel.voucherDiscount, closeTo(50.0, 0.001));
    });

    test(
        'min_purchase NOT met: the vale is refused with an actionable message and nothing is applied',
        () async {
      viewModel.addToCart(pBurger); // gross 120 < min 200

      port.redeemOutcome = VoucherRedemptionAccepted(_descriptor(
        minPurchase: 200.0,
      ));

      final message = await viewModel.applyVoucherCode('ABCD-EFGH-JK');

      expect(message, isNotNull);
      expect(message, contains('mínima'));
      expect(message, contains('200'));
      expect(viewModel.appliedVoucher, isNull);
      expect(viewModel.voucherDiscount, 0.0);
      expect(viewModel.totalDiscounts, 0.0);
    });

    test(
        'backend rejection: the uniform message travels verbatim to the cashier (S22/D8)',
        () async {
      port.redeemOutcome = const VoucherRedemptionRejected(
        'El código no es válido o ya no está activo',
      );

      final message = await viewModel.applyVoucherCode('XXXX-YYYY-ZZ');

      expect(message, 'El código no es válido o ya no está activo');
      expect(viewModel.voucherError, 'El código no es válido o ya no está activo');
      expect(viewModel.appliedVoucher, isNull);
    });
  });

  group('removeVoucher — releases nothing on the backend (D5)', () {
    test(
        'removing the applied vale clears it locally without confirming or releasing anything',
        () async {
      viewModel.addToCart(pBurger);
      await viewModel.applyVoucherCode('ABCD-EFGH-JK');
      expect(viewModel.appliedVoucher, isNotNull);

      viewModel.removeVoucher();

      expect(viewModel.appliedVoucher, isNull);
      expect(viewModel.voucherDiscount, 0.0);
      expect(port.confirmCalls, 0);
      expect(queue.enqueued, isEmpty,
          reason: 'removing the voucher never confirms (hold expires by TTL)');
    });
  });

  group('commit — voucher fields + confirm after commit, never on rollback', () {
    test(
        'a committed sale persists the voucher fields on the invoice and enqueues the confirm AFTER saveSale',
        () async {
      viewModel.addToCart(pBurger); // 120; vale 10% -> 12
      await viewModel.applyVoucherCode('ABCD-EFGH-JK');
      expect(viewModel.voucherDiscount, closeTo(12.0, 0.001));

      await viewModel.processSale([PaymentMethod.cash]);

      final invoice = salesRepo.lastSavedInvoice!;
      expect(invoice.voucherCode, 'ABCD-EFGH-JK');
      expect(invoice.voucherId, 'voucher-uuid-1');
      expect(invoice.voucherRedemptionId, 'redemption-uuid-1');
      expect(invoice.total, closeTo(108.0, 0.001),
          reason: '120 - 12 vale: the on-screen total matches the invoice');

      // Ordering: the confirm is enqueued AFTER the sale committed, so a
      // failure right after commit is retried by the outbox and a failed
      // commit never confirms.
      expect(eventLog, ['saveSale', 'voucher-confirm-enqueue']);
      final confirm = queue.enqueued.single;
      expect(confirm['voucherId'], 'voucher-uuid-1');
      expect(confirm['invoiceId'], invoice.id);
      expect(confirm['redemptionId'], 'redemption-uuid-1');
      expect(confirm['terminalId'], 'TERM-01');
    });

    test(
        'a rolled-back sale NEVER enqueues or sends the confirm (the hold expires by TTL)',
        () async {
      final failingRepo = FakeSalesRepository(failSave: true, eventLog: eventLog);
      final vm = SaleViewModel(
        failingRepo,
        FakeInventoryRepository(),
        FakeAuthRepository(),
        database,
        TableOrderService(database),
        false,
        TenantConfigService(database.localConfigDao),
        KitchenOrderService(database),
        PrinterConfigService(database.localConfigDao),
        null,
        FakeSyncService(),
        null, // promotionsEngine
        null, // loyaltyService
        'TERM-01',
        null, // identificationService
        port, // voucherPort (#924)
        queue, // voucherConfirmQueue (#924)
        connectivity, // connectivityService (#924)
      );
      vm.setCompanyTaxRegime(TaxRegime.cuotaFija);
      vm.addToCart(pBurger);
      await vm.applyVoucherCode('ABCD-EFGH-JK');

      expect(
        () => vm.processSale([PaymentMethod.cash]),
        throwsA(isA<StateError>()),
      );

      expect(queue.enqueued, isEmpty,
          reason: 'the aborted sale must never confirm its vale');
      expect(port.confirmCalls, 0);
    });

    test(
        'a cart that shrank below min_purchase drops the vale before the commit (promotion precedent)',
        () async {
      viewModel.addToCart(pBurger); // 120
      viewModel.addToCart(pPizza); // 200 -> gross 320
      port.redeemOutcome = VoucherRedemptionAccepted(_descriptor(
        minPurchase: 300.0,
      ));
      await viewModel.applyVoucherCode('ABCD-EFGH-JK');
      expect(viewModel.voucherDiscount, greaterThan(0));

      viewModel.removeFromCart('prod-pizza');

      // Engine precedent: a cart that no longer qualifies silently drops
      // the discount; the vale itself returns to the backend by TTL.
      expect(viewModel.appliedVoucher, isNull);
      expect(viewModel.voucherDiscount, 0.0);

      await viewModel.processSale([PaymentMethod.cash]);

      final invoice = salesRepo.lastSavedInvoice!;
      expect(invoice.voucherCode, isNull);
      expect(invoice.voucherId, isNull);
      expect(invoice.voucherRedemptionId, isNull);
      expect(queue.enqueued, isEmpty,
          reason: 'no vale applied -> no confirm');
    });
  });

  group('cart lifecycle', () {
    test('clearCart clears the applied vale', () async {
      viewModel.addToCart(pBurger);
      await viewModel.applyVoucherCode('ABCD-EFGH-JK');
      expect(viewModel.appliedVoucher, isNotNull);

      viewModel.clearCart();

      expect(viewModel.appliedVoucher, isNull);
      expect(viewModel.voucherError, isNull);
      expect(port.confirmCalls, 0);
    });

    test('a second vale is refused while one is already applied', () async {
      viewModel.addToCart(pBurger);
      await viewModel.applyVoucherCode('ABCD-EFGH-JK');

      final message = await viewModel.applyVoucherCode('WXYZ-0000-11');

      expect(message, isNotNull);
      expect(port.redeemCalls, 1,
          reason: 'the second code is refused without touching the backend');
      expect(viewModel.appliedVoucher?.voucherId, 'voucher-uuid-1');
    });
  });
}
