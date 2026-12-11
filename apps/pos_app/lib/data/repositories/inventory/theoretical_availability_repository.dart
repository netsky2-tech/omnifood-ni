import 'dart:collection';

import 'package:pos_app/data/daos/inventory/authority_projection_dao.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/services/inventory/theoretical_availability_calculator.dart';
import 'package:pos_app/domain/usecases/inventory/checkout_inventory_preparation_service.dart';
import 'package:pos_app/domain/usecases/inventory/sale_inventory_outcome_planner.dart';
import 'package:pos_app/domain/usecases/inventory/sub_recipe_bom_explosion.dart';
import 'package:pos_app/domain/usecases/inventory/validated_sale_inventory_authority.dart';

/// Read-only snapshot of theoretical sellable availability for a menu (#517).
class MenuAvailabilitySnapshot {
  MenuAvailabilitySnapshot({
    required Map<String, ProductTheoreticalAvailability> byProductId,
    required Map<String, List<AvailabilityBinding>> bindingsByProductId,
    required Map<String, InsumoStockSnapshot> stockByInsumoId,
  }) : byProductId = UnmodifiableMapView(Map.of(byProductId)),
       bindingsByProductId = UnmodifiableMapView(
         bindingsByProductId.map(
           (k, v) => MapEntry(k, UnmodifiableListView(List.of(v))),
         ),
       ),
       stockByInsumoId = UnmodifiableMapView(Map.of(stockByInsumoId));

  const MenuAvailabilitySnapshot.empty()
    : byProductId = const {},
      bindingsByProductId = const {},
      stockByInsumoId = const {};

  final Map<String, ProductTheoreticalAvailability> byProductId;
  final Map<String, List<AvailabilityBinding>> bindingsByProductId;
  final Map<String, InsumoStockSnapshot> stockByInsumoId;
}

class _ResolvedProductPlan {
  const _ResolvedProductPlan({
    required this.productId,
    required this.disposition,
    this.bindings = const [],
    this.recipeVersionId,
    this.mappingVersionId,
    this.unknownReason,
  });

  final String productId;
  final SaleLineDisposition disposition;
  final List<AvailabilityBinding> bindings;
  final String? recipeVersionId;
  final String? mappingVersionId;
  final TheoreticalAvailabilityUnknownReason? unknownReason;
}

/// Read-only repository that derives theoretical sellable availability from
/// local `insumos.stock` and the published `authority_*` recipe BOM (#517).
///
/// Design invariants:
/// - 100% read-only: never writes any table or blocks any sale.
/// - Reuses [SubRecipeBomExplosion] and [CheckoutInventoryPreparationService]
///   helpers so availability and sale-time deduction share one BOM truth.
/// - Memoizes BOM expansions by immutable `recipeVersionId`.
/// - Batches insumo stock reads (`WHERE id IN (...)`) instead of N+1 queries.
class TheoreticalAvailabilityRepository {
  TheoreticalAvailabilityRepository(
    this._database, {
    TheoreticalAvailabilityCalculator calculator =
        const TheoreticalAvailabilityCalculator(),
  }) : _calculator = calculator;

  final AppDatabase _database;
  final TheoreticalAvailabilityCalculator _calculator;

  /// Published recipe versions are immutable, so cached BOM leaf bindings
  /// keyed by `recipeVersionId` never go stale on stock changes.
  final Map<String, List<AvailabilityBinding>> _bomCacheByRecipeVersionId = {};

  static const int _sqliteInClauseChunkSize = 500;

  void clearCache() => _bomCacheByRecipeVersionId.clear();

  /// Exposed for tests verifying that `recipeVersionId` memoization skips
  /// re-expanding immutable recipe versions.
  int get cachedRecipeVersionCount => _bomCacheByRecipeVersionId.length;

  Future<MenuAvailabilitySnapshot> computeForProducts(
    List<Product> products, {
    String? tenantId,
    DateTime? now,
  }) async {
    if (products.isEmpty) {
      return const MenuAvailabilitySnapshot.empty();
    }

    var resolvedTenantId = tenantId?.trim() ?? '';
    if (resolvedTenantId.isEmpty) {
      final binding = await _database.localConfigDao.getConfigByKey('tenant_id');
      resolvedTenantId = binding?.value.trim() ?? '';
    }
    if (resolvedTenantId.isEmpty) {
      return MenuAvailabilitySnapshot(
        byProductId: {
          for (final product in products)
            product.id: ProductTheoreticalAvailability.unknown(
              productId: product.id,
              reason: TheoreticalAvailabilityUnknownReason.notHydrated,
            ),
        },
        bindingsByProductId: const {},
        stockByInsumoId: const {},
      );
    }

    final activeEntities = await _database.productDao.findAllActiveProducts();
    final productEntitiesById = <String, ProductEntity>{
      for (final entity in activeEntities) entity.id: entity,
    };

    final nowIso = (now ?? DateTime.now()).toUtc().toIso8601String();
    final authorityDao = _database.authorityProjectionDao;

    final resolvedPlans = <_ResolvedProductPlan>[];
    final neededInsumoIds = <String>{};

    for (final product in products) {
      final entity =
          productEntitiesById[product.id] ??
          await _database.productDao.findProductById(product.id);
      if (entity == null) {
        resolvedPlans.add(
          _ResolvedProductPlan(
            productId: product.id,
            disposition: SaleLineDisposition.noImpact,
            unknownReason: TheoreticalAvailabilityUnknownReason.unresolvedBom,
          ),
        );
        continue;
      }

      final kind = CheckoutInventoryPreparationService.inventoryKindOf(
        entity.productType,
      );

      if (kind == AuthorityInventoryKind.simple) {
        if (entity.mappingVersionId != null &&
            entity.mappingVersionId!.trim().isNotEmpty &&
            entity.insumoId != null &&
            entity.insumoId!.trim().isNotEmpty) {
          final binding = AvailabilityBinding(
            insumoId: entity.insumoId!,
            quantityPerSaleUnit: 1.0,
          );
          neededInsumoIds.add(binding.insumoId);
          resolvedPlans.add(
            _ResolvedProductPlan(
              productId: product.id,
              disposition: SaleLineDisposition.direct,
              bindings: [binding],
              mappingVersionId: entity.mappingVersionId,
            ),
          );
        } else {
          resolvedPlans.add(
            _ResolvedProductPlan(
              productId: product.id,
              disposition: SaleLineDisposition.noImpact,
            ),
          );
        }
        continue;
      }

      // Prepared / Compound: resolve active published recipe version.
      final activeVersions = await authorityDao.findActivePublishedVersions(
        resolvedTenantId,
        entity.id,
        nowIso,
      );
      if (activeVersions.isEmpty) {
        resolvedPlans.add(
          _ResolvedProductPlan(
            productId: product.id,
            disposition: SaleLineDisposition.pendingRecipe,
          ),
        );
        continue;
      }

      final activeVersion = activeVersions.first;
      final cachedBindings = _bomCacheByRecipeVersionId[activeVersion.id];
      if (cachedBindings != null) {
        for (final binding in cachedBindings) {
          neededInsumoIds.add(binding.insumoId);
        }
        resolvedPlans.add(
          _ResolvedProductPlan(
            productId: product.id,
            disposition: SaleLineDisposition.recipe,
            bindings: cachedBindings,
            recipeVersionId: activeVersion.id,
          ),
        );
        continue;
      }

      try {
        final exploded = await _explodeRecipeBindings(
          authorityDao: authorityDao,
          productEntitiesById: productEntitiesById,
          tenantId: resolvedTenantId,
          nowIso: nowIso,
          rootProductId: entity.id,
          rootKind: kind,
          rootVersionId: activeVersion.id,
          rootIsPublished: activeVersion.publicationState == 'PUBLISHED',
          rootYieldQuantity: activeVersion.yieldQuantity,
        );
        _bomCacheByRecipeVersionId[activeVersion.id] = exploded;
        for (final binding in exploded) {
          neededInsumoIds.add(binding.insumoId);
        }
        resolvedPlans.add(
          _ResolvedProductPlan(
            productId: product.id,
            disposition: SaleLineDisposition.recipe,
            bindings: exploded,
            recipeVersionId: activeVersion.id,
          ),
        );
      } catch (_) {
        resolvedPlans.add(
          _ResolvedProductPlan(
            productId: product.id,
            disposition: SaleLineDisposition.recipe,
            recipeVersionId: activeVersion.id,
            unknownReason: TheoreticalAvailabilityUnknownReason.unresolvedBom,
          ),
        );
      }
    }

    final stockByInsumoId = await _batchLoadInsumoStock(neededInsumoIds);
    final byProductId = <String, ProductTheoreticalAvailability>{};
    final bindingsByProductId = <String, List<AvailabilityBinding>>{};

    for (final plan in resolvedPlans) {
      if (plan.unknownReason != null) {
        byProductId[plan.productId] = ProductTheoreticalAvailability.unknown(
          productId: plan.productId,
          reason: plan.unknownReason!,
          recipeVersionId: plan.recipeVersionId,
          mappingVersionId: plan.mappingVersionId,
        );
        continue;
      }

      if (plan.bindings.isNotEmpty) {
        bindingsByProductId[plan.productId] = plan.bindings;
      }
      byProductId[plan.productId] = _calculator.calculateForProduct(
        productId: plan.productId,
        disposition: plan.disposition,
        bindings: plan.bindings,
        stockByInsumoId: stockByInsumoId,
        recipeVersionId: plan.recipeVersionId,
        mappingVersionId: plan.mappingVersionId,
      );
    }

    return MenuAvailabilitySnapshot(
      byProductId: byProductId,
      bindingsByProductId: bindingsByProductId,
      stockByInsumoId: stockByInsumoId,
    );
  }

  Future<Map<String, InsumoStockSnapshot>> _batchLoadInsumoStock(
    Set<String> insumoIds,
  ) async {
    if (insumoIds.isEmpty) return const {};

    final sortedIds = insumoIds.toList()..sort();
    final stockByInsumoId = <String, InsumoStockSnapshot>{};
    for (var i = 0; i < sortedIds.length; i += _sqliteInClauseChunkSize) {
      final end = (i + _sqliteInClauseChunkSize < sortedIds.length)
          ? i + _sqliteInClauseChunkSize
          : sortedIds.length;
      final chunk = sortedIds.sublist(i, end);
      final entities = await _database.insumoDao.findInsumosByIds(chunk);
      for (final insumo in entities) {
        stockByInsumoId[insumo.id] = InsumoStockSnapshot(
          insumoId: insumo.id,
          name: insumo.name,
          uom: insumo.consumptionUom,
          stock: insumo.stock,
        );
      }
    }
    return stockByInsumoId;
  }

  Future<List<AvailabilityBinding>> _explodeRecipeBindings({
    required AuthorityProjectionDao authorityDao,
    required Map<String, ProductEntity> productEntitiesById,
    required String tenantId,
    required String nowIso,
    required String rootProductId,
    required AuthorityInventoryKind rootKind,
    required String rootVersionId,
    required bool rootIsPublished,
    required double rootYieldQuantity,
  }) async {
    final productsById = <String, AuthorityProduct>{
      rootProductId: AuthorityProduct(
        id: rootProductId,
        tenantId: tenantId,
        inventoryKind: rootKind,
      ),
    };
    final recipesById = <String, AuthorityRecipe>{
      rootVersionId: AuthorityRecipe(
        id: rootVersionId,
        tenantId: tenantId,
        productId: rootProductId,
        isPublished: rootIsPublished,
      ),
    };
    final componentsById = <String, AuthorityComponent>{};
    final insumosById = <String, AuthorityInsumo>{};

    await _hydrateVersionComponents(
      authorityDao: authorityDao,
      productEntitiesById: productEntitiesById,
      tenantId: tenantId,
      nowIso: nowIso,
      versionId: rootVersionId,
      yieldQuantity: rootYieldQuantity,
      ancestors: <String>[rootProductId],
      productsById: productsById,
      recipesById: recipesById,
      componentsById: componentsById,
      insumosById: insumosById,
    );

    final authority = ValidatedSaleInventoryAuthority.validate(
      context: CheckoutAuthorityContext(
        checkoutId: 'availability-read',
        offlineUserId: 'availability-read',
        offlineTenantId: tenantId,
        provisionedTenantId: tenantId,
      ),
      products: productsById.values.toList(),
      mappings: const [],
      recipes: recipesById.values.toList(),
      components: componentsById.values.toList(),
      insumos: insumosById.values.toList(),
    );

    final leaves = const SubRecipeBomExplosion().explode(
      authority: authority,
      recipeId: rootVersionId,
      rootProductId: rootProductId,
    );

    return leaves.values
        .map(
          (leaf) => AvailabilityBinding(
            insumoId: leaf.insumoId,
            quantityPerSaleUnit: leaf.quantityPerSaleUnit,
          ),
        )
        .toList(growable: false);
  }

  Future<void> _hydrateVersionComponents({
    required AuthorityProjectionDao authorityDao,
    required Map<String, ProductEntity> productEntitiesById,
    required String tenantId,
    required String nowIso,
    required String versionId,
    required double yieldQuantity,
    required List<String> ancestors,
    required Map<String, AuthorityProduct> productsById,
    required Map<String, AuthorityRecipe> recipesById,
    required Map<String, AuthorityComponent> componentsById,
    required Map<String, AuthorityInsumo> insumosById,
  }) async {
    final components = await authorityDao.findComponentsByVersion(
      tenantId,
      versionId,
    );
    if (components.isEmpty) {
      throw const CheckoutAuthorityException();
    }

    for (final c in components) {
      final ingredientType = parseAuthorityIngredientType(c.ingredientType);
      componentsById.putIfAbsent(
        c.id,
        () => AuthorityComponent(
          id: c.id,
          tenantId: tenantId,
          recipeId: versionId,
          insumoId: c.insumoId,
          quantityPerSaleUnit:
              CheckoutInventoryPreparationService.netQuantityPerSaleUnit(
            grossQuantity: c.grossQuantity,
            technicalShrinkPct: c.technicalShrinkPct,
            yieldQuantity: yieldQuantity,
          ),
          ingredientType: ingredientType,
          referenceVersionId: c.referenceVersionId,
        ),
      );

      if (ingredientType == AuthorityIngredientType.subRecipe) {
        final subProductId = c.insumoId;
        if (ancestors.length > SubRecipeBomExplosion.maxDepth) {
          throw const CheckoutAuthorityException(
            reason: CheckoutAuthorityFailureReason.maxDepthExceeded,
          );
        }
        if (ancestors.contains(subProductId)) {
          throw const CheckoutAuthorityException(
            reason: CheckoutAuthorityFailureReason.circularRecipe,
          );
        }

        final subProduct =
            productEntitiesById[subProductId] ??
            await _database.productDao.findProductById(subProductId);
        if (subProduct == null) {
          throw const CheckoutAuthorityException(
            reason: CheckoutAuthorityFailureReason.unresolvedInsumo,
          );
        }

        productsById.putIfAbsent(
          subProductId,
          () => AuthorityProduct(
            id: subProductId,
            tenantId: tenantId,
            inventoryKind: CheckoutInventoryPreparationService.inventoryKindOf(
              subProduct.productType,
            ),
          ),
        );

        final versions = await authorityDao.findActivePublishedVersions(
          tenantId,
          subProductId,
          nowIso,
        );
        if (versions.isEmpty) {
          throw const CheckoutAuthorityException();
        }
        final subVersion = versions.first;
        recipesById.putIfAbsent(
          subVersion.id,
          () => AuthorityRecipe(
            id: subVersion.id,
            tenantId: tenantId,
            productId: subProductId,
            isPublished: subVersion.publicationState == 'PUBLISHED',
          ),
        );

        await _hydrateVersionComponents(
          authorityDao: authorityDao,
          productEntitiesById: productEntitiesById,
          tenantId: tenantId,
          nowIso: nowIso,
          versionId: subVersion.id,
          yieldQuantity: subVersion.yieldQuantity,
          ancestors: <String>[...ancestors, subProductId],
          productsById: productsById,
          recipesById: recipesById,
          componentsById: componentsById,
          insumosById: insumosById,
        );
      } else {
        final insumo = await authorityDao.findInsumoById(tenantId, c.insumoId);
        if (insumo == null) {
          throw const CheckoutAuthorityException(
            reason: CheckoutAuthorityFailureReason.unresolvedInsumo,
          );
        }
        insumosById.putIfAbsent(
          insumo.id,
          () => AuthorityInsumo(
            id: insumo.id,
            tenantId: tenantId,
            consumptionUom: insumo.uom,
            isActive: insumo.isActive,
          ),
        );
      }
    }
  }
}
