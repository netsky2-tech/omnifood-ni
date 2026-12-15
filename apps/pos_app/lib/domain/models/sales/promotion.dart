import 'package:freezed_annotation/freezed_annotation.dart';

part 'promotion.freezed.dart';
part 'promotion.g.dart';

enum PromotionType {
  buyXGetYFree, // e.g., 2x1 (Buy 1 Get 1 Free)
  percentageDiscount,
  fixedDiscount,
  comboPackage,
  convenio, // convenio individual con un cliente/empresa (targetCustomerId)
}

@freezed
class Promotion with _$Promotion {
  const factory Promotion({
    required String id,
    required String name,
    required PromotionType type,
    String? targetProductId,
    String? targetCategoryId,
    String? targetCustomerId, // FK a customer cuando es convenio individual
    String? code, // código corto de referencia interna del convenio
    String? restrictionType, // 'global' | 'customer' | 'bearer' (#946)
    @Default(0) int usedCount, // usos consumidos del convenio
    int? maxUses, // cupo máximo de usos (#947); null = ilimitado
    /// Ventana del cupo (#1136, S8): null/'otro' = tope acumulado (D3);
    /// 'day' | 'month' = el tope cuenta los canjes dentro de la ventana
    /// de calendario vigente (America/Managua, D7). Legado del delta de
    /// sync: campo ausente/null = acumulado.
    String? maxUsesPeriod,
    /// Inicio de la ventana vigente (renovación auditable del backend),
    /// ISO-8601. Null = la ventana de calendario misma. El gate local usa
    /// max(truncado calendario del período, este instante) — MISMA fórmula
    /// del backend (D7).
    String? maxUsesWindowStartedAt,
    @Default(0) int buyQuantity,
    @Default(0) int getQuantity,
    @Default(0.0) double discountValue,
    @Default(0.0) double minOrderAmount,
    @Default([]) List<int> daysOfWeek, // 1 = Monday, 7 = Sunday
    String? startTime, // "HH:mm" e.g., "17:00"
    String? endTime, // "HH:mm" e.g., "20:00"
    int? startDate, // timestamp millis
    int? endDate, // timestamp millis
    @Default(0) int priority,
    @Default(true) bool isStackable,
    @Default(true) bool isActive,
  }) = _Promotion;

  factory Promotion.fromJson(Map<String, dynamic> json) => _$PromotionFromJson(json);
}
