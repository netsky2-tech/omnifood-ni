/// Character code table a generic ESC/POS printer must select before text.
///
/// ESC/POS does not transmit text as Unicode: the printer decodes each byte
/// through one of its built-in code pages, selected with `ESC t n`. Two
/// printers that print the same bytes can therefore show different glyphs, so
/// the table is part of the terminal's printer profile and not an internal
/// detail.
///
/// [cp850] is the default because it is the only table that satisfies both
/// halves of the low-cost 58 mm Bluetooth class this transport targets:
///
/// - It covers every Latin-1 character the receipt can emit, including the
///   uppercase accented vowels `Á Í Ó Ú` that [cp437] cannot show at all.
/// - Its bytes for that set are **identical** to [cp437]'s, and `CP437` is the
///   factory default on most of those printers. So a unit whose firmware
///   ignores `ESC t 2` and stays on `CP437` still prints Spanish correctly
///   instead of silently swapping letters.
///
/// [wpc1252] is offered for printers that do implement table 16, but it is not
/// the default: low-cost units frequently ship with only a minimal code page
/// subset, and their `ESC t 16` fallback would render Latin-1 bytes through
/// `CP437`.
enum EscPosCodePage {
  /// Code table 0. Latin-1 accents are only partly available: `Á Í Ó Ú` do not
  /// exist in this table.
  cp437('CP437', 0, 'CP437 (inglés / EE. UU.)'),

  /// Code table 2. Covers every Latin-1 character the receipt can emit, with
  /// the same bytes `CP437` uses where both can print a character.
  cp850('CP850', 2, 'CP850 (multilingüe)'),

  /// Code table 16. Byte-identical to Latin-1 above `0x9F`; only use it when
  /// the printer documents support for table 16.
  wpc1252('WPC1252', 16, 'WPC1252 (Latin-1)');

  const EscPosCodePage(this.wireValue, this.tableNumber, this.label);

  /// Persisted configuration value (`printer_code_page`).
  final String wireValue;

  /// Parameter for the `ESC t n` selection command.
  final int tableNumber;

  /// Operator-facing name shown in the hardware screen.
  final String label;

  /// Table the ESC/POS adapters select when the profile does not name one.
  static const EscPosCodePage defaultPage = EscPosCodePage.cp850;

  static EscPosCodePage? tryParse(String? value) {
    final normalized = value?.trim().toUpperCase();
    if (normalized == null || normalized.isEmpty) return null;
    for (final page in EscPosCodePage.values) {
      if (page.wireValue == normalized || page.name.toUpperCase() == normalized) {
        return page;
      }
    }
    return null;
  }

  /// Resolves a persisted value, falling back to [defaultPage].
  ///
  /// An unknown value is never a reason to abort printing: a receipt that
  /// prints with the default table is recoverable, a receipt that never prints
  /// is not.
  static EscPosCodePage fromConfig(String? value) =>
      tryParse(value) ?? defaultPage;
}
