// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'invoice.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

_$InvoiceImpl _$$InvoiceImplFromJson(Map<String, dynamic> json) =>
    _$InvoiceImpl(
      id: json['id'] as String,
      number: json['number'] as String,
      createdAt: DateTime.parse(json['createdAt'] as String),
      userId: json['userId'] as String,
      subtotal: (json['subtotal'] as num).toDouble(),
      totalTax: (json['totalTax'] as num).toDouble(),
      total: (json['total'] as num).toDouble(),
      isCanceled: json['isCanceled'] as bool? ?? false,
      voidReason: json['voidReason'] as String?,
      syncStatus:
          $enumDecodeNullable(_$SyncStatusEnumMap, json['syncStatus']) ??
              SyncStatus.pending,
      paymentStatus:
          $enumDecodeNullable(_$PaymentStatusEnumMap, json['paymentStatus']) ??
              PaymentStatus.pending,
      paymentCondition: json['paymentCondition'] as String? ?? 'CONTADO',
      type: $enumDecodeNullable(_$InvoiceTypeEnumMap, json['type']) ??
          InvoiceType.regular,
      customerId: json['customerId'] as String?,
      customerName: json['customerName'] as String?,
      customerTaxId: json['customerTaxId'] as String?,
      globalTaxOverride: json['globalTaxOverride'] as bool? ?? false,
      relatedInvoiceId: json['relatedInvoiceId'] as String?,
      originInvoiceId: json['originInvoiceId'] as String?,
      refundReasonPolicy: json['refundReasonPolicy'] as String?,
      refundReasonCode: json['refundReasonCode'] as String?,
      authorizedByUserId: json['authorizedByUserId'] as String?,
      authorizedByRole: json['authorizedByRole'] as String?,
      terminalId: json['terminalId'] as String?,
      shiftId: json['shiftId'] as String?,
      localIssueDate: json['localIssueDate'] as String?,
      tipAmountNio: (json['tipAmountNio'] as num?)?.toDouble(),
      tipAmountUsd: (json['tipAmountUsd'] as num?)?.toDouble(),
      tipPercentage: (json['tipPercentage'] as num?)?.toDouble(),
      tipEligibleBaseNio: (json['tipEligibleBaseNio'] as num?)?.toDouble(),
      sourceSequence: json['sourceSequence'] as int?,
      idempotencyKey: json['idempotencyKey'] as String?,
      payloadHash: json['payloadHash'] as String?,
      inventoryPolicyVersion: json['inventoryPolicyVersion'] as String?,
      inventoryOutcome: json['inventoryOutcome'] as String?,
      inventoryOutcomeReason: json['inventoryOutcomeReason'] as String?,
      bcnOfficialRate: (json['bcnOfficialRate'] as num?)?.toDouble() ?? 36.6241,
      commercialRate: (json['commercialRate'] as num?)?.toDouble() ?? 36.50,
      totalUsd: (json['totalUsd'] as num?)?.toDouble() ?? 0.0,
      contingencyManualSeries: json['contingencyManualSeries'] as String?,
      contingencyManualNumber: json['contingencyManualNumber'] as String?,
      contingencyManualIssuedAt: json['contingencyManualIssuedAt'] as String?,
      appliedPromotionCodes: (json['appliedPromotionCodes'] as List<dynamic>?)
              ?.map((e) => e as String)
              .toList() ??
          const [],
      appliedPromotionIds: (json['appliedPromotionIds'] as List<dynamic>?)
              ?.map((e) => e as String)
              .toList() ??
          const [],
      loyaltyFeedbackJson: json['loyaltyFeedbackJson'] as String?,
      voucherCode: json['voucherCode'] as String?,
      voucherId: json['voucherId'] as String?,
      voucherRedemptionId: json['voucherRedemptionId'] as String?,
    );

Map<String, dynamic> _$$InvoiceImplToJson(_$InvoiceImpl instance) =>
    <String, dynamic>{
      'id': instance.id,
      'number': instance.number,
      'createdAt': instance.createdAt.toIso8601String(),
      'userId': instance.userId,
      'subtotal': instance.subtotal,
      'totalTax': instance.totalTax,
      'total': instance.total,
      'isCanceled': instance.isCanceled,
      'voidReason': instance.voidReason,
      'syncStatus': _$SyncStatusEnumMap[instance.syncStatus]!,
      'paymentStatus': _$PaymentStatusEnumMap[instance.paymentStatus]!,
      'paymentCondition': instance.paymentCondition,
      'type': _$InvoiceTypeEnumMap[instance.type]!,
      'customerId': instance.customerId,
      'customerName': instance.customerName,
      'customerTaxId': instance.customerTaxId,
      'globalTaxOverride': instance.globalTaxOverride,
      'relatedInvoiceId': instance.relatedInvoiceId,
      'originInvoiceId': instance.originInvoiceId,
      'refundReasonPolicy': instance.refundReasonPolicy,
      'refundReasonCode': instance.refundReasonCode,
      'authorizedByUserId': instance.authorizedByUserId,
      'authorizedByRole': instance.authorizedByRole,
      'terminalId': instance.terminalId,
      'shiftId': instance.shiftId,
      'localIssueDate': instance.localIssueDate,
      'tipAmountNio': instance.tipAmountNio,
      'tipAmountUsd': instance.tipAmountUsd,
      'tipPercentage': instance.tipPercentage,
      'tipEligibleBaseNio': instance.tipEligibleBaseNio,
      'sourceSequence': instance.sourceSequence,
      'idempotencyKey': instance.idempotencyKey,
      'payloadHash': instance.payloadHash,
      'inventoryPolicyVersion': instance.inventoryPolicyVersion,
      'inventoryOutcome': instance.inventoryOutcome,
      'inventoryOutcomeReason': instance.inventoryOutcomeReason,
      'bcnOfficialRate': instance.bcnOfficialRate,
      'commercialRate': instance.commercialRate,
      'totalUsd': instance.totalUsd,
      'contingencyManualSeries': instance.contingencyManualSeries,
      'contingencyManualNumber': instance.contingencyManualNumber,
      'contingencyManualIssuedAt': instance.contingencyManualIssuedAt,
      'appliedPromotionCodes': instance.appliedPromotionCodes,
      'appliedPromotionIds': instance.appliedPromotionIds,
      'loyaltyFeedbackJson': instance.loyaltyFeedbackJson,
      'voucherCode': instance.voucherCode,
      'voucherId': instance.voucherId,
      'voucherRedemptionId': instance.voucherRedemptionId,
    };

const _$SyncStatusEnumMap = {
  SyncStatus.pending: 'pending',
  SyncStatus.synced: 'synced',
  SyncStatus.error: 'error',
};

const _$PaymentStatusEnumMap = {
  PaymentStatus.pending: 'pending',
  PaymentStatus.partial: 'partial',
  PaymentStatus.paid: 'paid',
};

const _$InvoiceTypeEnumMap = {
  InvoiceType.regular: 'regular',
  InvoiceType.creditNote: 'creditNote',
};
