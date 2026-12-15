import 'package:floor/floor.dart';

@Entity(tableName: 'promotions')
class PromotionEntity {
  @primaryKey
  final String id;
  final String name;
  final String type; // 'buyXGetYFree', 'percentageDiscount', 'fixedDiscount', 'comboPackage', 'convenio'
  @ColumnInfo(name: 'target_product_id')
  final String? targetProductId;
  @ColumnInfo(name: 'target_category_id')
  final String? targetCategoryId;
  @ColumnInfo(name: 'target_customer_id')
  final String? targetCustomerId;
  /// Código corto de referencia interna del convenio (ej. "CONV-A").
  final String? code;
  /// 'global' | 'customer'. El backend lo exige para el convenio; se
  /// persiste para poder auditar con qué alcance se aplicó el descuento.
  @ColumnInfo(name: 'restriction_type')
  final String? restrictionType;
  @ColumnInfo(name: 'used_count')
  final int usedCount;
  /// Cupo máximo de usos del convenio (#947). Null = ilimitado: la promo
  /// anterior no fijaba cupo, así que la columna es aditiva y nullable.
  @ColumnInfo(name: 'max_uses')
  final int? maxUses;
  /// Ventana del cupo (#1136, S8). Null = acumulado (D3); 'day'/'month' =
  /// el tope cuenta los canjes dentro de la ventana vigente (D7).
  /// Migración 89→90: columnas aditivas y nullable.
  @ColumnInfo(name: 'max_uses_period')
  final String? maxUsesPeriod;
  /// Inicio de la ventana vigente (ISO-8601), del delta de sync. Null = la
  /// ventana de calendario misma.
  @ColumnInfo(name: 'max_uses_window_started_at')
  final String? maxUsesWindowStartedAt;
  @ColumnInfo(name: 'buy_quantity')
  final int buyQuantity;
  @ColumnInfo(name: 'get_quantity')
  final int getQuantity;
  @ColumnInfo(name: 'discount_value')
  final double discountValue;
  @ColumnInfo(name: 'min_order_amount')
  final double minOrderAmount;
  @ColumnInfo(name: 'days_of_week')
  final String? daysOfWeek; // comma-separated e.g. "5,6"
  @ColumnInfo(name: 'start_time')
  final String? startTime; // "HH:mm"
  @ColumnInfo(name: 'end_time')
  final String? endTime; // "HH:mm"
  @ColumnInfo(name: 'start_date')
  final int? startDate;
  @ColumnInfo(name: 'end_date')
  final int? endDate;
  @ColumnInfo(name: 'priority')
  final int priority;
  @ColumnInfo(name: 'is_stackable')
  final bool isStackable;
  @ColumnInfo(name: 'is_active')
  final bool isActive;

  PromotionEntity({
    required this.id,
    required this.name,
    required this.type,
    this.targetProductId,
    this.targetCategoryId,
    this.targetCustomerId,
    this.code,
    this.restrictionType,
    this.usedCount = 0,
    this.maxUses,
    this.maxUsesPeriod,
    this.maxUsesWindowStartedAt,
    this.buyQuantity = 0,
    this.getQuantity = 0,
    this.discountValue = 0.0,
    this.minOrderAmount = 0.0,
    this.daysOfWeek,
    this.startTime,
    this.endTime,
    this.startDate,
    this.endDate,
    this.priority = 0,
    this.isStackable = true,
    this.isActive = true,
  });
}
