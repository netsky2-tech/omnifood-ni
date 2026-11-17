import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/adapters/printer/esc_pos_printer_adapter.dart';
import 'package:pos_app/domain/models/config/printer_config.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/printer/receipt_document.dart';
import 'package:pos_app/domain/ports/esc_pos_transport.dart';
import 'package:pos_app/domain/ports/printer_port.dart';
import 'package:pos_app/domain/models/sales/cashier_session.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';

class _FakeTransport implements EscPosTransport {
  _FakeTransport({
    this.reachable = true,
    this.sendError,
    this.reachabilityError,
  });

  final bool reachable;
  final EscPosTransportException? sendError;
  final Object? reachabilityError;
  final List<List<int>> sends = [];
  int disposeCalls = 0;

  @override
  Future<void> send(List<int> bytes) async {
    if (sendError != null) throw sendError!;
    sends.add(List<int>.from(bytes));
  }

  @override
  Future<bool> isReachable() async {
    if (reachabilityError != null) throw reachabilityError!;
    return reachable;
  }

  @override
  Future<void> dispose() async {
    disposeCalls++;
  }
}

/// Scans [haystack] for the exact byte subsequence [needle].
///
/// `contains` cannot assert a multi-byte escape: byte values such as 0x74
/// also appear as plain ASCII text ('t'), so an ESC t n selection must be
/// located as the three-byte command sequence, never as a lone byte.
bool _containsSubsequence(List<int> haystack, List<int> needle) {
  for (var i = 0; i <= haystack.length - needle.length; i++) {
    var match = true;
    for (var j = 0; j < needle.length; j++) {
      if (haystack[i + j] != needle[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

void main() {
  group('EscPosPrinterAdapter', () {
    test('checkStatus maps a reachable transport to ready', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );

      expect(await adapter.checkStatus(), PrinterStatus.ready);
    });

    test('checkStatus maps an unreachable transport to offline', () async {
      final adapter = EscPosPrinterAdapter(
        transport: _FakeTransport(reachable: false),
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );

      expect(await adapter.checkStatus(), PrinterStatus.offline);
    });

    test('checkStatus maps a transport crash to error', () async {
      final adapter = EscPosPrinterAdapter(
        transport: _FakeTransport(reachabilityError: StateError('boom')),
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );

      expect(await adapter.checkStatus(), PrinterStatus.error);
    });

    test('printRawEscPos forwards the exact bytes', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );

      final result = await adapter.printRawEscPos(const [0x1B, 0x40]);

      expect(result.isSuccess, isTrue);
      expect(transport.sends, [
        [0x1B, 0x40],
      ]);
    });

    test('openCashDrawer sends an ESC/POS drawer kick', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );

      final result = await adapter.openCashDrawer();

      expect(result.isSuccess, isTrue);
      expect(transport.sends.single, containsAllInOrder(const [0x1B, 0x70]));
    });

    test(
      'openCashDrawer success reports the pulse, never a confirmed drawer',
      () async {
        final adapter = EscPosPrinterAdapter(
          transport: _FakeTransport(),
          config: const PrinterConfig(
            driverType: PrinterDriverType.escPosBluetooth,
            bluetoothAddress: 'AA:BB',
          ),
        );

        final result = await adapter.openCashDrawer();

        expect(result.isSuccess, isTrue);
        expect(result.message, kEscPosDrawerPulseSentMessage);
        expect(result.message, contains('no confirma'));
        expect(result.message, isNot(contains('Gaveta abierta')));
      },
    );

    test('honors config.copies for the receipt document', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosBluetooth,
          copies: 2,
        ),
      );
      final document = ReceiptDocument(
        businessName: 'NHILOS',
        taxRegime: TaxRegime.regimenGeneral,
        documentTitle: 'FACTURA',
        documentNumber: '001-001-01-00000001',
        date: DateTime(2026, 1, 1),
        lines: const [],
        subtotal: 0,
        totalTax: 0,
        total: 0,
        totalUsd: 0,
        isFiscalDocument: false,
      );

      final result = await adapter.printReceiptDocument(document);

      expect(result.isSuccess, isTrue);
      expect(transport.sends, hasLength(2));
      expect(transport.sends.first, transport.sends.last);
    });

    test(
      'maps an offline transport failure without claiming success',
      () async {
        final adapter = EscPosPrinterAdapter(
          transport: _FakeTransport(
            sendError: const EscPosTransportException(
              'No se pudo conectar.',
              isOffline: true,
            ),
          ),
          config: const PrinterConfig(
            driverType: PrinterDriverType.escPosNetwork,
          ),
        );

        final result = await adapter.printRawEscPos(const [0x1B, 0x40]);

        expect(result.isSuccess, isFalse);
        expect(result.status, PrinterStatus.offline);
        expect(result.message, 'No se pudo conectar.');
      },
    );

    test('maps an unexpected transport failure to error', () async {
      final adapter = EscPosPrinterAdapter(
        transport: _FakeTransport(
          sendError: const EscPosTransportException(
            'Respuesta inválida.',
            isOffline: false,
          ),
        ),
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );

      final result = await adapter.printRawEscPos(const [0x1B, 0x40]);

      expect(result.isSuccess, isFalse);
      expect(result.status, PrinterStatus.error);
      expect(result.message, 'Respuesta inválida.');
    });
  });

  group('EscPosPrinterAdapter — generic ESC/POS profile (#983)', () {
    ReceiptDocument nonFiscalTestPage() => ReceiptDocument.nonFiscalTestPage(
          businessName: 'NHILOS',
          taxRegime: TaxRegime.regimenGeneral,
          date: DateTime(2026, 1, 1),
        );

    test('selects the CP850 code page (ESC t 2) and encodes ñ as 0xA4', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
          codePage: 'CP850',
        ),
      );

      final result = await adapter.printReceiptDocument(
        nonFiscalTestPage(),
        paperWidthMm: 58,
      );

      expect(result.isSuccess, isTrue);
      final bytes = transport.sends.single;
      expect(
        bytes.sublist(0, 7),
        const [0x1B, 0x40, 0x1C, 0x2E, 0x1B, 0x74, 0x02],
        reason: 'ESC @, FS . (cancel double-byte mode), ESC t 2 (CP850)',
      );
      expect(
        _containsSubsequence(bytes, const [0xA5, 0xA4]),
        isTrue,
        reason: 'the test-page Ññ must be encoded through CP850 (0xA5 0xA4)',
      );
      expect(
        bytes.contains(0xF1),
        isFalse,
        reason: '0xF1 is the Latin-1 ñ byte; under CP850 it must be re-encoded',
      );
    });

    test('selects the default CP850 code page (ESC t 2) when unset', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );

      final result = await adapter.printReceiptDocument(
        nonFiscalTestPage(),
        paperWidthMm: 58,
      );

      expect(result.isSuccess, isTrue);
      final bytes = transport.sends.single;
      expect(
        bytes.sublist(0, 7),
        const [0x1B, 0x40, 0x1C, 0x2E, 0x1B, 0x74, 0x02],
        reason: 'an unset profile must select CP850, the class-safe table',
      );
    });

    test('paper width governs the printable columns: 58mm wraps at 32, 80mm at 40', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );

      final on58 = await adapter.printReceiptDocument(
        nonFiscalTestPage(),
        paperWidthMm: 58,
      );
      final on80 = await adapter.printReceiptDocument(
        nonFiscalTestPage(),
        paperWidthMm: 80,
      );

      expect(on58.isSuccess, isTrue);
      expect(on80.isSuccess, isTrue);
      expect(on58.printedText, isNotNull);
      expect(on80.printedText, isNotNull);

      final lines58 = on58.printedText!
          .split('\n')
          .where((line) => line.isNotEmpty)
          .toList();
      final lines80 = on80.printedText!
          .split('\n')
          .where((line) => line.isNotEmpty)
          .toList();
      expect(
        lines58.every((line) => line.length <= 32),
        isTrue,
        reason: '58mm paper has 32 printable columns',
      );
      expect(
        lines80.every((line) => line.length <= 40),
        isTrue,
        reason: '80mm paper has 40 printable columns',
      );

      bool isDividerline(String line) =>
          line.isNotEmpty && line.replaceAll('=', '').isEmpty;
      expect(lines58.where(isDividerline).first.length, 32);
      expect(lines80.where(isDividerline).first.length, 40);

      expect(transport.sends, hasLength(2));
      expect(
        transport.sends.first,
        isNot(transport.sends.last),
        reason: 'the same document must render differently at 58mm and 80mm',
      );
    });

    test('a fiscal document keeps a valid ESC/POS raster logo byte-identical', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );
      const rasterLogo = <int>[
        0x1B, 0x61, 0x00, 0x1D, 0x76, 0x30, 0x08, 0x00, 0xFF, 0x00, 0xAA, 0x55,
      ];
      final document = ReceiptDocument(
        businessName: 'NHILOS',
        taxRegime: TaxRegime.regimenGeneral,
        documentTitle: 'FACTURA',
        documentNumber: '001-001-01-00000001',
        date: DateTime(2026, 1, 1),
        lines: const [],
        subtotal: 0,
        totalTax: 0,
        total: 0,
        totalUsd: 0,
        logoRasterBytes: rasterLogo,
      );

      final result = await adapter.printReceiptDocument(document);

      expect(result.isSuccess, isTrue);
      expect(
        _containsSubsequence(transport.sends.single, rasterLogo),
        isTrue,
        reason: 'a valid ESC/POS raster command must pass through unchanged',
      );
    });

    test('printKitchenOrder sends a COMANDA COCINA ticket ending in the cut', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );
      const item = InvoiceItem(
        id: 'item-1',
        invoiceId: 'inv-1',
        productId: 'prod-1',
        productName: 'Pinol con Naranja',
        quantity: 2,
        unitPrice: 180,
        originalTaxRate: 0.15,
        appliedTaxRate: 0.15,
        taxAmount: 54,
        total: 414,
      );

      final result = await adapter.printKitchenOrder(
        ticketId: 'T-0001',
        orderTitle: 'Orden #12',
        cashierName: 'María',
        timestamp: DateTime(2026, 1, 1, 12, 30),
        items: const [item],
      );

      expect(result.isSuccess, isTrue);
      final bytes = transport.sends.single;
      expect(
        _containsSubsequence(bytes, 'COMANDA COCINA'.codeUnits),
        isTrue,
      );
      expect(
        bytes.sublist(bytes.length - 4),
        const [0x1D, 0x56, 0x42, 0x00],
        reason: 'the comanda must end with the cut sequence GS V B 0',
      );
    });

    test('printCorteX sends a CORTE X audit ending in the cut', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );
      final session = CashierSession(
        id: 'session-1',
        userId: 'user-1',
        terminalId: 'TERM-1',
        openedAt: DateTime(2026, 1, 1, 8),
        openingBalanceNio: 1000,
      );

      final result = await adapter.printCorteX(
        session,
        cashierName: 'María',
        totalsByMethod: const {
          PaymentMethod.cash: 1500.0,
          PaymentMethod.card: 300.0,
        },
      );

      expect(result.isSuccess, isTrue);
      final bytes = transport.sends.single;
      expect(_containsSubsequence(bytes, 'CORTE X'.codeUnits), isTrue);
      expect(
        bytes.sublist(bytes.length - 4),
        const [0x1D, 0x56, 0x42, 0x00],
      );
    });

    test('printCorteZ sends a CORTE Z audit ending in the cut', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );
      final session = CashierSession(
        id: 'session-1',
        userId: 'user-1',
        terminalId: 'TERM-1',
        openedAt: DateTime(2026, 1, 1, 8),
        openingBalanceNio: 1000,
      );

      final result = await adapter.printCorteZ(
        session,
        cashierName: 'María',
        totalsByMethod: const {
          PaymentMethod.cash: 1500.0,
          PaymentMethod.card: 300.0,
        },
        zSequence: 7,
      );

      expect(result.isSuccess, isTrue);
      final bytes = transport.sends.single;
      expect(_containsSubsequence(bytes, 'CORTE Z'.codeUnits), isTrue);
      expect(
        bytes.sublist(bytes.length - 4),
        const [0x1D, 0x56, 0x42, 0x00],
      );
    });

    test('printProductionBatchLabel sends the product name and the batch code', () async {
      final transport = _FakeTransport();
      final adapter = EscPosPrinterAdapter(
        transport: transport,
        config: const PrinterConfig(
          driverType: PrinterDriverType.escPosNetwork,
        ),
      );

      final result = await adapter.printProductionBatchLabel(
        productName: 'Pan de Coco',
        batchCode: 'LOT-2026-001',
        quantity: 24,
        uom: 'unidades',
        productionDate: DateTime(2026, 1, 1, 6),
        expirationDate: DateTime(2026, 1, 3),
        operatorName: 'Juan',
      );

      expect(result.isSuccess, isTrue);
      final bytes = transport.sends.single;
      expect(_containsSubsequence(bytes, 'Pan de Coco'.codeUnits), isTrue);
      expect(_containsSubsequence(bytes, 'LOT-2026-001'.codeUnits), isTrue);
    });
  });
}
