import 'package:dio/dio.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/presentation/services/alert_service_impl.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/network/dio_voucher_redemption_port.dart';
import 'package:pos_app/data/repositories/inventory/inventory_repository_impl.dart';
import 'package:pos_app/data/repositories/sales/sales_repository_impl.dart';
import 'package:pos_app/data/services/sales/dgi_numbering_service_impl.dart';
import 'package:pos_app/data/models/sales/voucher_confirm_outbox_entity.dart';
import 'package:pos_app/data/services/vouchers/voucher_confirm_outbox.dart';
import 'package:pos_app/domain/models/audit_log.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/printer/receipt_document.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/ports/printer_port.dart';
import 'package:pos_app/domain/ports/voucher_redemption_port.dart';
import 'package:pos_app/domain/repositories/audit_repository.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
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
import 'package:pos_app/ui/features/sales/sale_view.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';

/// Real Android Tap-Driven Hardware E2E Runner for Issue #924 (T8 — S10,
/// S11, S19, S20, S22, S23, S24, S26: the ONLINE-AUTHORITATIVE voucher
/// (vale) redemption flow over the REAL backend, on Samsung Galaxy S23
/// SM-S918B ARM64).
///
/// Backed by real Floor SQLite `AppDatabase` (schema 93, in-memory — the
/// device persistent database is never opened), the REAL
/// `SalesRepositoryImpl` + `InventoryRepositoryImpl` + real DGI numbering,
/// the REAL `SaleViewModel` + the REAL `DioVoucherRedemptionPort` over real
/// HTTP, the REAL `VoucherConfirmOutbox`, the REAL `ProductGrid` +
/// `CartSummary` widgets from `sale_view.dart` (voucher entry included),
/// and real pointer taps. The printer is the ONLY harness boundary
/// (`_CapturingPrinterPort`, mirroring the real Sunmi render boundary); the
/// network stack, the database and the whole widget tree are REAL.
///
/// The backend is the REAL local rig (omnifood_rig_924, migrations
/// 1812200000000/1812300000000 applied, PRO tenant subscription with the
/// `promotions` capability, sofia@omnifood.ni OWNER) reached from the
/// device through `adb reverse tcp:3100 tcp:3100`:
///
///   export ADB_MDNS=0
///   /mnt/c/Android/Sdk/platform-tools/adb.exe reverse tcp:3100 tcp:3100
///   flutter build apk --debug \
///     -t integration_test/vouchers_924_s23_hardware_e2e_test.dart
///   /mnt/c/Android/Sdk/platform-tools/adb.exe install -r \
///     build/app/outputs/flutter-apk/app-debug.apk
///   /mnt/c/Android/Sdk/platform-tools/adb.exe logcat -c
///   /mnt/c/Android/Sdk/platform-tools/adb.exe shell am start \
///     -n com.nhilos.pos_app/.MainActivity
///   /mnt/c/Android/Sdk/platform-tools/adb.exe logcat -d | grep E2E-924
///
/// Base URL override (device cannot reach 127.0.0.1 of the host without the
/// reverse): --dart-define=E2E924_API_BASE=http://[host-ip]:3100/api
///
/// Scenarios:
///   00  REAL login (POST identity/login) + REAL template creation
///       (POST /vouchers/templates) + REAL batch issuance of 3 unique
///       opaque codes with campaign prefix (POST /vouchers/issue, S19)
///       — all over real HTTP FROM THE DEVICE.
///   01  Online accepted path: a valid code entered through the real
///       voucher entry → POST /vouchers/redeem over real HTTP → the 20%
///       descriptor is applied as the OWN «vale» origin (NOT a promotion,
///       D13) → the sale commits → the local invoice row carries
///       voucher_code/voucher_id/voucher_redemption_id → the confirm
///       outbox sends POST /vouchers/confirm over real HTTP → the backend
///       ledger shows the RESERVED row (redeem, with terminal) AND the
///       REDEEMED row with the committed invoice id + terminal (S10/S20).
///   02  The complementary NON-FISCAL voucher slip printed through the
///       capturing printer port: banner '*** NO ES FACTURA ***', title
///       'VALE DE DESCUENTO', 'SIN VALIDEZ FISCAL', the dash-grouped code
///       AS TEXT (S12/D10: no QR), the discount the vale granted and the
///       invoice reference — while the fiscal invoice document design is
///       UNCHANGED (S24: no banner, no vale lines on the DGI paper).
///   03  Rejected path: an unknown code shows the backend's uniform
///       message verbatim («El código no es válido o ya no está activo»)
///       and applies NO discount (S22/D8).
///   04  Offline path (S23): an UNREACHABLE endpoint (ECONNREFUSED) shows
///       the honest message and the sale still completes with NO voucher
///       discount — the invoice carries no voucher fields, NO slip is
///       printed, and the backend ledger for that code holds ONLY the
///       ISSUED row (zero false success; the failed redeem never touched
///       the backend).
///   99  Zero FlutterErrors captured.
///
/// The login endpoint is throttled (5/min per IP AND per account); the
/// harness logs in ONCE per run and waits out a 429. Template names are
/// run-scoped and emitted vouchers are permanent rows (append-only ledger
/// by design): re-runs mint a new template + batch each time.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Bootstrap BEFORE runApp (same proven shape as the #954 harness): the
  // DB, the repositories, both view models, the outbox and the capturing
  // printer exist from frame 1, so the widget tree never changes type.
  final harness = await _bootstrap924();
  runApp(_HardwareE2E924TapApp(harness));
}

/// The real API base for the voucher redemption. Default: the host loopback
/// through `adb reverse tcp:3100 tcp:3100`.
const String _apiBase = String.fromEnvironment(
  'E2E924_API_BASE',
  defaultValue: 'http://127.0.0.1:3100/api',
);

/// An endpoint that is UNREACHABLE from the device (nothing listens there
/// and no adb reverse is registered for it): the REAL offline transport
/// failure (S23) instead of a fake.
const String _offlineApiBase = 'http://127.0.0.1:39317/api';

const String _tenantSlug = 'pilot-cafe---pruebas';
const String _ownerEmail = 'sofia@omnifood.ni';
const String _ownerPassword = 'password123';
const String _terminalId = 'TERM-S23-924';

/// Mutable holder for the REAL access token minted by the real login: the
/// bearer interceptor reads it by reference (the login itself runs on the
/// same client, so the wrapper must tolerate a null token).
class _TokenHolder {
  String? token;
}

/// One REAL HTTP request captured on the harness Dio: which voucher path
/// went out and with which body (issue #1180 follow-up: the POS confirm now
/// carries `redemption_id`, and a rejected confirm must NOT be retried).
class _RequestCapture {
  _RequestCapture({required this.path, required this.body});

  final String path;
  final Map<String, dynamic> body;
}

/// One record per real print through the capturing port: which document
/// came off the thermal boundary and its full rendered text.
class _PrintRecord {
  _PrintRecord({required this.kind, required this.isFiscal, required this.text});

  /// 'invoice' (printInvoice) or 'document' (printReceiptDocument).
  final String kind;
  final bool isFiscal;
  final String text;
}

/// Capturing PrinterPort. This is the harness's only stand-in: it sits
/// where the THERMAL PRINTER sits (an external hardware boundary), and it
/// renders through the SAME canonical path the real Sunmi adapter uses so
/// the recorded text is the real paper text. It never touches the
/// database or the network.
class _CapturingPrinterPort implements PrinterPort {
  final List<_PrintRecord> records = <_PrintRecord>[];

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
    // one canonical ReceiptDocument formatted by the canonical engine.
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
    records.add(
      _PrintRecord(
        kind: 'invoice',
        isFiscal: document.isFiscalDocument,
        text: formattedText,
      ),
    );
    return PrinterResult.success(text: formattedText);
  }

  @override
  Future<PrinterResult> printReceiptDocument(
    ReceiptDocument document, {
    int paperWidthMm = 58,
  }) async {
    final formattedText = ReceiptLayoutFormatter.fromPaperWidth(paperWidthMm)
        .formatReceiptDocumentText(document);
    records.add(
      _PrintRecord(
        kind: 'document',
        isFiscal: document.isFiscalDocument,
        text: formattedText,
      ),
    );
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

/// Local audit log side-channel (same pattern as the #954 S23 harness
/// `_LocalAuditRepository`): audit entries are accepted and dropped
/// locally. The DATABASE is never stubbed.
class _LocalAuditRepository implements AuditRepository {
  @override
  String get deviceId => 'pos-s23-924';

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
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => const User(
        id: 'owner-s23-924',
        name: 'Cajero S23 Vales',
        role: UserRole.owner,
        isActive: true,
        // NO tenantId (same shape as the proven #954 harness): with a blank
        // per-user tenant the offline checkout preparation takes the legacy
        // inventory path — this harness never seeds an authority projection,
        // and fabricating one is not what T8 exercises.
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// Everything the harness needs, built once over the REAL on-device SQLite.
class _Harness924 {
  _Harness924({
    required this.db,
    required this.vmOnline,
    required this.vmOffline,
    required this.printerPort,
    required this.dio,
    required this.accessToken,
    required this.outbox,
    required List<_RequestCapture> capturedRequests,
  }) : _capturedRequests = capturedRequests;

  final AppDatabase db;
  final SaleViewModel vmOnline;
  final SaleViewModel vmOffline;
  final _CapturingPrinterPort printerPort;
  final Dio dio;
  final _TokenHolder accessToken;

  /// The REAL durable confirm outbox (same instance the accepted sale used).
  final VoucherConfirmOutbox outbox;

  /// Every captured POST to a voucher endpoint on the harness Dio.
  List<_RequestCapture> get capturedRequests => _capturedRequests;
  final List<_RequestCapture> _capturedRequests;

  Future<void> dispose() async {
    vmOnline.dispose();
    vmOffline.dispose();
    await db.close();
  }
}

Future<_Harness924> _bootstrap924() async {
  final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();

  // ---- Seed (real Floor SQLite, schema 93) -------------------------------
  await db.insumoDao.insertInsumos([
    InsumoEntity(
      id: 'ins-agua-924',
      name: 'Agua Saborizada',
      consumptionUom: 'UND',
      stock: 50,
      averageCost: 12,
    ),
  ]);
  // C$ 120.00 -> 20% vale = C$ 24.00.
  await db.productDao.insertProducts([
    ProductEntity(
      id: 'p-agua-924',
      name: 'Agua Fresca',
      uom: 'UND',
      stock: 40,
      averageCost: 12,
      sellPrice: 120,
      productType: 'SIMPLE',
      inventoryPolicy: 'DIRECT_STOCK',
      mappingVersionId: 'mv-agua-924',
      insumoId: 'ins-agua-924',
    ),
  ]);

  // Terminal fiscal config: processSale refuses to sell without the
  // exchange rates, the DGI series and the tax regime configured. Printer
  // autoPrintInvoice defaults to true (slip path exercised for real).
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
    LocalConfigEntity(key: 'business_name', value: 'Café S23 Vales'),
  );
  await db.localConfigDao.saveConfig(
    LocalConfigEntity(key: 'ruc', value: 'J0310000123456'),
  );

  // ---- REAL transport ----------------------------------------------------
  // The voucher dio is the REAL production shape: relative paths over a
  // human-authenticated bearer client (identity/login → access_token).
  // Default Dio validateStatus is kept: a 4xx MUST throw so the port maps
  // the backend's rejection with its message verbatim (D8) — relaxing it
  // here would fabricate a malformed-descriptor rejection instead of the
  // uniform one.
  final dio = Dio(
    BaseOptions(
      // MUST end with '/': relative paths are joined with Uri.resolve, and
      // production's CloudAuthInterceptor applies the exact same
      // normalization (baseUrl without the trailing slash replaces the last
      // path segment — 'api' — with 'identity/login' → 404).
      baseUrl: _apiBase.endsWith('/') ? _apiBase : '$_apiBase/',
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 20),
    ),
  );
  final accessToken = _TokenHolder();
  final capturedRequests = <_RequestCapture>[];
  dio.interceptors.add(
    InterceptorsWrapper(
      onRequest: (options, handler) {
        final token = accessToken.token;
        if (token != null && token.isNotEmpty) {
          options.headers['Authorization'] = 'Bearer $token';
        }
        // Issue #1180 follow-up: capture the REAL request bodies of the
        // voucher endpoints (redeem / confirm) on the SAME client the
        // production ports use — no production code change.
        final path = options.uri.path;
        if (options.method == 'POST' &&
            (path.contains('vouchers/redeem') ||
                path.contains('vouchers/confirm')) &&
            options.data is Map) {
          capturedRequests.add(
            _RequestCapture(
              path: path,
              body: Map<String, dynamic>.from(options.data as Map),
            ),
          );
        }
        handler.next(options);
      },
    ),
  );

  // Side-channel dio for the inventory repository sync methods (never
  // called by this harness; same proven convention as the #954 harness's
  // unreachable 127.0.0.1:3000).
  final sideDio = Dio(
    BaseOptions(
      baseUrl: 'http://127.0.0.1:39318',
      connectTimeout: const Duration(seconds: 5),
      receiveTimeout: const Duration(seconds: 5),
      validateStatus: (status) => status != null && status < 500,
    ),
  );

  // ---- REAL repositories on the REAL on-device SQLite -------------------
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
    dio: sideDio,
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

  // The REAL durable confirm outbox over the SAME real port (production
  // shape: enqueues only after the commit, sends immediately, retries).
  final outbox = VoucherConfirmOutbox(
    dao: db.voucherConfirmOutboxDao,
    port: DioVoucherRedemptionPort(dio),
    terminalIdResolver: () => _terminalId,
  );
  outbox.start();

  // The REAL voucher redemption port over REAL HTTP (Dio, default
  // validateStatus so 4xx rejections carry the backend message verbatim).
  final voucherPort = DioVoucherRedemptionPort(dio);
  // The REAL port against an endpoint that cannot exist on the device: the
  // REAL transport failure path (S23), never a fake.
  final offlineDio = Dio(
    BaseOptions(
      baseUrl: _offlineApiBase.endsWith('/')
          ? _offlineApiBase
          : '$_offlineApiBase/',
      connectTimeout: const Duration(seconds: 5),
      receiveTimeout: const Duration(seconds: 5),
    ),
  );
  final offlineVoucherPort = DioVoucherRedemptionPort(offlineDio);

  final vmOnline = SaleViewModel(
    salesRepo,
    inventoryRepo,
    _StubAuthRepository(),
    db,
    TableOrderService(db),
    false, // autoLoad OFF: the harness controls every load.
    TenantConfigService(db.localConfigDao),
    KitchenOrderService(db),
    PrinterConfigService(db.localConfigDao),
    printerPort, // capturing printer port (thermal hardware boundary)
    null, // syncService: the harness never drains the inbound loop
    null, // promotionsEngine (default const engine)
    const LoyaltyService(),
    _terminalId,
    null, // identificationService (M11 chain: not under test here)
    voucherPort, // Issue #924 (T4/D9): the REAL redemption port
    outbox, // the REAL durable confirm outbox
    null, // connectivityService: null defaults to online (S23 monitors)
  );
  vmOnline.setCompanyTaxRegime(TaxRegime.cuotaFija);
  await vmOnline.loadProducts();
  await vmOnline.loadPromotions();
  await vmOnline.loadExchangeRates();

  // The offline VM rides the SAME real stack except the voucher port,
  // which points at an endpoint nothing answers (real ECONNREFUSED). No
  // confirm queue: an offline sale never holds a voucher to confirm.
  final vmOffline = SaleViewModel(
    salesRepo,
    inventoryRepo,
    _StubAuthRepository(),
    db,
    TableOrderService(db),
    false,
    TenantConfigService(db.localConfigDao),
    KitchenOrderService(db),
    PrinterConfigService(db.localConfigDao),
    printerPort,
    null,
    null,
    const LoyaltyService(),
    _terminalId,
    null, // identificationService
    offlineVoucherPort, // Issue #924 (S23): the REAL unreachable port
    null, // no confirm queue: an offline sale never holds a voucher
    null, // connectivityService
  );
  vmOffline.setCompanyTaxRegime(TaxRegime.cuotaFija);
  await vmOffline.loadProducts();
  await vmOffline.loadPromotions();
  await vmOffline.loadExchangeRates();

  return _Harness924(
    db: db,
    vmOnline: vmOnline,
    vmOffline: vmOffline,
    printerPort: printerPort,
    dio: dio,
    accessToken: accessToken,
    outbox: outbox,
    capturedRequests: capturedRequests,
  );
}

class _HardwareE2E924TapApp extends StatefulWidget {
  const _HardwareE2E924TapApp(this.harness);

  final _Harness924 harness;

  @override
  State<_HardwareE2E924TapApp> createState() => _HardwareE2E924TapAppState();
}

class _HardwareE2E924TapAppState extends State<_HardwareE2E924TapApp> {
  static const String _aguaProductId = 'p-agua-924';
  static const String _aguaProductName = 'Agua Fresca';
  static const String _uniformRejectMessage =
      'El código no es válido o ya no está activo';
  static const String _offlineMessage =
      'Sin conexión con el servidor: el vale no fue canjeado y la venta '
      'continúa sin él. Reintentá cuando haya conexión.';

  final List<String> _logs = <String>[];
  final List<FlutterErrorDetails> _capturedErrors = <FlutterErrorDetails>[];
  void Function(FlutterErrorDetails)? _previousOnError;

  String _status = 'RUNNING';
  bool _offlineVmActive = false;
  int _nextPointer = 1;
  int _printCursor = 0;

  // The REAL facts minted through the real API in phase 00.
  String? _accessToken;
  String? _templateId;
  String? _batchId;
  final List<({String id, String code})> _issued = <({String id, String code})>[];

  @override
  void initState() {
    super.initState();
    _previousOnError = FlutterError.onError;
    FlutterError.onError = (FlutterErrorDetails details) {
      _capturedErrors.add(details);
      debugPrint('[E2E-924][FLUTTER_ERROR] ${details.exceptionAsString()}');
    };
    WidgetsBinding.instance.addPostFrameCallback((_) => _runAll());
  }

  @override
  void dispose() {
    FlutterError.onError = _previousOnError;
    widget.harness.dispose();
    super.dispose();
  }

  void _log(String msg) {
    debugPrint('[E2E-924] $msg');
    if (mounted) {
      setState(() => _logs.add(msg));
    }
  }

  int _assertCounter = 0;
  int get assertCount => _assertCounter;

  void _assert(bool condition, String step, String label) {
    if (!condition) {
      throw StateError('[$step] Assertion failed: $label');
    }
    _assertCounter++;
    _log('[E2E-924-$step][PASS] $label');
  }

  /// Polls a read-only probe until it holds (async commit / outbox drain /
  /// ledger write boundaries), never mutating state.
  Future<dynamic> _pollUntil(
    String step,
    String what,
    Future<dynamic> Function() probe, {
    int attempts = 50,
    int delayMs = 200,
  }) async {
    for (var i = 0; i < attempts; i++) {
      final result = await probe();
      if (result != null) return result;
      await Future<void>.delayed(Duration(milliseconds: delayMs));
    }
    throw StateError('[$step] Condition not met within timeout: $what');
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

  bool _hasText(String text, {bool contains = false}) {
    return _findAllElements((el) {
      final w = el.widget;
      if (w is Text && w.data != null) {
        return contains ? w.data!.contains(text) : w.data == text;
      }
      return false;
    }).isNotEmpty;
  }

  String? _textOfKey(Key key) {
    final matches = _findAllElements((el) {
      final w = el.widget;
      return w is Text && w.key == key;
    });
    if (matches.isEmpty) return null;
    return (matches.first.widget as Text).data;
  }

  Future<void> _tapKey(Key key) async {
    final matches = _findAllElements((el) => el.widget.key == key);
    if (matches.isEmpty) {
      throw StateError('Could not find key "$key" to tap');
    }
    final el = matches.first;
    await Scrollable.ensureVisible(el, alignment: 0.5, duration: Duration.zero);
    await _settle(150);
    final ro = el.findRenderObject();
    if (ro is! RenderBox || !ro.hasSize) {
      throw StateError('No RenderBox for tap [$key]');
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

  Future<void> _typeIntoField(Key key, String text) async {
    final matches = _findAllElements((el) {
      final w = el.widget;
      return w is TextField && w.key == key;
    });
    if (matches.isEmpty) {
      throw StateError('Could not find TextField [$key]');
    }
    final field = matches.first.widget as TextField;
    final controller = field.controller;
    if (controller == null) {
      throw StateError('TextField [$key] has no controller');
    }
    controller.text = text;
    await _settle(150);
  }

  Future<void> _tapText(String text) async {
    final matches = _findAllElements((el) {
      final w = el.widget;
      return w is Text && w.data == text;
    });
    if (matches.isEmpty) {
      throw StateError('Could not find text "$text" to tap');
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

  // ------------------------------------------------------------------
  // REAL HTTP helpers (device → adb reverse → rig backend)
  // ------------------------------------------------------------------

  /// REAL login with ONE bounded retry for the login throttler (429): the
  /// login endpoint is limited 5/min per IP AND per account, so a re-run
  /// within the window waits it out instead of failing the harness.
  Future<void> _login() async {
    for (var attempt = 0; attempt < 3; attempt++) {
      try {
        final response = await widget.harness.dio.post<Map<String, dynamic>>(
          'identity/login',
          data: <String, dynamic>{
            'email': _ownerEmail,
            'pass': _ownerPassword,
            'tenantSlug': _tenantSlug,
          },
        );
        final token = response.data?['access_token'];
        _assert(
          token is String && token.length > 20,
          '00',
          'REAL login over HTTP returned a JWT for the rig OWNER '
          '(sofia@omnifood.ni @ $_tenantSlug)',
        );
        widget.harness.accessToken.token = token as String;
        return;
      } on DioException catch (error) {
        final status = error.response?.statusCode;
        if (status == 429 && attempt < 2) {
          _log('E2E-924: login throttled (429), waiting 65s for the window');
          await Future<void>.delayed(const Duration(seconds: 65));
          continue;
        }
        rethrow;
      }
    }
    throw StateError('[00] Login did not succeed after throttle waits');
  }

  Future<void> _createTemplateAndIssueBatch(String runTag) async {
    final dio = widget.harness.dio;
    final templateResponse =
        await dio.post<Map<String, dynamic>>(
      'vouchers/templates',
      data: <String, dynamic>{
        'name': 'Cupón evento S23 924 $runTag',
        'value_type': 'PERCENTAGE_DISCOUNT',
        'value': 20,
        'validity_days': 30,
        'usage_policy': 'single_use',
      },
    );
    final template = templateResponse.data;
    _assert(template != null, '00', 'REAL template creation returned a body');
    _templateId = template!['id'] as String?;
    _assert(
      _templateId != null && _templateId!.isNotEmpty,
      '00',
      'REAL POST /vouchers/templates minted a template id ($_templateId)',
    );
    _assert(
      template['value_type'] == 'PERCENTAGE_DISCOUNT' &&
          template['value'] == 20,
      '00',
      'The real template carries value_type PERCENTAGE_DISCOUNT, value 20',
    );

    final issueResponse = await dio.post<Map<String, dynamic>>(
      'vouchers/issue',
      data: <String, dynamic>{
        'template_id': _templateId,
        'quantity': 3,
        'prefix': 'S239',
        'terminal_id': _terminalId,
      },
    );
    final issue = issueResponse.data;
    _assert(issue != null, '00', 'REAL batch issuance returned a body');
    _batchId = issue!['batch_id'] as String?;
    final vouchers = issue['vouchers'];
    _assert(
      _batchId != null && _batchId!.isNotEmpty,
      '00',
      'REAL POST /vouchers/issue minted a batch id ($_batchId)',
    );
    _assert(
      vouchers is List && vouchers.length == 3,
      '00',
      'The real batch minted exactly 3 instruments (S8: quantity N)',
    );
    final codes = <String>{};
    for (final raw in (vouchers as List).cast<dynamic>()) {
      final entry = raw as Map<String, dynamic>;
      final id = entry['id'] as String;
      final code = entry['code'] as String;
      codes.add(code);
      _issued.add((id: id, code: code));
    }
    _assert(
      codes.length == 3,
      '00',
      'The 3 issued codes are unique (opaque, S19): $codes',
    );
    for (final code in codes) {
      _assert(
        code.startsWith('S239-') && !code.contains(' ') && code.length <= 24,
        '00',
        'Code "$code" carries the campaign prefix in presentation form '
        '(dash-grouped, D2/D4)',
      );
    }
  }

  Future<List<Map<String, dynamic>>> _voucherLedger(String voucherId) async {
    final response =
        await widget.harness.dio.get<List<dynamic>>('vouchers/$voucherId/transactions');
    return (response.data ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList(growable: false);
  }

  /// The committed local invoice row (the NEW invoice since [beforeIds]).
  Future<Map<String, dynamic>?> _newInvoiceRow(Set<String> beforeIds) async {
    final rows = await widget.harness.db.database.rawQuery(
      'SELECT id, invoice_number AS number, voucher_code, voucher_id, '
      'voucher_redemption_id, applied_promotion_codes, '
      'applied_promotion_ids, is_canceled, total '
      'FROM invoices ORDER BY created_at DESC LIMIT 5',
    );
    for (final row in rows) {
      if (!beforeIds.contains(row['id'] as String)) {
        return row;
      }
    }
    return null;
  }

  List<_PrintRecord> get _newPrints =>
      widget.harness.printerPort.records.skip(_printCursor).toList();

  void _advancePrintCursor() =>
      _printCursor = widget.harness.printerPort.records.length;

  Future<void> _applyVoucherCode(String code) async {
    await _typeIntoField(const Key('cart_voucher_code_field'), code);
    await _tapKey(const Key('cart_apply_voucher_code'));
  }

  Future<void> _runAll() async {
    try {
      final runTag = DateTime.now().millisecondsSinceEpoch.toRadixString(36);

      // ---- 00. REAL rig facts through the REAL API (from the device) ----
      _assert(
        _apiBase.isNotEmpty,
        '00',
        'Voucher API base resolved ($_apiBase)',
      );
      await _login();
      await _createTemplateAndIssueBatch(runTag);
      _assert(
        _issued.length == 3 && _batchId != null,
        '00',
        'Template + batch of 3 real codes ready for the device flow (S19)',
      );

      final vm = widget.harness.vmOnline;
      final activeCode = _issued[0].code;
      final activeVoucherId = _issued[0].id;
      final offlineCode = _issued[1].code;
      final offlineVoucherId = _issued[1].id;

      // ---- 01. Baseline --------------------------------------------------
      _assert(vm.products.length == 1, '01', 'Catalog loaded from real SQLite');
      _assert(
        vm.voucherDiscount == 0.0 && vm.appliedVoucher == null,
        '01',
        'No voucher applied with an empty cart',
      );
      _assert(
        _hasText('Vale / cupón de evento'),
        '01',
        'The real voucher entry (Vale / cupón de evento) is visible in the '
        'cart summary',
      );

      // ---- 02. Online accepted path: redeem over REAL HTTP ---------------
      await _tapText(_aguaProductName);
      _assert(
        vm.cart.any((item) => item.productId == _aguaProductId),
        '02',
        'Tapped product card added to cart on S23',
      );
      _assert(
        (vm.grossSubtotal - 120.0).abs() < 0.001,
        '02',
        'Cart gross subtotal is C\$ 120.00 on S23',
      );

      await _applyVoucherCode(activeCode);
      final descriptor = await _pollUntil(
        '02',
        'the redeem over REAL HTTP resolved into an applied voucher',
        () async =>
            (vm.appliedVoucher != null && vm.voucherError == null)
                ? vm.appliedVoucher
                : null,
      );
      _assert(
        descriptor!.code == activeCode,
        '02',
        'The applied descriptor carries the issued code '
        '(${descriptor.code})',
      );
      _assert(
        descriptor.voucherId == activeVoucherId,
        '02',
        'The applied descriptor carries the backend voucher id '
        '(${descriptor.voucherId})',
      );
      _assert(
        descriptor.valueType == VoucherValueType.percentageDiscount &&
            descriptor.value == 20.0,
        '02',
        'The applied descriptor carries the configured 20% value (S10: the '
        'descriptor is the authority)',
      );
      _assert(
        descriptor.redemptionId != null,
        '02',
        'The descriptor carries the redemption_id of the RESERVED ledger row '
        '(D5)',
      );
      _assert(
        descriptor.reservedUntil != null,
        '02',
        'The descriptor carries the reservation TTL (S17 lazy validity)',
      );
      _assert(
        (vm.voucherDiscount - 24.0).abs() < 0.001,
        '02',
        'The vale applies C\$ 24.00 (20% of C\$ 120.00) through the existing '
        'discount path (${vm.voucherDiscount.toStringAsFixed(2)})',
      );
      _assert(
        vm.promoDiscounts == 0.0 && !vm.presentedPromotionCodes.contains(activeCode),
        '02',
        'The vale is its OWN discount origin — NOT a promotions discount '
        '(D13: the code never entered the promotions presented-codes path)',
      );
      _assert(
        _hasText('Vale') && _hasText('-C\$ 24.00'),
        '02',
        'The «Vale» row shows -C\$ 24.00 in the real cart summary',
      );
      _assert(
        _hasText('Vale $activeCode'),
        '02',
        'The applied chip shows the applied code in the real UI',
      );

      // ---- 03. Commit: the invoice binds the vale locally -----------------
      final beforeIds = (await widget.harness.db.database
              .rawQuery('SELECT id FROM invoices'))
          .map((r) => r['id'] as String)
          .toSet();
      final capturedRedemptionId = descriptor.redemptionId!;
      await vm.processSale([PaymentMethod.cash]);
      await _settle(400);
      final invoiceRow = await _pollUntil(
        '03',
        'the committed sale produced a new invoice row',
        () => _newInvoiceRow(beforeIds),
      );
      final invoiceId = invoiceRow!['id'] as String;
      final invoiceNumber = invoiceRow['number'] as String;
      _assert(
        invoiceNumber.isNotEmpty && invoiceNumber != 'PENDING',
        '03',
        'The sale committed with a REAL DGI number ($invoiceNumber)',
      );
      _assert(
        invoiceRow['is_canceled'] == 0,
        '03',
        'The committed invoice is not canceled',
      );
      _assert(
        invoiceRow['voucher_code'] == activeCode,
        '03',
        'The local invoice row carries voucher_code = $activeCode (D13)',
      );
      _assert(
        invoiceRow['voucher_id'] == activeVoucherId,
        '03',
        'The local invoice row carries voucher_id = $activeVoucherId (D13)',
      );
      _assert(
        invoiceRow['voucher_redemption_id'] == capturedRedemptionId,
        '03',
        'The local invoice row carries voucher_redemption_id = '
        '$capturedRedemptionId (D13)',
      );
      final promoCodesColumn = invoiceRow['applied_promotion_codes'] as String?;
      _assert(
        promoCodesColumn == null || promoCodesColumn.isEmpty,
        '03',
        'The vale did NOT enter applied_promotion_codes (D13 '
        'separation from promotions)',
      );
      final promoIdsColumn = invoiceRow['applied_promotion_ids'] as String?;
      _assert(
        promoIdsColumn == null || promoIdsColumn.isEmpty,
        '03',
        'The vale did NOT enter applied_promotion_ids (D13)',
      );

      // ---- 04. Backend ledger: REDEEMED with the invoice + terminal ------
      // The confirm rode the REAL durable outbox over REAL HTTP right after
      // the commit; the RESERVED row came from the redeem itself.
      final ledger = await _pollUntil(
        '04',
        'the backend ledger shows the REDEEMED row (confirm outbox over '
        'REAL HTTP)',
        () async {
          final rows = await _voucherLedger(activeVoucherId);
          return rows.any((row) => row['type'] == 'REDEEMED') ? rows : null;
        },
      );
      _assert(
        ledger.where((row) => row['type'] == 'REDEEMED').length == 1,
        '04',
        'Exactly ONE REDEEMED ledger row (single use, S20/S14)',
      );
      final redeemedRow =
          ledger.singleWhere((row) => row['type'] == 'REDEEMED');
      _assert(
        ledger.any((row) => row['type'] == 'ISSUED'),
        '04',
        'The ledger also holds the ISSUED row of the batch (S25)',
      );
      _assert(
        ledger.any((row) => row['type'] == 'RESERVED'),
        '04',
        'The ledger holds the RESERVED row produced by the redeem over REAL '
        'HTTP (D5 two-step)',
      );
      _assert(
        redeemedRow['terminal_id'] == _terminalId,
        '04',
        'The REDEEMED ledger row carries the terminal actor '
        '(${redeemedRow['terminal_id']}, S9/S15)',
      );
      _assert(
        redeemedRow['invoice_id'] == invoiceId,
        '04',
        'The REDEEMED ledger row carries the committed invoice '
        '(${redeemedRow['invoice_id']}, S20: vale REDEEMED with invoice in '
        'the ledger)',
      );
      _assert(
        redeemedRow['actor_id'] != null,
        '04',
        'The REDEEMED ledger row carries the JWT actor (S15)',
      );
      final pendingConfirms = await widget.harness.db.database
          .rawQuery("SELECT COUNT(*) c FROM voucher_confirm_outbox "
              "WHERE sync_status = 'pending'");
      _assert(
        (pendingConfirms.single['c'] as int?) == 0,
        '04',
        'The durable confirm outbox drained: zero pending confirms',
      );
      final outboxRow = await widget.harness.db.database.rawQuery(
        'SELECT id FROM voucher_confirm_outbox WHERE invoice_id = ?',
        [invoiceId],
      );
      _assert(
        outboxRow.isEmpty,
        '04',
        'The confirm row was dispositioned (deleted) after the accepted '
        'send — the outbox is durable only while the truth is in flight',
      );

      // Issue #1180 follow-up (A): the REAL confirm request the outbox sent
      // over the SAME Dio the production ports use, captured harness-side.
      final confirmRequests = widget.harness.capturedRequests
          .where((r) => r.path.contains('vouchers/confirm'))
          .toList();
      _assert(
        confirmRequests.length == 1,
        '04',
        'Exactly ONE confirm request went out for the accepted sale '
        '(captured ${confirmRequests.length})',
      );
      final confirmBody = confirmRequests.single.body;
      _assert(
        confirmBody['voucher_id'] == activeVoucherId &&
            confirmBody['invoice_id'] == invoiceId &&
            confirmBody['terminal_id'] == _terminalId,
        '04',
        'The captured confirm body carries voucher_id/invoice_id/terminal_id '
        '(voucher $activeVoucherId, invoice $invoiceId)',
      );
      _assert(
        confirmBody['redemption_id'] == capturedRedemptionId,
        '04',
        'The captured confirm body carries redemption_id = '
        '${confirmBody['redemption_id']} — equal to the redemption_id the '
        'redeem call returned (#1180)',
      );
      final redeemRequests = widget.harness.capturedRequests
          .where((r) => r.path.contains('vouchers/redeem'))
          .toList();
      _assert(
        redeemRequests.length == 1 &&
            redeemRequests.single.body['code'] == activeCode,
        '04',
        'The captured redeem body carried the issued code ($activeCode)',
      );

      // ---- 05. Printed slip + unchanged DGI design ------------------------
      final newPrints = _newPrints;
      _assert(
        newPrints.length == 2,
        '05',
        'The commit printed exactly two documents: the DGI invoice and the '
        'complementary slip (got ${newPrints.length})',
      );
      final invoicePrint = newPrints[0];
      final slipPrint = newPrints[1];
      _log('E2E-924 SLIP_TEXT_BEGIN');
      for (final line in slipPrint.text.split('\n')) {
        _log('E2E-924 SLIP| $line');
      }
      _log('E2E-924 SLIP_TEXT_END');
      _log('E2E-924 INVOICE_TEXT_BEGIN');
      for (final line in invoicePrint.text.split('\n')) {
        _log('E2E-924 INV| $line');
      }
      _log('E2E-924 INVOICE_TEXT_END');
      _assert(
        invoicePrint.kind == 'invoice' && invoicePrint.isFiscal,
        '05',
        'The first print is the FISCAL DGI invoice document',
      );
      _assert(
        slipPrint.kind == 'document' && !slipPrint.isFiscal,
        '05',
        'The second print is a SEPARATE NON-FISCAL document '
        '(isFiscalDocument false, S11/S24)',
      );
      // S11/S12/D10: the slip is the point of the page — the banner, the
      // title, the code AS TEXT (no QR), the granted discount and the
      // invoice reference.
      _assert(
        slipPrint.text.contains('*** NO ES FACTURA ***'),
        '05',
        'The slip leads with the NO ES FACTURA banner',
      );
      _assert(
        slipPrint.text.contains('VALE DE DESCUENTO') &&
            slipPrint.text.contains('SIN VALIDEZ FISCAL'),
        '05',
        'The slip titles itself VALE DE DESCUENTO / SIN VALIDEZ FISCAL',
      );
      _assert(
        slipPrint.text.contains('Vale:') && slipPrint.text.contains(activeCode),
        '05',
        'The slip discloses the dash-grouped code AS TEXT: Vale: '
        '$activeCode (S12/D10: no QR command)',
      );
      _assert(
        slipPrint.text.contains('Descuento:') &&
            slipPrint.text.contains('24.00') &&
            slipPrint.text.contains('(20%)'),
        '05',
        'The slip shows the granted discount: C\$ 24.00 (20%)',
      );
      _assert(
        slipPrint.text.contains('Factura:') &&
            slipPrint.text.contains(invoiceNumber),
        '05',
        'The slip references the invoice it was redeemed in: $invoiceNumber '
        '(S11)',
      );
      _assert(
        slipPrint.text.contains('reutilizable') &&
            slipPrint.text.contains('validez fiscal'),
        '05',
        'The slip discloses that the vale is not reusable and has no fiscal '
        'validity (wrapped disclosure lines)',
      );
      _log('E2E-924 SLIP_TEXT_BEGIN');
      for (final line in slipPrint.text.split('\n')) {
        _log('E2E-924 SLIP| $line');
      }
      _log('E2E-924 SLIP_TEXT_END');
      // S24: the DGI invoice design is UNCHANGED — no banner, no vale lines.
      _assert(
        !invoicePrint.text.contains('NO ES FACTURA') &&
            !invoicePrint.text.contains('VALE DE DESCUENTO') &&
            !invoicePrint.text.contains('Vale:'),
        '05',
        'The fiscal DGI invoice document design is UNCHANGED: no NO ES '
        'FACTURA banner, no vale lines (S24/S13)',
      );
      _assert(
        invoicePrint.text.contains('Café S23 Vales') &&
            invoicePrint.text.contains('Agua Fresca'),
        '05',
        'The fiscal invoice still renders the issuer header and the sale '
        'lines as before',
      );
      _advancePrintCursor();

      // ---- 06. Rejected path: the uniform backend message (S22/D8) -------
      vm.clearCart();
      await _settle(200);
      await _tapText(_aguaProductName);
      _assert(
        vm.appliedVoucher == null && vm.voucherDiscount == 0.0,
        '06',
        'Fresh cart carries no voucher after clearCart',
      );
      await _applyVoucherCode('ZZZZ-E2E9-VOID');
      final rejectedError = await _pollUntil(
        '06',
        'the unknown code produced the backend rejection',
        () async => (vm.voucherError != null) ? vm.voucherError : null,
      );
      _assert(
        rejectedError == _uniformRejectMessage,
        '06',
        'The unknown code shows the BACKEND\'S uniform message VERBATIM: '
        '"$rejectedError" (S22/D8)',
      );
      _assert(
        _textOfKey(const Key('cart_voucher_error')) == _uniformRejectMessage,
        '06',
        'The real UI renders the uniform message in the voucher error slot',
      );
      _assert(
        vm.appliedVoucher == null && vm.voucherDiscount == 0.0,
        '06',
        'The rejected code applied NO discount (no descriptor, no state '
        'mutation)',
      );
      _assert(
        _hasText('Vale / cupón de evento'),
        '06',
        'The voucher entry is back: no vale held the cart',
      );
      _assert(
        _newPrints.isEmpty,
        '06',
        'No document was printed for a rejected code',
      );
      vm.clearCart();
      await _settle(200);

      // ---- 07. Offline path: REAL unreachable endpoint (S23) ------------- 
      await _tapKey(const Key('e2e_vm_toggle'));
      _assert(_offlineVmActive, '07', 'Harness switched to the offline VM');
      final vmOffline = widget.harness.vmOffline;
      await _tapText(_aguaProductName);
      _assert(
        vmOffline.cart.any((item) => item.productId == _aguaProductId),
        '07',
        'Offline VM cart loaded with the product',
      );
      _assert(
        (vmOffline.grossSubtotal - 120.0).abs() < 0.001,
        '07',
        'Offline VM cart gross subtotal is C\$ 120.00',
      );
      // A VALID, still-ACTIVE code — the failure is purely the transport.
      await _applyVoucherCode(offlineCode);
      final offlineError = await _pollUntil(
        '07',
        'the unreachable endpoint produced the honest offline message',
        () async =>
            (vmOffline.voucherError != null) ? vmOffline.voucherError : null,
      );
      _assert(
        offlineError == _offlineMessage,
        '07',
        'The unreachable endpoint shows the HONEST message verbatim: '
        '"$offlineError" (S23: never a false success)',
      );
      _assert(
        _textOfKey(const Key('cart_voucher_error')) == _offlineMessage,
        '07',
        'The real UI renders the honest offline message in the voucher '
        'error slot',
      );
      _assert(
        vmOffline.appliedVoucher == null && vmOffline.voucherDiscount == 0.0,
        '07',
        'The offline redeem applied NO voucher discount',
      );
      _assert(
        vmOffline.promoDiscounts == 0.0 &&
            !vmOffline.presentedPromotionCodes.contains(offlineCode),
        '07',
        'The failed redeem leaked nothing into the promotions path',
      );

      // The sale STILL COMPLETES with no voucher discount (S23).
      final offlineBeforeIds = (await widget.harness.db.database
              .rawQuery('SELECT id FROM invoices'))
          .map((r) => r['id'] as String)
          .toSet();
      await vmOffline.processSale([PaymentMethod.cash]);
      await _settle(400);
      final offlineRow = await _pollUntil(
        '07',
        'the offline sale committed a new invoice row',
        () => _newInvoiceRow(offlineBeforeIds),
      );
      _assert(
        (offlineRow!['number'] as String).isNotEmpty &&
            offlineRow['number'] != 'PENDING',
        '07',
        'The offline sale committed with a REAL DGI number '
        '(${offlineRow['number']}) — the sale continues without the vale',
      );
      _assert(
        offlineRow['voucher_code'] == null &&
            offlineRow['voucher_id'] == null &&
            offlineRow['voucher_redemption_id'] == null,
        '07',
        'The offline invoice carries NO voucher fields (null, never '
        'fabricated)',
      );
      final offlinePrints = _newPrints;
      _assert(
        offlinePrints.length == 1,
        '07',
        'The offline sale printed exactly ONE document — NO voucher slip '
        '(got ${offlinePrints.length})',
      );
      _assert(
        offlinePrints[0].kind == 'invoice' &&
            offlinePrints[0].isFiscal &&
            !offlinePrints[0].text.contains('NO ES FACTURA'),
        '07',
        'The only print is the unchanged fiscal DGI invoice (no slip, S24)',
      );
      _advancePrintCursor();

      // Zero false success on the backend: the failed redeem never touched
      // the ledger — the code still holds ONLY its ISSUED row and stays
      // ACTIVE.
      final offlineLedger = await _voucherLedger(offlineVoucherId);
      _assert(
        offlineLedger.isNotEmpty &&
            offlineLedger.every((row) => row['type'] == 'ISSUED'),
        '07',
        'The backend ledger for the untouched code holds ONLY the ISSUED row '
        '(no RESERVED/REDEEMED: zero false success, S23)',
      );
      final activeList = await widget.harness.dio.get<Map<String, dynamic>>(
        'vouchers',
        queryParameters: <String, dynamic>{
          'status': 'ACTIVE',
          'template_id': _templateId,
        },
      );
      final activeItems = (activeList.data?['data'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .toList(growable: false) ??
          const <Map<String, dynamic>>[];
      _assert(
        activeItems.any((v) => v['code'] == offlineCode),
        '07',
        'The code is still ACTIVE on the backend (GET /vouchers?status=ACTIVE) '
        '— the voucher was never consumed (S23)',
      );

      // ---- 08. Rejected confirm retention (issue #1180, D14) -------------
      // The accepted sale left the voucher REDEEMED with invoice #1. A
      // confirm row for the SAME voucher with a DIFFERENT invoice id is the
      // real double-confirmation the backend must refuse — and the REAL
      // outbox must keep the row (sync_status='rejected') for operator
      // reconciliation instead of silently deleting it, and never retry it.
      final conflictingInvoiceId = const Uuid().v4();
      final conflictRowId = const Uuid().v4();
      await widget.harness.db.voucherConfirmOutboxDao.insertConfirm(
        VoucherConfirmOutboxEntity(
          id: conflictRowId,
          voucherId: activeVoucherId,
          voucherCode: activeCode,
          voucherRedemptionId: capturedRedemptionId,
          invoiceId: conflictingInvoiceId,
          terminalId: _terminalId,
          createdAt: DateTime.now().millisecondsSinceEpoch,
          syncStatus: 'pending',
          attempts: 0,
        ),
      );
      final confirmsBeforeDrain = widget.harness.capturedRequests
          .where((r) => r.path.contains('vouchers/confirm'))
          .length;
      await widget.harness.outbox.drainPending();
      final confirmRequestsAfterDrain = widget.harness.capturedRequests
          .where((r) => r.path.contains('vouchers/confirm'))
          .toList();
      _assert(
        confirmRequestsAfterDrain.length == confirmsBeforeDrain + 1,
        '08',
        'The drain sent exactly ONE new confirm request for the conflicting '
        'row (captured ${confirmRequestsAfterDrain.length} total)',
      );
      final conflictBody = confirmRequestsAfterDrain.last.body;
      _assert(
        conflictBody['voucher_id'] == activeVoucherId &&
            conflictBody['invoice_id'] == conflictingInvoiceId &&
            conflictBody['redemption_id'] == capturedRedemptionId,
        '08',
        'The conflicting confirm body carried the SAME voucher + redemption_id '
        'with the DIFFERENT invoice id ($conflictingInvoiceId)',
      );
      _assert(
        conflictBody['invoice_id'] != invoiceId,
        '08',
        'The conflicting invoice id differs from the committed invoice '
        '($invoiceId) — the backend MUST refuse it',
      );
      final conflictRow = await _pollUntil(
        '08',
        'the real outbox marked the conflicting row rejected',
        () async {
          final rows = await widget.harness.db.database.rawQuery(
            'SELECT sync_status, attempts FROM voucher_confirm_outbox '
            'WHERE id = ?',
            [conflictRowId],
          );
          if (rows.isEmpty) return null;
          final status = rows.single['sync_status'] as String;
          return status == 'rejected' ? rows.single : null;
        },
      );
      _assert(
        conflictRow!['attempts'] == 1,
        '08',
        'The retained row carries the incremented attempts counter '
        '(attempts = ${conflictRow['attempts']})',
      );
      final rejectedConfirms =
          await widget.harness.db.voucherConfirmOutboxDao.getRejectedConfirms();
      _assert(
        rejectedConfirms.length == 1 &&
            rejectedConfirms.single.id == conflictRowId &&
            rejectedConfirms.single.invoiceId == conflictingInvoiceId,
        '08',
        'getRejectedConfirms() lists exactly the conflicting row '
        '(invoice $conflictingInvoiceId)',
      );
      _assert(
        (await widget.harness.outbox.countRejected()) == 1,
        '08',
        'countRejected() reads 1 — the outbox preserved the row for '
        'reconciliation (#1180: no silent delete)',
      );
      // Second drain: rejected rows are NEVER retried — no new confirm
      // request goes out and the row stays rejected.
      await widget.harness.outbox.drainPending();
      final confirmRequestsAfterSecondDrain = widget.harness.capturedRequests
          .where((r) => r.path.contains('vouchers/confirm'))
          .length;
      _assert(
        confirmRequestsAfterSecondDrain == confirmRequestsAfterDrain.length,
        '08',
        'The second drain sent NOTHING for the rejected row (confirm '
        'requests still ${confirmRequestsAfterSecondDrain})',
      );
      final stillRejected = await widget.harness.db.database.rawQuery(
        'SELECT sync_status FROM voucher_confirm_outbox WHERE id = ?',
        [conflictRowId],
      );
      _assert(
        stillRejected.single['sync_status'] == 'rejected',
        '08',
        'The row STAYS rejected after the second drain (no re-queue)',
      );
      _assert(
        (await widget.harness.outbox.countRejected()) == 1,
        '08',
        'countRejected() still reads 1 after the second drain',
      );

      // ---- 99. Reset + result --------------------------------------------
      _assert(_capturedErrors.isEmpty, '99', 'Zero FlutterErrors captured');
      _assert(
        assertCount >= 35,
        '99',
        'Device run produced $assertCount real assertions across the '
        'online/rejected/offline paths',
      );

      debugPrint(
        '[E2E-924][RESET] in-memory Floor database closed with the process; '
        'the device persistent database was never opened by this harness; '
        'test invoices live only in the ephemeral runner process. The rig '
        'template $runTag and its 3 emitted codes are permanent ledger rows '
        '(append-only by design).',
      );
      if (mounted) {
        setState(() => _status = 'ALL_PASSED');
      }
      debugPrint(
        '[E2E-924][RESULT] ALL_PASSED ($assertCount assertions)',
      );
    } catch (e, st) {
      debugPrint('[E2E-924][FAIL] $e\n$st');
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
    final harness = widget.harness;
    final vm = _offlineVmActive ? harness.vmOffline : harness.vmOnline;
    return MaterialApp(
      theme: ThemeData.light(useMaterial3: true),
      home: Scaffold(
        appBar: AppBar(
          title: Text('E2E #924 Tap: $_status'),
          actions: [
            TextButton(
              key: const Key('e2e_vm_toggle'),
              onPressed: () => setState(() => _offlineVmActive = !_offlineVmActive),
              child: Text(_offlineVmActive ? 'VM: offline' : 'VM: online'),
            ),
          ],
        ),
        body: ChangeNotifierProvider<SaleViewModel>.value(
          value: vm,
          child: Consumer<SaleViewModel>(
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
      ),
    );
  }
}
