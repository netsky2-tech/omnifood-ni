import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/inventory/authority_projection_entities.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/repositories/inventory/theoretical_availability_repository.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/services/inventory/theoretical_availability_calculator.dart';

void main() {
  late AppDatabase db;
  late TheoreticalAvailabilityRepository repository;

  const tenantId = 'tenant-cafe-1';

  setUp(() async {
    db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    repository = TheoreticalAvailabilityRepository(db);
  });

  tearDown(() async {
    await db.close();
  });

  Product toDomain(ProductEntity e) => Product(
        id: e.id,
        name: e.name,
        uom: e.uom,
        stock: e.stock,
        averageCost: e.averageCost,
        sellPrice: e.sellPrice,
        productType: e.productType,
        mappingVersionId: e.mappingVersionId,
        insumoId: e.insumoId,
        isPrepared: e.isPrepared,
      );

  test('returns unknown(notHydrated) when terminal has no tenant_id binding', () async {
    final p = ProductEntity(
      id: 'p-1',
      name: 'Cortado',
      uom: 'UND',
      stock: 0,
      averageCost: 15,
      sellPrice: 65,
      productType: 'COMPOUND',
    );
    await db.productDao.insertProducts([p]);

    final snapshot = await repository.computeForProducts([toDomain(p)]);
    final availability = snapshot.byProductId['p-1']!;

    expect(availability.status, TheoreticalAvailabilityStatus.unknown);
    expect(
      availability.unknownReason,
      TheoreticalAvailabilityUnknownReason.notHydrated,
    );
  });

  test('computes direct, untracked, pendingRecipe, compound BOM, nested SUB_RECIPE, and negative stock', () async {
    await db.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'tenant_id', value: tenantId),
    );

    await db.insumoDao.insertInsumos([
      InsumoEntity(
        id: 'ins-water',
        name: 'Agua 600ml',
        consumptionUom: 'UND',
        stock: 5,
        averageCost: 10,
      ),
      InsumoEntity(
        id: 'ins-coffee',
        name: 'Café Molido',
        consumptionUom: 'kg',
        stock: 1.0,
        averageCost: 250,
      ),
      InsumoEntity(
        id: 'ins-milk',
        name: 'Leche Entera',
        consumptionUom: 'L',
        stock: 0.35, // floor(0.35 / 0.15) = 2
        averageCost: 35,
      ),
      InsumoEntity(
        id: 'ins-cocoa',
        name: 'Cacao en Polvo',
        consumptionUom: 'kg',
        stock: -0.5, // negative -> clamped to 0
        averageCost: 180,
      ),
    ]);

    await db.authorityProjectionDao.insertInsumo(
      const AuthorityInsumoEntity(
        tenantId: tenantId,
        id: 'ins-coffee',
        name: 'Café Molido',
        uom: 'kg',
      ),
    );
    await db.authorityProjectionDao.insertInsumo(
      const AuthorityInsumoEntity(
        tenantId: tenantId,
        id: 'ins-milk',
        name: 'Leche Entera',
        uom: 'L',
      ),
    );
    await db.authorityProjectionDao.insertInsumo(
      const AuthorityInsumoEntity(
        tenantId: tenantId,
        id: 'ins-cocoa',
        name: 'Cacao en Polvo',
        uom: 'kg',
      ),
    );

    final pWater = ProductEntity(
      id: 'p-water',
      name: 'Agua Pura',
      uom: 'UND',
      stock: 0,
      averageCost: 10,
      sellPrice: 25,
      productType: 'SIMPLE',
      mappingVersionId: 'mv-water',
      insumoId: 'ins-water',
    );
    final pService = ProductEntity(
      id: 'p-service',
      name: 'Propina / Servicio',
      uom: 'UND',
      stock: 0,
      averageCost: 0,
      sellPrice: 20,
      productType: 'SIMPLE',
    );
    final pPending = ProductEntity(
      id: 'p-pending',
      name: 'Panini Nuevo',
      uom: 'UND',
      stock: 0,
      averageCost: 30,
      sellPrice: 120,
      productType: 'COMPOUND',
    );
    final pBaseEspresso = ProductEntity(
      id: 'p-espresso-base',
      name: 'Base Espresso',
      uom: 'SHOT',
      stock: 0,
      averageCost: 10,
      sellPrice: 0, // internal sub-recipe
      productType: 'PREPARED',
      isPrepared: true,
    );
    final pCortado = ProductEntity(
      id: 'p-cortado',
      name: 'Cortado',
      uom: 'UND',
      stock: 0,
      averageCost: 20,
      sellPrice: 70,
      productType: 'COMPOUND',
    );
    final pMocha = ProductEntity(
      id: 'p-mocha',
      name: 'Mocha',
      uom: 'UND',
      stock: 0,
      averageCost: 25,
      sellPrice: 85,
      productType: 'COMPOUND',
    );

    await db.productDao.insertProducts([
      pWater,
      pService,
      pPending,
      pBaseEspresso,
      pCortado,
      pMocha,
    ]);

    const pastIso = '2026-01-01T00:00:00Z';
    await db.authorityProjectionDao.insertRecipeVersion(
      const AuthorityRecipeVersionEntity(
        tenantId: tenantId,
        id: 'rv-espresso',
        productId: 'p-espresso-base',
        versionNumber: 1,
        isActive: true,
        publicationState: 'PUBLISHED',
        effectiveFrom: pastIso,
        yieldQuantity: 1,
        technicalShrinkPct: 0,
        createdAt: pastIso,
        updatedAt: pastIso,
      ),
    );
    await db.authorityProjectionDao.insertComponent(
      const AuthorityRecipeVersionComponentEntity(
        tenantId: tenantId,
        id: 'rc-espresso-coffee',
        versionId: 'rv-espresso',
        ordinal: 0,
        insumoId: 'ins-coffee',
        grossQuantity: 0.018,
        technicalShrinkPct: 0,
        componentName: 'Café Molido',
        componentUom: 'kg',
        ingredientType: 'INSUMO',
      ),
    );

    await db.authorityProjectionDao.insertRecipeVersion(
      const AuthorityRecipeVersionEntity(
        tenantId: tenantId,
        id: 'rv-cortado',
        productId: 'p-cortado',
        versionNumber: 1,
        isActive: true,
        publicationState: 'PUBLISHED',
        effectiveFrom: pastIso,
        yieldQuantity: 1,
        technicalShrinkPct: 0,
        createdAt: pastIso,
        updatedAt: pastIso,
      ),
    );
    await db.authorityProjectionDao.insertComponents([
      const AuthorityRecipeVersionComponentEntity(
        tenantId: tenantId,
        id: 'rc-cortado-sub',
        versionId: 'rv-cortado',
        ordinal: 0,
        insumoId: 'p-espresso-base',
        grossQuantity: 1,
        technicalShrinkPct: 0,
        componentName: 'Base Espresso',
        componentUom: 'SHOT',
        ingredientType: 'SUB_RECIPE',
      ),
      const AuthorityRecipeVersionComponentEntity(
        tenantId: tenantId,
        id: 'rc-cortado-milk',
        versionId: 'rv-cortado',
        ordinal: 1,
        insumoId: 'ins-milk',
        grossQuantity: 0.15,
        technicalShrinkPct: 0,
        componentName: 'Leche Entera',
        componentUom: 'L',
        ingredientType: 'INSUMO',
      ),
    ]);

    await db.authorityProjectionDao.insertRecipeVersion(
      const AuthorityRecipeVersionEntity(
        tenantId: tenantId,
        id: 'rv-mocha',
        productId: 'p-mocha',
        versionNumber: 1,
        isActive: true,
        publicationState: 'PUBLISHED',
        effectiveFrom: pastIso,
        yieldQuantity: 1,
        technicalShrinkPct: 0,
        createdAt: pastIso,
        updatedAt: pastIso,
      ),
    );
    await db.authorityProjectionDao.insertComponent(
      const AuthorityRecipeVersionComponentEntity(
        tenantId: tenantId,
        id: 'rc-mocha-cocoa',
        versionId: 'rv-mocha',
        ordinal: 0,
        insumoId: 'ins-cocoa',
        grossQuantity: 0.02,
        technicalShrinkPct: 0,
        componentName: 'Cacao en Polvo',
        componentUom: 'kg',
        ingredientType: 'INSUMO',
      ),
    );

    final domainProducts = [
      toDomain(pWater),
      toDomain(pService),
      toDomain(pPending),
      toDomain(pCortado),
      toDomain(pMocha),
    ];

    final snapshot = await repository.computeForProducts(
      domainProducts,
      now: DateTime.utc(2026, 6, 1),
    );

    expect(snapshot.byProductId['p-water']!.status, TheoreticalAvailabilityStatus.available);
    expect(snapshot.byProductId['p-water']!.availablePortions, 5);

    expect(snapshot.byProductId['p-service']!.status, TheoreticalAvailabilityStatus.unknown);
    expect(
      snapshot.byProductId['p-service']!.unknownReason,
      TheoreticalAvailabilityUnknownReason.notTracked,
    );

    expect(snapshot.byProductId['p-pending']!.status, TheoreticalAvailabilityStatus.unknown);
    expect(
      snapshot.byProductId['p-pending']!.unknownReason,
      TheoreticalAvailabilityUnknownReason.pendingRecipe,
    );

    final cortado = snapshot.byProductId['p-cortado']!;
    expect(cortado.status, TheoreticalAvailabilityStatus.available);
    expect(cortado.availablePortions, 2);
    expect(cortado.limitingInsumoId, 'ins-milk');
    expect(cortado.recipeVersionId, 'rv-cortado');

    final mocha = snapshot.byProductId['p-mocha']!;
    expect(mocha.status, TheoreticalAvailabilityStatus.outOfStock);
    expect(mocha.availablePortions, 0);
    expect(mocha.hasNegativeStock, isTrue);

    expect(repository.cachedRecipeVersionCount, 2);

    // Stock update is reflected on next computeForProducts while BOM remains memoized.
    await db.insumoDao.updateStock('ins-milk', 0.60);
    final updated = await repository.computeForProducts(
      domainProducts,
      now: DateTime.utc(2026, 6, 1),
    );
    expect(updated.byProductId['p-cortado']!.availablePortions, 4);
  });
}
