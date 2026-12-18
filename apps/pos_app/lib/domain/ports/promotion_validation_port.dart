import '../models/sales/promotion.dart';

/// Issue #948 (D1, D7): server-authoritative promotion snapshot returned by
/// `POST /promotions/validate`. The POS keeps computing the discount locally
/// via [PromotionsEngine] using this snapshot for the current sale.
class PromotionSnapshot {
  final String id;
  final String? code;
  final String name;
  final PromotionType type;
  final String? restrictionType;
  final String? targetCustomerId;
  final String? targetProductId;
  final String? targetCategoryId;
  final double discountValue;
  final double minPurchase;
  final int buyQuantity;
  final int getQuantity;
  final int priority;
  final bool isStackable;
  final List<int> daysOfWeek;
  final String? startTime;
  final String? endTime;
  final int? startDate;
  final int? endDate;
  final bool isActive;
  final int? maxUses;
  final String? maxUsesPeriod;
  final String? maxUsesWindowStartedAt;
  final int usedCount;

  const PromotionSnapshot({
    required this.id,
    required this.code,
    required this.name,
    required this.type,
    required this.restrictionType,
    required this.targetCustomerId,
    this.targetProductId,
    this.targetCategoryId,
    required this.discountValue,
    required this.minPurchase,
    this.buyQuantity = 0,
    this.getQuantity = 0,
    this.priority = 0,
    this.isStackable = true,
    this.daysOfWeek = const [],
    this.startTime,
    this.endTime,
    required this.startDate,
    required this.endDate,
    required this.isActive,
    required this.maxUses,
    required this.maxUsesPeriod,
    this.maxUsesWindowStartedAt,
    required this.usedCount,
  });

  static PromotionSnapshot? fromJson(Map<String, dynamic>? json) {
    if (json == null) return null;
    final id = json['id'];
    final name = json['name'];
    if (id is! String || id.isEmpty || name is! String || name.isEmpty) {
      return null;
    }

    final type = _parsePromotionType(json['type'] as String?);
    if (type == null) return null;

    return PromotionSnapshot(
      id: id,
      code: json['code'] is String ? json['code'] as String : null,
      name: name,
      type: type,
      restrictionType: json['restrictionType'] is String
          ? json['restrictionType'] as String
          : null,
      targetCustomerId: json['targetCustomerId'] is String
          ? json['targetCustomerId'] as String
          : null,
      targetProductId: json['targetProductId'] is String
          ? json['targetProductId'] as String
          : null,
      targetCategoryId: json['targetCategoryId'] is String
          ? json['targetCategoryId'] as String
          : null,
      discountValue: _toDouble(json['discountValue']) ?? 0.0,
      minPurchase: _toDouble(json['minPurchase']) ?? 0.0,
      buyQuantity: _toInt(json['buyQuantity']) ?? 0,
      getQuantity: _toInt(json['getQuantity']) ?? 0,
      priority: _toInt(json['priority']) ?? 0,
      isStackable: json['isStackable'] is bool
          ? json['isStackable'] as bool
          : true,
      daysOfWeek: _parseDaysOfWeek(json['daysOfWeek']),
      startTime: json['startTime'] is String ? json['startTime'] as String : null,
      endTime: json['endTime'] is String ? json['endTime'] as String : null,
      startDate: _toInt(json['startDate']),
      endDate: _toInt(json['endDate']),
      isActive: json['isActive'] is bool ? json['isActive'] as bool : true,
      maxUses: _toInt(json['maxUses']),
      maxUsesPeriod: json['maxUsesPeriod'] is String
          ? json['maxUsesPeriod'] as String
          : null,
      maxUsesWindowStartedAt: json['maxUsesWindowStartedAt'] is String
          ? json['maxUsesWindowStartedAt'] as String
          : null,
      usedCount: _toInt(json['usedCount']) ?? 0,
    );
  }

  Promotion toPromotion({Promotion? base}) {
    return Promotion(
      id: id,
      name: name,
      type: type,
      targetProductId: targetProductId ?? base?.targetProductId,
      targetCategoryId: targetCategoryId ?? base?.targetCategoryId,
      targetCustomerId: targetCustomerId,
      code: code,
      restrictionType: restrictionType,
      usedCount: usedCount,
      maxUses: maxUses,
      maxUsesPeriod: maxUsesPeriod,
      maxUsesWindowStartedAt:
          maxUsesWindowStartedAt ?? base?.maxUsesWindowStartedAt,
      buyQuantity: buyQuantity != 0 ? buyQuantity : (base?.buyQuantity ?? 0),
      getQuantity: getQuantity != 0 ? getQuantity : (base?.getQuantity ?? 0),
      discountValue: discountValue,
      minOrderAmount: minPurchase,
      daysOfWeek: daysOfWeek.isNotEmpty
          ? daysOfWeek
          : (base?.daysOfWeek ?? const []),
      startTime: startTime ?? base?.startTime,
      endTime: endTime ?? base?.endTime,
      startDate: startDate,
      endDate: endDate,
      priority: priority != 0 ? priority : (base?.priority ?? 0),
      isStackable: isStackable,
      isActive: isActive,
    );
  }

  static PromotionType? _parsePromotionType(String? raw) {
    switch (raw) {
      case 'buyXGetYFree':
        return PromotionType.buyXGetYFree;
      case 'percentageDiscount':
        return PromotionType.percentageDiscount;
      case 'fixedDiscount':
        return PromotionType.fixedDiscount;
      case 'comboPackage':
        return PromotionType.comboPackage;
      case 'convenio':
        return PromotionType.convenio;
      default:
        return null;
    }
  }

  static double? _toDouble(dynamic value) {
    if (value is num) return value.toDouble();
    if (value is String) return double.tryParse(value);
    return null;
  }

  static int? _toInt(dynamic value) {
    if (value is int) return value;
    if (value is num) return value.toInt();
    if (value is String) return int.tryParse(value);
    return null;
  }

  static List<int> _parseDaysOfWeek(dynamic raw) {
    if (raw is! List) return const [];
    return raw
        .map((e) => _toInt(e))
        .whereType<int>()
        .toList(growable: false);
  }
}

/// Tri-state outcome of an online promotion/convenio code validation (D6).
sealed class PromotionValidationOutcome {
  const PromotionValidationOutcome();
}

/// Backend confirmed the code is valid and returned the authoritative snapshot.
class PromotionValidationValid extends PromotionValidationOutcome {
  final PromotionSnapshot promotion;

  const PromotionValidationValid(this.promotion);
}

/// Backend definitively rejected the code with a business reasonCode.
/// The POS MUST NOT fall back to local validation.
class PromotionValidationRejected extends PromotionValidationOutcome {
  final String reasonCode;
  final PromotionSnapshot? promotion;

  const PromotionValidationRejected({
    required this.reasonCode,
    this.promotion,
  });
}

/// Transport, timeout, 5xx, or session/rate-limit failure (401/403/429).
/// Per D6, the POS falls back to local validation and marks the applied code
/// as pending confirmation (`validationPending: true`).
class PromotionValidationUnavailable extends PromotionValidationOutcome {
  final String message;

  const PromotionValidationUnavailable(this.message);
}

/// Port for online real-time promotion/convenio code validation (#948).
abstract class PromotionValidationPort {
  Future<PromotionValidationOutcome> validate({
    required String code,
    String? customerId,
  });
}
