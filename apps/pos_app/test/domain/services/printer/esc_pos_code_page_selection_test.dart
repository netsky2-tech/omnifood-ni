import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/printer/esc_pos_code_page.dart';
import 'package:pos_app/domain/models/printer/receipt_document.dart';
import 'package:pos_app/domain/services/printer/esc_pos_builder.dart';
import 'package:pos_app/domain/services/printer/receipt_layout_formatter.dart';

/// `ESC t n` is the only thing standing between correct and garbled accents on
/// a generic Bluetooth printer, and every vendor-SDK path must keep its exact
/// previous byte stream. Both halves are pinned here.
void main() {
  group('EscPosBuilder character table', () {
    test('without a code page it stays byte-identical to the legacy stream', () {
      final bytes = EscPosBuilder().textLine('CAFÉ Ñ').toBytes();

      expect(bytes, [
        0x1B, 0x40, // ESC @
        ...'CAFÉ Ñ'.codeUnits, // Latin-1
        0x0A,
      ]);
      expect(bytes.contains(0x74), isFalse, reason: 'no ESC t must be emitted');
    });

    test('a selected code page cancels double-byte mode, then selects the table', () {
      final bytes = EscPosBuilder(
        codePage: EscPosCodePage.cp850,
      ).textLine('ñ').toBytes();

      expect(bytes.sublist(0, 7), [
        0x1B, 0x40, // ESC @
        0x1C, 0x2E, // FS . - cancel double-byte (Kanji/GB18030) mode
        0x1B, 0x74, 0x02, // ESC t 2 = PC850
      ]);
      expect(bytes.last, 0x0A);
      expect(bytes.sublist(7, bytes.length - 1), [0xA4]);
    });
  });

  group('ReceiptLayoutFormatter character table', () {
    test('a formatter without a code page emits no ESC t', () {
      final bytes = ReceiptLayoutFormatter.format58mm()
          .formatReceiptDocumentEscPos(_testPage());

      expect(_escTCommands(bytes), isEmpty);
    });

    test('a formatter with a code page selects it before any text', () {
      final bytes = ReceiptLayoutFormatter.fromPaperWidth(
        58,
        codePage: EscPosCodePage.cp437,
      ).formatReceiptDocumentEscPos(_testPage());

      // ESC @ | FS . | ESC t 0
      expect(bytes.sublist(0, 2), [0x1B, 0x40]);
      expect(bytes.sublist(2, 4), [0x1C, 0x2E]);
      expect(bytes.sublist(4, 7), [0x1B, 0x74, 0x00]);
    });

    test('80mm keeps the same table selection as 58mm', () {
      final narrow = ReceiptLayoutFormatter.fromPaperWidth(
        58,
        codePage: EscPosCodePage.wpc1252,
      ).formatReceiptDocumentEscPos(_testPage());
      final wide = ReceiptLayoutFormatter.fromPaperWidth(
        80,
        codePage: EscPosCodePage.wpc1252,
      ).formatReceiptDocumentEscPos(_testPage());

      expect(narrow.sublist(4, 7), [0x1B, 0x74, 0x10]);
      expect(wide.sublist(4, 7), [0x1B, 0x74, 0x10]);
      expect(wide, isNot(equals(narrow)));
    });
  });
}

/// Every `ESC t` command in the stream. A byte-identity assertion cannot use
/// `bytes.contains(0x74)`: 0x74 is also the letter `t` inside ticket text.
List<int> _escTCommands(List<int> bytes) {
  final tables = <int>[];
  for (var i = 0; i + 2 < bytes.length; i++) {
    if (bytes[i] == 0x1B && bytes[i + 1] == 0x74) tables.add(bytes[i + 2]);
  }
  return tables;
}

ReceiptDocument _testPage() => ReceiptDocument(
  businessName: 'NHILOS',
  taxRegime: TaxRegime.regimenGeneral,
  documentTitle: 'PRUEBA',
  documentNumber: '001-001-01-00000001',
  date: DateTime(2026, 1, 1),
  lines: const [],
  subtotal: 0,
  totalTax: 0,
  total: 0,
  totalUsd: 0,
  isFiscalDocument: false,
);
