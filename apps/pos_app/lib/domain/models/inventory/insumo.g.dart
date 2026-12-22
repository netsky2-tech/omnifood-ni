// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'insumo.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

_$InsumoImpl _$$InsumoImplFromJson(Map<String, dynamic> json) => _$InsumoImpl(
      id: json['id'] as String,
      name: json['name'] as String,
      consumptionUom: json['consumptionUom'] as String,
      purchaseUom: json['purchase_uom'] as String?,
      conversionFactor: (json['conversion_factor'] as num?)?.toDouble() ?? 1.0,
      stock: (json['stock'] as num).toDouble(),
      averageCost: (json['averageCost'] as num).toDouble(),
      parLevel: (json['parLevel'] as num?)?.toDouble(),
      stockMin: (json['stockMin'] as num?)?.toDouble(),
      stockMax: (json['stockMax'] as num?)?.toDouble(),
      warehouseId: json['warehouse_id'] as String?,
      isPerishable: json['is_perishable'] as bool? ?? false,
      isBatchManaged: json['is_batch_managed'] as bool? ?? false,
      lotAvailableStock: (json['lot_available_stock'] as num?)?.toDouble(),
    );

Map<String, dynamic> _$$InsumoImplToJson(_$InsumoImpl instance) =>
    <String, dynamic>{
      'id': instance.id,
      'name': instance.name,
      'consumptionUom': instance.consumptionUom,
      'purchase_uom': instance.purchaseUom,
      'conversion_factor': instance.conversionFactor,
      'stock': instance.stock,
      'averageCost': instance.averageCost,
      'parLevel': instance.parLevel,
      'stockMin': instance.stockMin,
      'stockMax': instance.stockMax,
      'warehouse_id': instance.warehouseId,
      'is_perishable': instance.isPerishable,
      'is_batch_managed': instance.isBatchManaged,
      'lot_available_stock': instance.lotAvailableStock,
    };
