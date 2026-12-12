import 'dart:typed_data';

import '../../../domain/models/config/printer_config.dart';
import '../../../domain/models/config/tax_regime.dart';
import '../../../domain/models/printer/esc_pos_code_page.dart';
import '../../../domain/models/printer/receipt_document.dart';
import '../../../domain/models/sales/cashier_session.dart';
import '../../../domain/models/sales/invoice.dart';
import '../../../domain/models/sales/invoice_item.dart';
import '../../../domain/models/sales/payment.dart';
import '../../../domain/ports/esc_pos_transport.dart';
import '../../../domain/ports/printer_port.dart';
import '../../../domain/services/printer/esc_pos_builder.dart';
import '../../../domain/services/printer/receipt_58mm_formatter.dart';
import '../../../domain/services/printer/receipt_layout_formatter.dart';
import '../../../domain/services/printer/thermal_logo_processor.dart';
import '../../../domain/services/sales/post_paid_feedback_service.dart';

/// Message for the drawer result on a generic ESC/POS transport.
///
/// A pulse is a blind write: the transport learns that the bytes were sent, not
/// that a drawer exists or opened. Portable 58 mm units of this class have no
/// drawer port at all, so presenting `openCashDrawer()` success as "the drawer
/// opened" would be a physical claim we cannot support.
const String kEscPosDrawerPulseSentMessage =
    'Pulso de apertura enviado. Este transporte no confirma si la gaveta '
    'abrió: revise el cajón.';

class EscPosPrinterAdapter implements PrinterPort {
  EscPosPrinterAdapter({required this.transport, required this.config});

  final EscPosTransport transport;
  final PrinterConfig config;

  /// Character table the printer must decode our bytes with. Every byte stream
  /// this adapter emits starts by selecting it, so a terminal configured for
  /// CP850 does not print Latin-1 accents as unrelated glyphs.
  EscPosCodePage get codePage => EscPosCodePage.fromConfig(config.codePage);

  @override
  Future<PrinterStatus> checkStatus() async {
    try {
      final reachable = await transport.isReachable();
      return reachable ? PrinterStatus.ready : PrinterStatus.offline;
    } catch (_) {
      return PrinterStatus.error;
    }
  }

  @override
  Future<PrinterResult> printReceiptDocument(
    ReceiptDocument document, {
    int paperWidthMm = 58,
  }) async {
    final normalizedWidth = paperWidthMm < 80 ? 58 : 80;
    final formatter = ReceiptLayoutFormatter.fromPaperWidth(
      normalizedWidth,
      codePage: codePage,
    );
    final raster = await _toEscPosRaster(
      document.logoRasterBytes,
      normalizedWidth,
    );
    final documentForBytes = document.withLogoRasterBytes(raster);
    final bytes = formatter.formatReceiptDocumentEscPos(documentForBytes);
    final text = formatter.formatReceiptDocumentText(document);
    final copies = config.copies <= 0 ? 1 : config.copies;

    for (var copy = 0; copy < copies; copy++) {
      final result = await _send(bytes, text: copy == 0 ? text : null);
      if (!result.isSuccess) return result;
    }

    return PrinterResult.success(bytes: bytes, text: text);
  }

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
      loyaltyFeedback: loyaltyFeedback,
      footerMessage: footerMessage,
      taxExemptionReason: taxExemptionReason,
    );

    return printReceiptDocument(document, paperWidthMm: paperWidthMm);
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
  }) async {
    final text = Receipt58mmFormatter.formatKitchenOrderText(
      ticketId: ticketId,
      orderTitle: orderTitle,
      cashierName: cashierName,
      timestamp: timestamp,
      items: items,
      notes: notes,
      buzzerNumber: buzzerNumber,
      tableName: tableName,
    );
    final bytes = Receipt58mmFormatter.formatKitchenOrderEscPos(
      ticketId: ticketId,
      orderTitle: orderTitle,
      cashierName: cashierName,
      timestamp: timestamp,
      items: items,
      notes: notes,
      buzzerNumber: buzzerNumber,
      tableName: tableName,
      codePage: codePage,
    );
    return _send(bytes, text: text);
  }

  @override
  Future<PrinterResult> printCorteX(
    CashierSession session, {
    required String cashierName,
    required Map<PaymentMethod, double> totalsByMethod,
    double? totalExpected,
  }) async {
    final text = Receipt58mmFormatter.formatCorteXText(
      session,
      cashierName: cashierName,
      totalsByMethod: totalsByMethod,
      totalExpected: totalExpected,
    );
    return _send(_textTicket(text), text: text);
  }

  @override
  Future<PrinterResult> printCorteZ(
    CashierSession session, {
    required String cashierName,
    required Map<PaymentMethod, double> totalsByMethod,
    int? zSequence,
    double? totalExpected,
    double? totalCounted,
    double? difference,
  }) async {
    final text = Receipt58mmFormatter.formatCorteZText(
      session,
      cashierName: cashierName,
      totalsByMethod: totalsByMethod,
      zSequence: zSequence,
      totalExpected: totalExpected,
      totalCounted: totalCounted,
      difference: difference,
    );
    return _send(_textTicket(text), text: text);
  }

  @override
  Future<PrinterResult> printProductionBatchLabel({
    required String productName,
    required String batchCode,
    required double quantity,
    required String uom,
    required DateTime productionDate,
    required DateTime expirationDate,
    String? operatorName,
    String? storageInstructions,
  }) async {
    final text = Receipt58mmFormatter.formatProductionBatchLabelText(
      productName: productName,
      batchCode: batchCode,
      quantity: quantity,
      uom: uom,
      productionDate: productionDate,
      expirationDate: expirationDate,
      operatorName: operatorName,
      storageInstructions: storageInstructions,
    );
    final bytes = Receipt58mmFormatter.formatProductionBatchLabelEscPos(
      productName: productName,
      batchCode: batchCode,
      quantity: quantity,
      uom: uom,
      productionDate: productionDate,
      expirationDate: expirationDate,
      operatorName: operatorName,
      storageInstructions: storageInstructions,
      codePage: codePage,
    );
    return _send(bytes, text: text);
  }

  @override
  Future<PrinterResult> printRawEscPos(List<int> bytes) async {
    return _send(List<int>.unmodifiable(bytes));
  }

  @override
  Future<PrinterResult> openCashDrawer() async {
    final bytes = EscPosBuilder(codePage: codePage).kickDrawer().toBytes();
    final result = await _send(bytes);
    if (!result.isSuccess) return result;
    return PrinterResult(
      isSuccess: true,
      status: PrinterStatus.ready,
      message: kEscPosDrawerPulseSentMessage,
      printedBytes: bytes,
    );
  }

  List<int> _textTicket(String text) {
    return (EscPosBuilder(codePage: codePage)
          ..text(text)
          ..feedLines(3)
          ..cut())
        .toBytes();
  }

  Future<PrinterResult> _send(List<int> bytes, {String? text}) async {
    try {
      await transport.send(bytes);
      return PrinterResult.success(bytes: bytes, text: text);
    } on EscPosTransportException catch (error) {
      return PrinterResult.failure(
        error.isOffline ? PrinterStatus.offline : PrinterStatus.error,
        error.message,
      );
    } catch (error) {
      return PrinterResult.failure(
        PrinterStatus.error,
        'Error de impresión ESC/POS: $error',
      );
    }
  }

  Future<List<int>?> _toEscPosRaster(
    List<int>? logoBytes,
    int paperWidthMm,
  ) async {
    if (logoBytes == null || logoBytes.isEmpty) return null;
    if (_isEscPosRaster(logoBytes)) return logoBytes;
    if (!ThermalLogoProcessor.isPng(Uint8List.fromList(logoBytes))) return null;

    final result = await ThermalLogoProcessor.processPngBytes(
      Uint8List.fromList(logoBytes),
      maxWidth: ReceiptLayoutFormatter.fromPaperWidth(
        paperWidthMm,
      ).maxImageWidth,
    );
    return result.isValid ? result.escPosRasterBytes : null;
  }

  bool _isEscPosRaster(List<int> bytes) =>
      bytes.length >= 8 &&
      bytes[0] == 0x1B &&
      bytes[1] == 0x61 &&
      bytes[3] == 0x1D &&
      bytes[4] == 0x76 &&
      bytes[5] == 0x30;
}
