import 'dart:convert';
import 'dart:developer' as developer;

import '../../domain/models/inventory/insumo.dart';
import '../../domain/models/inventory/recipe.dart';
import '../../domain/models/inventory/inventory_movement.dart';
import '../../domain/models/inventory/batch_deduction.dart';
import '../../domain/models/inventory/supplier.dart';
import '../../domain/models/inventory/warehouse.dart';
import '../../domain/models/inventory/product.dart';
import '../../domain/models/fulfillment/fulfillment_contracts.dart';
import '../models/inventory/insumo_entity.dart';
import '../models/inventory/recipe_entity.dart';
import '../models/inventory/movement_entity.dart';
import '../models/inventory/supplier_entity.dart';
import '../models/inventory/warehouse_entity.dart';
import '../models/inventory/product_entity.dart';

class InventoryMapper {
  static Insumo toInsumoDomain(InsumoEntity entity) {
    return Insumo(
      id: entity.id,
      name: entity.name.isNotEmpty ? entity.name : 'Insumo',
      consumptionUom: (entity.consumptionUom.isNotEmpty)
          ? entity.consumptionUom
          : 'UND',
      purchaseUom: entity.purchaseUom,
      conversionFactor: entity.conversionFactor > 0
          ? entity.conversionFactor
          : 1.0,
      stock: entity.stock,
      averageCost: entity.averageCost,
      parLevel: entity.parLevel,
      stockMin: entity.stockMin,
      stockMax: entity.stockMax,
      warehouseId: entity.warehouseId,
      isPerishable: entity.isPerishable,
      isBatchManaged: entity.isBatchManaged,
      lotAvailableStock: entity.lotAvailableStock,
    );
  }

  static InsumoEntity toInsumoEntity(Insumo domain) {
    return InsumoEntity(
      id: domain.id,
      name: domain.name,
      consumptionUom: domain.consumptionUom,
      purchaseUom: domain.purchaseUom,
      conversionFactor: domain.conversionFactor > 0
          ? domain.conversionFactor
          : 1.0,
      stock: domain.stock,
      averageCost: domain.averageCost,
      parLevel: domain.parLevel,
      stockMin: domain.stockMin,
      stockMax: domain.stockMax,
      warehouseId: domain.warehouseId,
      isPerishable: domain.isPerishable,
      isBatchManaged: domain.isBatchManaged,
      lotAvailableStock: domain.lotAvailableStock,
    );
  }

  static Supplier toSupplierDomain(SupplierEntity entity) {
    return Supplier(
      id: entity.id,
      name: entity.name,
      phone: entity.phone,
      contactPerson: entity.contactPerson,
      creditTerms: entity.creditTerms,
      isActive: entity.isActive,
    );
  }

  static SupplierEntity toSupplierEntity(
    Supplier domain, {
    String syncStatus = 'pending',
  }) {
    return SupplierEntity(
      id: domain.id,
      name: domain.name,
      phone: domain.phone,
      contactPerson: domain.contactPerson,
      creditTerms: domain.creditTerms,
      isActive: domain.isActive,
      syncStatus: syncStatus,
    );
  }

  static Warehouse toWarehouseDomain(WarehouseEntity entity) {
    return Warehouse(
      id: entity.id,
      name: entity.name,
      description: entity.description,
      isActive: entity.isActive,
    );
  }

  static WarehouseEntity toWarehouseEntity(Warehouse domain) {
    return WarehouseEntity(
      id: domain.id,
      name: domain.name,
      description: domain.description,
      isActive: domain.isActive,
    );
  }

  static IngredientType _parseIngredientType(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'insumo':
      case 'raw_material':
      case 'rawmaterial':
      case 'materia_prima':
      case 'item':
        return IngredientType.insumo;
      case 'sub_recipe':
      case 'subrecipe':
      case 'sub_receta':
      case 'subreceta':
      case 'product':
      case 'producto':
        return IngredientType.product;
      default:
        try {
          return IngredientType.values.byName(raw.trim().toLowerCase());
        } catch (_) {
          // M6 (Batch 3): the fallback keeps corrupt data flowing offline,
          // but the unexpected path must be observable.
          developer.log(
            'Unknown ingredient type "$raw"; falling back to '
            'IngredientType.insumo.',
            name: 'InventoryMapper',
            level: 900, // WARNING
          );
          return IngredientType.insumo;
        }
    }
  }

  static MovementType _parseMovementType(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'sale':
      case 'sale_deduction':
      case 'sales':
      case 'venta':
        return MovementType.sale;
      case 'purchase':
      case 'purchase_receipt':
      case 'compra':
        return MovementType.purchase;
      case 'production':
      case 'production_order':
      case 'produccion':
        return MovementType.production;
      case 'shrinkage':
      case 'waste':
      case 'merma':
        return MovementType.shrinkage;
      case 'adjustment':
      case 'manual_adjustment':
      case 'ajuste':
        return MovementType.adjustment;
      case 'reversal':
      case 'void':
      case 'anulacion':
      case 'reverso':
        return MovementType.reversal;
      default:
        try {
          return MovementType.values.byName(raw.trim().toLowerCase());
        } catch (_) {
          // M6 (Batch 3): the fallback keeps corrupt data flowing offline,
          // but the unexpected path must be observable.
          developer.log(
            'Unknown movement type "$raw"; falling back to '
            'MovementType.adjustment.',
            name: 'InventoryMapper',
            level: 900, // WARNING
          );
          return MovementType.adjustment;
        }
    }
  }

  static Recipe toRecipeDomain(RecipeEntity entity) {
    return Recipe(
      id: entity.id,
      productId: entity.productId,
      ingredientId: entity.ingredientId,
      ingredientType: _parseIngredientType(entity.ingredientType),
      quantity: entity.quantity,
    );
  }

  static RecipeEntity toRecipeEntity(Recipe domain) {
    return RecipeEntity(
      id: domain.id,
      productId: domain.productId,
      ingredientId: domain.ingredientId,
      ingredientType: domain.ingredientType.name.toLowerCase(),
      quantity: domain.quantity,
    );
  }

  static InventoryMovement toMovementDomain(MovementEntity entity) {
    List<BatchDeduction>? batchDeductions;
    if (entity.batch_deductions != null) {
      final List<dynamic> jsonList = jsonDecode(entity.batch_deductions!);
      batchDeductions = jsonList
          .map((j) => BatchDeduction.fromJson(j as Map<String, dynamic>))
          .toList();
    }

    return InventoryMovement(
      id: entity.id,
      insumoId: entity.insumoId,
      type: _parseMovementType(entity.type),
      quantity: entity.quantity,
      previousStock: entity.previousStock,
      newStock: entity.newStock,
      timestamp: DateTime.parse(entity.timestamp),
      reason: entity.reason,
      userId: entity.userId,
      unitCostNio: entity.unitCostNio,
      sourceDocumentType: entity.sourceDocumentType,
      sourceDocumentId: entity.sourceDocumentId,
      originMovementId: entity.originMovementId,
      originInvoiceItemId: entity.originInvoiceItemId,
      batchDeductions: batchDeductions,
      estadoCosteo: entity.estadoCosteo,
      intentosCount: entity.intentosCount,
      bloqueoMotivo: entity.bloqueoMotivo,
      autorizadoPorUsuarioId: entity.autorizadoPorUsuarioId,
      fechaAutorizacion: entity.fechaAutorizacion,
      deliveryOwner: entity.deliveryOwner,
      deliveryState: entity.deliveryState,
      saleId: entity.saleId,
      saleCorrelationId: entity.saleCorrelationId,
    );
  }

  static MovementEntity toMovementEntity(InventoryMovement domain) {
    String? batchDeductionsJson;
    if (domain.batchDeductions != null) {
      batchDeductionsJson = jsonEncode(
        domain.batchDeductions!.map((d) => d.toJson()).toList(),
      );
    }

    return MovementEntity(
      id: domain.id,
      insumoId: domain.insumoId,
      type: domain.type.name.toUpperCase(),
      quantity: domain.quantity,
      previousStock: domain.previousStock,
      newStock: domain.newStock,
      timestamp: domain.timestamp.toIso8601String(),
      reason: domain.reason,
      userId: domain.userId,
      unitCostNio: domain.unitCostNio,
      sourceDocumentType: domain.sourceDocumentType,
      sourceDocumentId: domain.sourceDocumentId,
      originMovementId: domain.originMovementId,
      originInvoiceItemId: domain.originInvoiceItemId,
      batch_deductions: batchDeductionsJson,
      estadoCosteo: domain.estadoCosteo ?? 30,
      intentosCount: domain.intentosCount ?? 0,
      bloqueoMotivo: domain.bloqueoMotivo,
      autorizadoPorUsuarioId: domain.autorizadoPorUsuarioId,
      fechaAutorizacion: domain.fechaAutorizacion,
      deliveryOwner: domain.deliveryOwner,
      deliveryState: domain.deliveryState,
      saleId: domain.saleId,
      saleCorrelationId: domain.saleCorrelationId,
    );
  }

  static Product toProductDomain(
    ProductEntity entity, {
    List<ProductVariant> variants = const [],
    List<Modifier> modifiers = const [],
    /// T2.3: effective modifier groups resolved by the caller from the
    /// local mirror. Legacy flat [modifiers] stays untouched.
    List<EffectiveModifierGroup> modifierGroups = const [],
  }) {
    return Product(
      id: entity.id,
      name: entity.name.isNotEmpty ? entity.name : 'Producto',
      uom: entity.uom.isNotEmpty ? entity.uom : 'UND',
      stock: entity.stock,
      averageCost: entity.averageCost,
      sellPrice: entity.sellPrice,
      isActive: entity.isActive,
      sku: entity.sku,
      barcode: entity.barcode,
      category: entity.category,
      categoryId: entity.categoryId,
      imageUrl: entity.imageUrl,
      isPrepared: entity.isPrepared,
      productType: entity.productType,
      mappingVersionId: entity.mappingVersionId,
      insumoId: entity.insumoId,
      createdAt: entity.createdAt,
      inventoryPolicy: _parseInventoryPolicy(entity.inventoryPolicy),
      directStockInsumoId: entity.directStockInsumoId,
      taxRate: entity.taxRate,
      isTaxExempt: entity.isTaxExempt,
      variants: variants,
      availableModifiers: modifiers,
      availableModifierGroups: modifierGroups,
    );
  }

  static ProductEntity toProductEntity(Product domain) {
    return ProductEntity(
      id: domain.id,
      name: domain.name,
      uom: domain.uom,
      stock: domain.stock,
      averageCost: domain.averageCost,
      sellPrice: domain.sellPrice,
      isActive: domain.isActive,
      sku: domain.sku,
      barcode: domain.barcode,
      category: domain.category,
      categoryId: domain.categoryId,
      isPrepared: domain.isPrepared,
      productType: domain.productType,
      mappingVersionId: domain.mappingVersionId,
      insumoId: domain.insumoId,
      createdAt: domain.createdAt,
      inventoryPolicy: domain.inventoryPolicy?.name,
      directStockInsumoId: domain.directStockInsumoId,
      taxRate: domain.effectiveTaxRate,
      isTaxExempt: domain.isGenuinelyExempt,
      imageUrl: domain.imageUrl,
    );
  }

  /// Normalizes backend or legacy `inventoryPolicy` strings (`DIRECT_STOCK`,
  /// `NOT_TRACKED`, `RECIPE_BOM`, or enum `.name` camelCase) into the canonical
  /// `InventoryPolicy.name` string stored on `ProductEntity.inventoryPolicy`.
  static String? normalizeInventoryPolicyStorage(String? raw) {
    return _parseInventoryPolicy(raw)?.name;
  }

  static InventoryPolicy? _parseInventoryPolicy(String? raw) {
    if (raw == null || raw.trim().isEmpty) return null;
    switch (raw.trim().toUpperCase()) {
      case 'DIRECT_STOCK':
      case 'DIRECTSTOCK':
        return InventoryPolicy.directStock;
      case 'NOT_TRACKED':
      case 'NOTTRACKED':
        return InventoryPolicy.notTracked;
      case 'RECIPE_BOM':
      case 'RECIPEBOM':
        return InventoryPolicy.recipeBom;
      default:
        try {
          return InventoryPolicy.values.byName(raw.trim());
        } catch (_) {
          // M6 (Batch 3): the fallback keeps unprovisioned/legacy rows working
          // offline, but the unexpected path must be observable.
          developer.log(
            'Unknown inventory policy "$raw"; falling back to null.',
            name: 'InventoryMapper',
            level: 900, // WARNING
          );
          return null;
        }
    }
  }

  static ProductVariant toVariantDomain(ProductVariantEntity entity) {
    return ProductVariant(
      id: entity.id,
      name: entity.name,
      priceAdjustment: entity.priceAdjustment,
    );
  }

  static ProductVariantEntity toVariantEntity(
    String productId,
    ProductVariant domain,
  ) {
    return ProductVariantEntity(
      id: domain.id,
      productId: productId,
      name: domain.name,
      priceAdjustment: domain.priceAdjustment,
    );
  }

  static Modifier toModifierDomain(ProductModifierEntity entity) {
    return Modifier(
      id: entity.id,
      name: entity.name,
      extraPrice: entity.extraPrice,
    );
  }

  static ProductModifierEntity toModifierEntity(
    String productId,
    Modifier domain,
  ) {
    return ProductModifierEntity(
      id: domain.id,
      productId: productId,
      name: domain.name,
      extraPrice: domain.extraPrice,
    );
  }
}
