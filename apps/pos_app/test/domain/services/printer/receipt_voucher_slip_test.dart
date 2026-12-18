import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/printer/receipt_document.dart';
import 'package:pos_app/domain/services/printer/receipt_layout_formatter.dart';

/// Issue #924 (T5/S11/S12/S24/D10): the complementary NON-FISCAL voucher slip
/// (comprobante complementario) printed when a sale that applied a vale
/// commits. It is a SEPARATE document — never extra lines on the DGI invoice
/// (S24) — rendered through the same canonical [ReceiptLayoutFormatter], so it
/// must respect the 58mm/80mm grid, lead with the "NO ES FACTURA" banner and
/// disclose the dash-grouped code AS TEXT (S12/D10: no QR / `GS ( k`).
ReceiptDocument buildSlip() => ReceiptDocument.nonFiscalVoucherSlip(
      businessName: 'PARK FOOD MANAGUA',
      legalName: 'PARK FOOD S.A.',
      address: 'Managua, Nicaragua',
      phone: '2222-3333',
      cajaLabel: '1',
      cashierName: 'cajero-1',
      date: DateTime(2026, 12, 18, 10, 15),
      taxRegime: TaxRegime.regimenGeneral,
      voucherCode: 'ABCD-EFGH-JK',
      discountLabel: 'C\$ 12.00 (10%)',
      saleReference: '001-001-01-00000042',
      disclosure:
          'Vale canjeado en esta venta; no es reutilizable. Documento sin validez fiscal.',
    );

/// D10/S12: the QR command of ESC/POS is `GS ( k` — bytes 0x1D 0x28 0x6B.
/// The slip must never carry it in the MVP (the code is printed as text).
bool containsGsKCommand(List<int> bytes) {
  for (var i = 0; i + 2 < bytes.length; i++) {
    if (bytes[i] == 0x1D && bytes[i + 1] == 0x28 && bytes[i + 2] == 0x6B) {
      return true;
    }
  }
  return false;
}

void main() {
  group('Issue #924 T5 — complementary voucher slip document', () {
    test('the factory marks the slip as non-fiscal and amount-free', () {
      final doc = buildSlip();

      expect(doc.isFiscalDocument, isFalse);
      expect(doc.isVoucherSlip, isTrue);
      expect(doc.lines, isEmpty,
          reason: 'a slip carries no fiscal item grid');
      expect(doc.total, 0);
      expect(doc.totalTax, 0);
      expect(doc.documentNumber, '',
          reason: 'no fiscal document number may ride the slip');
    });
  });

  group('Issue #924 T5 — slip text rendering (58mm)', () {
    late String text;

    setUp(() {
      text = ReceiptLayoutFormatter.format58mm()
          .formatReceiptDocumentText(buildSlip());
    });

    test('leads with the NO ES FACTURA non-fiscal banner', () {
      expect(text, contains('NO ES FACTURA'));
      expect(text, contains('VALE DE DESCUENTO'));
      expect(text, contains('SIN VALIDEZ FISCAL'));
    });

    test('discloses the voucher code as plain dash-grouped text (D10)', () {
      expect(text, contains('ABCD-EFGH-JK'));
    });

    test('discloses the discount amount and type', () {
      expect(text, contains('C\$ 12.00 (10%)'));
    });

    test('discloses the sale reference (invoice number)', () {
      expect(text, contains('001-001-01-00000042'));
    });

    test('carries the Spanish disclosure line', () {
      // The disclosure wraps on the 32-column grid, so the phrase check is
      // whitespace-agnostic; the layout itself is covered by the grid test.
      final flat = text.replaceAll(RegExp(r'\s+'), ' ');
      expect(flat, contains('no es reutilizable'));
      expect(flat, contains('sin validez fiscal'));
    });

    test('omits every fiscal element (S24)', () {
      expect(text, isNot(contains('FACTURA DE VENTA')));
      expect(text, isNot(contains('COMPROBANTE DE VENTA')));
      expect(text, isNot(contains('REGIMEN:')));
      expect(text, isNot(contains('RUC')));
      expect(text, isNot(contains('Autorizacion')));
      expect(text, isNot(contains('Cliente:')));
      expect(text, isNot(contains('TOTAL')));
      expect(text, isNot(contains('No. ')));
    });

    test('every line fits the 58mm 32-column grid', () {
      for (final line in text.split('\n')) {
        expect(line.length, lessThanOrEqualTo(32),
            reason: 'line exceeds the 58mm grid: "$line"');
      }
    });
  });

  group('Issue #924 T5 — slip text rendering (80mm)', () {
    late String text;

    setUp(() {
      text = ReceiptLayoutFormatter.format80mm()
          .formatReceiptDocumentText(buildSlip());
    });

    test('keeps the same non-fiscal contract on the wider grid', () {
      expect(text, contains('NO ES FACTURA'));
      expect(text, contains('VALE DE DESCUENTO'));
      expect(text, contains('ABCD-EFGH-JK'));
      expect(text, contains('C\$ 12.00 (10%)'));
      expect(text, contains('001-001-01-00000042'));
      expect(text, isNot(contains('REGIMEN:')));
      expect(text, isNot(contains('TOTAL')));
    });

    test('every line fits the 80mm 40-column grid', () {
      for (final line in text.split('\n')) {
        expect(line.length, lessThanOrEqualTo(40),
            reason: 'line exceeds the 80mm grid: "$line"');
      }
    });
  });

  group('Issue #924 T5 — slip ESC/POS bytes', () {
    test('58mm bytes carry the banner, code and discount as text — no QR', () {
      final bytes = ReceiptLayoutFormatter.format58mm()
          .formatReceiptDocumentEscPos(buildSlip());
      final decoded = latin1.decode(bytes);

      expect(decoded, contains('NO ES FACTURA'));
      expect(decoded, contains('VALE DE DESCUENTO'));
      expect(decoded, contains('ABCD-EFGH-JK'));
      expect(decoded, contains('C\$ 12.00 (10%)'));
      expect(decoded, isNot(contains('RUC')));
      expect(containsGsKCommand(bytes), isFalse,
          reason: 'D10: the code is text; GS ( k is phase 2');
    });

    test('80mm bytes keep the same contract', () {
      final bytes = ReceiptLayoutFormatter.format80mm()
          .formatReceiptDocumentEscPos(buildSlip());
      final decoded = latin1.decode(bytes);

      expect(decoded, contains('NO ES FACTURA'));
      expect(decoded, contains('ABCD-EFGH-JK'));
      expect(containsGsKCommand(bytes), isFalse);
    });
  });

  group('Issue #924 T5 — the test page renderer stays untouched', () {
    test('a non-fiscal document without voucher content renders the test page',
        () {
      final testPage = ReceiptDocument.nonFiscalTestPage(
        businessName: 'CAFE DE PRUEBA',
        taxRegime: TaxRegime.regimenGeneral,
        date: DateTime(2026, 12, 18, 10, 15),
      );

      expect(testPage.isVoucherSlip, isFalse);
      final text = ReceiptLayoutFormatter.format58mm()
          .formatReceiptDocumentText(testPage);
      expect(text, contains('PRUEBA DE IMPRESION'));
      expect(text, contains('Caracteres:'));
      expect(text, isNot(contains('VALE DE DESCUENTO')));
    });
  });
}
