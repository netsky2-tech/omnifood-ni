import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import '../../../../data/adapters/printer/ipos_printer_adapter.dart';
import '../../../../data/adapters/printer/sunmi_printer_adapter.dart';
import '../../../../data/adapters/printer/transports/bluetooth_esc_pos_transport.dart';
import '../../../../data/services/company_logo_adoption_service.dart';
import '../../../../domain/models/printer/esc_pos_code_page.dart';
import '../../../../domain/models/config/printer_config.dart';
import '../../../../domain/models/config/tax_regime.dart';
import '../../../../domain/models/sales/cashier_session.dart';
import '../../../../domain/models/sales/invoice.dart';
import '../../../../domain/models/sales/invoice_item.dart';
import '../../../../domain/models/sales/payment.dart';
import '../../../../domain/ports/printer_port.dart';
import '../../../../domain/services/config/printer_config_service.dart';
import '../../../../domain/services/printer/printer_resolver.dart';
import '../../../../domain/services/printer/thermal_logo_processor.dart';

typedef DriverHardwareProbe = Future<bool> Function(
  PrinterDriverType driverType,
);

class HardwareSettingsViewModel extends ChangeNotifier {
  final PrinterConfigService _configService;
  final PrinterPort? _injectedPrinterPort;
  final CompanyLogoAdoptionService? _companyLogoAdoption;
  final DriverHardwareProbe? _driverHardwareProbe;
  late PrinterPort _printerPort;

  PrinterConfig _config = const PrinterConfig();
  PrinterStatus _printerStatus = PrinterStatus.ready;
  bool _isLoading = false;
  bool _isTesting = false;
  String? _statusMessage;
  bool? _selectedDriverHardwareCompatible;
  int _probeSeq = 0;

  /// Whether the operator has deliberately confirmed a printer profile
  /// (driver + paper width) on this terminal (L1-08b).
  bool _isProfileConfigured = false;

  /// Pending selections while the profile is unconfigured. They are NOT
  /// persisted until [confirmPrinterProfile] is called.
  PrinterDriverType? _pendingDriverType;
  int? _pendingPaperWidth;

  /// Company identity parity P4 (S7/L4): the sha256 REFERENCE of the
  /// company logo the cloud holds, read from the latest stored fiscal
  /// snapshot. Null means "the company has no cloud logo (or it cannot be
  /// read)" — and then the adoption affordance NEVER appears and NOTHING is
  /// written: inert by default.
  String? _cloudLogoSha256;

  List<BluetoothPrinterDevice> _bluetoothDevices = const [];
  bool _isLoadingBluetoothDevices = false;
  String? _bluetoothMessage;

  HardwareSettingsViewModel({
    required PrinterConfigService configService,
    PrinterPort? printerPort,
    CompanyLogoAdoptionService? companyLogoAdoption,
    DriverHardwareProbe? driverHardwareProbe,
  })  : _configService = configService,
        _injectedPrinterPort = printerPort,
        _companyLogoAdoption = companyLogoAdoption,
        _driverHardwareProbe = driverHardwareProbe,
        _printerPort =
            printerPort ?? PrinterResolver.resolve(const PrinterConfig()) {
    loadConfig();
  }

  PrinterConfig get config => _config;
  PrinterStatus get printerStatus => _printerStatus;
  PrinterPort get printerPort => _printerPort;
  bool get isLoading => _isLoading;
  bool get isTesting => _isTesting;
  String? get statusMessage => _statusMessage;
  bool get isProfileConfigured => _isProfileConfigured;

  /// The cloud logo's sha256 REFERENCE from the latest fiscal snapshot, or
  /// null when the company has no cloud logo. Read-only fact; never written
  /// to `printer_logo_*` by itself (S7).
  String? get cloudLogoSha256 => _cloudLogoSha256;

  /// Whether the "adopt the company logo" affordance may be offered: the
  /// adoption service must be wired AND the company must have a cloud logo.
  /// A terminal without a wired adoption service (unwired build) or without
  /// a cloud logo shows nothing new and prints exactly what it printed
  /// before this feature existed.
  bool get canAdoptCompanyLogo =>
      _companyLogoAdoption != null && _cloudLogoSha256 != null;

  List<BluetoothPrinterDevice> get bluetoothDevices => _bluetoothDevices;
  bool get isLoadingBluetoothDevices => _isLoadingBluetoothDevices;
  String? get bluetoothMessage => _bluetoothMessage;
  PrinterDriverType? get pendingDriverType => _pendingDriverType;
  int? get pendingPaperWidth => _pendingPaperWidth;
  bool get canConfirmPrinterProfile =>
      _pendingDriverType != null && _pendingPaperWidth != null;

  bool? get isSelectedDriverHardwareCompatible =>
      _selectedDriverHardwareCompatible;

  PrinterDriverType? get _effectiveSelectedDriver =>
      _isProfileConfigured ? _config.driverType : _pendingDriverType;

  /// Issue #1057: explicit, honest warning when the operator selects a
  /// manufacturer-specific driver (`iPosQ80` / `sunmiV2s`) on hardware that
  /// does not expose its native printing service.
  String? get selectedDriverCompatibilityWarning {
    if (_selectedDriverHardwareCompatible != false) return null;
    switch (_effectiveSelectedDriver) {
      case PrinterDriverType.iPosQ80:
        return 'El perfil Q80/iPOS requiere el servicio de impresión integrado de terminales MIRAY/iPOS (Nyx), que no está disponible en este dispositivo. No podrás imprimir ni activar con este perfil aquí; si operás desde teléfono/tablet BYOD sin impresora integrada, seleccioná "Sin impresora".';
      case PrinterDriverType.sunmiV2s:
        return 'El perfil Sunmi V2s requiere hardware integrado Sunmi OS, que no está disponible en este dispositivo. No podrás imprimir ni activar con este perfil aquí; si operás desde teléfono/tablet BYOD sin impresora integrada, seleccioná "Sin impresora".';
      default:
        return null;
    }
  }

  Future<void> loadConfig() async {
    _isLoading = true;
    notifyListeners();

    try {
      _config = await _configService.getPrinterConfig();
      _isProfileConfigured = await _configService.isPrinterProfileConfigured();
      _pendingDriverType = null;
      _pendingPaperWidth = null;
      _bluetoothDevices = const [];
      _bluetoothMessage = null;
      await _refreshCloudLogoReference();
      _resolvePrinterPort();
      await refreshHardwareStatus();
      await _probeSelectedDriverCompatibility(
        _isProfileConfigured ? _config.driverType : null,
      );
    } catch (e) {
      _statusMessage = 'Error al cargar configuración: $e';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// Company identity parity P4: re-reads the cloud logo REFERENCE from the
  /// stored fiscal snapshot. Read-only; a failed read keeps the previous
  /// value and never blocks the screen (absence looks like absence, S3).
  Future<void> _refreshCloudLogoReference() async {
    final adoption = _companyLogoAdoption;
    if (adoption == null) return;
    try {
      _cloudLogoSha256 = await adoption.readCloudLogoSha256();
    } catch (_) {
      // Keep the previously loaded reference; the affordance simply stays
      // as it was. Nothing is written either way.
    }
  }

  /// Explicit human adoption (L4): fetch the cloud original, verify it,
  /// derive the thermal raster with the existing processor, and persist ONLY
  /// the raster — the operator's width/height/enabled tuning is untouched.
  /// Any failure leaves the previous local raster byte-identical (S7).
  Future<bool> adoptCompanyLogo() async {
    final adoption = _companyLogoAdoption;
    if (adoption == null) return false;
    _isLoading = true;
    _statusMessage = null;
    notifyListeners();

    try {
      final result = await adoption.adoptCompanyLogo();
      if (result.success) {
        // Reload so the screen shows the adopted raster from the source of
        // truth; width/height/enabled come back exactly as the operator had
        // them (adoption never touched those keys).
        await loadConfig();
        _statusMessage =
            'Logo de la empresa aplicado. El ancho, alto y habilitado locales se conservaron.';
        return true;
      } else {
        _statusMessage = result.errorMessage;
        _cloudLogoSha256 = await adoption.readCloudLogoSha256();
        return false;
      }
    } catch (e) {
      _statusMessage = 'Error al aplicar el logo de la empresa: $e';
      return false;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> refreshHardwareStatus() async {
    try {
      _printerStatus = await _printerPort.checkStatus();
    } catch (e) {
      _printerStatus = PrinterStatus.error;
    }
    notifyListeners();
  }

  /// Pending (unpersisted) selection of the driver while the profile is
  /// unconfigured. Used only by the unconfigured-profile confirmation flow.
  void selectDriverType(PrinterDriverType driverType) {
    _pendingDriverType = driverType;
    notifyListeners();
    _probeSelectedDriverCompatibility(driverType);
  }

  /// Pending (unpersisted) selection of the paper width while the profile is
  /// unconfigured. Used only by the unconfigured-profile confirmation flow.
  void selectPaperWidth(int width) {
    _pendingPaperWidth = width;
    notifyListeners();
  }

  /// Deliberately confirms the pending driver and paper width selections as
  /// this terminal's printer profile, then reloads the configuration and the
  /// configured state (L1-08b).
  Future<void> confirmPrinterProfile() async {
    final driverType = _pendingDriverType;
    final paperWidthMm = _pendingPaperWidth;
    if (driverType == null || paperWidthMm == null) return;

    await _configService.confirmPrinterProfile(
      driverType: driverType,
      paperWidthMm: paperWidthMm,
    );
    await loadConfig();
  }

  Future<void> setDriverType(PrinterDriverType driverType) async {
    _config = _config.copyWith(driverType: driverType);
    _resolvePrinterPort();
    await _configService.savePrinterConfig(_config);
    await refreshHardwareStatus();
    await _probeSelectedDriverCompatibility(driverType);
    notifyListeners();
  }

  Future<void> setCodePage(EscPosCodePage page) async {
    if (_config.codePage == page.wireValue) return;
    _config = _config.copyWith(codePage: page.wireValue);
    _resolvePrinterPort();
    await _configService.savePrinterConfig(_config);
    notifyListeners();
  }

  Future<void> updateNetworkConfig({
    required String ip,
    required int port,
  }) async {
    final trimmedIp = ip.trim();
    final normalizedPort = port > 0 && port <= 65535 ? port : 9100;
    _config = _config.copyWith(
      networkIp: trimmedIp.isEmpty ? null : trimmedIp,
      networkPort: normalizedPort,
    );
    _resolvePrinterPort();
    await _configService.savePrinterConfig(_config);
    await refreshHardwareStatus();
    notifyListeners();
  }

  Future<void> loadBluetoothDevices() async {
    _isLoadingBluetoothDevices = true;
    _bluetoothMessage = null;
    notifyListeners();

    try {
      final granted = await BluetoothEscPosTransport.requestPermissions();
      if (!granted) {
        _bluetoothDevices = const [];
        _bluetoothMessage =
            'Permiso de Bluetooth denegado. Conceda el permiso en Ajustes de Android.';
        return;
      }

      final devices = await BluetoothEscPosTransport.pairedDevices();
      _bluetoothDevices = devices;
      if (devices.isEmpty) {
        _bluetoothMessage =
            'No hay impresoras Bluetooth emparejadas. Empareje una en Ajustes de Android.';
      }
    } on MissingPluginException {
      _bluetoothDevices = const [];
      _bluetoothMessage =
          'La búsqueda Bluetooth solo está disponible en Android.';
    } on PlatformException catch (error) {
      _bluetoothDevices = const [];
      _bluetoothMessage =
          error.message ?? 'No se pudieron leer las impresoras emparejadas.';
    } catch (error) {
      _bluetoothDevices = const [];
      _bluetoothMessage = 'Error al buscar impresoras Bluetooth: $error';
    } finally {
      _isLoadingBluetoothDevices = false;
      notifyListeners();
    }
  }

  Future<void> setBluetoothDevice(BluetoothPrinterDevice device) async {
    _config = _config.copyWith(
      driverType: PrinterDriverType.escPosBluetooth,
      bluetoothAddress: device.address,
      bluetoothDeviceName: device.name,
    );
    _resolvePrinterPort();
    await _configService.savePrinterConfig(_config);
    await refreshHardwareStatus();
    notifyListeners();
  }

  Future<void> clearBluetoothDevice() async {
    _config = _config.copyWith(
      bluetoothAddress: null,
      bluetoothDeviceName: null,
    );
    _resolvePrinterPort();
    await _configService.savePrinterConfig(_config);
    await refreshHardwareStatus();
    notifyListeners();
  }

  void _resolvePrinterPort() {
    if (_injectedPrinterPort == null) {
      _printerPort = PrinterResolver.resolve(_config);
    }
  }

  Future<void> _probeSelectedDriverCompatibility(
    PrinterDriverType? driverType,
  ) async {
    final seq = ++_probeSeq;
    if (driverType == null ||
        (driverType != PrinterDriverType.iPosQ80 &&
            driverType != PrinterDriverType.sunmiV2s)) {
      _selectedDriverHardwareCompatible = null;
      notifyListeners();
      return;
    }

    bool compatible;
    try {
      compatible = await (_driverHardwareProbe ?? _defaultDriverHardwareProbe)(
        driverType,
      );
    } catch (_) {
      compatible = false;
    }

    if (seq != _probeSeq) return;
    _selectedDriverHardwareCompatible = compatible;
    notifyListeners();
  }

  Future<bool> _defaultDriverHardwareProbe(
    PrinterDriverType driverType,
  ) async {
    if (_injectedPrinterPort != null) {
      return true;
    }
    if (driverType == PrinterDriverType.mock ||
        driverType == PrinterDriverType.none) {
      return true;
    }
    final port = PrinterResolver.resolve(PrinterConfig(driverType: driverType));
    final status = await port.checkStatus();
    if (port is IPosPrinterAdapter) {
      return port.isHardwareDetected &&
          status != PrinterStatus.offline &&
          status != PrinterStatus.error;
    }
    if (port is SunmiPrinterAdapter) {
      return port.isHardwareDetected &&
          status != PrinterStatus.offline &&
          status != PrinterStatus.error;
    }
    return status != PrinterStatus.offline && status != PrinterStatus.error;
  }

  Future<void> toggleAutoPrintInvoice(bool value) async {
    _config = _config.copyWith(autoPrintInvoice: value);
    await _configService.savePrinterConfig(_config);
    notifyListeners();
  }

  Future<void> toggleAutoPrintKitchen(bool value) async {
    _config = _config.copyWith(autoPrintKitchen: value);
    await _configService.savePrinterConfig(_config);
    notifyListeners();
  }

  Future<void> toggleOpenDrawerOnCash(bool value) async {
    _config = _config.copyWith(openDrawerOnCash: value);
    await _configService.savePrinterConfig(_config);
    notifyListeners();
  }

  Future<void> setPaperWidth(int width) async {
    _config = _config.copyWith(paperWidthMm: width);
    await _configService.savePrinterConfig(_config);
    notifyListeners();
  }

  Future<void> toggleLogoEnabled(bool value) async {
    _config = _config.copyWith(isLogoEnabled: value);
    await _configService.savePrinterConfig(_config);
    notifyListeners();
  }

  Future<String?> uploadAndProcessLogo(Uint8List pngBytes) async {
    _isLoading = true;
    _statusMessage = null;
    notifyListeners();

    try {
      final result = await ThermalLogoProcessor.processPngBytes(
        pngBytes,
        maxWidth: ThermalLogoProcessor.maxThermalWidth58mm,
        applyDithering: true,
      );

      if (!result.isValid) {
        _statusMessage = result.errorMessage;
        return result.errorMessage;
      }

      final base64String =
          result.base64Png ?? base64Encode(result.raw1BitBitmap!);

      _config = _config.copyWith(
        logoBase64: base64String,
        logoWidth: result.width,
        logoHeight: result.height,
        isLogoEnabled: true,
      );

      await _configService.savePrinterConfig(_config);
      _statusMessage =
          'Logo procesado (${result.width}x${result.height} px) guardado correctamente.';
      return null;
    } catch (e) {
      _statusMessage = 'Error al procesar logo: $e';
      return e.toString();
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> removeLogo() async {
    _config = _config.copyWith(
      logoBase64: null,
      logoWidth: null,
      logoHeight: null,
      isLogoEnabled: false,
    );
    await _configService.savePrinterConfig(_config);
    _statusMessage = 'Logo eliminado de la configuración.';
    notifyListeners();
  }

  /// #76: re-reads ONLY the fiscal regime from the source of truth
  /// (`local_configs['tax_regime']` via [PrinterConfigService.getTaxRegime])
  /// and notifies listeners. The regime can change outside this screen
  /// (Business Profile), so the preview and the test print must read the
  /// current value at the moment they run — never the snapshot taken at
  /// [loadConfig] time. Printer hardware settings (driver/port/width/
  /// auto-print) stay on their cached path; the full config is never rebuilt
  /// here.
  Future<void> refreshTaxRegime() async {
    try {
      final freshRegime = await _configService.getTaxRegime();
      if (freshRegime != null && _config.taxRegime != freshRegime) {
        _config = _config.copyWith(taxRegime: freshRegime);
        notifyListeners();
      }
    } catch (_) {
      // A failed re-read keeps the snapshot value; the preview / test print
      // surfaces the missing-regime error downstream exactly as before.
    }
  }

  Future<bool> testPrintReceipt() async {
    _isTesting = true;
    _statusMessage = null;
    notifyListeners();

    try {
      // #76 / D-17: read the regime fresh from the source of truth so the
      // paper shows the same regime the preview just showed — both paths
      // re-read at the moment they run, never the load-time snapshot.
      await refreshTaxRegime();
      // B2e D-3: the diagnostic ticket must derive its sample fiscal amounts
      // from the configured regime — a Cuota Fija device never prints a test
      // ticket carrying an invented 15% IVA.
      final taxRegime = TaxRegime.fromString(_config.taxRegime);
      if (taxRegime == null) {
        _statusMessage =
            'Empresa sin régimen fiscal DGI configurado. Configure Información de Empresa antes de probar impresión.';
        _isTesting = false;
        notifyListeners();
        return false;
      }
      final isCuotaFija = taxRegime.isCuotaFija;
      final sampleTaxRate = isCuotaFija ? 0.0 : 0.15;
      final sampleTaxAmount = isCuotaFija ? 0.0 : 15.0;
      final sampleNet = 100.0;
      final sampleTotal = sampleNet + sampleTaxAmount;

      final sampleInvoice = Invoice(
        id: 'test-print-id',
        number: '001-001-01-00000000',
        createdAt: DateTime.now(),
        userId: 'admin',
        subtotal: sampleNet,
        totalTax: sampleTaxAmount,
        total: sampleTotal,
        commercialRate: 36.50,
        bcnOfficialRate: 36.6241,
        totalUsd: 3.15,
        terminalId: 'TEST-POS',
      );

      final sampleItems = [
        InvoiceItem(
          id: 'test-item-1',
          invoiceId: 'test-print-id',
          productId: 'prod-test',
          productName: 'TICKET DE PRUEBA HARDWARE',
          quantity: 1,
          unitPrice: sampleNet,
          originalTaxRate: sampleTaxRate,
          appliedTaxRate: sampleTaxRate,
          taxAmount: sampleTaxAmount,
          total: sampleTotal,
        ),
      ];

      final samplePayments = [
        Payment(
          id: 'pay-test-1',
          invoiceId: 'test-print-id',
          method: PaymentMethod.cash,
          amount: sampleTotal,
        ),
      ];

      List<int>? logoRasterBytes;
      if (_config.isLogoEnabled && _config.logoBase64 != null) {
        try {
          final rawBytes = base64Decode(_config.logoBase64!);
          if (ThermalLogoProcessor.isPng(rawBytes)) {
            logoRasterBytes = rawBytes;
          } else if (_config.logoWidth != null && _config.logoHeight != null) {
            logoRasterBytes = ThermalLogoProcessor.buildEscPosRasterFrom1Bit(
              raw1BitBitmap: rawBytes,
              width: _config.logoWidth!,
              height: _config.logoHeight!,
            );
          } else {
            logoRasterBytes = rawBytes;
          }
        } catch (_) {}
      }

      // Preview only (never a fiscal document): use the locally persisted issuer
      // RUC so the operator validates the real fiscal identity and layout. Never
      // substitute the decorative header field nor a fabricated identifier: with
      // nothing configured the preview simply omits the RUC line.
      final previewRuc = _config.fiscalRuc;

      // NHILOS §45.1: the test print shows the REAL Caja line so the
      // operator validates the tag that will appear on live tickets.
      String? cajaLabel;
      try {
        cajaLabel = await _configService.getCajaLabel();
      } catch (_) {
        cajaLabel = null;
      }

      final result = await _printerPort.printInvoice(
        sampleInvoice,
        items: sampleItems,
        payments: samplePayments,
        cajaLabel: cajaLabel,
        businessName: _config.headerBusinessName,
        legalName: _config.headerLegalName,
        ruc: previewRuc,
        address: _config.headerAddress,
        phone: _config.headerPhone,
        logoRasterBytes: logoRasterBytes,
        taxRegime: taxRegime,
        isTaxExempt: false,
        paperWidthMm: _config.paperWidthMm,
      );

      if (result.isSuccess) {
        _statusMessage = 'Impresión de prueba enviada exitosamente';
        _isTesting = false;
        notifyListeners();
        return true;
      } else {
        _statusMessage = result.message ?? 'Fallo en la impresión de prueba';
        _isTesting = false;
        notifyListeners();
        return false;
      }
    } catch (e) {
      _statusMessage = 'Error al imprimir: $e';
      _isTesting = false;
      notifyListeners();
      return false;
    }
  }

  Future<bool> testOpenDrawer() async {
    _isTesting = true;
    notifyListeners();

    try {
      final result = await _printerPort.openCashDrawer();
      if (result.isSuccess) {
        // The adapter states what it can actually confirm: on a generic ESC/POS
        // transport a pulse was written, not that a drawer opened.
        _statusMessage =
            result.message ?? 'Pulso de apertura de gaveta enviado';
        _isTesting = false;
        notifyListeners();
        return true;
      } else {
        _statusMessage = result.message ?? 'No se pudo abrir la gaveta';
        _isTesting = false;
        notifyListeners();
        return false;
      }
    } catch (e) {
      _statusMessage = 'Error al activar gaveta: $e';
      _isTesting = false;
      notifyListeners();
      return false;
    }
  }

}
