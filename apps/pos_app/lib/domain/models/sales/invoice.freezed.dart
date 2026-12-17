// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint
// ignore_for_file: unused_element, deprecated_member_use, deprecated_member_use_from_same_package, use_function_type_syntax_for_parameters, unnecessary_const, avoid_init_to_null, invalid_override_different_default_values_named, prefer_expression_function_bodies, annotate_overrides, invalid_annotation_target, unnecessary_question_mark

part of 'invoice.dart';

// **************************************************************************
// FreezedGenerator
// **************************************************************************

T _$identity<T>(T value) => value;

final _privateConstructorUsedError = UnsupportedError(
    'It seems like you constructed your class using `MyClass._()`. This constructor is only meant to be used by freezed and you are not supposed to need it nor use it.\nPlease check the documentation here for more information: https://github.com/rrousselGit/freezed#adding-getters-and-methods-to-our-models');

Invoice _$InvoiceFromJson(Map<String, dynamic> json) {
  return _Invoice.fromJson(json);
}

/// @nodoc
mixin _$Invoice {
  String get id => throw _privateConstructorUsedError; // UUID
  String get number =>
      throw _privateConstructorUsedError; // Formatted: 001-001-01-00000001
  DateTime get createdAt => throw _privateConstructorUsedError;
  String get userId => throw _privateConstructorUsedError;
  double get subtotal => throw _privateConstructorUsedError;
  double get totalTax => throw _privateConstructorUsedError;
  double get total => throw _privateConstructorUsedError;
  bool get isCanceled => throw _privateConstructorUsedError;
  String? get voidReason => throw _privateConstructorUsedError;
  SyncStatus get syncStatus => throw _privateConstructorUsedError;
  PaymentStatus get paymentStatus => throw _privateConstructorUsedError;

  /// DT 09-2007 1.7/1.8: fiscal payment condition ('CONTADO' | 'CREDITO').
  /// Persisted at issuance so every invoice explicitly states its condition.
  String get paymentCondition => throw _privateConstructorUsedError;
  InvoiceType get type => throw _privateConstructorUsedError;
  String? get customerId => throw _privateConstructorUsedError;

  /// Factura con nombre: snapshot fiscal del nombre del cliente
  /// capturado en el cobro o precargado desde un cliente registrado.
  String? get customerName => throw _privateConstructorUsedError;

  /// Factura con nombre: snapshot fiscal de Cédula o RUC del cliente
  /// capturado en el cobro o precargado desde un cliente registrado.
  String? get customerTaxId => throw _privateConstructorUsedError;
  bool get globalTaxOverride => throw _privateConstructorUsedError;
  String? get relatedInvoiceId =>
      throw _privateConstructorUsedError; // For Credit Notes
  String? get originInvoiceId => throw _privateConstructorUsedError;
  String? get refundReasonPolicy => throw _privateConstructorUsedError;
  String? get refundReasonCode => throw _privateConstructorUsedError;
  String? get authorizedByUserId => throw _privateConstructorUsedError;
  String? get authorizedByRole => throw _privateConstructorUsedError;
  String? get terminalId => throw _privateConstructorUsedError;

  /// #551: the open cashier shift bound at issuance (B1a-4/D-11). Lives
  /// on [InvoiceEntity.shiftId] (assigned after [SalesMapper
  /// .toInvoiceEntity] at checkout); carried on the domain model only so
  /// [SalesMapper.toSyncJson] can project it to the cloud. Null = issued
  /// with no open shift — never fabricated.
  String? get shiftId => throw _privateConstructorUsedError;

  /// #551: the local calendar date fixed at issuance (D-12). Mirrors
  /// [InvoiceEntity.localIssueDate]; travels in the sync payload so the
  /// backend can evaluate voidability on its own calendar. Never
  /// recomputed from [createdAt].
  String? get localIssueDate => throw _privateConstructorUsedError;

  /// Batch 7 Slice 2 (PRD §21 / Architecture Spec §33.4 / AD-10): the
  /// voluntary tip snapshot captured at checkout. The tip is NOT part of
  /// the taxable total (DGI INV-16.1); it is stored as issued and never
  /// recomputed. Null = no tip was selected. Travels to the cloud via
  /// [SalesMapper.toSyncJson] so the backend mirrors the fiscal document.
  double? get tipAmountNio => throw _privateConstructorUsedError;
  double? get tipAmountUsd => throw _privateConstructorUsedError;
  double? get tipPercentage => throw _privateConstructorUsedError;
  double? get tipEligibleBaseNio => throw _privateConstructorUsedError;
  int? get sourceSequence => throw _privateConstructorUsedError;
  String? get idempotencyKey => throw _privateConstructorUsedError;
  String? get payloadHash => throw _privateConstructorUsedError;
  String? get inventoryPolicyVersion => throw _privateConstructorUsedError;
  String? get inventoryOutcome => throw _privateConstructorUsedError;
  String? get inventoryOutcomeReason => throw _privateConstructorUsedError;
  double get bcnOfficialRate => throw _privateConstructorUsedError;
  double get commercialRate => throw _privateConstructorUsedError;
  double get totalUsd => throw _privateConstructorUsedError;

  /// #539 S3 (DT 09-2007 3.3.a/3.3.b): manual contingency invoice back-entry
  /// cross-reference fields (series, number, ISO YYYY-MM-DD issue date).
  String? get contingencyManualSeries => throw _privateConstructorUsedError;
  String? get contingencyManualNumber => throw _privateConstructorUsedError;
  String? get contingencyManualIssuedAt => throw _privateConstructorUsedError;

  /// Issue #946: códigos portadores (bearer) realmente canjeados en esta
  /// venta. Vacío = ninguno. Viaja al backend (solo cuando no está vacío,
  /// para no mover el hash de los payloads ya receipted) para que el
  /// contador `used_count` del código se incremente sin necesitar un
  /// customer vinculado.
  List<String> get appliedPromotionCodes => throw _privateConstructorUsedError;

  /// Issue #1132 (opción B): ids de las promociones APLICADAS con
  /// `restrictionType != 'bearer'` (los códigos portadores siguen viajando
  /// por `appliedPromotionCodes`). Vacío = ninguno. Viaja al backend (solo
  /// cuando no está vacío, para no mover el hash de los payloads ya
  /// receipted) para que `used_count` del convenio/customer/global se
  /// incremente aunque no haya código presentado.
  List<String> get appliedPromotionIds => throw _privateConstructorUsedError;

  /// Issue #954: snapshot JSON del bloque LEALTAD impreso en la primera
  /// emisión (puntos ganados/canjeados y saldo resultante). Null = la
  /// factura no llevó bloque o se emitió antes del snapshot; su reimpresión
  /// lo omite, nunca lo recalcula. Local-only: NO viaja en
  /// [SalesMapper.toSyncJson] (bloque no fiscal, sin espejo en backend).
  String? get loyaltyFeedbackJson => throw _privateConstructorUsedError;

  /// Issue #924 (T4/D13): registro LOCAL del vale aplicado a esta venta
  /// (código presentado en formato legible, id del instrumento y id de la
  /// fila RESERVED del ledger que la factura consumió). El descuento del
  /// vale viaja como origen propio «vale» del breakdown por línea y NO
  /// entra en appliedPromotionCodes/Ids (no existe promoción en el
  /// backend para él). LOCAL-ONLY: nunca viaja en
  /// [SalesMapper.toSyncJson]; la confirmación al backend va por
  /// POST /vouchers/confirm con estos datos.
  String? get voucherCode => throw _privateConstructorUsedError;
  String? get voucherId => throw _privateConstructorUsedError;
  String? get voucherRedemptionId => throw _privateConstructorUsedError;

  Map<String, dynamic> toJson() => throw _privateConstructorUsedError;
  @JsonKey(ignore: true)
  $InvoiceCopyWith<Invoice> get copyWith => throw _privateConstructorUsedError;
}

/// @nodoc
abstract class $InvoiceCopyWith<$Res> {
  factory $InvoiceCopyWith(Invoice value, $Res Function(Invoice) then) =
      _$InvoiceCopyWithImpl<$Res, Invoice>;
  @useResult
  $Res call(
      {String id,
      String number,
      DateTime createdAt,
      String userId,
      double subtotal,
      double totalTax,
      double total,
      bool isCanceled,
      String? voidReason,
      SyncStatus syncStatus,
      PaymentStatus paymentStatus,
      String paymentCondition,
      InvoiceType type,
      String? customerId,
      String? customerName,
      String? customerTaxId,
      bool globalTaxOverride,
      String? relatedInvoiceId,
      String? originInvoiceId,
      String? refundReasonPolicy,
      String? refundReasonCode,
      String? authorizedByUserId,
      String? authorizedByRole,
      String? terminalId,
      String? shiftId,
      String? localIssueDate,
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
      double bcnOfficialRate,
      double commercialRate,
      double totalUsd,
      String? contingencyManualSeries,
      String? contingencyManualNumber,
      String? contingencyManualIssuedAt,
      List<String> appliedPromotionCodes,
      List<String> appliedPromotionIds,
      String? loyaltyFeedbackJson,
      String? voucherCode,
      String? voucherId,
      String? voucherRedemptionId});
}

/// @nodoc
class _$InvoiceCopyWithImpl<$Res, $Val extends Invoice>
    implements $InvoiceCopyWith<$Res> {
  _$InvoiceCopyWithImpl(this._value, this._then);

  // ignore: unused_field
  final $Val _value;
  // ignore: unused_field
  final $Res Function($Val) _then;

  @pragma('vm:prefer-inline')
  @override
  $Res call({
    Object? id = null,
    Object? number = null,
    Object? createdAt = null,
    Object? userId = null,
    Object? subtotal = null,
    Object? totalTax = null,
    Object? total = null,
    Object? isCanceled = null,
    Object? voidReason = freezed,
    Object? syncStatus = null,
    Object? paymentStatus = null,
    Object? paymentCondition = null,
    Object? type = null,
    Object? customerId = freezed,
    Object? customerName = freezed,
    Object? customerTaxId = freezed,
    Object? globalTaxOverride = null,
    Object? relatedInvoiceId = freezed,
    Object? originInvoiceId = freezed,
    Object? refundReasonPolicy = freezed,
    Object? refundReasonCode = freezed,
    Object? authorizedByUserId = freezed,
    Object? authorizedByRole = freezed,
    Object? terminalId = freezed,
    Object? shiftId = freezed,
    Object? localIssueDate = freezed,
    Object? tipAmountNio = freezed,
    Object? tipAmountUsd = freezed,
    Object? tipPercentage = freezed,
    Object? tipEligibleBaseNio = freezed,
    Object? sourceSequence = freezed,
    Object? idempotencyKey = freezed,
    Object? payloadHash = freezed,
    Object? inventoryPolicyVersion = freezed,
    Object? inventoryOutcome = freezed,
    Object? inventoryOutcomeReason = freezed,
    Object? bcnOfficialRate = null,
    Object? commercialRate = null,
    Object? totalUsd = null,
    Object? contingencyManualSeries = freezed,
    Object? contingencyManualNumber = freezed,
    Object? contingencyManualIssuedAt = freezed,
    Object? appliedPromotionCodes = null,
    Object? appliedPromotionIds = null,
    Object? loyaltyFeedbackJson = freezed,
    Object? voucherCode = freezed,
    Object? voucherId = freezed,
    Object? voucherRedemptionId = freezed,
  }) {
    return _then(_value.copyWith(
      id: null == id
          ? _value.id
          : id // ignore: cast_nullable_to_non_nullable
              as String,
      number: null == number
          ? _value.number
          : number // ignore: cast_nullable_to_non_nullable
              as String,
      createdAt: null == createdAt
          ? _value.createdAt
          : createdAt // ignore: cast_nullable_to_non_nullable
              as DateTime,
      userId: null == userId
          ? _value.userId
          : userId // ignore: cast_nullable_to_non_nullable
              as String,
      subtotal: null == subtotal
          ? _value.subtotal
          : subtotal // ignore: cast_nullable_to_non_nullable
              as double,
      totalTax: null == totalTax
          ? _value.totalTax
          : totalTax // ignore: cast_nullable_to_non_nullable
              as double,
      total: null == total
          ? _value.total
          : total // ignore: cast_nullable_to_non_nullable
              as double,
      isCanceled: null == isCanceled
          ? _value.isCanceled
          : isCanceled // ignore: cast_nullable_to_non_nullable
              as bool,
      voidReason: freezed == voidReason
          ? _value.voidReason
          : voidReason // ignore: cast_nullable_to_non_nullable
              as String?,
      syncStatus: null == syncStatus
          ? _value.syncStatus
          : syncStatus // ignore: cast_nullable_to_non_nullable
              as SyncStatus,
      paymentStatus: null == paymentStatus
          ? _value.paymentStatus
          : paymentStatus // ignore: cast_nullable_to_non_nullable
              as PaymentStatus,
      paymentCondition: null == paymentCondition
          ? _value.paymentCondition
          : paymentCondition // ignore: cast_nullable_to_non_nullable
              as String,
      type: null == type
          ? _value.type
          : type // ignore: cast_nullable_to_non_nullable
              as InvoiceType,
      customerId: freezed == customerId
          ? _value.customerId
          : customerId // ignore: cast_nullable_to_non_nullable
              as String?,
      customerName: freezed == customerName
          ? _value.customerName
          : customerName // ignore: cast_nullable_to_non_nullable
              as String?,
      customerTaxId: freezed == customerTaxId
          ? _value.customerTaxId
          : customerTaxId // ignore: cast_nullable_to_non_nullable
              as String?,
      globalTaxOverride: null == globalTaxOverride
          ? _value.globalTaxOverride
          : globalTaxOverride // ignore: cast_nullable_to_non_nullable
              as bool,
      relatedInvoiceId: freezed == relatedInvoiceId
          ? _value.relatedInvoiceId
          : relatedInvoiceId // ignore: cast_nullable_to_non_nullable
              as String?,
      originInvoiceId: freezed == originInvoiceId
          ? _value.originInvoiceId
          : originInvoiceId // ignore: cast_nullable_to_non_nullable
              as String?,
      refundReasonPolicy: freezed == refundReasonPolicy
          ? _value.refundReasonPolicy
          : refundReasonPolicy // ignore: cast_nullable_to_non_nullable
              as String?,
      refundReasonCode: freezed == refundReasonCode
          ? _value.refundReasonCode
          : refundReasonCode // ignore: cast_nullable_to_non_nullable
              as String?,
      authorizedByUserId: freezed == authorizedByUserId
          ? _value.authorizedByUserId
          : authorizedByUserId // ignore: cast_nullable_to_non_nullable
              as String?,
      authorizedByRole: freezed == authorizedByRole
          ? _value.authorizedByRole
          : authorizedByRole // ignore: cast_nullable_to_non_nullable
              as String?,
      terminalId: freezed == terminalId
          ? _value.terminalId
          : terminalId // ignore: cast_nullable_to_non_nullable
              as String?,
      shiftId: freezed == shiftId
          ? _value.shiftId
          : shiftId // ignore: cast_nullable_to_non_nullable
              as String?,
      localIssueDate: freezed == localIssueDate
          ? _value.localIssueDate
          : localIssueDate // ignore: cast_nullable_to_non_nullable
              as String?,
      tipAmountNio: freezed == tipAmountNio
          ? _value.tipAmountNio
          : tipAmountNio // ignore: cast_nullable_to_non_nullable
              as double?,
      tipAmountUsd: freezed == tipAmountUsd
          ? _value.tipAmountUsd
          : tipAmountUsd // ignore: cast_nullable_to_non_nullable
              as double?,
      tipPercentage: freezed == tipPercentage
          ? _value.tipPercentage
          : tipPercentage // ignore: cast_nullable_to_non_nullable
              as double?,
      tipEligibleBaseNio: freezed == tipEligibleBaseNio
          ? _value.tipEligibleBaseNio
          : tipEligibleBaseNio // ignore: cast_nullable_to_non_nullable
              as double?,
      sourceSequence: freezed == sourceSequence
          ? _value.sourceSequence
          : sourceSequence // ignore: cast_nullable_to_non_nullable
              as int?,
      idempotencyKey: freezed == idempotencyKey
          ? _value.idempotencyKey
          : idempotencyKey // ignore: cast_nullable_to_non_nullable
              as String?,
      payloadHash: freezed == payloadHash
          ? _value.payloadHash
          : payloadHash // ignore: cast_nullable_to_non_nullable
              as String?,
      inventoryPolicyVersion: freezed == inventoryPolicyVersion
          ? _value.inventoryPolicyVersion
          : inventoryPolicyVersion // ignore: cast_nullable_to_non_nullable
              as String?,
      inventoryOutcome: freezed == inventoryOutcome
          ? _value.inventoryOutcome
          : inventoryOutcome // ignore: cast_nullable_to_non_nullable
              as String?,
      inventoryOutcomeReason: freezed == inventoryOutcomeReason
          ? _value.inventoryOutcomeReason
          : inventoryOutcomeReason // ignore: cast_nullable_to_non_nullable
              as String?,
      bcnOfficialRate: null == bcnOfficialRate
          ? _value.bcnOfficialRate
          : bcnOfficialRate // ignore: cast_nullable_to_non_nullable
              as double,
      commercialRate: null == commercialRate
          ? _value.commercialRate
          : commercialRate // ignore: cast_nullable_to_non_nullable
              as double,
      totalUsd: null == totalUsd
          ? _value.totalUsd
          : totalUsd // ignore: cast_nullable_to_non_nullable
              as double,
      contingencyManualSeries: freezed == contingencyManualSeries
          ? _value.contingencyManualSeries
          : contingencyManualSeries // ignore: cast_nullable_to_non_nullable
              as String?,
      contingencyManualNumber: freezed == contingencyManualNumber
          ? _value.contingencyManualNumber
          : contingencyManualNumber // ignore: cast_nullable_to_non_nullable
              as String?,
      contingencyManualIssuedAt: freezed == contingencyManualIssuedAt
          ? _value.contingencyManualIssuedAt
          : contingencyManualIssuedAt // ignore: cast_nullable_to_non_nullable
              as String?,
      appliedPromotionCodes: null == appliedPromotionCodes
          ? _value.appliedPromotionCodes
          : appliedPromotionCodes // ignore: cast_nullable_to_non_nullable
              as List<String>,
      appliedPromotionIds: null == appliedPromotionIds
          ? _value.appliedPromotionIds
          : appliedPromotionIds // ignore: cast_nullable_to_non_nullable
              as List<String>,
      loyaltyFeedbackJson: freezed == loyaltyFeedbackJson
          ? _value.loyaltyFeedbackJson
          : loyaltyFeedbackJson // ignore: cast_nullable_to_non_nullable
              as String?,
      voucherCode: freezed == voucherCode
          ? _value.voucherCode
          : voucherCode // ignore: cast_nullable_to_non_nullable
              as String?,
      voucherId: freezed == voucherId
          ? _value.voucherId
          : voucherId // ignore: cast_nullable_to_non_nullable
              as String?,
      voucherRedemptionId: freezed == voucherRedemptionId
          ? _value.voucherRedemptionId
          : voucherRedemptionId // ignore: cast_nullable_to_non_nullable
              as String?,
    ) as $Val);
  }
}

/// @nodoc
abstract class _$$InvoiceImplCopyWith<$Res> implements $InvoiceCopyWith<$Res> {
  factory _$$InvoiceImplCopyWith(
          _$InvoiceImpl value, $Res Function(_$InvoiceImpl) then) =
      __$$InvoiceImplCopyWithImpl<$Res>;
  @override
  @useResult
  $Res call(
      {String id,
      String number,
      DateTime createdAt,
      String userId,
      double subtotal,
      double totalTax,
      double total,
      bool isCanceled,
      String? voidReason,
      SyncStatus syncStatus,
      PaymentStatus paymentStatus,
      String paymentCondition,
      InvoiceType type,
      String? customerId,
      String? customerName,
      String? customerTaxId,
      bool globalTaxOverride,
      String? relatedInvoiceId,
      String? originInvoiceId,
      String? refundReasonPolicy,
      String? refundReasonCode,
      String? authorizedByUserId,
      String? authorizedByRole,
      String? terminalId,
      String? shiftId,
      String? localIssueDate,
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
      double bcnOfficialRate,
      double commercialRate,
      double totalUsd,
      String? contingencyManualSeries,
      String? contingencyManualNumber,
      String? contingencyManualIssuedAt,
      List<String> appliedPromotionCodes,
      List<String> appliedPromotionIds,
      String? loyaltyFeedbackJson,
      String? voucherCode,
      String? voucherId,
      String? voucherRedemptionId});
}

/// @nodoc
class __$$InvoiceImplCopyWithImpl<$Res>
    extends _$InvoiceCopyWithImpl<$Res, _$InvoiceImpl>
    implements _$$InvoiceImplCopyWith<$Res> {
  __$$InvoiceImplCopyWithImpl(
      _$InvoiceImpl _value, $Res Function(_$InvoiceImpl) _then)
      : super(_value, _then);

  @pragma('vm:prefer-inline')
  @override
  $Res call({
    Object? id = null,
    Object? number = null,
    Object? createdAt = null,
    Object? userId = null,
    Object? subtotal = null,
    Object? totalTax = null,
    Object? total = null,
    Object? isCanceled = null,
    Object? voidReason = freezed,
    Object? syncStatus = null,
    Object? paymentStatus = null,
    Object? paymentCondition = null,
    Object? type = null,
    Object? customerId = freezed,
    Object? customerName = freezed,
    Object? customerTaxId = freezed,
    Object? globalTaxOverride = null,
    Object? relatedInvoiceId = freezed,
    Object? originInvoiceId = freezed,
    Object? refundReasonPolicy = freezed,
    Object? refundReasonCode = freezed,
    Object? authorizedByUserId = freezed,
    Object? authorizedByRole = freezed,
    Object? terminalId = freezed,
    Object? shiftId = freezed,
    Object? localIssueDate = freezed,
    Object? tipAmountNio = freezed,
    Object? tipAmountUsd = freezed,
    Object? tipPercentage = freezed,
    Object? tipEligibleBaseNio = freezed,
    Object? sourceSequence = freezed,
    Object? idempotencyKey = freezed,
    Object? payloadHash = freezed,
    Object? inventoryPolicyVersion = freezed,
    Object? inventoryOutcome = freezed,
    Object? inventoryOutcomeReason = freezed,
    Object? bcnOfficialRate = null,
    Object? commercialRate = null,
    Object? totalUsd = null,
    Object? contingencyManualSeries = freezed,
    Object? contingencyManualNumber = freezed,
    Object? contingencyManualIssuedAt = freezed,
    Object? appliedPromotionCodes = null,
    Object? appliedPromotionIds = null,
    Object? loyaltyFeedbackJson = freezed,
    Object? voucherCode = freezed,
    Object? voucherId = freezed,
    Object? voucherRedemptionId = freezed,
  }) {
    return _then(_$InvoiceImpl(
      id: null == id
          ? _value.id
          : id // ignore: cast_nullable_to_non_nullable
              as String,
      number: null == number
          ? _value.number
          : number // ignore: cast_nullable_to_non_nullable
              as String,
      createdAt: null == createdAt
          ? _value.createdAt
          : createdAt // ignore: cast_nullable_to_non_nullable
              as DateTime,
      userId: null == userId
          ? _value.userId
          : userId // ignore: cast_nullable_to_non_nullable
              as String,
      subtotal: null == subtotal
          ? _value.subtotal
          : subtotal // ignore: cast_nullable_to_non_nullable
              as double,
      totalTax: null == totalTax
          ? _value.totalTax
          : totalTax // ignore: cast_nullable_to_non_nullable
              as double,
      total: null == total
          ? _value.total
          : total // ignore: cast_nullable_to_non_nullable
              as double,
      isCanceled: null == isCanceled
          ? _value.isCanceled
          : isCanceled // ignore: cast_nullable_to_non_nullable
              as bool,
      voidReason: freezed == voidReason
          ? _value.voidReason
          : voidReason // ignore: cast_nullable_to_non_nullable
              as String?,
      syncStatus: null == syncStatus
          ? _value.syncStatus
          : syncStatus // ignore: cast_nullable_to_non_nullable
              as SyncStatus,
      paymentStatus: null == paymentStatus
          ? _value.paymentStatus
          : paymentStatus // ignore: cast_nullable_to_non_nullable
              as PaymentStatus,
      paymentCondition: null == paymentCondition
          ? _value.paymentCondition
          : paymentCondition // ignore: cast_nullable_to_non_nullable
              as String,
      type: null == type
          ? _value.type
          : type // ignore: cast_nullable_to_non_nullable
              as InvoiceType,
      customerId: freezed == customerId
          ? _value.customerId
          : customerId // ignore: cast_nullable_to_non_nullable
              as String?,
      customerName: freezed == customerName
          ? _value.customerName
          : customerName // ignore: cast_nullable_to_non_nullable
              as String?,
      customerTaxId: freezed == customerTaxId
          ? _value.customerTaxId
          : customerTaxId // ignore: cast_nullable_to_non_nullable
              as String?,
      globalTaxOverride: null == globalTaxOverride
          ? _value.globalTaxOverride
          : globalTaxOverride // ignore: cast_nullable_to_non_nullable
              as bool,
      relatedInvoiceId: freezed == relatedInvoiceId
          ? _value.relatedInvoiceId
          : relatedInvoiceId // ignore: cast_nullable_to_non_nullable
              as String?,
      originInvoiceId: freezed == originInvoiceId
          ? _value.originInvoiceId
          : originInvoiceId // ignore: cast_nullable_to_non_nullable
              as String?,
      refundReasonPolicy: freezed == refundReasonPolicy
          ? _value.refundReasonPolicy
          : refundReasonPolicy // ignore: cast_nullable_to_non_nullable
              as String?,
      refundReasonCode: freezed == refundReasonCode
          ? _value.refundReasonCode
          : refundReasonCode // ignore: cast_nullable_to_non_nullable
              as String?,
      authorizedByUserId: freezed == authorizedByUserId
          ? _value.authorizedByUserId
          : authorizedByUserId // ignore: cast_nullable_to_non_nullable
              as String?,
      authorizedByRole: freezed == authorizedByRole
          ? _value.authorizedByRole
          : authorizedByRole // ignore: cast_nullable_to_non_nullable
              as String?,
      terminalId: freezed == terminalId
          ? _value.terminalId
          : terminalId // ignore: cast_nullable_to_non_nullable
              as String?,
      shiftId: freezed == shiftId
          ? _value.shiftId
          : shiftId // ignore: cast_nullable_to_non_nullable
              as String?,
      localIssueDate: freezed == localIssueDate
          ? _value.localIssueDate
          : localIssueDate // ignore: cast_nullable_to_non_nullable
              as String?,
      tipAmountNio: freezed == tipAmountNio
          ? _value.tipAmountNio
          : tipAmountNio // ignore: cast_nullable_to_non_nullable
              as double?,
      tipAmountUsd: freezed == tipAmountUsd
          ? _value.tipAmountUsd
          : tipAmountUsd // ignore: cast_nullable_to_non_nullable
              as double?,
      tipPercentage: freezed == tipPercentage
          ? _value.tipPercentage
          : tipPercentage // ignore: cast_nullable_to_non_nullable
              as double?,
      tipEligibleBaseNio: freezed == tipEligibleBaseNio
          ? _value.tipEligibleBaseNio
          : tipEligibleBaseNio // ignore: cast_nullable_to_non_nullable
              as double?,
      sourceSequence: freezed == sourceSequence
          ? _value.sourceSequence
          : sourceSequence // ignore: cast_nullable_to_non_nullable
              as int?,
      idempotencyKey: freezed == idempotencyKey
          ? _value.idempotencyKey
          : idempotencyKey // ignore: cast_nullable_to_non_nullable
              as String?,
      payloadHash: freezed == payloadHash
          ? _value.payloadHash
          : payloadHash // ignore: cast_nullable_to_non_nullable
              as String?,
      inventoryPolicyVersion: freezed == inventoryPolicyVersion
          ? _value.inventoryPolicyVersion
          : inventoryPolicyVersion // ignore: cast_nullable_to_non_nullable
              as String?,
      inventoryOutcome: freezed == inventoryOutcome
          ? _value.inventoryOutcome
          : inventoryOutcome // ignore: cast_nullable_to_non_nullable
              as String?,
      inventoryOutcomeReason: freezed == inventoryOutcomeReason
          ? _value.inventoryOutcomeReason
          : inventoryOutcomeReason // ignore: cast_nullable_to_non_nullable
              as String?,
      bcnOfficialRate: null == bcnOfficialRate
          ? _value.bcnOfficialRate
          : bcnOfficialRate // ignore: cast_nullable_to_non_nullable
              as double,
      commercialRate: null == commercialRate
          ? _value.commercialRate
          : commercialRate // ignore: cast_nullable_to_non_nullable
              as double,
      totalUsd: null == totalUsd
          ? _value.totalUsd
          : totalUsd // ignore: cast_nullable_to_non_nullable
              as double,
      contingencyManualSeries: freezed == contingencyManualSeries
          ? _value.contingencyManualSeries
          : contingencyManualSeries // ignore: cast_nullable_to_non_nullable
              as String?,
      contingencyManualNumber: freezed == contingencyManualNumber
          ? _value.contingencyManualNumber
          : contingencyManualNumber // ignore: cast_nullable_to_non_nullable
              as String?,
      contingencyManualIssuedAt: freezed == contingencyManualIssuedAt
          ? _value.contingencyManualIssuedAt
          : contingencyManualIssuedAt // ignore: cast_nullable_to_non_nullable
              as String?,
      appliedPromotionCodes: null == appliedPromotionCodes
          ? _value._appliedPromotionCodes
          : appliedPromotionCodes // ignore: cast_nullable_to_non_nullable
              as List<String>,
      appliedPromotionIds: null == appliedPromotionIds
          ? _value._appliedPromotionIds
          : appliedPromotionIds // ignore: cast_nullable_to_non_nullable
              as List<String>,
      loyaltyFeedbackJson: freezed == loyaltyFeedbackJson
          ? _value.loyaltyFeedbackJson
          : loyaltyFeedbackJson // ignore: cast_nullable_to_non_nullable
              as String?,
      voucherCode: freezed == voucherCode
          ? _value.voucherCode
          : voucherCode // ignore: cast_nullable_to_non_nullable
              as String?,
      voucherId: freezed == voucherId
          ? _value.voucherId
          : voucherId // ignore: cast_nullable_to_non_nullable
              as String?,
      voucherRedemptionId: freezed == voucherRedemptionId
          ? _value.voucherRedemptionId
          : voucherRedemptionId // ignore: cast_nullable_to_non_nullable
              as String?,
    ));
  }
}

/// @nodoc
@JsonSerializable()
class _$InvoiceImpl implements _Invoice {
  const _$InvoiceImpl(
      {required this.id,
      required this.number,
      required this.createdAt,
      required this.userId,
      required this.subtotal,
      required this.totalTax,
      required this.total,
      this.isCanceled = false,
      this.voidReason,
      this.syncStatus = SyncStatus.pending,
      this.paymentStatus = PaymentStatus.pending,
      this.paymentCondition = 'CONTADO',
      this.type = InvoiceType.regular,
      this.customerId,
      this.customerName,
      this.customerTaxId,
      this.globalTaxOverride = false,
      this.relatedInvoiceId,
      this.originInvoiceId,
      this.refundReasonPolicy,
      this.refundReasonCode,
      this.authorizedByUserId,
      this.authorizedByRole,
      this.terminalId,
      this.shiftId,
      this.localIssueDate,
      this.tipAmountNio,
      this.tipAmountUsd,
      this.tipPercentage,
      this.tipEligibleBaseNio,
      this.sourceSequence,
      this.idempotencyKey,
      this.payloadHash,
      this.inventoryPolicyVersion,
      this.inventoryOutcome,
      this.inventoryOutcomeReason,
      this.bcnOfficialRate = 36.6241,
      this.commercialRate = 36.50,
      this.totalUsd = 0.0,
      this.contingencyManualSeries,
      this.contingencyManualNumber,
      this.contingencyManualIssuedAt,
      final List<String> appliedPromotionCodes = const [],
      final List<String> appliedPromotionIds = const [],
      this.loyaltyFeedbackJson,
      this.voucherCode,
      this.voucherId,
      this.voucherRedemptionId})
      : _appliedPromotionCodes = appliedPromotionCodes,
        _appliedPromotionIds = appliedPromotionIds;

  factory _$InvoiceImpl.fromJson(Map<String, dynamic> json) =>
      _$$InvoiceImplFromJson(json);

  @override
  final String id;
// UUID
  @override
  final String number;
// Formatted: 001-001-01-00000001
  @override
  final DateTime createdAt;
  @override
  final String userId;
  @override
  final double subtotal;
  @override
  final double totalTax;
  @override
  final double total;
  @override
  @JsonKey()
  final bool isCanceled;
  @override
  final String? voidReason;
  @override
  @JsonKey()
  final SyncStatus syncStatus;
  @override
  @JsonKey()
  final PaymentStatus paymentStatus;

  /// DT 09-2007 1.7/1.8: fiscal payment condition ('CONTADO' | 'CREDITO').
  /// Persisted at issuance so every invoice explicitly states its condition.
  @override
  @JsonKey()
  final String paymentCondition;
  @override
  @JsonKey()
  final InvoiceType type;
  @override
  final String? customerId;

  /// Factura con nombre: snapshot fiscal del nombre del cliente
  /// capturado en el cobro o precargado desde un cliente registrado.
  @override
  final String? customerName;

  /// Factura con nombre: snapshot fiscal de Cédula o RUC del cliente
  /// capturado en el cobro o precargado desde un cliente registrado.
  @override
  final String? customerTaxId;
  @override
  @JsonKey()
  final bool globalTaxOverride;
  @override
  final String? relatedInvoiceId;
// For Credit Notes
  @override
  final String? originInvoiceId;
  @override
  final String? refundReasonPolicy;
  @override
  final String? refundReasonCode;
  @override
  final String? authorizedByUserId;
  @override
  final String? authorizedByRole;
  @override
  final String? terminalId;

  /// #551: the open cashier shift bound at issuance (B1a-4/D-11). Lives
  /// on [InvoiceEntity.shiftId] (assigned after [SalesMapper
  /// .toInvoiceEntity] at checkout); carried on the domain model only so
  /// [SalesMapper.toSyncJson] can project it to the cloud. Null = issued
  /// with no open shift — never fabricated.
  @override
  final String? shiftId;

  /// #551: the local calendar date fixed at issuance (D-12). Mirrors
  /// [InvoiceEntity.localIssueDate]; travels in the sync payload so the
  /// backend can evaluate voidability on its own calendar. Never
  /// recomputed from [createdAt].
  @override
  final String? localIssueDate;

  /// Batch 7 Slice 2 (PRD §21 / Architecture Spec §33.4 / AD-10): the
  /// voluntary tip snapshot captured at checkout. The tip is NOT part of
  /// the taxable total (DGI INV-16.1); it is stored as issued and never
  /// recomputed. Null = no tip was selected. Travels to the cloud via
  /// [SalesMapper.toSyncJson] so the backend mirrors the fiscal document.
  @override
  final double? tipAmountNio;
  @override
  final double? tipAmountUsd;
  @override
  final double? tipPercentage;
  @override
  final double? tipEligibleBaseNio;
  @override
  final int? sourceSequence;
  @override
  final String? idempotencyKey;
  @override
  final String? payloadHash;
  @override
  final String? inventoryPolicyVersion;
  @override
  final String? inventoryOutcome;
  @override
  final String? inventoryOutcomeReason;
  @override
  @JsonKey()
  final double bcnOfficialRate;
  @override
  @JsonKey()
  final double commercialRate;
  @override
  @JsonKey()
  final double totalUsd;

  /// #539 S3 (DT 09-2007 3.3.a/3.3.b): manual contingency invoice back-entry
  /// cross-reference fields (series, number, ISO YYYY-MM-DD issue date).
  @override
  final String? contingencyManualSeries;
  @override
  final String? contingencyManualNumber;
  @override
  final String? contingencyManualIssuedAt;

  /// Issue #946: códigos portadores (bearer) realmente canjeados en esta
  /// venta. Vacío = ninguno. Viaja al backend (solo cuando no está vacío,
  /// para no mover el hash de los payloads ya receipted) para que el
  /// contador `used_count` del código se incremente sin necesitar un
  /// customer vinculado.
  final List<String> _appliedPromotionCodes;

  /// Issue #946: códigos portadores (bearer) realmente canjeados en esta
  /// venta. Vacío = ninguno. Viaja al backend (solo cuando no está vacío,
  /// para no mover el hash de los payloads ya receipted) para que el
  /// contador `used_count` del código se incremente sin necesitar un
  /// customer vinculado.
  @override
  @JsonKey()
  List<String> get appliedPromotionCodes {
    if (_appliedPromotionCodes is EqualUnmodifiableListView)
      return _appliedPromotionCodes;
    // ignore: implicit_dynamic_type
    return EqualUnmodifiableListView(_appliedPromotionCodes);
  }

  /// Issue #1132 (opción B): ids de las promociones APLICADAS con
  /// `restrictionType != 'bearer'` (los códigos portadores siguen viajando
  /// por `appliedPromotionCodes`). Vacío = ninguno. Viaja al backend (solo
  /// cuando no está vacío, para no mover el hash de los payloads ya
  /// receipted) para que `used_count` del convenio/customer/global se
  /// incremente aunque no haya código presentado.
  final List<String> _appliedPromotionIds;

  /// Issue #1132 (opción B): ids de las promociones APLICADAS con
  /// `restrictionType != 'bearer'` (los códigos portadores siguen viajando
  /// por `appliedPromotionCodes`). Vacío = ninguno. Viaja al backend (solo
  /// cuando no está vacío, para no mover el hash de los payloads ya
  /// receipted) para que `used_count` del convenio/customer/global se
  /// incremente aunque no haya código presentado.
  @override
  @JsonKey()
  List<String> get appliedPromotionIds {
    if (_appliedPromotionIds is EqualUnmodifiableListView)
      return _appliedPromotionIds;
    // ignore: implicit_dynamic_type
    return EqualUnmodifiableListView(_appliedPromotionIds);
  }

  /// Issue #954: snapshot JSON del bloque LEALTAD impreso en la primera
  /// emisión (puntos ganados/canjeados y saldo resultante). Null = la
  /// factura no llevó bloque o se emitió antes del snapshot; su reimpresión
  /// lo omite, nunca lo recalcula. Local-only: NO viaja en
  /// [SalesMapper.toSyncJson] (bloque no fiscal, sin espejo en backend).
  @override
  final String? loyaltyFeedbackJson;

  /// Issue #924 (T4/D13): registro LOCAL del vale aplicado a esta venta
  /// (código presentado en formato legible, id del instrumento y id de la
  /// fila RESERVED del ledger que la factura consumió). El descuento del
  /// vale viaja como origen propio «vale» del breakdown por línea y NO
  /// entra en appliedPromotionCodes/Ids (no existe promoción en el
  /// backend para él). LOCAL-ONLY: nunca viaja en
  /// [SalesMapper.toSyncJson]; la confirmación al backend va por
  /// POST /vouchers/confirm con estos datos.
  @override
  final String? voucherCode;
  @override
  final String? voucherId;
  @override
  final String? voucherRedemptionId;

  @override
  String toString() {
    return 'Invoice(id: $id, number: $number, createdAt: $createdAt, userId: $userId, subtotal: $subtotal, totalTax: $totalTax, total: $total, isCanceled: $isCanceled, voidReason: $voidReason, syncStatus: $syncStatus, paymentStatus: $paymentStatus, paymentCondition: $paymentCondition, type: $type, customerId: $customerId, customerName: $customerName, customerTaxId: $customerTaxId, globalTaxOverride: $globalTaxOverride, relatedInvoiceId: $relatedInvoiceId, originInvoiceId: $originInvoiceId, refundReasonPolicy: $refundReasonPolicy, refundReasonCode: $refundReasonCode, authorizedByUserId: $authorizedByUserId, authorizedByRole: $authorizedByRole, terminalId: $terminalId, shiftId: $shiftId, localIssueDate: $localIssueDate, tipAmountNio: $tipAmountNio, tipAmountUsd: $tipAmountUsd, tipPercentage: $tipPercentage, tipEligibleBaseNio: $tipEligibleBaseNio, sourceSequence: $sourceSequence, idempotencyKey: $idempotencyKey, payloadHash: $payloadHash, inventoryPolicyVersion: $inventoryPolicyVersion, inventoryOutcome: $inventoryOutcome, inventoryOutcomeReason: $inventoryOutcomeReason, bcnOfficialRate: $bcnOfficialRate, commercialRate: $commercialRate, totalUsd: $totalUsd, contingencyManualSeries: $contingencyManualSeries, contingencyManualNumber: $contingencyManualNumber, contingencyManualIssuedAt: $contingencyManualIssuedAt, appliedPromotionCodes: $appliedPromotionCodes, appliedPromotionIds: $appliedPromotionIds, loyaltyFeedbackJson: $loyaltyFeedbackJson, voucherCode: $voucherCode, voucherId: $voucherId, voucherRedemptionId: $voucherRedemptionId)';
  }

  @override
  bool operator ==(Object other) {
    return identical(this, other) ||
        (other.runtimeType == runtimeType &&
            other is _$InvoiceImpl &&
            (identical(other.id, id) || other.id == id) &&
            (identical(other.number, number) || other.number == number) &&
            (identical(other.createdAt, createdAt) ||
                other.createdAt == createdAt) &&
            (identical(other.userId, userId) || other.userId == userId) &&
            (identical(other.subtotal, subtotal) ||
                other.subtotal == subtotal) &&
            (identical(other.totalTax, totalTax) ||
                other.totalTax == totalTax) &&
            (identical(other.total, total) || other.total == total) &&
            (identical(other.isCanceled, isCanceled) ||
                other.isCanceled == isCanceled) &&
            (identical(other.voidReason, voidReason) ||
                other.voidReason == voidReason) &&
            (identical(other.syncStatus, syncStatus) ||
                other.syncStatus == syncStatus) &&
            (identical(other.paymentStatus, paymentStatus) ||
                other.paymentStatus == paymentStatus) &&
            (identical(other.paymentCondition, paymentCondition) ||
                other.paymentCondition == paymentCondition) &&
            (identical(other.type, type) || other.type == type) &&
            (identical(other.customerId, customerId) ||
                other.customerId == customerId) &&
            (identical(other.customerName, customerName) ||
                other.customerName == customerName) &&
            (identical(other.customerTaxId, customerTaxId) ||
                other.customerTaxId == customerTaxId) &&
            (identical(other.globalTaxOverride, globalTaxOverride) ||
                other.globalTaxOverride == globalTaxOverride) &&
            (identical(other.relatedInvoiceId, relatedInvoiceId) ||
                other.relatedInvoiceId == relatedInvoiceId) &&
            (identical(other.originInvoiceId, originInvoiceId) ||
                other.originInvoiceId == originInvoiceId) &&
            (identical(other.refundReasonPolicy, refundReasonPolicy) ||
                other.refundReasonPolicy == refundReasonPolicy) &&
            (identical(other.refundReasonCode, refundReasonCode) ||
                other.refundReasonCode == refundReasonCode) &&
            (identical(other.authorizedByUserId, authorizedByUserId) ||
                other.authorizedByUserId == authorizedByUserId) &&
            (identical(other.authorizedByRole, authorizedByRole) ||
                other.authorizedByRole == authorizedByRole) &&
            (identical(other.terminalId, terminalId) ||
                other.terminalId == terminalId) &&
            (identical(other.shiftId, shiftId) || other.shiftId == shiftId) &&
            (identical(other.localIssueDate, localIssueDate) ||
                other.localIssueDate == localIssueDate) &&
            (identical(other.tipAmountNio, tipAmountNio) ||
                other.tipAmountNio == tipAmountNio) &&
            (identical(other.tipAmountUsd, tipAmountUsd) ||
                other.tipAmountUsd == tipAmountUsd) &&
            (identical(other.tipPercentage, tipPercentage) ||
                other.tipPercentage == tipPercentage) &&
            (identical(other.tipEligibleBaseNio, tipEligibleBaseNio) ||
                other.tipEligibleBaseNio == tipEligibleBaseNio) &&
            (identical(other.sourceSequence, sourceSequence) ||
                other.sourceSequence == sourceSequence) &&
            (identical(other.idempotencyKey, idempotencyKey) ||
                other.idempotencyKey == idempotencyKey) &&
            (identical(other.payloadHash, payloadHash) ||
                other.payloadHash == payloadHash) &&
            (identical(other.inventoryPolicyVersion, inventoryPolicyVersion) ||
                other.inventoryPolicyVersion == inventoryPolicyVersion) &&
            (identical(other.inventoryOutcome, inventoryOutcome) ||
                other.inventoryOutcome == inventoryOutcome) &&
            (identical(other.inventoryOutcomeReason, inventoryOutcomeReason) ||
                other.inventoryOutcomeReason == inventoryOutcomeReason) &&
            (identical(other.bcnOfficialRate, bcnOfficialRate) ||
                other.bcnOfficialRate == bcnOfficialRate) &&
            (identical(other.commercialRate, commercialRate) ||
                other.commercialRate == commercialRate) &&
            (identical(other.totalUsd, totalUsd) ||
                other.totalUsd == totalUsd) &&
            (identical(other.contingencyManualSeries, contingencyManualSeries) ||
                other.contingencyManualSeries == contingencyManualSeries) &&
            (identical(other.contingencyManualNumber, contingencyManualNumber) ||
                other.contingencyManualNumber == contingencyManualNumber) &&
            (identical(other.contingencyManualIssuedAt, contingencyManualIssuedAt) ||
                other.contingencyManualIssuedAt == contingencyManualIssuedAt) &&
            const DeepCollectionEquality()
                .equals(other._appliedPromotionCodes, _appliedPromotionCodes) &&
            const DeepCollectionEquality()
                .equals(other._appliedPromotionIds, _appliedPromotionIds) &&
            (identical(other.loyaltyFeedbackJson, loyaltyFeedbackJson) ||
                other.loyaltyFeedbackJson == loyaltyFeedbackJson) &&
            (identical(other.voucherCode, voucherCode) ||
                other.voucherCode == voucherCode) &&
            (identical(other.voucherId, voucherId) ||
                other.voucherId == voucherId) &&
            (identical(other.voucherRedemptionId, voucherRedemptionId) ||
                other.voucherRedemptionId == voucherRedemptionId));
  }

  @JsonKey(ignore: true)
  @override
  int get hashCode => Object.hashAll([
        runtimeType,
        id,
        number,
        createdAt,
        userId,
        subtotal,
        totalTax,
        total,
        isCanceled,
        voidReason,
        syncStatus,
        paymentStatus,
        paymentCondition,
        type,
        customerId,
        customerName,
        customerTaxId,
        globalTaxOverride,
        relatedInvoiceId,
        originInvoiceId,
        refundReasonPolicy,
        refundReasonCode,
        authorizedByUserId,
        authorizedByRole,
        terminalId,
        shiftId,
        localIssueDate,
        tipAmountNio,
        tipAmountUsd,
        tipPercentage,
        tipEligibleBaseNio,
        sourceSequence,
        idempotencyKey,
        payloadHash,
        inventoryPolicyVersion,
        inventoryOutcome,
        inventoryOutcomeReason,
        bcnOfficialRate,
        commercialRate,
        totalUsd,
        contingencyManualSeries,
        contingencyManualNumber,
        contingencyManualIssuedAt,
        const DeepCollectionEquality().hash(_appliedPromotionCodes),
        const DeepCollectionEquality().hash(_appliedPromotionIds),
        loyaltyFeedbackJson,
        voucherCode,
        voucherId,
        voucherRedemptionId
      ]);

  @JsonKey(ignore: true)
  @override
  @pragma('vm:prefer-inline')
  _$$InvoiceImplCopyWith<_$InvoiceImpl> get copyWith =>
      __$$InvoiceImplCopyWithImpl<_$InvoiceImpl>(this, _$identity);

  @override
  Map<String, dynamic> toJson() {
    return _$$InvoiceImplToJson(
      this,
    );
  }
}

abstract class _Invoice implements Invoice {
  const factory _Invoice(
      {required final String id,
      required final String number,
      required final DateTime createdAt,
      required final String userId,
      required final double subtotal,
      required final double totalTax,
      required final double total,
      final bool isCanceled,
      final String? voidReason,
      final SyncStatus syncStatus,
      final PaymentStatus paymentStatus,
      final String paymentCondition,
      final InvoiceType type,
      final String? customerId,
      final String? customerName,
      final String? customerTaxId,
      final bool globalTaxOverride,
      final String? relatedInvoiceId,
      final String? originInvoiceId,
      final String? refundReasonPolicy,
      final String? refundReasonCode,
      final String? authorizedByUserId,
      final String? authorizedByRole,
      final String? terminalId,
      final String? shiftId,
      final String? localIssueDate,
      final double? tipAmountNio,
      final double? tipAmountUsd,
      final double? tipPercentage,
      final double? tipEligibleBaseNio,
      final int? sourceSequence,
      final String? idempotencyKey,
      final String? payloadHash,
      final String? inventoryPolicyVersion,
      final String? inventoryOutcome,
      final String? inventoryOutcomeReason,
      final double bcnOfficialRate,
      final double commercialRate,
      final double totalUsd,
      final String? contingencyManualSeries,
      final String? contingencyManualNumber,
      final String? contingencyManualIssuedAt,
      final List<String> appliedPromotionCodes,
      final List<String> appliedPromotionIds,
      final String? loyaltyFeedbackJson,
      final String? voucherCode,
      final String? voucherId,
      final String? voucherRedemptionId}) = _$InvoiceImpl;

  factory _Invoice.fromJson(Map<String, dynamic> json) = _$InvoiceImpl.fromJson;

  @override
  String get id;
  @override // UUID
  String get number;
  @override // Formatted: 001-001-01-00000001
  DateTime get createdAt;
  @override
  String get userId;
  @override
  double get subtotal;
  @override
  double get totalTax;
  @override
  double get total;
  @override
  bool get isCanceled;
  @override
  String? get voidReason;
  @override
  SyncStatus get syncStatus;
  @override
  PaymentStatus get paymentStatus;
  @override

  /// DT 09-2007 1.7/1.8: fiscal payment condition ('CONTADO' | 'CREDITO').
  /// Persisted at issuance so every invoice explicitly states its condition.
  String get paymentCondition;
  @override
  InvoiceType get type;
  @override
  String? get customerId;
  @override

  /// Factura con nombre: snapshot fiscal del nombre del cliente
  /// capturado en el cobro o precargado desde un cliente registrado.
  String? get customerName;
  @override

  /// Factura con nombre: snapshot fiscal de Cédula o RUC del cliente
  /// capturado en el cobro o precargado desde un cliente registrado.
  String? get customerTaxId;
  @override
  bool get globalTaxOverride;
  @override
  String? get relatedInvoiceId;
  @override // For Credit Notes
  String? get originInvoiceId;
  @override
  String? get refundReasonPolicy;
  @override
  String? get refundReasonCode;
  @override
  String? get authorizedByUserId;
  @override
  String? get authorizedByRole;
  @override
  String? get terminalId;
  @override

  /// #551: the open cashier shift bound at issuance (B1a-4/D-11). Lives
  /// on [InvoiceEntity.shiftId] (assigned after [SalesMapper
  /// .toInvoiceEntity] at checkout); carried on the domain model only so
  /// [SalesMapper.toSyncJson] can project it to the cloud. Null = issued
  /// with no open shift — never fabricated.
  String? get shiftId;
  @override

  /// #551: the local calendar date fixed at issuance (D-12). Mirrors
  /// [InvoiceEntity.localIssueDate]; travels in the sync payload so the
  /// backend can evaluate voidability on its own calendar. Never
  /// recomputed from [createdAt].
  String? get localIssueDate;
  @override

  /// Batch 7 Slice 2 (PRD §21 / Architecture Spec §33.4 / AD-10): the
  /// voluntary tip snapshot captured at checkout. The tip is NOT part of
  /// the taxable total (DGI INV-16.1); it is stored as issued and never
  /// recomputed. Null = no tip was selected. Travels to the cloud via
  /// [SalesMapper.toSyncJson] so the backend mirrors the fiscal document.
  double? get tipAmountNio;
  @override
  double? get tipAmountUsd;
  @override
  double? get tipPercentage;
  @override
  double? get tipEligibleBaseNio;
  @override
  int? get sourceSequence;
  @override
  String? get idempotencyKey;
  @override
  String? get payloadHash;
  @override
  String? get inventoryPolicyVersion;
  @override
  String? get inventoryOutcome;
  @override
  String? get inventoryOutcomeReason;
  @override
  double get bcnOfficialRate;
  @override
  double get commercialRate;
  @override
  double get totalUsd;
  @override

  /// #539 S3 (DT 09-2007 3.3.a/3.3.b): manual contingency invoice back-entry
  /// cross-reference fields (series, number, ISO YYYY-MM-DD issue date).
  String? get contingencyManualSeries;
  @override
  String? get contingencyManualNumber;
  @override
  String? get contingencyManualIssuedAt;
  @override

  /// Issue #946: códigos portadores (bearer) realmente canjeados en esta
  /// venta. Vacío = ninguno. Viaja al backend (solo cuando no está vacío,
  /// para no mover el hash de los payloads ya receipted) para que el
  /// contador `used_count` del código se incremente sin necesitar un
  /// customer vinculado.
  List<String> get appliedPromotionCodes;
  @override

  /// Issue #1132 (opción B): ids de las promociones APLICADAS con
  /// `restrictionType != 'bearer'` (los códigos portadores siguen viajando
  /// por `appliedPromotionCodes`). Vacío = ninguno. Viaja al backend (solo
  /// cuando no está vacío, para no mover el hash de los payloads ya
  /// receipted) para que `used_count` del convenio/customer/global se
  /// incremente aunque no haya código presentado.
  List<String> get appliedPromotionIds;
  @override

  /// Issue #954: snapshot JSON del bloque LEALTAD impreso en la primera
  /// emisión (puntos ganados/canjeados y saldo resultante). Null = la
  /// factura no llevó bloque o se emitió antes del snapshot; su reimpresión
  /// lo omite, nunca lo recalcula. Local-only: NO viaja en
  /// [SalesMapper.toSyncJson] (bloque no fiscal, sin espejo en backend).
  String? get loyaltyFeedbackJson;
  @override

  /// Issue #924 (T4/D13): registro LOCAL del vale aplicado a esta venta
  /// (código presentado en formato legible, id del instrumento y id de la
  /// fila RESERVED del ledger que la factura consumió). El descuento del
  /// vale viaja como origen propio «vale» del breakdown por línea y NO
  /// entra en appliedPromotionCodes/Ids (no existe promoción en el
  /// backend para él). LOCAL-ONLY: nunca viaja en
  /// [SalesMapper.toSyncJson]; la confirmación al backend va por
  /// POST /vouchers/confirm con estos datos.
  String? get voucherCode;
  @override
  String? get voucherId;
  @override
  String? get voucherRedemptionId;
  @override
  @JsonKey(ignore: true)
  _$$InvoiceImplCopyWith<_$InvoiceImpl> get copyWith =>
      throw _privateConstructorUsedError;
}
