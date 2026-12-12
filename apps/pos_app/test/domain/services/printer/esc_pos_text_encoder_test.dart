import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/models/printer/esc_pos_code_page.dart';
import 'package:pos_app/domain/services/printer/esc_pos_text_encoder.dart';
import 'package:pos_app/domain/services/printer/printable_text_codec.dart';

/// The fiscal ticket cannot be re-printed with different letters: this suite
/// pins the byte each Spanish character becomes on every table the hardware
/// screen offers, so a wrong table is caught here and not on a customer's
/// invoice.
void main() {
  String normalize(String text) => const PrintableTextCodec().normalize(text);

  group('EscPosCodePage parsing', () {
    test('persisted wire values round-trip', () {
      for (final page in EscPosCodePage.values) {
        expect(EscPosCodePage.tryParse(page.wireValue), page);
        expect(EscPosCodePage.tryParse(page.wireValue.toLowerCase()), page);
      }
    });

    test('table numbers match the ESC/POS command table', () {
      expect(EscPosCodePage.cp437.tableNumber, 0);
      expect(EscPosCodePage.cp850.tableNumber, 2);
      expect(EscPosCodePage.wpc1252.tableNumber, 16);
    });

    test('an unknown persisted value falls back to the default table', () {
      // CP850 is the default because the low-cost 58 mm class often ships with
      // only CP437/CP850 and its factory default table is CP437.
      expect(EscPosCodePage.fromConfig('SOMETHING_ELSE'), EscPosCodePage.cp850);
      expect(EscPosCodePage.fromConfig(null), EscPosCodePage.cp850);
      expect(EscPosCodePage.fromConfig('   '), EscPosCodePage.cp850);
    });
  });

  group('EscPosTextEncoder', () {
    test('WPC1252 keeps Latin-1 bytes, so accents are unchanged', () {
      const encoder = EscPosTextEncoder(EscPosCodePage.wpc1252);

      expect(
        encoder.encode(normalize('ÁÉÍÓÚ áéíóú Ññ üÜ ¿¡ °')),
        [
          0xC1, 0xC9, 0xCD, 0xD3, 0xDA, 0x20, // ÁÉÍÓÚ
          0xE1, 0xE9, 0xED, 0xF3, 0xFA, 0x20, // áéíóú
          0xD1, 0xF1, 0x20, // Ññ
          0xFC, 0xDC, 0x20, // üÜ
          0xBF, 0xA1, 0x20, // ¿¡
          0xB0, // °
        ],
      );
    });

    test('CP850 translates the whole Spanish set to its own bytes', () {
      const encoder = EscPosTextEncoder(EscPosCodePage.cp850);

      expect(
        encoder.encode(normalize('ÁÉÍÓÚ áéíóú Ññ üÜ ¿¡ ° ª º')),
        [
          0xB5, 0x90, 0xD6, 0xE0, 0xE9, 0x20, // ÁÉÍÓÚ
          0xA0, 0x82, 0xA1, 0xA2, 0xA3, 0x20, // áéíóú
          0xA5, 0xA4, 0x20, // Ññ
          0x81, 0x9A, 0x20, // üÜ
          0xA8, 0xAD, 0x20, // ¿¡
          0xF8, 0x20, // °
          0xA6, 0x20, // ª
          0xA7, // º
        ],
      );
    });

    test('CP437 keeps its own supported set', () {
      const encoder = EscPosTextEncoder(EscPosCodePage.cp437);

      expect(
        encoder.encode(normalize('áéíóú ñÑ ¿¡ ° ª º É')),
        [
          0xA0, 0x82, 0xA1, 0xA2, 0xA3, 0x20, // áéíóú
          0xA4, 0xA5, 0x20, // ñÑ
          0xA8, 0xAD, 0x20, // ¿¡
          0xF8, 0x20, // °
          0xA6, 0x20, // ª
          0xA7, 0x20, // º
          0x90, // É
        ],
      );
    });

    test(
      'CP437 keeps É but lacks Á Í Ó Ú: an unsupported vowel prints ? instead of '
      'a byte that would read as a different letter',
      () {
        const encoder = EscPosTextEncoder(EscPosCodePage.cp437);

        expect(
          encoder.encode(normalize('JOSÉ MÚSICA')),
          [
            0x4A, 0x4F, 0x53, 0x90, 0x20, // JOSÉ, É = 0x90 in CP437
            0x4D, 0x3F, 0x53, 0x49, 0x43, 0x41, // MÚSICA, Ú = ?
          ],
        );
      },
    );

    test('ASCII is byte-identical on every table', () {
      final ascii = normalize('FACTURA 001-001-01-00000001 C\$ 1,234.50');

      for (final page in EscPosCodePage.values) {
        expect(
          EscPosTextEncoder(page).encode(ascii),
          ascii.codeUnits,
          reason: 'ASCII must never depend on the selected table (${page.name})',
        );
      }
    });
  });
}
