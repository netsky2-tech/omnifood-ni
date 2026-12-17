import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/mappers/sales_mapper.dart';
import 'package:pos_app/data/models/customer/customer_entity.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/sales/invoice_item_entity.dart';
import 'package:pos_app/data/models/sales/payment_entity.dart';
import 'package:pos_app/data/repositories/inventory/inventory_repository_impl.dart';
import 'package:pos_app/data/repositories/sales/sales_repository_impl.dart';
import 'package:pos_app/data/services/sales/dgi_numbering_service_impl.dart';
import 'package:pos_app/domain/models/audit_log.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/customer/customer.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/printer/receipt_document.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/repositories/audit_repository.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/ports/printer_port.dart';
import 'package:pos_app/domain/services/config/printer_config_service.dart';
import 'package:pos_app/domain/services/config/tenant_config_service.dart';
import 'package:pos_app/domain/services/inventory/movement_engine_impl.dart';
import 'package:pos_app/domain/services/kitchen/kitchen_order_service.dart';
import 'package:pos_app/domain/services/printer/receipt_layout_formatter.dart';
import 'package:pos_app/domain/services/sales/loyalty_service.dart';
import 'package:pos_app/domain/services/sales/post_paid_feedback_service.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:pos_app/domain/usecases/inventory/process_sale_inventory_use_case.dart';
import 'package:pos_app/domain/usecases/inventory/reverse_sale_inventory_use_case.dart';
import 'package:pos_app/domain/usecases/sales/void_decision.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/presentation/features/sales/view_models/sales_history_view_model.dart';
import 'package:pos_app/presentation/services/alert_service_impl.dart';
import 'package:pos_app/ui/features/sales/sale_view.dart';
import 'package:pos_app/ui/features/sales/sales_history_view.dart';
import 'package:pos_app/ui/widgets/receipt_preview_dialog.dart';
import 'package:provider/provider.dart';

/// Real Android Tap-Driven Hardware E2E Runner for Issue #954 (LEALTAD
/// snapshot persistence: a loyalty sale prints the LEALTAD block on first
/// emission AND stores it in `invoices.loyalty_feedback_json`; a reprint of
/// that same invoice renders the block byte-identical to first emission; a
/// pre-snapshot invoice (NULL column) reprints WITHOUT the block and never
/// invents/recomputes a balance; the on-screen receipt preview renders the
/// same block text as the paper (§24.2), on Samsung Galaxy S23 SM-S918B
/// ARM64). §24.2 is ALSO proven through the PRODUCTION invoice detail
/// screen (`InvoiceDetailScreen` → `InvoiceDetailsPanel` from
/// `sales_history_view.dart`), and the ANULADO path is proven end-to-end:
/// a REAL `voidInvoice` through the repository preserves the snapshot in
/// the rewritten row, the auto-printed ANULADO copy and a later REIMPRESIÓN
/// keep the block byte-identical, and the production detail screen of the
/// voided invoice still renders it. Backed by REAL Floor SQLite `AppDatabase`
/// (schema 92), the REAL
/// `SalesRepositoryImpl` + `InventoryRepositoryImpl` + real DGI numbering,
/// the REAL `SaleViewModel` + real `LoyaltyService`, the REAL `ProductGrid`
/// + `CartSummary` widgets from `sale_view.dart`, the REAL
/// `ReceiptPreviewDialog` (§24.2 screen path) and real pointer taps. The
/// printer is the ONLY harness boundary: `_CapturingPrinterPort` mirrors
/// the real Sunmi adapter's render boundary (`ReceiptDocument.fromInvoice`
/// + `ReceiptLayoutFormatter.formatReceiptDocumentText`) and records the
/// rendered text — the database is never mocked.
///
/// Build & run (same proven route as the #946/#947/#1132/#949/#952 harnesses):
///   flutter build apk --debug -t integration_test/loyalty_reprint_954_s23_hardware_e2e_test.dart
///   adb install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity
///   adb logcat -d | grep E2E-954
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Bootstrap BEFORE runApp: the DB, the repositories, both view models and
  // the capturing printer exist from frame 1, so the widget tree never
  // changes type (a late type change above the Navigator with a GlobalKey
  // froze the harness home route during development).
  final harness = await _bootstrap954();
  runApp(_HardwareE2E954TapApp(harness));
}

/// Everything the harness needs, built once over the REAL on-device SQLite.
class _Harness954 {
  _Harness954({
    required this.db,
    required this.salesRepo,
    required this.inventoryRepo,
    required this.vm,
    required this.historyVm,
    required this.printerPort,
  });

  final AppDatabase db;
  final SalesRepositoryImpl salesRepo;
  final InventoryRepositoryImpl inventoryRepo;
  final SaleViewModel vm;
  final SalesHistoryViewModel historyVm;
  final _CapturingPrinterPort printerPort;

  Future<void> dispose() async {
    vm.dispose();
    await db.close();
  }
}

Future<_Harness954> _bootstrap954() async {
  final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();

  // ---- Seed (real Floor SQLite) -----------------------------------------
  await db.insumoDao.insertInsumos([
    InsumoEntity(
      id: 'ins-agua-954',
      name: 'Agua Saborizada',
      consumptionUom: 'UND',
      stock: 50,
      averageCost: 12,
    ),
  ]);
  await db.productDao.insertProducts([
    ProductEntity(
      id: 'p-agua-954',
      name: 'Agua Fresca',
      uom: 'UND',
      stock: 40,
      averageCost: 12,
      sellPrice: 120,
      productType: 'SIMPLE',
      inventoryPolicy: 'DIRECT_STOCK',
      mappingVersionId: 'mv-agua-954',
      insumoId: 'ins-agua-954',
    ),
  ]);

  // Retail customer (PERSONA) with a redeemable balance, so the sale
  // carries BOTH a redeem and an earn in its LEALTAD block.
  final now = DateTime.now().millisecondsSinceEpoch;
  await db.customerDao.saveCustomer(
    CustomerEntity(
      id: 'c-persona-954',
      name: 'Persona Leal S23',
      taxId: '001-120595-0005B',
      customerType: 'PERSONA',
      pointsBalance: 250.0,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    ),
  );

  // Terminal config: exchange rates + DGI series (processSale refuses to
  // sell without them), the fiscal regime for the immutable header
  // snapshot (reprint regime AS ISSUED) and the issuer header.
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'commercial_exchange_rate', value: '36.50'),
  );
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'bcn_official_exchange_rate', value: '36.6241'),
  );
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'dgi_prefix', value: '001-001-01'),
  );
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'dgi_range_start', value: '1'),
  );
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'dgi_current_number', value: '1'),
  );
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'dgi_range_end', value: '500'),
  );
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'tax_regime', value: 'CUOTA_FIJA'),
  );
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'business_name', value: 'Café S23 Lealtad'),
  );
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'ruc', value: 'J0310000123456'),
  );

  // ---- REAL repositories on the REAL on-device SQLite -------------------
  final dio = Dio(
    BaseOptions(
      baseUrl: 'http://127.0.0.1:3000',
      connectTimeout: const Duration(seconds: 5),
      receiveTimeout: const Duration(seconds: 5),
      validateStatus: (status) => status != null && status < 500,
    ),
  );
  final inventoryRepo = InventoryRepositoryImpl(
    insumoDao: db.insumoDao,
    recipeDao: db.recipeDao,
    recipeVersionDocumentDao: db.recipeVersionDocumentDao,
    countSessionDao: db.countSessionDao,
    countLineDao: db.countLineDao,
    forensicAlertDao: db.forensicAlertDao,
    movementDao: db.movementDao,
    movementSyncStateDao: db.movementSyncStateDao,
    supplierDao: db.supplierDao,
    warehouseDao: db.warehouseDao,
    uomConversionDao: db.uomConversionDao,
    batchDao: db.batchDao,
    purchaseDao: db.purchaseDao,
    productionOrderDocumentDao: db.productionOrderDocumentDao,
    dio: dio,
    database: db,
  );
  final movementEngine = MovementEngineImpl(
    inventoryRepo,
    AlertServiceImpl(inventoryRepo),
  );
  final salesRepo = SalesRepositoryImpl(
    database: db,
    invoiceDao: db.invoiceDao,
    itemDao: db.invoiceItemDao,
    paymentDao: db.paymentDao,
    transactionDao: db.salesTransactionDao,
    numberingService: DgiNumberingServiceImpl(
      db.localConfigDao,
      db.invoiceDao,
    ),
    movementEngine: movementEngine,
    auditRepository: _LocalAuditRepository(),
    processInventoryUseCase: ProcessSaleInventoryUseCase(movementEngine),
    reverseInventoryUseCase: ReverseSaleInventoryUseCase(movementEngine),
    inventoryRepository: inventoryRepo,
  );

  final printerPort = _CapturingPrinterPort();
  // History view-model over the SAME real database, for the production
  // detail screen (§24.2, section 5 below).
  final historyVm = _DbHistoryViewModel(db);
  final vm = SaleViewModel(
    salesRepo,
    inventoryRepo,
    _StubAuthRepository(),
    db,
    TableOrderService(db),
    false, // disable autoLoad to control catalog load in tests
    TenantConfigService(db.localConfigDao),
    KitchenOrderService(db),
    PrinterConfigService(db.localConfigDao),
    printerPort, // capturing printer port (thermal hardware boundary)
    null, // syncService: the harness never drains the inbound loop
    null, // promotionsEngine
    const LoyaltyService(
      earnRate: 0.1, // 1 pt por cada 10 NIO
      redeemRate: 0.1, // 100 pts = C$ 10
      minPointsToRedeem: 10.0,
    ),
  );
  vm.setCompanyTaxRegime(TaxRegime.cuotaFija);
  await vm.loadProducts();

  return _Harness954(
    db: db,
    salesRepo: salesRepo,
    inventoryRepo: inventoryRepo,
    vm: vm,
    historyVm: historyVm,
    printerPort: printerPort,
  );
}

/// Capturing PrinterPort. This is the harness's only stand-in: it sits
/// where the THERMAL PRINTER sits (an external hardware boundary), and it
/// renders through the SAME canonical path the real Sunmi adapter uses so
/// the recorded text is the real paper text. It never touches the
/// database.
class _CapturingPrinterPort implements PrinterPort {
  final List<String> texts = <String>[];
  final List<Invoice> invoices = <Invoice>[];
  final List<PostPaidFeedback?> feedbacks = <PostPaidFeedback?>[];
  final List<bool> isReprintFlags = <bool>[];

  @override
  Future<PrinterStatus> checkStatus() async => PrinterStatus.ready;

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
    // EXACTLY the render boundary of the real Sunmi adapter (issue #954):
    // one canonical ReceiptDocument, loyalty as a presentation field.
    final document = ReceiptDocument.fromInvoice(
      invoice,
      items: items,
      payments: payments,
      businessName: businessName,
      legalName: legalName,
      ruc: ruc,
      address: address,
      phone: phone,
      cashierName: cashierName,
      cajaLabel: cajaLabel,
      customerName: customerName,
      customerRuc: customerRuc,
      taxRegime: taxRegime,
      isTaxExempt: isTaxExempt,
      logoRasterBytes: logoRasterBytes,
      fiscalAuthorizationNumber: fiscalAuthorizationNumber,
      isReprint: isReprint,
      reprintAt: reprintAt,
      originDocumentReference: originDocumentReference,
      footerMessage: footerMessage,
      taxExemptionReason: taxExemptionReason,
      loyaltyFeedback: loyaltyFeedback,
    );
    final formattedText = ReceiptLayoutFormatter.fromPaperWidth(paperWidthMm)
        .formatReceiptDocumentText(document);
    texts.add(formattedText);
    invoices.add(invoice);
    feedbacks.add(loyaltyFeedback);
    isReprintFlags.add(isReprint);
    return PrinterResult.success(text: formattedText);
  }

  @override
  Future<PrinterResult> printReceiptDocument(
    ReceiptDocument document, {
    int paperWidthMm = 58,
  }) async {
    final formattedText = ReceiptLayoutFormatter.fromPaperWidth(paperWidthMm)
        .formatReceiptDocumentText(document);
    texts.add(formattedText);
    return PrinterResult.success(text: formattedText);
  }

  @override
  Future<PrinterResult> printKitchenOrder({
    required String ticketId,
    required String orderTitle,
    required String cashierName,
    required DateTime timestamp,
    required List<InvoiceItem> items,
    String? notes,
    int? buzzerNumber,
    String? tableName,
  }) async => PrinterResult.success();

  @override
  Future<PrinterResult> openCashDrawer() async => PrinterResult.success();

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// Local audit log side-channel (same pattern as the #522 credit-note-sync
/// S23 harness `_LoopbackAuditRepository`): the REPRINT_REQUESTED audit
/// entry is accepted and dropped locally. The DATABASE is never stubbed —
/// every invoice, item, payment, transaction and config row below is real
/// Floor SQLite.
class _LocalAuditRepository implements AuditRepository {
  @override
  String get deviceId => 'pos-s23-954';

  @override
  Future<void> log(String action, {String? metadata}) async {}

  @override
  Future<AuditLog?> prepareLog(
    String action, {
    String? metadata,
    String? metodoAutorizacion,
    String? usuarioAutorizadorId,
  }) async => null;

  @override
  Future<void> logForensic(
    String action, {
    String? metadata,
    String? metodoAutorizacion,
    String? usuarioAutorizadorId,
  }) async {}

  @override
  Future<AuditSyncOutcome> syncLogs() async =>
      const AuditSyncOutcome.complete();

  @override
  Future<List<AuditLog>> getLocalLogs({
    DateTime? start,
    DateTime? end,
    String? userId,
  }) async => const [];

  @override
  Future<({int sequenceNo, String entryHash})?> getCloudStreamHead(
    String userId, {
    String? deviceId,
  }) async => null;
}

class _StubAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => const User(
        id: 'owner-s23-954',
        name: 'Cajero S23',
        role: UserRole.owner,
        isActive: true,
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// History view-model backed by the REAL on-device SQLite: `loadInvoices`
/// reads the real rows, `getInvoiceItems` reads the real lines and
/// `invoiceById` serves the D-12 live resolution `InvoiceDetailScreen`
/// performs. Only the members the production detail panel never reads are
/// no-ops — nothing that carries data is stubbed.
class _DbHistoryViewModel extends ChangeNotifier
    implements SalesHistoryViewModel {
  _DbHistoryViewModel(this._db);
  final AppDatabase _db;

  List<Invoice> _invoices = const [];

  @override
  bool get isLoading => false;

  @override
  List<Invoice> get invoices => _invoices;

  @override
  List<Invoice> get filteredInvoices => _invoices;

  @override
  List<Invoice> get visibleInvoices => _invoices;

  @override
  Invoice? invoiceById(String id) {
    for (final invoice in _invoices) {
      if (invoice.id == id) return invoice;
    }
    return null;
  }

  @override
  Future<void> loadInvoices() async {
    final entities = await _db.invoiceDao.getAllInvoices();
    _invoices = entities.map(SalesMapper.toInvoiceDomain).toList();
    notifyListeners();
  }

  @override
  Future<List<InvoiceItem>> getInvoiceItems(String invoiceId) async {
    final entities =
        await _db.invoiceItemDao.getItemsByInvoiceId(invoiceId);
    return entities.map(SalesMapper.toItemDomain).toList();
  }

  @override
  String userNameFor(String? userId) => 'Cajero S23';

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _HardwareE2E954TapApp extends StatefulWidget {
  const _HardwareE2E954TapApp(this.harness);

  final _Harness954 harness;

  @override
  State<_HardwareE2E954TapApp> createState() => _HardwareE2E954TapAppState();
}

class _HardwareE2E954TapAppState extends State<_HardwareE2E954TapApp> {
  /// Context BELOW MaterialApp's Navigator, needed to show the REAL
  /// ReceiptPreviewDialog (§24.2) with MaterialLocalizations resolved.
  static final GlobalKey<NavigatorState> _navigatorKey =
      GlobalKey<NavigatorState>();

  final List<String> _logs = <String>[];
  final List<FlutterErrorDetails> _capturedErrors = <FlutterErrorDetails>[];
  void Function(FlutterErrorDetails)? _previousOnError;

  String _status = 'RUNNING';
  int _nextPointer = 1;

  _Harness954 get _h => widget.harness;

  @override
  void initState() {
    super.initState();
    _previousOnError = FlutterError.onError;
    FlutterError.onError = (FlutterErrorDetails details) {
      _capturedErrors.add(details);
      debugPrint('[E2E-954][FLUTTER_ERROR] ${details.exceptionAsString()}');
    };
    WidgetsBinding.instance.addPostFrameCallback((_) => _runAll());
  }

  @override
  void dispose() {
    FlutterError.onError = _previousOnError;
    unawaited(_h.dispose());
    super.dispose();
  }

  void _log(String msg) {
    debugPrint('[E2E-954] $msg');
    if (mounted) {
      setState(() => _logs.add(msg));
    }
  }

  void _assert(bool condition, String label) {
    if (!condition) {
      throw StateError('Assertion failed: $label');
    }
    _log('[PASS] $label');
  }

  Future<void> _settle([int ms = 350]) async {
    await Future<void>.delayed(Duration(milliseconds: ms));
    await WidgetsBinding.instance.endOfFrame;
  }

  List<Element> _findAllElements(bool Function(Element e) predicate) {
    final matches = <Element>[];
    void visit(Element el) {
      if (predicate(el)) matches.add(el);
      el.visitChildren(visit);
    }

    final root = WidgetsBinding.instance.rootElement;
    if (root != null) visit(root);
    return matches;
  }

  Future<void> _tapText(String text) async {
    final matches = _findAllElements((el) {
      final w = el.widget;
      return w is Text && w.data == text;
    });
    if (matches.isEmpty) {
      final seen = <String>[];
      void collect(Element el) {
        final w = el.widget;
        if (w is Text && w.data != null && seen.length < 40) {
          seen.add(w.data!);
        }
        el.visitChildren(collect);
      }

      final root = WidgetsBinding.instance.rootElement;
      if (root != null) collect(root);
      throw StateError(
        'Could not find text "$text" to tap. Texts seen: ${seen.join(' | ')}',
      );
    }
    final el = matches.first;
    await Scrollable.ensureVisible(el, alignment: 0.5, duration: Duration.zero);
    await _settle(150);
    final ro = el.findRenderObject();
    if (ro is! RenderBox || !ro.hasSize) {
      throw StateError('No RenderBox for tap [$text]');
    }
    final logicalCenter = ro.localToGlobal(ro.size.center(Offset.zero));
    final viewId = View.of(el).viewId;
    final hitResult = HitTestResult();
    RendererBinding.instance.hitTestInView(hitResult, logicalCenter, viewId);

    final pointer = _nextPointer++;
    final baseTime = SchedulerBinding.instance.currentSystemFrameTimeStamp;
    GestureBinding.instance.handlePointerEvent(
      PointerAddedEvent(
        pointer: pointer,
        position: logicalCenter,
        timeStamp: baseTime,
      ),
    );
    GestureBinding.instance.handlePointerEvent(
      PointerDownEvent(
        pointer: pointer,
        position: logicalCenter,
        timeStamp: baseTime,
      ),
    );
    await Future<void>.delayed(const Duration(milliseconds: 40));
    GestureBinding.instance.handlePointerEvent(
      PointerUpEvent(
        pointer: pointer,
        position: logicalCenter,
        timeStamp: baseTime + const Duration(milliseconds: 40),
      ),
    );
    await _settle(300);
  }

  /// Extracts the LEALTAD block lines from a rendered receipt: from the
  /// divider line immediately above the centered `LEALTAD` heading through
  /// the program `Saldo:` line (plus its trailing blank line). Returns an
  /// empty list when the receipt carries no loyalty block.
  List<String> _extractLoyaltyBlock(String receiptText) {
    final lines = receiptText.split('\n');
    final headingIdx =
        lines.indexWhere((l) => l.trim() == 'LEALTAD');
    if (headingIdx < 0) return const [];
    final start = headingIdx > 0 && lines[headingIdx - 1].contains('---')
        ? headingIdx - 1
        : headingIdx;
    final saldoIdx =
        lines.indexWhere((l) => l.trim().startsWith('Saldo:'), headingIdx);
    if (saldoIdx < 0) {
      throw StateError('LEALTAD heading without a Saldo line');
    }
    var end = saldoIdx;
    if (end + 1 < lines.length && lines[end + 1].trim().isEmpty) end += 1;
    return lines.sublist(start, end + 1);
  }

  bool _sameLines(List<String> a, List<String> b) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] != b[i]) return false;
    }
    return true;
  }

  /// Whitespace-collapsed, non-empty line set — for cross-width CONTENT
  /// parity (the 58mm paper and the 80mm detail lines differ only in
  /// column padding, never in content).
  List<String> _collapsedLines(List<String> lines) => lines
      .map((l) => l.replaceAll(RegExp(r'\s+'), ' ').trim())
      .where((l) => l.isNotEmpty)
      .toList();

  List<String> _blockFromHeading(List<String> block) {
    final i = block.indexWhere((l) => l.trim() == 'LEALTAD');
    if (i < 0) return block;
    return block.sublist(i);
  }

  /// Extracts the LEALTAD block from an ordered list of rendered Text
  /// data (the production detail panel renders ONE Text per canonical
  /// line): the divider above the heading through the program Saldo line
  /// (plus its trailing blank line). Empty list = no block rendered.
  List<String> _loyaltyBlockFromTexts(List<String> texts) {
    final headingIdx = texts.indexWhere((t) => t.trim() == 'LEALTAD');
    if (headingIdx < 0) return const [];
    final saldoIdx =
        texts.indexWhere((t) => t.trim().startsWith('Saldo:'), headingIdx);
    if (saldoIdx < 0) {
      throw StateError('LEALTAD heading without a Saldo line on screen');
    }
    var start = headingIdx;
    if (start > 0 && texts[start - 1].contains('---')) start -= 1;
    var end = saldoIdx;
    if (end + 1 < texts.length && texts[end + 1].trim().isEmpty) end += 1;
    return texts.sublist(start, end + 1);
  }

  /// Pushes the PRODUCTION `InvoiceDetailScreen` for [invoice] (the same
  /// route the sales-history list navigates to), lets the REAL
  /// `InvoiceDetailsPanel` render against the real view models, and
  /// returns every Text datum rendered UNDER the detail route in traversal
  /// order. Pops the route afterwards.
  Future<List<String>> _pushInvoiceDetailAndCollectTexts(
    Invoice invoice,
  ) async {
    final navigator = _navigatorKey.currentState;
    if (navigator == null) {
      throw StateError('Navigator not ready for InvoiceDetailScreen');
    }
    unawaited(
      navigator.push(
        MaterialPageRoute<void>(
          builder: (_) => InvoiceDetailScreen(invoice: invoice),
        ),
      ),
    );
    await _settle(800);
    final detailElements =
        _findAllElements((el) => el.widget is InvoiceDetailScreen);
    if (detailElements.length != 1) {
      throw StateError(
        'Expected exactly one InvoiceDetailScreen on S23, '
        'got ${detailElements.length}',
      );
    }
    final texts = <String>[];
    void visit(Element el) {
      final w = el.widget;
      if (w is Text && w.data != null) texts.add(w.data!);
      el.visitChildren(visit);
    }

    visit(detailElements.single);
    await _settle(200);
    await navigator.maybePop();
    await _settle(400);
    return texts;
  }

  Future<void> _runAll() async {
    final db = _h.db;
    final vm = _h.vm;
    final printerPort = _h.printerPort;
    final historyVm = _h.historyVm;
    try {
      // ---- Schema check: v92 carries the persisted snapshot column ------
      final columns = await db.database.rawQuery(
        'PRAGMA table_info(invoices)',
      );
      final colNames = columns
          .map((c) => c['name'] as String?)
          .whereType<String>()
          .toSet();
      _assert(
        colNames.contains('loyalty_feedback_json'),
        'SQLite schema v92 exposes invoices.loyalty_feedback_json on S23',
      );

      // ---- 1. Loyalty sale: LEALTAD printed AND persisted ----------------
      const persona = Customer(
        id: 'c-persona-954',
        name: 'Persona Leal S23',
        taxId: '001-120595-0005B',
        pointsBalance: 250.0,
        customerType: 'PERSONA',
      );
      await vm.selectCustomer(persona);
      await _tapText('Agua Fresca');
      _assert(
        vm.cart.any((item) => item.productId == 'p-agua-954'),
        'Tapped product card added to cart on S23 (loyalty sale)',
      );

      final redeem = vm.applyLoyaltyPoints(100.0);
      _assert(
        redeem.isValid && vm.pointsToRedeem == 100.0,
        'PERSONA redeem accepted on S23 (100 pts -> C\$ 10.00)',
      );

      await vm.processSale([PaymentMethod.cash]);
      await _settle(400);

      final inv1 = vm.lastProcessedInvoice;
      _assert(inv1 != null, 'Real SaleViewModel produced a persisted invoice');
      _assert(
        RegExp(r'^001-001-01\d+$').hasMatch(inv1!.number),
        'Invoice carries the real DGI number (${inv1.number})',
      );
      _assert(
        printerPort.texts.length == 1,
        'Exactly one print was emitted for the loyalty sale '
        '(${printerPort.texts.length})',
      );
      final firstText = printerPort.texts[0];
      final firstBlock = _extractLoyaltyBlock(firstText);
      _assert(
        firstBlock.isNotEmpty && firstBlock.length >= 5,
        'First emission printed a LEALTAD block '
        '(${firstBlock.length} lines)',
      );
      _log('E2E-954 BLOCK_FIRST: ${firstBlock.join(' ¦ ')}');

      // The persisted invoice row reads back a non-null snapshot, and it is
      // EXACTLY the snapshot printed at first emission.
      final row1 = await db.invoiceDao.getInvoiceById(inv1.id);
      _assert(
        row1 != null && row1!.loyaltyFeedbackJson != null,
        'invoices.loyalty_feedback_json persisted non-null for '
        '${inv1.number}',
      );
      final decoded = PostPaidFeedback.tryFromJsonString(
        row1!.loyaltyFeedbackJson,
      );
      _assert(decoded != null, 'Persisted snapshot decodes read-only');
      final program = decoded!.programs.single;
      _assert(
        program.programId == 'loyalty-default' &&
            program.unitsRedeemed == 100 &&
            program.unitsEarned == 11 &&
            program.newBalance == 161,
        'Persisted snapshot holds redeem -100, earn +11, saldo 161 '
        '(got -${program.unitsRedeemed}/+${program.unitsEarned}/'
        '${program.newBalance})',
      );
      _assert(
        printerPort.feedbacks[0]?.toJsonString() == row1.loyaltyFeedbackJson,
        'The persisted JSON is byte-identical to the snapshot the paper got '
        'at first emission',
      );
      final customerRow =
          await db.customerDao.getCustomerById('c-persona-954');
      _assert(
        customerRow?.pointsBalance == 161.0,
        'Customer balance after the sale is 161 '
        '(${customerRow?.pointsBalance}) — a recomputed reprint would print '
        'THIS figure, the snapshot prints 161 from issuance',
      );

      // The rendered first-emission block equals the block derived ONLY from
      // the persisted snapshot (same canonical renderer).
      final formatter58 = ReceiptLayoutFormatter.fromPaperWidth(58);
      final expectedBlock = formatter58.formatLoyaltyBlock(
        feedback: decoded,
      );
      _assert(
        _sameLines(firstBlock, expectedBlock),
        'First-emission block == canonical block of the persisted snapshot',
      );

      // ---- 2. Reprint: byte-identical LEALTAD block ----------------------
      final reprintAccepted = await vm.reprintInvoice(inv1.id, 'COPIA_CLIENTE');
      _assert(reprintAccepted, 'reprintInvoice accepted the reprint request');
      await _settle(300);
      _assert(
        printerPort.texts.length == 2,
        'The reprint rendered a second document on the printer',
      );
      _assert(
        printerPort.isReprintFlags[1],
        'The second print went through the REIMPRESIÓN path (isReprint)',
      );
      final reprintText = printerPort.texts[1];
      final reprintBlock = _extractLoyaltyBlock(reprintText);
      _log('E2E-954 BLOCK_REPRINT: ${reprintBlock.join(' ¦ ')}');
      _assert(
        _sameLines(reprintBlock, firstBlock),
        'Reprint LEALTAD block is byte-identical to first emission '
        '(S5/S8): [${reprintBlock.join(' ¦ ')}]',
      );

      // ---- 3. Pre-snapshot invoice: no block, no recomputed balance ------
      await _tapText('Agua Fresca');
      _assert(
        vm.selectedCustomer == null,
        'Customer cleared after the first sale (pre-snapshot cart)',
      );
      await vm.processSale([PaymentMethod.cash]);
      await _settle(400);
      final inv2 = vm.lastProcessedInvoice;
      _assert(inv2 != null, 'Second (non-loyalty) sale persisted');
      _assert(
        printerPort.texts.length == 3,
        'Second sale printed once (first emission without loyalty)',
      );
      _assert(
        !printerPort.texts[2].contains('LEALTAD'),
        'A sale without loyalty prints no LEALTAD block (existing behavior)',
      );
      final row2 = await db.invoiceDao.getInvoiceById(inv2!.id);
      _assert(
        row2 != null && row2!.loyaltyFeedbackJson == null,
        'Pre-snapshot invoice row has loyalty_feedback_json = NULL',
      );

      final reprint2Accepted = await vm.reprintInvoice(inv2.id, 'COPIA_CLIENTE');
      _assert(reprint2Accepted, 'Pre-snapshot reprint request accepted');
      await _settle(300);
      _assert(
        printerPort.texts.length == 4,
        'The pre-snapshot reprint rendered on the printer',
      );
      final reprint2Text = printerPort.texts[3];
      _assert(
        !reprint2Text.contains('LEALTAD'),
        'Pre-snapshot reprint renders NO LEALTAD block (S6)',
      );
      _assert(
        !reprint2Text.contains('Saldo:'),
        'Pre-snapshot reprint invents NO balance (S9: the customer NOW has '
        '161 pts; the historical paper stays silent)',
      );
      final row2After = await db.invoiceDao.getInvoiceById(inv2.id);
      _assert(
        row2After != null && row2After!.loyaltyFeedbackJson == null,
        'Reprinting does not backfill loyalty_feedback_json',
      );

      // ---- 4. §24.2 screen/paper parity on the REAL preview dialog -------
      final itemRows = await db.invoiceItemDao.getItemsByInvoiceId(inv1.id);
      final domainItems =
          itemRows.map<InvoiceItem>(SalesMapper.toItemDomain).toList();
      final paymentRows = await db.paymentDao.getPaymentsByInvoiceId(inv1.id);
      final domainPayments =
          paymentRows.map<Payment>(SalesMapper.toPaymentDomain).toList();
      final invoiceDomain = SalesMapper.toInvoiceDomain(row1);

      // showDialog only completes when the dialog is POPPED: do not await it
      // before the assertions — the 'Cerrar' tap below completes the future.
      final dialogFuture = ReceiptPreviewDialog.show(
        _navigatorKey.currentContext!,
        invoice: invoiceDomain,
        items: domainItems,
        payments: domainPayments,
        initialTaxRegime: TaxRegime.cuotaFija,
        initialPaperWidthMm: 58,
      );
      await _settle(600);

      final screenTextMatches = _findAllElements((el) {
        final w = el.widget;
        return w is Text &&
            w.data != null &&
            w.data!.contains('LEALTAD');
      });
      _assert(
        screenTextMatches.isNotEmpty,
        'The REAL ReceiptPreviewDialog rendered the persisted invoice with a '
        'LEALTAD block on screen (§24.2)',
      );
      final screenText = (screenTextMatches.first.widget as Text).data!;
      final screenBlock = _extractLoyaltyBlock(screenText);
      _log('E2E-954 BLOCK_SCREEN: ${screenBlock.join(' ¦ ')}');
      _assert(
        _sameLines(screenBlock, firstBlock),
        'Screen preview LEALTAD block == paper first-emission block '
        '(§24.2 1:1, S10/S11)',
      );
      await _tapText('Cerrar');
      await dialogFuture;
      await _settle(300);

      // ---- 5. §24.2 through the PRODUCTION detail screen ----------------
      // The sales-history detail (InvoiceDetailScreen →
      // InvoiceDetailsPanel) renders the canonical LEALTAD lines the paper
      // prints, from the persisted snapshot only.
      await historyVm.loadInvoices();
      final detailTexts1 =
          await _pushInvoiceDetailAndCollectTexts(invoiceDomain);
      final screenBlock1 = _loyaltyBlockFromTexts(detailTexts1);
      _assert(
        screenBlock1.isNotEmpty,
        'PRODUCTION detail screen renders a LEALTAD block for the persisted '
        'snapshot (§24.2)',
      );

      // The panel renders the canonical 80mm lines: compare them against
      // the text the 80mm paper renderer prints for the same snapshot.
      final formatter80 = ReceiptLayoutFormatter.fromPaperWidth(80);
      final paper80Doc = ReceiptDocument.fromInvoice(
        invoiceDomain,
        items: domainItems,
        payments: domainPayments,
        taxRegime: TaxRegime.cuotaFija,
        loyaltyFeedback: decoded,
      );
      final paper80Block =
          _extractLoyaltyBlock(formatter80.formatReceiptDocumentText(paper80Doc));
      _log('E2E-954 BLOCK_DETAIL: ${screenBlock1.join(' ¦ ')}');
      _assert(
        _sameLines(screenBlock1, paper80Block),
        'PRODUCTION detail block == 80mm paper block, line for line '
        '(§24.2 1:1): [${screenBlock1.join(' ¦ ')}]',
      );
      _assert(
        _sameLines(
          _collapsedLines(_blockFromHeading(screenBlock1)),
          _collapsedLines(_blockFromHeading(firstBlock)),
        ),
        'PRODUCTION detail block content == first-emission paper content '
        '(cross-width §24.2 parity)',
      );

      // The pre-snapshot invoice renders NO block on the production detail
      // screen either — and invents no balance.
      final row2Domain = SalesMapper.toInvoiceDomain(row2After!);
      final detailTexts2 =
          await _pushInvoiceDetailAndCollectTexts(row2Domain);
      _assert(
        _loyaltyBlockFromTexts(detailTexts2).isEmpty &&
            !detailTexts2.any((t) => t.contains('LEALTAD')) &&
            !detailTexts2.any((t) => t.trim().startsWith('Saldo:')),
        'PRODUCTION detail screen renders NO loyalty block for the '
        'pre-snapshot invoice and invents NO balance (§24.2 / S9)',
      );

      // ---- 6. ANULADO: the void keeps the snapshot everywhere -----------
      // Real repository void through the REAL SaleViewModel.voidInvoice
      // (the same call the production void dialog makes): flag flip +
      // compensating inventory/loyalty reversal + the auto-printed ANULADO
      // copy on the same printer path.
      final voidOk = await vm.voidInvoice(
        inv1.id,
        VoidReasonCodes.clienteDesiste,
        reasonDetail: 'Cliente desistio antes de salir (S23 E2E)',
      );
      _assert(voidOk, 'REAL voidInvoice committed the cancellation');
      final row1AfterVoid = await db.invoiceDao.getInvoiceById(inv1.id);
      _assert(
        row1AfterVoid != null && row1AfterVoid!.isCanceled,
        'Voided row is flagged isCanceled on the real SQLite',
      );
      _assert(
        row1AfterVoid!.loyaltyFeedbackJson == row1.loyaltyFeedbackJson,
        'The invoice REWRITE (void) preserves loyalty_feedback_json '
        'byte-for-byte (a14e49fd fix under test)',
      );

      // The ANULADO copy is the auto-print the production void path emits.
      _assert(
        printerPort.texts.length == 5,
        'The void path printed the ANULADO copy '
        '(${printerPort.texts.length} prints so far)',
      );
      final anuladoText = printerPort.texts[4];
      _assert(
        anuladoText.contains('ANULADO'),
        'The void copy carries the ANULADO banner',
      );
      final anuladoBlock = _extractLoyaltyBlock(anuladoText);
      _log('E2E-954 BLOCK_ANULADO: ${anuladoBlock.join(' ¦ ')}');
      _assert(
        _sameLines(anuladoBlock, firstBlock),
        'ANULADO copy LEALTAD block == first emission '
        '[${anuladoBlock.join(' ¦ ')}]',
      );

      // Production detail screen of the VOIDED invoice: ANULADA badge and
      // the SAME canonical block (the D-12 live row still carries the
      // snapshot after the rewrite).
      await historyVm.loadInvoices();
      final voidedDetailTexts = await _pushInvoiceDetailAndCollectTexts(
        SalesMapper.toInvoiceDomain(row1AfterVoid),
      );
      _assert(
        voidedDetailTexts.any((t) => t.trim() == 'ANULADA'),
        'PRODUCTION detail screen marks the voided invoice ANULADA',
      );
      final voidedScreenBlock = _loyaltyBlockFromTexts(voidedDetailTexts);
      _log(
        'E2E-954 BLOCK_DETAIL_VOIDED: ${voidedScreenBlock.join(' ¦ ')}',
      );
      _assert(
        _sameLines(voidedScreenBlock, paper80Block),
        'PRODUCTION detail screen of the VOIDED invoice still renders the '
        'same canonical block (snapshot preserved through the rewrite)',
      );

      // A later reprint of the canceled document: ANULADO + REIMPRESIÓN
      // together (#547), same block.
      final reprintVoided = await vm.reprintInvoice(inv1.id, 'COPIA_CLIENTE');
      _assert(reprintVoided, 'Reprint of the voided invoice accepted');
      await _settle(300);
      _assert(
        printerPort.texts.length == 6,
        'The reprint of the voided invoice rendered on the printer',
      );
      final reprintVoidedText = printerPort.texts[5];
      _assert(
        reprintVoidedText.contains('REIMPRESIÓN'),
        'The later reprint carries the REIMPRESIÓN banner',
      );
      final reprintVoidedBlock = _extractLoyaltyBlock(reprintVoidedText);
      _log(
        'E2E-954 BLOCK_REPRINT_VOIDED: ${reprintVoidedBlock.join(' ¦ ')}',
      );
      _assert(
        _sameLines(reprintVoidedBlock, firstBlock),
        'Reprint after the void keeps the block byte-identical to first '
        'emission',
      );

      _assert(_capturedErrors.isEmpty, 'Zero FlutterErrors captured on S23');

      if (mounted) {
        setState(() => _status = 'ALL_PASSED');
      }
      debugPrint('[E2E-954][RESULT] ALL_PASSED');
    } catch (e, st) {
      debugPrint('[E2E-954][FAIL] $e\n$st');
      if (mounted) {
        setState(() {
          _status = 'FAILED';
          _logs.add('[FAIL] $e');
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    debugPrint('[E2E-954][BUILD] status=$_status');
    return MaterialApp(
      navigatorKey: _navigatorKey,
      theme: ThemeData.light(useMaterial3: true),
      home: Scaffold(
        appBar: AppBar(title: Text('E2E #954 Tap: $_status')),
        body: Consumer<SaleViewModel>(
          builder: (context, model, _) => Column(
            children: [
              Expanded(
                child: ProductGrid(
                  products: model.products,
                  promotions: model.promotions,
                  onProductTap: (p) => model.addToCart(p),
                ),
              ),
              Expanded(
                child: SingleChildScrollView(
                  child: CartSummary(),
                ),
              ),
            ],
          ),
        ),
      ),
      // The providers wrap the NAVIGATOR (not the home route) so the
      // PRODUCTION detail route pushed for §24.2 resolves both view models
      // from context, exactly like the app wiring. Both are created before
      // runApp, so nothing in this tree ever changes type.
      builder: (context, child) => MultiProvider(
        providers: [
          ChangeNotifierProvider<SaleViewModel>.value(value: _h.vm),
          ChangeNotifierProvider<SalesHistoryViewModel>.value(
            value: _h.historyVm,
          ),
        ],
        child: child!,
      ),
    );
  }
}
