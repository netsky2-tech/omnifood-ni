import 'dart:collection';

import '../../usecases/inventory/sale_inventory_outcome_planner.dart';

/// Read-only theoretical sellability state for a catalog product (#517).
///
/// Three distinct states — `unknown` MUST NOT collapse into `outOfStock`:
/// - `available`: >= 1 theoretical portions derivable from live insumo stock
/// - `outOfStock`: <= 0 theoretical portions (negative insumo stock is clamped to 0)
/// - `unknown`: cannot be measured (`notTracked`, `pendingRecipe`, `notHydrated`, `unresolvedBom`)
enum TheoreticalAvailabilityStatus { available, outOfStock, unknown }

/// Why a product's theoretical availability is [TheoreticalAvailabilityStatus.unknown].
enum TheoreticalAvailabilityUnknownReason {
  notTracked,
  pendingRecipe,
  notHydrated,
  unresolvedBom,
}

/// Live stock snapshot for a single insumo, read from the local `insumos` cache.
class InsumoStockSnapshot {
  const InsumoStockSnapshot({
    required this.insumoId,
    required this.name,
    required this.uom,
    required this.stock,
  });

  final String insumoId;
  final String name;
  final String uom;
  final double stock;
}

/// One normalized consumption binding (`quantityPerSaleUnit` of `insumoId` per 1 sold unit).
class AvailabilityBinding {
  AvailabilityBinding({
    required this.insumoId,
    required this.quantityPerSaleUnit,
  }) {
    if (insumoId.trim().isEmpty ||
        !quantityPerSaleUnit.isFinite ||
        quantityPerSaleUnit <= 0) {
      throw ArgumentError('Invalid AvailabilityBinding');
    }
  }

  final String insumoId;
  final double quantityPerSaleUnit;
}

/// Read-only theoretical availability result for one product.
class ProductTheoreticalAvailability {
  const ProductTheoreticalAvailability({
    required this.productId,
    required this.status,
    this.availablePortions,
    this.unknownReason,
    this.hasNegativeStock = false,
    this.limitingInsumoId,
    this.limitingInsumoName,
    this.limitingInsumoStock,
    this.limitingInsumoUom,
    this.recipeVersionId,
    this.mappingVersionId,
  });

  const ProductTheoreticalAvailability.unknown({
    required this.productId,
    required TheoreticalAvailabilityUnknownReason reason,
    this.recipeVersionId,
    this.mappingVersionId,
  }) : status = TheoreticalAvailabilityStatus.unknown,
       availablePortions = null,
       unknownReason = reason,
       hasNegativeStock = false,
       limitingInsumoId = null,
       limitingInsumoName = null,
       limitingInsumoStock = null,
       limitingInsumoUom = null;

  final String productId;
  final TheoreticalAvailabilityStatus status;

  /// `>= 1` when [status] is [TheoreticalAvailabilityStatus.available],
  /// `0` when [TheoreticalAvailabilityStatus.outOfStock], `null` when `unknown`.
  final int? availablePortions;
  final TheoreticalAvailabilityUnknownReason? unknownReason;
  final bool hasNegativeStock;
  final String? limitingInsumoId;
  final String? limitingInsumoName;
  final double? limitingInsumoStock;
  final String? limitingInsumoUom;
  final String? recipeVersionId;
  final String? mappingVersionId;
}

/// One line in the active checkout cart used to project bottleneck insumos.
class CheckoutDemandLine {
  const CheckoutDemandLine({
    required this.productId,
    required this.productName,
    required this.quantity,
  });

  final String productId;
  final String productName;
  final double quantity;
}

/// An insumo demanded by the current cart that is already exhausted or close
/// to running out after subtracting the cart's theoretical demand.
class CheckoutBottleneckItem {
  CheckoutBottleneckItem({
    required this.insumoId,
    required this.insumoName,
    required this.uom,
    required this.currentStock,
    required this.cartRequired,
    required this.projectedRemaining,
    required this.remainingPortionsAfterCart,
    required List<String> affectedProductNames,
  }) : affectedProductNames = UnmodifiableListView(List.of(affectedProductNames));

  final String insumoId;
  final String insumoName;
  final String uom;
  final double currentStock;
  final double cartRequired;
  final double projectedRemaining;
  final int remainingPortionsAfterCart;
  final List<String> affectedProductNames;
}

/// Pure domain calculator for non-blocking theoretical sellable availability (#517).
///
/// Shares the exact `SaleTimeInventoryBinding` / BOM leaf primitive used by
/// sale-time deduction, applying `min(floor(stock / quantityPerSaleUnit))`
/// without performing any I/O or blocking any sale.
class TheoreticalAvailabilityCalculator {
  const TheoreticalAvailabilityCalculator();

  static const double _divisionEpsilon = 1e-9;

  ProductTheoreticalAvailability calculateForProduct({
    required String productId,
    required SaleLineDisposition disposition,
    required List<AvailabilityBinding> bindings,
    required Map<String, InsumoStockSnapshot> stockByInsumoId,
    String? recipeVersionId,
    String? mappingVersionId,
  }) {
    if (disposition == SaleLineDisposition.noImpact) {
      return ProductTheoreticalAvailability.unknown(
        productId: productId,
        reason: TheoreticalAvailabilityUnknownReason.notTracked,
        mappingVersionId: mappingVersionId,
        recipeVersionId: recipeVersionId,
      );
    }
    if (disposition == SaleLineDisposition.pendingRecipe) {
      return ProductTheoreticalAvailability.unknown(
        productId: productId,
        reason: TheoreticalAvailabilityUnknownReason.pendingRecipe,
        mappingVersionId: mappingVersionId,
        recipeVersionId: recipeVersionId,
      );
    }

    if (bindings.isEmpty) {
      return ProductTheoreticalAvailability.unknown(
        productId: productId,
        reason: TheoreticalAvailabilityUnknownReason.unresolvedBom,
        mappingVersionId: mappingVersionId,
        recipeVersionId: recipeVersionId,
      );
    }

    var hasNegativeStock = false;
    int? minPortions;
    double? minRawRatio;
    InsumoStockSnapshot? limitingSnapshot;

    for (final binding in bindings) {
      final snapshot = stockByInsumoId[binding.insumoId];
      if (snapshot == null || !snapshot.stock.isFinite) {
        return ProductTheoreticalAvailability.unknown(
          productId: productId,
          reason: TheoreticalAvailabilityUnknownReason.unresolvedBom,
          mappingVersionId: mappingVersionId,
          recipeVersionId: recipeVersionId,
        );
      }

      if (snapshot.stock < 0) {
        hasNegativeStock = true;
      }

      final rawRatio = snapshot.stock / binding.quantityPerSaleUnit;
      final portions = snapshot.stock <= 0
          ? 0
          : (rawRatio + _divisionEpsilon).floor();

      final isBetterLimiting = minPortions == null ||
          portions < minPortions ||
          (portions == minPortions &&
              (rawRatio < minRawRatio! ||
                  (rawRatio == minRawRatio &&
                      snapshot.insumoId.compareTo(limitingSnapshot!.insumoId) <
                          0)));

      if (isBetterLimiting) {
        minPortions = portions;
        minRawRatio = rawRatio;
        limitingSnapshot = snapshot;
      }
    }

    final resolvedPortions = minPortions!;
    return ProductTheoreticalAvailability(
      productId: productId,
      status: resolvedPortions >= 1
          ? TheoreticalAvailabilityStatus.available
          : TheoreticalAvailabilityStatus.outOfStock,
      availablePortions: resolvedPortions,
      hasNegativeStock: hasNegativeStock,
      limitingInsumoId: limitingSnapshot!.insumoId,
      limitingInsumoName: limitingSnapshot.name,
      limitingInsumoStock: limitingSnapshot.stock,
      limitingInsumoUom: limitingSnapshot.uom,
      recipeVersionId: recipeVersionId,
      mappingVersionId: mappingVersionId,
    );
  }

  List<CheckoutBottleneckItem> calculateCheckoutBottlenecks({
    required List<CheckoutDemandLine> cartLines,
    required Map<String, List<AvailabilityBinding>> bindingsByProductId,
    required Map<String, InsumoStockSnapshot> stockByInsumoId,
    int lowPortionsThreshold = 3,
    int maxItems = 3,
  }) {
    if (cartLines.isEmpty || maxItems <= 0) {
      return const <CheckoutBottleneckItem>[];
    }

    final requiredByInsumo = <String, double>{};
    final minUnitDemandByInsumo = <String, double>{};
    final productNamesByInsumo = <String, Set<String>>{};

    for (final line in cartLines) {
      if (!line.quantity.isFinite || line.quantity <= 0) continue;
      final bindings = bindingsByProductId[line.productId];
      if (bindings == null || bindings.isEmpty) continue;

      for (final binding in bindings) {
        final demand = line.quantity * binding.quantityPerSaleUnit;
        requiredByInsumo[binding.insumoId] =
            (requiredByInsumo[binding.insumoId] ?? 0) + demand;

        final prevMin = minUnitDemandByInsumo[binding.insumoId];
        if (prevMin == null || binding.quantityPerSaleUnit < prevMin) {
          minUnitDemandByInsumo[binding.insumoId] = binding.quantityPerSaleUnit;
        }

        final names = productNamesByInsumo.putIfAbsent(
          binding.insumoId,
          () => <String>{},
        );
        if (line.productName.trim().isNotEmpty) {
          names.add(line.productName.trim());
        }
      }
    }

    final bottlenecks = <CheckoutBottleneckItem>[];
    for (final entry in requiredByInsumo.entries) {
      final insumoId = entry.key;
      final snapshot = stockByInsumoId[insumoId];
      if (snapshot == null || !snapshot.stock.isFinite) continue;

      final cartRequired = entry.value;
      final projectedRemaining = snapshot.stock - cartRequired;
      final minUnitDemand = minUnitDemandByInsumo[insumoId]!;
      final remainingPortionsAfterCart = projectedRemaining <= 0
          ? 0
          : ((projectedRemaining / minUnitDemand) + _divisionEpsilon).floor();

      if (projectedRemaining <= 0 ||
          remainingPortionsAfterCart <= lowPortionsThreshold) {
        final affected = productNamesByInsumo[insumoId]?.toList() ?? <String>[];
        affected.sort();
        bottlenecks.add(
          CheckoutBottleneckItem(
            insumoId: insumoId,
            insumoName: snapshot.name,
            uom: snapshot.uom,
            currentStock: snapshot.stock,
            cartRequired: cartRequired,
            projectedRemaining: projectedRemaining,
            remainingPortionsAfterCart: remainingPortionsAfterCart,
            affectedProductNames: affected,
          ),
        );
      }
    }

    bottlenecks.sort((a, b) {
      final aExhausted = a.projectedRemaining <= 0 ? 0 : 1;
      final bExhausted = b.projectedRemaining <= 0 ? 0 : 1;
      if (aExhausted != bExhausted) return aExhausted.compareTo(bExhausted);

      final portionsCmp = a.remainingPortionsAfterCart.compareTo(
        b.remainingPortionsAfterCart,
      );
      if (portionsCmp != 0) return portionsCmp;

      final remainingCmp = a.projectedRemaining.compareTo(b.projectedRemaining);
      if (remainingCmp != 0) return remainingCmp;

      return a.insumoName.compareTo(b.insumoName);
    });

    if (bottlenecks.length > maxItems) {
      return bottlenecks.sublist(0, maxItems);
    }
    return bottlenecks;
  }
}
