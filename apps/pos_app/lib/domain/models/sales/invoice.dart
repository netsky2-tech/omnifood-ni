import 'package:freezed_annotation/freezed_annotation.dart';
// To reuse SyncStatus if needed, or define locally

part 'invoice.freezed.dart';
part 'invoice.g.dart';

enum PaymentStatus { pending, partial, paid }

enum SyncStatus { pending, synced, error }

enum InvoiceType { regular, creditNote }

@freezed
class Invoice with _$Invoice {
  const factory Invoice({
    required String id, // UUID
    required String number, // Formatted: 001-001-01-00000001
    required DateTime createdAt,
    required String userId,
    required double subtotal,
    required double totalTax,
    required double total,
    @Default(false) bool isCanceled,
    String? voidReason,
    @Default(SyncStatus.pending) SyncStatus syncStatus,
    @Default(PaymentStatus.pending) PaymentStatus paymentStatus,
    /// DT 09-2007 1.7/1.8: fiscal payment condition ('CONTADO' | 'CREDITO').
    /// Persisted at issuance so every invoice explicitly states its condition.
    @Default('CONTADO') String paymentCondition,
    @Default(InvoiceType.regular) InvoiceType type,
    String? customerId,

    /// Factura con nombre: snapshot fiscal del nombre del cliente
    /// capturado en el cobro o precargado desde un cliente registrado.
    String? customerName,

    /// Factura con nombre: snapshot fiscal de Cédula o RUC del cliente
    /// capturado en el cobro o precargado desde un cliente registrado.
    String? customerTaxId,

    @Default(false) bool globalTaxOverride,
    String? relatedInvoiceId, // For Credit Notes
    String? originInvoiceId,
    String? refundReasonPolicy,
    String? refundReasonCode,
    String? authorizedByUserId,
    String? authorizedByRole,
    String? terminalId,

    /// #551: the open cashier shift bound at issuance (B1a-4/D-11). Lives
    /// on [InvoiceEntity.shiftId] (assigned after [SalesMapper
    /// .toInvoiceEntity] at checkout); carried on the domain model only so
    /// [SalesMapper.toSyncJson] can project it to the cloud. Null = issued
    /// with no open shift — never fabricated.
    String? shiftId,

    /// #551: the local calendar date fixed at issuance (D-12). Mirrors
    /// [InvoiceEntity.localIssueDate]; travels in the sync payload so the
    /// backend can evaluate voidability on its own calendar. Never
    /// recomputed from [createdAt].
    String? localIssueDate,

    /// Batch 7 Slice 2 (PRD §21 / Architecture Spec §33.4 / AD-10): the
    /// voluntary tip snapshot captured at checkout. The tip is NOT part of
    /// the taxable total (DGI INV-16.1); it is stored as issued and never
    /// recomputed. Null = no tip was selected. Travels to the cloud via
    /// [SalesMapper.toSyncJson] so the backend mirrors the fiscal document.
    double? tipAmountNio,
    double? tipAmountUsd,
    double? tipPercentage,
    double? tipEligibleBaseNio,
    int? sourceSequence,
    String? idempotencyKey,
    String? payloadHash,
    String? inventoryPolicyVersion,
    String? inventoryOutcome,
    String? inventoryOutcomeReason,
    @Default(36.6241) double bcnOfficialRate,
    @Default(36.50) double commercialRate,
    @Default(0.0) double totalUsd,

    /// #539 S3 (DT 09-2007 3.3.a/3.3.b): manual contingency invoice back-entry
    /// cross-reference fields (series, number, ISO YYYY-MM-DD issue date).
    String? contingencyManualSeries,
    String? contingencyManualNumber,
    String? contingencyManualIssuedAt,

    /// Issue #946: códigos portadores (bearer) realmente canjeados en esta
    /// venta. Vacío = ninguno. Viaja al backend (solo cuando no está vacío,
    /// para no mover el hash de los payloads ya receipted) para que el
    /// contador `used_count` del código se incremente sin necesitar un
    /// customer vinculado.
    @Default([]) List<String> appliedPromotionCodes,

    /// Issue #1132 (opción B): ids de las promociones APLICADAS con
    /// `restrictionType != 'bearer'` (los códigos portadores siguen viajando
    /// por `appliedPromotionCodes`). Vacío = ninguno. Viaja al backend (solo
    /// cuando no está vacío, para no mover el hash de los payloads ya
    /// receipted) para que `used_count` del convenio/customer/global se
    /// incremente aunque no haya código presentado.
    @Default([]) List<String> appliedPromotionIds,

    /// Issue #954: snapshot JSON del bloque LEALTAD impreso en la primera
    /// emisión (puntos ganados/canjeados y saldo resultante). Null = la
    /// factura no llevó bloque o se emitió antes del snapshot; su reimpresión
    /// lo omite, nunca lo recalcula. Local-only: NO viaja en
    /// [SalesMapper.toSyncJson] (bloque no fiscal, sin espejo en backend).
    String? loyaltyFeedbackJson,

    /// Issue #924 (T4/D13): registro LOCAL del vale aplicado a esta venta
    /// (código presentado en formato legible, id del instrumento y id de la
    /// fila RESERVED del ledger que la factura consumió). El descuento del
    /// vale viaja como origen propio «vale» del breakdown por línea y NO
    /// entra en appliedPromotionCodes/Ids (no existe promoción en el
    /// backend para él). LOCAL-ONLY: nunca viaja en
    /// [SalesMapper.toSyncJson]; la confirmación al backend va por
    /// POST /vouchers/confirm con estos datos.
    String? voucherCode,
    String? voucherId,
    String? voucherRedemptionId,
  }) = _Invoice;

  factory Invoice.fromJson(Map<String, dynamic> json) =>
      _$InvoiceFromJson(json);
}
