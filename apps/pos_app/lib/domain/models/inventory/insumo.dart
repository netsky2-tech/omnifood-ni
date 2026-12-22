import 'package:freezed_annotation/freezed_annotation.dart';

part 'insumo.freezed.dart';
part 'insumo.g.dart';

@freezed
class Insumo with _$Insumo {
  const factory Insumo({
    required String id,
    required String name,
    required String consumptionUom,
    @JsonKey(name: 'purchase_uom') String? purchaseUom,
    @Default(1.0) @JsonKey(name: 'conversion_factor') double conversionFactor,
    required double stock,
    required double averageCost,
    double? parLevel,
    double? stockMin,
    double? stockMax,
    @JsonKey(name: 'warehouse_id') String? warehouseId,
    @Default(false) @JsonKey(name: 'is_perishable') bool isPerishable,
    @Default(false) @JsonKey(name: 'is_batch_managed') bool isBatchManaged,
    @JsonKey(name: 'lot_available_stock') double? lotAvailableStock,
  }) = _Insumo;

  factory Insumo.fromJson(Map<String, dynamic> json) => _$InsumoFromJson(json);
}
