import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/services/fiscal_inbox_handler.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/fulfillment/fulfillment_checkout_context.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/printer/receipt_document.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/ports/printer_port.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/services/config/printer_config_service.dart';
import 'package:pos_app/domain/services/printer/receipt_layout_formatter.dart';
import 'package:pos_app/domain/services/sales/post_paid_feedback_service.dart';
import 'package:pos_app/domain/services/sales/vat_exoneration_schedule.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';

class _MockSalesRepository extends Mock implements SalesRepository {}
class _MockInventoryRepository extends Mock implements InventoryRepository {}
class _MockAuthRepository extends Mock implements AuthRepository {}
class _FakePrinterPort extends Fake implements PrinterPort {}

/// Records the invoice and the effective tax-exemption reason the checkout
/// print path resolved, so the test can prove the CAMPAIGN acuerdo (not the
/// manual reason) reached the printed ticket.
class _CapturingPrinterPort extends Fake implements PrinterPort {
  final List<Invoice> printedInvoices = [];
  final List<bool> printedIsTaxExempt = [];
  final List<String?> printedTaxExemptionReasons = [];

  @override
  Future<PrinterResult> printInvoice(
    Invoice invoice, {
    required List<InvoiceItem> items,
    required List<Payment> payments,
    String? businessName,
    String? legalName,
    String? ruc,
    String? address,
    String? phone,
    String? cashierName,
    String? cajaLabel,
    String? customerName,
    String? customerRuc,
    List<int>? logoRasterBytes,
    required TaxRegime taxRegime,
    bool isTaxExempt = false,
    int paperWidthMm = 58,
    PostPaidFeedback? loyaltyFeedback,
    String? fiscalAuthorizationNumber,
    bool isReprint = false,
    DateTime? reprintAt,
    String? originDocumentReference,
    String? footerMessage,
    String? taxExemptionReason,
  }) async {
    printedInvoices.add(invoice);
    printedIsTaxExempt.add(isTaxExempt);
    printedTaxExemptionReasons.add(taxExemptionReason);
    return PrinterResult.success();
  }

  @override
  Future<PrinterResult> openCashDrawer() async => PrinterResult.success();
}

/// In-memory sales repository that records the committed invoice.
class _RecordingSalesRepository implements SalesRepository {
  Invoice? lastSavedInvoice;

  @override
  Future<void> saveSale({
    FulfillmentCheckoutContext? fulfillmentContext,
    required Invoice invoice,
    required List<InvoiceItem> items,
    required List<Payment> payments,
  }) async {
    lastSavedInvoice = invoice;
  }

  @override
  Future<Invoice?> getInvoiceById(String id) async => lastSavedInvoice;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  late AppDatabase database;
  late _MockSalesRepository salesRepo;
  late _MockInventoryRepository inventoryRepo;
  late _MockAuthRepository authRepo;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    salesRepo = _MockSalesRepository();
    inventoryRepo = _MockInventoryRepository();
    authRepo = _MockAuthRepository();
  });

  tearDown(() async {
    await database.close();
  });

  Future<void> seedFiscalConfigs({
    required List<VatExonerationCampaign> campaigns,
    String? manualReason,
  }) async {
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: FiscalProjectionKeys.taxRegime, value: 'REGIMEN_GENERAL'),
    );
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: FiscalProjectionKeys.pricesIncludeTax, value: 'true'),
    );
    if (manualReason != null) {
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(
          key: PrinterConfigService.taxExemptionReasonKey,
          value: manualReason,
        ),
      );
    }
    if (campaigns.isNotEmpty) {
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(
          key: FiscalProjectionKeys.vatExonerationCampaignsJson,
          value: VatExonerationCampaign.encodeList(campaigns),
        ),
      );
    }
  }

  const sampleProduct = Product(
    id: 'prod-1',
    name: 'Café Latte',
    uom: 'UNIT',
    stock: 10.0,
    averageCost: 40.0,
    sellPrice: 115.0,
    taxRate: 0.15,
    isActive: true,
  );

  test('active campaign forces 0% IVA, overrides receipt reason with acuerdo, and reverts to 15% after endsAt with manual toggle disabled', () async {
    final campaign = VatExonerationCampaign(
      id: 'camp-ss-2027',
      acuerdoMinisterial: 'Acuerdo MHCP-INTUR-DGI 01-2027',
      startsAt: DateTime.utc(2027, 3, 24, 6, 0, 0),
      endsAt: DateTime.utc(2027, 3, 29, 6, 0, 0),
    );
    await seedFiscalConfigs(
      campaigns: [campaign],
      manualReason: 'Motivo Manual Viejo',
    );

    var currentNow = DateTime.utc(2027, 3, 25, 18, 0, 0); // Inside window

    final vm = SaleViewModel.withLoyalty(
      salesRepo,
      inventoryRepo,
      authRepo,
      database,
      autoLoad: false,
      printerPort: _FakePrinterPort(),
      clock: () => currentNow,
    );
    await vm.loadCompanyTaxRegime();
    vm.addToCart(sampleProduct);

    // 1. Inside active window -> 0% IVA, manual toggle disabled, acuerdo wins
    expect(vm.activeVatExonerationCampaign?.id, equals('camp-ss-2027'));
    expect(vm.isManualTaxExemptionDisabled, isTrue);
    expect(vm.isGlobalTaxExempt, isTrue);
    expect(vm.totalTax, equals(0.0));
    expect(vm.total, equals(115.0));
    expect(
      vm.resolveEffectiveTaxExemptionReason('Motivo Manual Viejo'),
      equals('Acuerdo MHCP-INTUR-DGI 01-2027'),
    );

    // Verify formatted 58mm & 80mm text + ESC/POS contain agreement and no hardcoded literal
    final receiptDoc = ReceiptDocument.fromInvoice(
      Invoice(
        id: 'inv-1',
        number: 'F-001',
        userId: 'user-1',
        subtotal: 115.0,
        totalTax: 0.0,
        total: 115.0,
        globalTaxOverride: true,
        createdAt: currentNow,
      ),
      items: const [],
      payments: [
        const Payment(
          id: 'pay-1',
          invoiceId: 'inv-1',
          method: PaymentMethod.cash,
          amount: 115.0,
          amountNio: 115.0,
        ),
      ],
      businessName: 'Café Sol',
      ruc: 'J0310000000001',
      cashierName: 'Cajero',
      taxRegime: TaxRegime.regimenGeneral,
      isTaxExempt: true,
      taxExemptionReason: vm.resolveEffectiveTaxExemptionReason('Motivo Manual Viejo'),
    );
    final text80 = ReceiptLayoutFormatter.format80mm().formatReceiptDocumentText(
      receiptDoc,
    );
    expect(text80, contains('Acuerdo MHCP-INTUR-DGI 01-2027'));
    expect(text80.toUpperCase(), isNot(contains('POLITICA TEMPORAL')));

    final text58 = ReceiptLayoutFormatter.format58mm().formatReceiptDocumentText(
      receiptDoc,
    );
    expect(text58, contains('Acuerdo MHCP-INTUR-DGI 01-2027'));
    expect(text58.toUpperCase(), isNot(contains('POLITICA TEMPORAL')));

    final escpos80 = ReceiptLayoutFormatter.format80mm().formatReceiptDocumentEscPos(
      receiptDoc,
    );
    expect(String.fromCharCodes(escpos80), contains('Acuerdo MHCP-INTUR-DGI 01-2027'));

    // 2. Clock moves past endsAt -> automatically reverts to 15% IVA, toggle ignored
    currentNow = DateTime.utc(2027, 3, 29, 6, 0, 0);
    expect(vm.activeVatExonerationCampaign, isNull);
    expect(vm.isManualTaxExemptionDisabled, isTrue);
    expect(vm.isGlobalTaxExempt, isFalse);
    expect(vm.totalTax, equals(15.0));

    vm.toggleGlobalTaxExempt();
    expect(vm.isGlobalTaxExempt, isFalse);
    expect(vm.totalTax, equals(15.0));
  });

  test('regression without campaigns: manual toggle and local tax_exemption_reason work as before', () async {
    await seedFiscalConfigs(
      campaigns: const [],
      manualReason: 'Exoneración Manual Autorizada',
    );

    final vm = SaleViewModel.withLoyalty(
      salesRepo,
      inventoryRepo,
      authRepo,
      database,
      autoLoad: false,
      printerPort: _FakePrinterPort(),
      clock: () => DateTime.utc(2027, 3, 25, 18, 0, 0),
    );
    await vm.loadCompanyTaxRegime();
    vm.addToCart(sampleProduct);

    expect(vm.isManualTaxExemptionDisabled, isFalse);
    expect(vm.isGlobalTaxExempt, isFalse);
    expect(vm.totalTax, equals(15.0));

    vm.toggleGlobalTaxExempt();
    expect(vm.isGlobalTaxExempt, isTrue);
    expect(vm.totalTax, equals(0.0));
    expect(
      vm.resolveEffectiveTaxExemptionReason('Exoneración Manual Autorizada'),
      equals('Exoneración Manual Autorizada'),
    );
  });

  test(
      'B2 regression: a campaign synced while the sale screen is open applies to the NEXT sale without recreating the VM',
      () async {
    // Fiscal config as already loaded by the screen: 15% IVA, no campaigns.
    await seedFiscalConfigs(
      campaigns: const [],
      manualReason: 'Motivo Manual Viejo',
    );
    // The sale path fails closed without BOTH recorded FX rates (#67/T2a).
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'commercial_exchange_rate', value: '36.50'),
    );
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'bcn_official_exchange_rate', value: '36.6241'),
    );
    // Enable the checkout auto-print so the effective exemption reason
    // flows through the same print path the sale uses.
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(
        key: PrinterConfigService.autoPrintInvoiceKey,
        value: 'true',
      ),
    );

    final salesRepo = _RecordingSalesRepository();
    final printerPort = _CapturingPrinterPort();
    const cashier = User(
      id: 'cashier-1042',
      name: 'Cajero 1042',
      email: 'cajero1042@omnifood.ni',
      role: UserRole.cashier,
      isActive: true,
    );
    when(() => authRepo.getCurrentUser()).thenAnswer((_) async => cashier);

    final vm = SaleViewModel.withLoyalty(
      salesRepo,
      inventoryRepo,
      authRepo,
      database,
      autoLoad: false,
      printerPort: printerPort,
      clock: () => DateTime.utc(2027, 3, 25, 18, 0, 0),
    );
    await vm.loadCompanyTaxRegime();
    vm.addToCart(sampleProduct);

    // The screen state predates the sync: 15% IVA, no campaign visible yet.
    expect(vm.activeVatExonerationCampaign, isNull);
    expect(vm.totalTax, closeTo(15.0, 0.001));
    expect(vm.total, closeTo(115.0, 0.001));

    // A fiscal sync projects the campaign into local_configs directly —
    // exactly what FiscalInboxHandler writes — while the sale screen stays
    // open. No VM recreation, no loadCompanyTaxRegime re-entry.
    final syncedCampaign = VatExonerationCampaign(
      id: 'camp-ss-2027',
      acuerdoMinisterial: 'Acuerdo MHCP-INTUR-DGI 01-2027',
      startsAt: DateTime.utc(2027, 3, 24, 6, 0, 0),
      endsAt: DateTime.utc(2027, 3, 29, 6, 0, 0),
    );
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(
        key: FiscalProjectionKeys.vatExonerationCampaignsJson,
        value: VatExonerationCampaign.encodeList([syncedCampaign]),
        description: 'Projected VAT exoneration campaigns from fiscal snapshot',
      ),
    );

    // The NEXT sale applies 0% IVA with the campaign acuerdo on the ticket.
    await vm.processSale([PaymentMethod.cash]);

    final invoice = salesRepo.lastSavedInvoice;
    expect(invoice, isNotNull);
    expect(invoice!.globalTaxOverride, isTrue);
    expect(invoice.totalTax, closeTo(0.0, 0.001));
    expect(invoice.total, closeTo(115.0, 0.001));

    expect(printerPort.printedInvoices, hasLength(1));
    expect(printerPort.printedIsTaxExempt.single, isTrue);
    expect(
      printerPort.printedTaxExemptionReasons.single,
      'Acuerdo MHCP-INTUR-DGI 01-2027',
      reason: 'the campaign acuerdo takes precedence over the manual reason',
    );
  });
}
