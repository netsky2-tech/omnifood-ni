import 'package:intl/intl.dart';
import '../config/tax_regime.dart';
import '../sales/invoice.dart';
import '../sales/invoice_item.dart';
import '../sales/payment.dart';
import '../../services/sales/post_paid_feedback_service.dart';

/// A customer-block value counts as a fact only when it is non-blank and is
/// not the legacy 'N/A' placeholder (case-insensitive). This mirrors
/// `ReceiptLayoutFormatter.isPrintableCustomerValue`: the model and the
/// renderer must agree on what counts as absent, or the same sale prints
/// differently depending on which consumer reads the snapshot first. Kept
/// here rather than imported so the domain model never depends on a service.
bool _isPrintableCustomerValue(String? value) {
  final trimmed = value?.trim() ?? '';
  return trimmed.isNotEmpty && trimmed.toUpperCase() != 'N/A';
}

/// A modifier's precomputed, display-ready amount and scope. The renderer prints
/// [displayAmount] verbatim and never multiplies it by line quantity.
class ReceiptModifierDisplay {
  final String name;
  final String? displayAmount;
  final String scope;
  /// Units of this option the line includes; legacy payloads default to 1.
  final int quantity;

  const ReceiptModifierDisplay({
    required this.name,
    this.displayAmount,
    this.scope = 'unit',
    this.quantity = 1,
  });

  /// The quantity rides on the NAME when above one ('2x Extra Shot'); the
  /// amount stays per-unit under its 'por unidad' scope.
  String get printableText {
    final labeledName = quantity > 1 ? '${quantity}x $name' : name;
    return displayAmount == null || displayAmount!.isEmpty
        ? labeledName
        : '$labeledName ($scope: $displayAmount)';
  }
}

/// Single item line in a printed or previewed receipt, already fiscally calculated.
class ReceiptLine {
  final double quantity;
  final String description;
  final double unitPrice;
  final double grossAmount;
  final double discount;
  final double taxableBase;
  final double exemptBase;
  final double taxRate;
  final double taxAmount;

  /// The pre-tax net line base amount displayed in the line breakdown column (unitPrice * qty - discount).
  final double lineSubtotal;

  /// The line total including taxes (lineSubtotal + taxAmount).
  final double lineTotal;

  final List<String> modifiers;
  final List<ReceiptModifierDisplay> modifierDisplays;
  final String? notes;

  const ReceiptLine({
    required this.quantity,
    required this.description,
    required this.unitPrice,
    this.grossAmount = 0.0,
    this.discount = 0.0,
    required this.taxableBase,
    this.exemptBase = 0.0,
    this.taxRate = 0.0,
    this.taxAmount = 0.0,
    double? lineSubtotal,
    required this.lineTotal,
    this.modifiers = const [],
    this.modifierDisplays = const [],
    this.notes,
  }) : lineSubtotal = lineSubtotal ?? taxableBase;

  /// Factory creating a [ReceiptLine] from domain [InvoiceItem].
  factory ReceiptLine.fromInvoiceItem(
    InvoiceItem item, {
    required TaxRegime taxRegime,
  }) {
    final qty = item.quantity;
    final unitPrice = item.unitPrice;
    // Per-unit price × each modifier's quantity, times the line quantity:
    // identical formula to CartItemX.modifiersTotal. Legacy modifiers
    // without quantity default to 1 (old persisted invoices keep totaling
    // exactly as before).
    final modifiersTotal = item.selectedModifiers.fold(0.0, (sum, m) => sum + m.extraPrice * m.quantity) * qty;
    final gross = (unitPrice * qty) + modifiersTotal;
    final discount = item.discount;
    final lineSubtotal = gross - discount > 0 ? gross - discount : 0.0;

    final double effectiveTaxRate;
    final double effectiveTaxAmount;
    final double effectiveTaxableBase;
    final double effectiveExemptBase;

    if (!taxRegime.collectsIva) {
      effectiveTaxRate = 0.0;
      effectiveTaxAmount = 0.0;
      effectiveTaxableBase = 0.0;
      effectiveExemptBase = 0.0;
    } else {
      effectiveTaxRate = item.appliedTaxRate;
      effectiveTaxAmount = item.taxAmount;
      if (effectiveTaxRate > 0) {
        effectiveTaxableBase = lineSubtotal;
        effectiveExemptBase = 0.0;
      } else {
        effectiveTaxableBase = 0.0;
        effectiveExemptBase = lineSubtotal;
      }
    }

    final lineTotal = item.total > 0
        ? item.total
        : (!taxRegime.collectsIva ? lineSubtotal : (lineSubtotal + effectiveTaxAmount));

    final modifierDisplays = item.selectedModifiers.map((m) => ReceiptModifierDisplay(
          name: m.name,
          quantity: m.quantity,
          displayAmount: m.extraPrice > 0 ? 'C\$ ${m.extraPrice.toStringAsFixed(2)}' : null,
          scope: 'por unidad',
        )).toList();

    return ReceiptLine(
      quantity: qty,
      description: item.productName,
      unitPrice: unitPrice,
      grossAmount: gross,
      discount: discount,
      taxableBase: effectiveTaxableBase,
      exemptBase: effectiveExemptBase,
      taxRate: effectiveTaxRate,
      taxAmount: effectiveTaxAmount,
      lineSubtotal: lineSubtotal,
      lineTotal: lineTotal,
      modifierDisplays: modifierDisplays,
      notes: item.notes,
    );
  }
}

/// Payment entry for printed or previewed receipts.
class ReceiptPayment {
  final String methodLabel;
  final String currency;
  final double amount;
  final double changeGiven;
  final String? changeCurrency;
  final String? reference;

  const ReceiptPayment({
    required this.methodLabel,
    required this.currency,
    required this.amount,
    this.changeGiven = 0.0,
    this.changeCurrency,
    this.reference,
  });

  factory ReceiptPayment.fromPayment(Payment p) {
    String label;
    String? ref;

    switch (p.method) {
      case PaymentMethod.cash:
        label = p.currency == 'USD' ? 'Efectivo USD' : 'Efectivo C\$';
        break;
      case PaymentMethod.card:
        final brand = p.cardBrand ?? 'TARJETA';
        final bank = p.bankPos != null ? ' (${p.bankPos})' : '';
        label = '$brand$bank';
        final hasVoucher = p.voucherCode != null &&
            p.voucherCode!.trim().isNotEmpty &&
            p.voucherCode!.trim().toUpperCase() != 'PENDIENTE';
        final hasLast4 = p.last4 != null && p.last4!.trim().isNotEmpty;
        if (hasVoucher && hasLast4) {
          ref = '${p.voucherCode!.trim()} (****${p.last4!.trim()})';
        } else if (hasVoucher) {
          ref = p.voucherCode!.trim();
        } else if (hasLast4) {
          ref = '****${p.last4!.trim()}';
        } else {
          ref = null;
        }
        break;
      case PaymentMethod.qr:
        label = 'Transferencia / QR';
        break;
      case PaymentMethod.points:
        label = 'Puntos Lealtad';
        break;
    }

    return ReceiptPayment(
      methodLabel: label,
      currency: p.currency,
      amount: p.amount,
      changeGiven: p.changeGiven,
      changeCurrency: p.changeCurrency,
      reference: ref,
    );
  }
}

/// Fully calculated, view-model representation of a sales receipt / invoice.
/// The printing renderer consumes this directly without performing any fiscal calculations.
class ReceiptDocument {
  final String businessName;
  final String? legalName;
  final String? ruc;
  final TaxRegime taxRegime;
  final String? address;
  final String? phone;
  final String? terminalId;

  /// Operator-assigned cash-register label for THIS terminal (e.g. "1",
  /// "BARRA"). Operational alias, NOT fiscal identity: [terminalId] stays the
  /// technical device id (serial). Null/blank -> the receipt omits the Caja
  /// line entirely, so an unlabelled terminal keeps printing exactly what it
  /// printed before this field existed.
  final String? cajaLabel;

  final String documentTitle;
  final String documentNumber;
  final DateTime date;
  final String? cashierName;
  final String? customerName;
  final String? customerRuc;
  final String? originInvoiceId;

  /// REQ-8 (slice 8a): the origin invoice's HUMAN fiscal number for DGI
  /// credit notes, resolved by the view model at print time. Null or blank
  /// → no origin line is rendered. The raw [originInvoiceId] (an internal
  /// UUID) must never reach the paper.
  final String? originDocumentReference;

  final List<ReceiptLine> lines;

  final double grossSubtotal;
  final double subtotal;
  final double discountTotal;
  final double exemptSubtotal;
  final double taxableSubtotal;
  final double totalTax;
  final double total;

  final double commercialRate;
  final double bcnOfficialRate;
  final double totalUsd;

  final List<ReceiptPayment> payments;
  /// DT 09-2007 1.7/1.8: fiscal payment condition ('CONTADO' | 'CREDITO').
  final String paymentCondition;
  final String? footerMessage;
  final List<int>? logoRasterBytes;
  final bool isTaxExempt;
  final bool globalTaxOverride;

  /// #540 AC-4 / LCT Art. 143.3: optional configured legal basis for temporary
  /// VAT exoneration (e.g. MHCP-INTUR-DGI agreement for Fiestas Patrias /
  /// Semana Santa / Navidad Sin IVA). Printed only when non-blank on exempt
  /// Régimen General receipts; never fabricated as a hardcoded literal.
  final String? taxExemptionReason;

  /// True when the source invoice was voided (anulada). Voided documents are
  /// never deleted (DGI DT 09-2007): they print with an ANULADO banner instead.
  final bool isCanceled;

  /// Reason recorded when the invoice was voided. Null for active invoices.
  final String? voidReason;

  /// D-13: true when this document is a REIMPRESIÓN — it reproduces the
  /// immutable fiscal snapshot taken at issuance, never current config.
  final bool isReprint;

  /// D-13: when this reprint was requested (printed on the copy next to the
  /// REIMPRESIÓN banner; the audit trail is the source of truth — no
  /// reprint counter is persisted).
  final DateTime? reprintAt;

  /// D-17 (P0): fiscal authorization number, printed at the bottom-right of
  /// the document (DT 09-2007 QUINTO). Null when the business has not
  /// configured it — null prints nothing, never a placeholder.
  final String? fiscalAuthorizationNumber;

  /// Voluntary tip snapshot captured at checkout (Batch 7 Slice 2). It is NOT
  /// part of the fiscal total (DGI INV-16.1): it renders as its own
  /// non-taxable block and never alters [total] or [totalUsd]. Zero when no
  /// tip was selected — a zero tip prints nothing.
  final double tipAmountNio;
  final double tipAmountUsd;
  final double? tipPercentage;

  /// Post-paid loyalty feedback (points/stamps earned or redeemed). It is
  /// presentation-only: it never affects fiscal figures. Null or without
  /// content renders no loyalty block. On first issuance it is the in-memory
  /// compute; on a reprint it is decoded from the snapshot persisted on the
  /// invoice (`invoices.loyalty_feedback_json`, issue #954), so the block
  /// prints exactly as issued and is never recomputed.
  final PostPaidFeedback? loyaltyFeedback;

  /// Issue #957: false only for the activation test page. A non-fiscal
  /// document is NOT a DGI comprobante: the renderer omits the regime header,
  /// the document number, the issuer RUC, the authorization code, the customer
  /// block and every amount, and leads with an explicit "NO ES FACTURA"
  /// banner. Defaults to true so every existing sale path stays byte-identical.
  final bool isFiscalDocument;

  /// Issue #924 (T5/S11/S24): content facts of the NON-FISCAL complementary
  /// voucher slip (comprobante complementario) printed after a sale that
  /// applied a vale commits. Null on every fiscal document AND on the test
  /// page, so both keep rendering byte-identically. The slip is a separate
  /// document — never extra lines on the DGI invoice — and the code is
  /// disclosed as dash-grouped TEXT (S12/D10: no QR).
  final String? voucherCode;

  /// Presentation-only display label of the discount the vale granted
  /// (amount + type, e.g. "C\$ 12.00 (10%)"), prebuilt by the view model:
  /// the canonical renderer never recomputes fiscal figures.
  final String? voucherDiscountLabel;

  /// The committed sale's human invoice number the vale was redeemed in.
  final String? voucherSaleReference;

  /// #539 S3 (DT 09-2007 3.3.b): manual contingency invoice back-entry
  /// cross-reference fields and copy banner ('ORIGINAL' /
  /// 'COPIA - ADJUNTAR COPIA MANUAL').
  final String? contingencyManualSeries;
  final String? contingencyManualNumber;
  final String? contingencyManualIssuedAt;
  final String? copyLabel;

  const ReceiptDocument({
    required this.businessName,
    this.legalName,
    this.ruc,
    required this.taxRegime,
    this.address,
    this.phone,
    this.terminalId,
    this.cajaLabel,
    required this.documentTitle,
    required this.documentNumber,
    required this.date,
    this.cashierName,
    this.customerName,
    this.customerRuc,
    this.originInvoiceId,
    this.originDocumentReference,
    required this.lines,
    double? grossSubtotal,
    required this.subtotal,
    this.discountTotal = 0.0,
    this.exemptSubtotal = 0.0,
    this.taxableSubtotal = 0.0,
    required this.totalTax,
    required this.total,
    this.commercialRate = 36.50,
    this.bcnOfficialRate = 36.6241,
    required this.totalUsd,
    this.payments = const [],
    this.paymentCondition = 'CONTADO',
    this.footerMessage,
    this.logoRasterBytes,
    this.isTaxExempt = false,
    this.globalTaxOverride = false,
    this.taxExemptionReason,
    this.isCanceled = false,
    this.voidReason,
    this.fiscalAuthorizationNumber,
    this.isReprint = false,
    this.reprintAt,
    this.tipAmountNio = 0.0,
    this.tipAmountUsd = 0.0,
    this.tipPercentage,
    this.loyaltyFeedback,
    this.isFiscalDocument = true,
    this.voucherCode,
    this.voucherDiscountLabel,
    this.voucherSaleReference,
    this.contingencyManualSeries,
    this.contingencyManualNumber,
    this.contingencyManualIssuedAt,
    this.copyLabel,
  }) : grossSubtotal = grossSubtotal ?? (discountTotal > 0 ? (subtotal + discountTotal) : subtotal);

  bool get isControlInterno => taxRegime.isControlInterno;
  bool get isCuotaFija => taxRegime.isCuotaFija;
  bool get isGlobalTaxExempt => isTaxExempt || globalTaxOverride;

  /// Issue #924 (T5): true when this non-fiscal document is the complementary
  /// voucher slip. Routes the canonical renderer's non-fiscal branch: the
  /// test page (no voucher content) keeps its exact prior rendering.
  bool get isVoucherSlip => (voucherCode?.trim().isNotEmpty ?? false);

  /// True when a manual contingency cross-reference is present (DT 09-2007 3.3.b).
  bool get hasContingencyReference =>
      (contingencyManualSeries?.trim().isNotEmpty ?? false) &&
      (contingencyManualNumber?.trim().isNotEmpty ?? false);

  /// True when a voluntary tip was captured. A zero tip is indistinguishable
  /// from "no tip": neither prints a tip block.
  bool get hasTip => tipAmountNio > 0;

  /// Amount the customer actually pays: fiscal total + voluntary tip. The
  /// payment breakdown is registered against this figure, so printing both
  /// keeps the receipt internally consistent.
  double get totalWithTipNio => total + tipAmountNio;
  double get totalWithTipUsd => totalUsd + tipAmountUsd;

  /// REQ-8 (slice 8a): [_resolveDocTitle] maps InvoiceType.creditNote to this
  /// exact title, so the formatter can gate the origin-reference block on the
  /// document type without carrying the whole enum.
  bool get isCreditNote => documentTitle == 'NOTA DE CREDITO';

  /// Replaces only printer transport artwork; all fiscal presentation remains intact.
  ReceiptDocument withLogoRasterBytes(List<int>? logoBytes) => ReceiptDocument(
        businessName: businessName,
        legalName: legalName,
        ruc: ruc,
        taxRegime: taxRegime,
        address: address,
        phone: phone,
        terminalId: terminalId,
        cajaLabel: cajaLabel,
        documentTitle: documentTitle,
        documentNumber: documentNumber,
        date: date,
        cashierName: cashierName,
        customerName: customerName,
        customerRuc: customerRuc,
        originInvoiceId: originInvoiceId,
        originDocumentReference: originDocumentReference,
        lines: lines,
        grossSubtotal: grossSubtotal,
        subtotal: subtotal,
        discountTotal: discountTotal,
        exemptSubtotal: exemptSubtotal,
        taxableSubtotal: taxableSubtotal,
        totalTax: totalTax,
        total: total,
        commercialRate: commercialRate,
        bcnOfficialRate: bcnOfficialRate,
        totalUsd: totalUsd,
        payments: payments,
        paymentCondition: paymentCondition,
        footerMessage: footerMessage,
        logoRasterBytes: logoBytes,
        isTaxExempt: isTaxExempt,
        globalTaxOverride: globalTaxOverride,
        taxExemptionReason: taxExemptionReason,
        isCanceled: isCanceled,
        voidReason: voidReason,
        fiscalAuthorizationNumber: fiscalAuthorizationNumber,
        isReprint: isReprint,
        reprintAt: reprintAt,
        tipAmountNio: tipAmountNio,
        tipAmountUsd: tipAmountUsd,
        tipPercentage: tipPercentage,
        loyaltyFeedback: loyaltyFeedback,
        isFiscalDocument: isFiscalDocument,
        voucherCode: voucherCode,
        voucherDiscountLabel: voucherDiscountLabel,
        voucherSaleReference: voucherSaleReference,
        contingencyManualSeries: contingencyManualSeries,
        contingencyManualNumber: contingencyManualNumber,
        contingencyManualIssuedAt: contingencyManualIssuedAt,
        copyLabel: copyLabel,
      );
  String get regimeHeader => taxRegime.receiptRegimeHeader;
  String? get fiscalNotice => taxRegime.fiscalNotice;
  double get changeGiven => payments.fold(0.0, (sum, p) => sum + p.changeGiven);

  /// Issue #957: a hardware test page, NOT a fiscal document.
  ///
  /// It carries no issuer RUC, no document number, no fiscal authorization, no
  /// regime header, no customer and no amounts, so the paper cannot be read as
  /// a DGI comprobante. The formatter always adds the "NO ES FACTURA" banner.
  /// [taxRegime] is required only because the model is shared with fiscal
  /// documents; the non-fiscal renderer never prints it.
  factory ReceiptDocument.nonFiscalTestPage({
    required String businessName,
    required TaxRegime taxRegime,
    required DateTime date,
    String? legalName,
    String? address,
    String? phone,
    String? cajaLabel,
    String? cashierName,
    List<int>? logoRasterBytes,
    String? footerMessage,
  }) {
    return ReceiptDocument(
      businessName: businessName,
      legalName: legalName,
      taxRegime: taxRegime,
      address: address,
      phone: phone,
      cajaLabel: cajaLabel,
      documentTitle: 'PRUEBA DE IMPRESION',
      documentNumber: '',
      date: date,
      cashierName: cashierName,
      lines: const <ReceiptLine>[],
      subtotal: 0,
      totalTax: 0,
      total: 0,
      totalUsd: 0,
      logoRasterBytes: logoRasterBytes,
      footerMessage: footerMessage ?? 'Fin de la prueba de impresion',
      isFiscalDocument: false,
    );
  }

  /// Issue #924 (T5/S11/S24/D10): the complementary NON-FISCAL voucher slip
  /// (comprobante complementario) printed right after a sale that applied a
  /// vale commits. It is a SEPARATE document — never extra lines on the DGI
  /// invoice (S24) — carrying no fiscal element: no regime header, no document
  /// number, no issuer RUC, no authorization code, no customer block and no
  /// amounts grid. The formatter leads with the "NO ES FACTURA" banner and
  /// discloses the dash-grouped code AS TEXT (S12/D10: no QR / `GS ( k`).
  /// [discountLabel] and [disclosure] arrive display-ready; the renderer never
  /// recomputes them.
  factory ReceiptDocument.nonFiscalVoucherSlip({
    required String businessName,
    required TaxRegime taxRegime,
    required DateTime date,
    String? legalName,
    String? address,
    String? phone,
    String? cajaLabel,
    String? cashierName,
    required String voucherCode,
    required String discountLabel,
    required String saleReference,
    required String disclosure,
  }) {
    return ReceiptDocument(
      businessName: businessName,
      legalName: legalName,
      taxRegime: taxRegime,
      address: address,
      phone: phone,
      cajaLabel: cajaLabel,
      documentTitle: 'VALE DE DESCUENTO',
      documentNumber: '',
      date: date,
      cashierName: cashierName,
      lines: const <ReceiptLine>[],
      subtotal: 0,
      totalTax: 0,
      total: 0,
      totalUsd: 0,
      footerMessage: disclosure,
      isFiscalDocument: false,
      voucherCode: voucherCode,
      voucherDiscountLabel: discountLabel,
      voucherSaleReference: saleReference,
    );
  }

  /// Builds a [ReceiptDocument] from an [Invoice] and related items and payments.
  factory ReceiptDocument.fromInvoice(
    Invoice invoice, {
    required List<InvoiceItem> items,
    required List<Payment> payments,
    String? businessName,
    String? legalName,
    String? ruc,
    String? address,
    String? phone,
    String? cashierName,

    /// Operator-assigned cash-register label for THIS terminal (NHILOS
    /// §45.1). Never the device serial: the serial is [Invoice.terminalId]
    /// and stays off the paper. Blank -> no Caja line.
    String? cajaLabel,
    String? customerName,
    String? customerRuc,
    required TaxRegime taxRegime,
    bool isTaxExempt = false,
    String? footerMessage,
    String? taxExemptionReason,
    List<int>? logoRasterBytes,
    String? fiscalAuthorizationNumber,
    bool isReprint = false,
    DateTime? reprintAt,
    String? originDocumentReference,
    PostPaidFeedback? loyaltyFeedback,
    String? copyLabel,
  }) {
    final receiptLines = items
        .map((item) => ReceiptLine.fromInvoiceItem(item, taxRegime: taxRegime))
        .toList();

    double computedGross = 0.0;
    double computedSubtotal = 0.0;
    double computedDiscount = 0.0;
    double computedExempt = 0.0;
    double computedTaxable = 0.0;
    double computedTax = 0.0;

    for (final line in receiptLines) {
      computedGross += line.grossAmount;
      computedSubtotal += line.lineSubtotal;
      computedDiscount += line.discount;
      if (taxRegime.isRegimenGeneral) {
        if (line.taxRate > 0) {
          computedTaxable += line.taxableBase;
        } else {
          computedExempt += line.exemptBase;
        }
      }
      computedTax += line.taxAmount;
    }

    final double effectiveSubtotal;
    final double effectiveTotalTax;
    final double effectiveTotal;

    if (!taxRegime.collectsIva) {
      effectiveSubtotal = invoice.subtotal > 0 ? invoice.subtotal : computedSubtotal;
      effectiveTotalTax = 0.0;
      effectiveTotal = invoice.total > 0 ? invoice.total : effectiveSubtotal;
    } else {
      final isExemptEffective = isTaxExempt || invoice.globalTaxOverride;
      effectiveSubtotal = invoice.subtotal > 0 ? invoice.subtotal : computedSubtotal;
      effectiveTotalTax = isExemptEffective ? 0.0 : (invoice.totalTax > 0 ? invoice.totalTax : computedTax);
      effectiveTotal = invoice.total > 0
          ? invoice.total
          : (isExemptEffective ? effectiveSubtotal : (effectiveSubtotal + effectiveTotalTax));
    }

    final commRate = invoice.commercialRate > 0
        ? invoice.commercialRate
        : (invoice.bcnOfficialRate > 0 ? invoice.bcnOfficialRate : 36.50);
    final totalUsdCalc = invoice.totalUsd > 0
        ? invoice.totalUsd
        : (effectiveTotal / (commRate > 0 ? commRate : 36.50));

    final docTitle = _resolveDocTitle(invoice.type, taxRegime);

    return ReceiptDocument(
      businessName: businessName?.trim().isNotEmpty == true ? businessName!.trim() : '',
      legalName: (legalName != null && legalName.trim().isNotEmpty && legalName.trim() != businessName?.trim())
          ? legalName.trim()
          : null,
      ruc: (!taxRegime.isControlInterno && ruc != null && ruc.trim().isNotEmpty)
          ? ruc.trim()
          : null,
      taxRegime: taxRegime,
      address: (address != null && address.trim().isNotEmpty) ? address.trim() : null,
      phone: (phone != null && phone.trim().isNotEmpty) ? phone.trim() : null,
      terminalId: invoice.terminalId,
      cajaLabel: (cajaLabel != null && cajaLabel.trim().isNotEmpty)
          ? cajaLabel.trim()
          : null,
      documentTitle: docTitle,
      documentNumber: invoice.number,
      date: invoice.createdAt,
      cashierName: (cashierName != null && cashierName.trim().isNotEmpty) ? cashierName.trim() : null,
      customerName: _isPrintableCustomerValue(customerName)
          ? customerName!.trim()
          : (_isPrintableCustomerValue(invoice.customerName)
              ? invoice.customerName!.trim()
              : null),
      customerRuc: _isPrintableCustomerValue(customerRuc)
          ? customerRuc!.trim()
          : (_isPrintableCustomerValue(invoice.customerTaxId)
              ? invoice.customerTaxId!.trim()
              : null),
      originInvoiceId: invoice.originInvoiceId,
      // REQ-8 (slice 8a): same honesty rule as the other header facts — a
      // blank-looking reference can never reach the paper.
      originDocumentReference:
          (originDocumentReference != null && originDocumentReference.trim().isNotEmpty)
              ? originDocumentReference.trim()
              : null,
      lines: receiptLines,
      grossSubtotal: computedGross > 0 ? computedGross : (effectiveSubtotal + computedDiscount),
      subtotal: effectiveSubtotal,
      discountTotal: computedDiscount,
      exemptSubtotal: computedExempt,
      taxableSubtotal: computedTaxable,
      totalTax: effectiveTotalTax,
      total: effectiveTotal,
      commercialRate: commRate,
      bcnOfficialRate: invoice.bcnOfficialRate > 0 ? invoice.bcnOfficialRate : 36.6241,
      totalUsd: totalUsdCalc,
      payments: payments.map(ReceiptPayment.fromPayment).toList(),
      paymentCondition: invoice.paymentCondition,
      footerMessage: footerMessage,
      logoRasterBytes: logoRasterBytes,
      isTaxExempt: taxRegime.isRegimenGeneral &&
          (isTaxExempt || invoice.globalTaxOverride || (computedExempt > 0 && computedTaxable == 0)),
      globalTaxOverride: invoice.globalTaxOverride,
      taxExemptionReason:
          (taxExemptionReason != null && taxExemptionReason.trim().isNotEmpty)
              ? taxExemptionReason.trim()
              : null,
      isCanceled: invoice.isCanceled,
      voidReason: invoice.voidReason,
      // D-17: trimmed and dropped when blank, so a blank-looking value can
      // never reach the paper (same honesty rule as the other header facts).
      fiscalAuthorizationNumber:
          (!taxRegime.isControlInterno &&
                  fiscalAuthorizationNumber != null &&
                  fiscalAuthorizationNumber.trim().isNotEmpty)
              ? fiscalAuthorizationNumber.trim()
              : null,
      isReprint: isReprint,
      reprintAt: reprintAt,
      // Tip snapshot as issued: printed verbatim, never recomputed (DGI
      // INV-16.1 — the tip is outside the taxable total). A null stored tip
      // is the same absence as zero and prints nothing.
      tipAmountNio: invoice.tipAmountNio ?? 0.0,
      tipAmountUsd: invoice.tipAmountUsd ?? 0.0,
      tipPercentage: invoice.tipPercentage,
      loyaltyFeedback: loyaltyFeedback,
      contingencyManualSeries:
          (invoice.contingencyManualSeries != null &&
                  invoice.contingencyManualSeries!.trim().isNotEmpty)
              ? invoice.contingencyManualSeries!.trim()
              : null,
      contingencyManualNumber:
          (invoice.contingencyManualNumber != null &&
                  invoice.contingencyManualNumber!.trim().isNotEmpty)
              ? invoice.contingencyManualNumber!.trim()
              : null,
      contingencyManualIssuedAt:
          (invoice.contingencyManualIssuedAt != null &&
                  invoice.contingencyManualIssuedAt!.trim().isNotEmpty)
              ? invoice.contingencyManualIssuedAt!.trim()
              : null,
      copyLabel: (copyLabel != null && copyLabel.trim().isNotEmpty)
          ? copyLabel.trim()
          : null,
    );
  }

  static String _resolveDocTitle(InvoiceType type, TaxRegime regime) {
    if (type == InvoiceType.creditNote) return 'NOTA DE CREDITO';
    return regime.defaultReceiptTitle;
  }
}
