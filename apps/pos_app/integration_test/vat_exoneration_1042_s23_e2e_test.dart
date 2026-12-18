import 'package:flutter/material.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/services/fiscal_inbox_handler.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/printer/receipt_document.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/fulfillment/fulfillment_checkout_context.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/ports/printer_port.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/services/printer/receipt_layout_formatter.dart';
import 'package:pos_app/domain/services/sales/vat_exoneration_schedule.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';

/// Real Android S23 Hardware E2E Runner for Issue #1042:
/// Scheduled temporary VAT exoneration campaigns (MHCP–INTUR–DGI).
///
/// Build & run on SM-S918B (R5CWB2LQJDJ):
///   flutter build apk --debug -t integration_test/vat_exoneration_1042_s23_e2e_test.dart
///   adb install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity
///   adb logcat -d | grep E2E-1042
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E1042App());
}

class _CapturingSalesRepository implements SalesRepository {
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

class _StubInventoryRepository implements InventoryRepository {
  @override
  Future<List<Product>> getProducts() async => const [];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => const User(
        id: 's23-user-1',
        name: 'Cajero S23',
        role: UserRole.cashier,
        isActive: true,
        tenantId: 's23-tenant-1042',
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _NoOpPrinterPort implements PrinterPort {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _HardwareE2E1042App extends StatefulWidget {
  const _HardwareE2E1042App();

  @override
  State<_HardwareE2E1042App> createState() => _HardwareE2E1042AppState();
}

class _HardwareE2E1042AppState extends State<_HardwareE2E1042App> {
  String _status = 'Running E2E-1042...';
  SaleViewModel? _vm;

  @override
  void initState() {
    super.initState();
    _run();
  }

  Future<void> _run() async {
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    try {
      final inboxHandler = FiscalInboxHandler(db);
      const acuerdo = 'Acuerdo Interinstitucional MHCP-INTUR-DGI 01-2027';

      // Scenario 1: Project campaign via real fiscal envelope
      await inboxHandler.handleFiscalEnvelope({
        'tenantId': 's23-tenant-1042',
        'businessName': 'Café Sol S23',
        'ruc': 'J0310000001042',
        'fiscalRegime': 'REGIMEN_GENERAL',
        'taxRate': 0.15,
        'pricesIncludeTax': true,
        'vatExonerationCampaigns': [
          {
            'id': 'camp-ss-2027',
            'acuerdoMinisterial': acuerdo,
            'startsAt': '2027-03-24T06:00:00.000Z',
            'endsAt': '2027-03-29T06:00:00.000Z',
          },
        ],
        'configVersion': {
          'revision': 1,
          'fingerprint': 's23_1042_fp_rev1',
        },
      });
      debugPrint('E2E-1042 STEP 1: fiscal envelope projected');

      var now = DateTime.utc(2027, 3, 25, 18, 0, 0);
      final vm = SaleViewModel.withLoyalty(
        _CapturingSalesRepository(),
        _StubInventoryRepository(),
        _StubAuthRepository(),
        db,
        autoLoad: false,
        printerPort: _NoOpPrinterPort(),
        clock: () => now,
      );
      await vm.loadCompanyTaxRegime();
      vm.addToCart(const Product(
        id: 'prod-1042',
        name: 'Café Latte',
        uom: 'UNIT',
        stock: 10,
        averageCost: 40,
        sellPrice: 115,
        taxRate: 0.15,
      ));

      setState(() => _vm = vm);

      // Scenario 2: Active window -> 0% IVA, toggle disabled, agreement printed
      if (!vm.isGlobalTaxExempt ||
          vm.totalTax != 0.0 ||
          !vm.isManualTaxExemptionDisabled) {
        throw StateError('Expected 0% IVA and disabled manual toggle in active window');
      }

      final doc = ReceiptDocument.fromInvoice(
        Invoice(
          id: 's23-inv-1',
          number: 'F-S23-001',
          userId: 's23-user-1',
          subtotal: vm.subtotal,
          totalTax: vm.totalTax,
          total: vm.total,
          globalTaxOverride: vm.isGlobalTaxExempt,
          createdAt: now,
        ),
        items: const [],
        payments: const [
          Payment(
            id: 's23-pay-1',
            invoiceId: 's23-inv-1',
            method: PaymentMethod.cash,
            amount: 115.0,
            amountNio: 115.0,
          ),
        ],
        businessName: 'Café Sol S23',
        ruc: 'J0310000001042',
        cashierName: 'Cajero S23',
        taxRegime: TaxRegime.regimenGeneral,
        isTaxExempt: true,
        taxExemptionReason: vm.resolveEffectiveTaxExemptionReason(null),
      );
      final receiptText =
          ReceiptLayoutFormatter.format80mm().formatReceiptDocumentText(doc);
      // The 80mm receipt wraps the exemption reason at 40 columns (by design,
      // #540), so collapse whitespace before checking the agreement text.
      final normalizedReceipt =
          receiptText.replaceAll(RegExp(r'\s+'), ' ').trim();
      if (!normalizedReceipt.contains(acuerdo) ||
          normalizedReceipt.toUpperCase().contains('POLITICA TEMPORAL')) {
        throw StateError('Receipt missing acuerdo or contains forbidden literal');
      }
      debugPrint('E2E-1042 STEP 2: active window 0% + acuerdo verified');

      // Scenario 3: Clock moves to endsAt -> reverts to 15%, toggle stays disabled
      now = DateTime.utc(2027, 3, 29, 6, 0, 0);
      vm.toggleGlobalTaxExempt();
      if (vm.isGlobalTaxExempt ||
          vm.totalTax != 15.0 ||
          !vm.isManualTaxExemptionDisabled) {
        throw StateError('Expected 15% IVA and ignored manual toggle after endsAt');
      }
      debugPrint('E2E-1042 STEP 3: post-expiration 15% + disabled toggle verified');
      debugPrint('E2E-1042 RESULT: PASS');
      if (mounted) {
        setState(() => _status = 'E2E-1042 RESULT: PASS');
      }
    } catch (e, st) {
      debugPrint('E2E-1042 RESULT: FAIL -> $e\n$st');
      if (mounted) {
        setState(() => _status = 'E2E-1042 RESULT: FAIL -> $e');
      }
    } finally {
      await db.close();
    }
  }

  @override
  Widget build(BuildContext context) {
    final vm = _vm;
    return MaterialApp(
      home: Scaffold(
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(_status),
              if (vm != null && vm.activeVatExonerationCampaign != null)
                Text(
                  'IVA 0% · ${vm.activeVatExonerationCampaign!.acuerdoMinisterial} '
                  '(hasta ${VatExonerationSchedule.formatManaguaInclusiveEndDdMm(vm.activeVatExonerationCampaign!.endsAt)})',
                ),
              if (vm != null)
                Switch(
                  value: vm.isGlobalTaxExempt,
                  onChanged: vm.isManualTaxExemptionDisabled
                      ? null
                      : (_) => vm.toggleGlobalTaxExempt(),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
