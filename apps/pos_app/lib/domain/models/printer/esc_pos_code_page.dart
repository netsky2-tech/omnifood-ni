/// Character code table a generic ESC/POS printer must select before text.
///
/// ESC/POS does not transmit text as Unicode: the printer decodes each byte
/// through one of its built-in code pages, selected with `ESC t n`. Two
/// printers that print the same bytes can therefore show different glyphs, so
/// the table is part of the terminal's printer profile and not an internal
/// detail.
///
/// [wpc1252] is the default because its `0xA0`-`0xFF` range is byte-identical to
/// Latin-1, which is what [PrintableTextCodec] produces; [cp850] and [cp437]
/// stay available for printers whose firmware only offers those tables.
enum EscPosCodePage {
  /// Code table 0. Latin-1 accents are only partly available: uppercase
  /// accented vowels other than `Ä`/`Å`/`É`/`Ö`/`Ü` do not exist in this table.
  cp437('CP437', 0, 'CP437 (inglés / EE. UU.)'),

  /// Code table 2. Covers every Latin-1 character the receipt can emit.
  cp850('CP850', 2, 'CP850 (multilingüe)'),

  /// Code table 16. Byte-identical to Latin-1 above `0x9F`; the safe default.
  wpc1252('WPC1252', 16, 'WPC1252 (Latin-1)');

  const EscPosCodePage(this.wireValue, this.tableNumber, this.label);

  /// Persisted configuration value (`printer_code_page`).
  final String wireValue;

  /// Parameter for the `ESC t n` selection command.
  final int tableNumber;

  /// Operator-facing name shown in the hardware screen.
  final String label;

  /// Table the ESC/POS adapters select when the profile does not name one.
  static const EscPosCodePage defaultPage = EscPosCodePage.wpc1252;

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
