import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/annotations.dart';
import 'package:mockito/mockito.dart';
import 'package:pos_app/data/models/inventory/kardex_recalculate_queue_entity.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/domain/models/inventory/forensic_alert.dart';
import 'package:pos_app/domain/models/inventory/insumo.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/inventory/recipe.dart';
import 'package:pos_app/domain/models/inventory/recipe_version_document.dart';
import 'package:pos_app/domain/models/inventory/inventory_movement.dart';
import 'package:pos_app/domain/models/inventory/uom_conversion.dart';
import 'package:pos_app/domain/models/fulfillment/fulfillment_contracts.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/services/alerts/alert_service.dart';
import 'package:pos_app/domain/services/inventory/movement_engine_impl.dart';
import 'package:pos_app/domain/services/inventory/negative_stock_regularization_service.dart';

import 'movement_engine_test.mocks.dart';

// Helper function to create Insumo with parLevel
Insumo createInsumo({
  required String id,
  required String name,
  required double stock,
  double? parLevel,
}) {
  return Insumo(
    id: id,
    name: name,
    consumptionUom: 'g',
    stock: stock,
    averageCost: 0.5,
    parLevel: parLevel,
  );
}

Product createProduct({
  required String id,
  InventoryPolicy? inventoryPolicy,
  String? directStockInsumoId,
}) {
  return Product(
    id: id,
    name: 'Product $id',
    uom: 'unit',
    stock: 0,
    averageCost: 0,
    sellPrice: 1,
    inventoryPolicy: inventoryPolicy,
    directStockInsumoId: directStockInsumoId,
  );
}

@GenerateMocks([InventoryRepository, AlertService])
void main() {
  late MockInventoryRepository mockRepo;
  late MockAlertService mockAlerts;
  late MovementEngineImpl engine;

  setUp(() {
    mockRepo = MockInventoryRepository();
    mockAlerts = MockAlertService();
    engine = MovementEngineImpl(mockRepo, mockAlerts);
    when(mockRepo.getProductById(any)).thenAnswer((_) async => null);
    when(mockRepo.getBatchesByInsumoId(any)).thenAnswer((_) async => const []);
  });

  group('MovementEngine - recordSale', () {
    test('should discount stock correctly for a product with recipe', () async {
      // GIVEN
      const productId = 'prod-1';
      final recipe = [
        const Recipe(
          id: 'r1',
          productId: productId,
          ingredientId: 'ins-1',
          ingredientType: IngredientType.insumo,
          quantity: 18.0,
        ),
      ];
      const initialInsumo = Insumo(
        id: 'ins-1',
        name: 'Café',
        consumptionUom: 'g',
        stock: 1000.0,
        averageCost: 0.5,
      );

      when(
        mockRepo.getRecipeByProductId(productId),
      ).thenAnswer((_) async => recipe);
      when(
        mockRepo.getInsumosByIds(['ins-1']),
      ).thenAnswer((_) async => [initialInsumo]);

      // WHEN
      await engine.recordSale(productId, 1);

      // THEN
      verify(
        mockRepo.saveMovement(
          argThat(
            predicate<InventoryMovement>((m) {
              return m.newStock == 982.0 && m.insumoId == 'ins-1';
            }),
          ),
        ),
      ).called(1);
    });
  });

  group('MovementEngine - inventory policy Kardex planning', () {
    test('uses the linked insumo for DIRECT_STOCK without a BOM', () async {
      const productId = 'resale-soda';
      const stockInsumoId = 'stock-soda';
      when(mockRepo.getProductById(productId)).thenAnswer(
        (_) async => createProduct(
          id: productId,
          inventoryPolicy: InventoryPolicy.directStock,
          directStockInsumoId: stockInsumoId,
        ),
      );
      when(mockRepo.getInsumosByIds([stockInsumoId])).thenAnswer(
        (_) async => const [
          Insumo(
            id: stockInsumoId,
            name: 'Soda stock',
            consumptionUom: 'unit',
            stock: 12,
            averageCost: 8,
          ),
        ],
      );

      final movements = await engine.getSaleMovements(productId, 2);

      expect(movements, hasLength(1));
      expect(movements.single.insumoId, stockInsumoId);
      expect(movements.single.quantity, -2);
      expect(movements.single.newStock, 10);
      expect(movements.single.sourceDocumentType, 'PRODUCT_SALE');
      expect(movements.single.sourceDocumentId, productId);
      verifyNever(mockRepo.getRecipeByProductId(productId));
    });

    test('uses component Kardex consumption for RECIPE_BOM products', () async {
      const productId = 'prepared-coffee';
      when(mockRepo.getProductById(productId)).thenAnswer(
        (_) async => createProduct(
          id: productId,
          inventoryPolicy: InventoryPolicy.recipeBom,
        ),
      );
      when(mockRepo.getRecipeByProductId(productId)).thenAnswer(
        (_) async => const [
          Recipe(
            id: 'coffee-recipe',
            productId: productId,
            ingredientId: 'coffee-beans',
            ingredientType: IngredientType.insumo,
            quantity: 18,
          ),
        ],
      );
      when(mockRepo.getInsumosByIds(['coffee-beans'])).thenAnswer(
        (_) async => const [
          Insumo(
            id: 'coffee-beans',
            name: 'Coffee beans',
            consumptionUom: 'g',
            stock: 100,
            averageCost: 1,
          ),
        ],
      );

      final movements = await engine.getSaleMovements(productId, 1);

      expect(movements, hasLength(1));
      expect(movements.single.insumoId, 'coffee-beans');
      expect(movements.single.quantity, -18);
    });

    test(
      'does not create a Kardex movement for NOT_TRACKED products',
      () async {
        const productId = 'service-fee';
        when(mockRepo.getProductById(productId)).thenAnswer(
          (_) async => createProduct(
            id: productId,
            inventoryPolicy: InventoryPolicy.notTracked,
          ),
        );

        final movements = await engine.getSaleMovements(productId, 1);

        expect(movements, isEmpty);
        verifyNever(mockRepo.getRecipeByProductId(productId));
        verifyNever(mockRepo.getInsumosByIds(any));
      },
    );

    test(
      'keeps the legacy recipe path for products without a policy',
      () async {
        const productId = 'legacy-coffee';
        when(
          mockRepo.getProductById(productId),
        ).thenAnswer((_) async => createProduct(id: productId));
        when(mockRepo.getRecipeByProductId(productId)).thenAnswer(
          (_) async => const [
            Recipe(
              id: 'legacy-recipe',
              productId: productId,
              ingredientId: 'legacy-beans',
              ingredientType: IngredientType.insumo,
              quantity: 10,
            ),
          ],
        );
        when(mockRepo.getInsumosByIds(['legacy-beans'])).thenAnswer(
          (_) async => const [
            Insumo(
              id: 'legacy-beans',
              name: 'Legacy beans',
              consumptionUom: 'g',
              stock: 50,
              averageCost: 1,
            ),
          ],
        );

        final movements = await engine.getSaleMovements(productId, 1);

        expect(movements, hasLength(1));
        expect(movements.single.insumoId, 'legacy-beans');
        expect(movements.single.quantity, -10);
      },
    );
  });

  group('MovementEngine - recordProductionClose', () {
    test(
      'completed close consumes one-level components and records finished output',
      () async {
        const productId = 'salsa-base';
        const producedInsumoId = 'finished-salsa';
        final recipe = [
          const Recipe(
            id: 'r-tomato',
            productId: productId,
            ingredientId: 'tomato',
            ingredientType: IngredientType.insumo,
            quantity: 2,
          ),
          const Recipe(
            id: 'r-salt',
            productId: productId,
            ingredientId: 'salt',
            ingredientType: IngredientType.insumo,
            quantity: 0.1,
          ),
        ];
        const tomato = Insumo(
          id: 'tomato',
          name: 'Tomato',
          consumptionUom: 'kg',
          stock: 20,
          averageCost: 18,
        );
        const salt = Insumo(
          id: 'salt',
          name: 'Salt',
          consumptionUom: 'kg',
          stock: 5,
          averageCost: 10,
        );
        const finished = Insumo(
          id: producedInsumoId,
          name: 'Finished salsa',
          consumptionUom: 'kg',
          stock: 1,
          averageCost: 0,
        );

        when(
          mockRepo.getRecipeByProductId(productId),
        ).thenAnswer((_) async => recipe);
        when(
          mockRepo.getInsumosByIds(['tomato', 'salt']),
        ).thenAnswer((_) async => [tomato, salt]);
        when(
          mockRepo.getInsumoById(producedInsumoId),
        ).thenAnswer((_) async => finished);

        final result = await engine.recordProductionClose(
          recipeProductId: productId,
          producedInsumoId: producedInsumoId,
          productionDocumentId: 'po-order-1',
          plannedQuantity: 4,
          actualQuantity: 3,
          outcome: 'COMPLETED',
          reason: 'PRODUCTION_CLOSE:order-1',
        );

        expect(result.totalConsumedCostNio, 111);
        expect(result.movements, hasLength(3));
        verify(mockRepo.updateInsumoStock('tomato', 14)).called(1);
        verify(mockRepo.updateInsumoStock('salt', 4.7)).called(1);
        verify(mockRepo.updateInsumoStock(producedInsumoId, 4)).called(1);
        verify(
          mockRepo.saveMovement(
            argThat(
              predicate<InventoryMovement>(
                (movement) =>
                    movement.insumoId == producedInsumoId &&
                    movement.quantity == 3 &&
                    movement.unitCostNio == 37 &&
                    movement.sourceDocumentType == 'PRODUCTION_CLOSE' &&
                    movement.sourceDocumentId == 'po-order-1',
              ),
            ),
          ),
        ).called(1);
      },
    );

    test(
      'failed close consumes components as DESECHO_COCINA without finished output',
      () async {
        const productId = 'burned-sauce';
        const producedInsumoId = 'finished-sauce';
        final recipe = [
          const Recipe(
            id: 'r-base',
            productId: productId,
            ingredientId: 'base',
            ingredientType: IngredientType.insumo,
            quantity: 1.5,
          ),
        ];
        const base = Insumo(
          id: 'base',
          name: 'Base',
          consumptionUom: 'kg',
          stock: 6,
          averageCost: 40,
        );

        when(
          mockRepo.getRecipeByProductId(productId),
        ).thenAnswer((_) async => recipe);
        when(
          mockRepo.getInsumosByIds(['base']),
        ).thenAnswer((_) async => [base]);

        final result = await engine.recordProductionClose(
          recipeProductId: productId,
          producedInsumoId: producedInsumoId,
          productionDocumentId: 'po-order-2',
          plannedQuantity: 2,
          actualQuantity: 0,
          outcome: 'FAILED',
          reason: 'PRODUCTION_CLOSE:order-2',
        );

        expect(result.totalConsumedCostNio, 120);
        expect(result.producedUnitCostNio, 0);
        expect(result.movements, hasLength(1));
        verify(mockRepo.updateInsumoStock('base', 3)).called(1);
        verifyNever(mockRepo.getInsumoById(producedInsumoId));
        verify(
          mockRepo.saveMovement(
            argThat(
              predicate<InventoryMovement>(
                (movement) =>
                    movement.type == MovementType.production &&
                    movement.quantity == -3 &&
                    movement.reason == 'DESECHO_COCINA' &&
                    movement.sourceDocumentType == 'PRODUCTION_CLOSE' &&
                    movement.sourceDocumentId == 'po-order-2',
              ),
            ),
          ),
        ).called(1);
      },
    );

    test(
      'uses the selected recipe version document instead of the mutable active recipe',
      () async {
        const productId = 'salsa-base';
        const producedInsumoId = 'finished-salsa';
        final selectedVersion = RecipeVersionDocument(
          id: 'rv-selected',
          productId: productId,
          productName: 'Salsa Base',
          versionNumber: 4,
          yieldQuantity: 10,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 7, 1),
          components: const [
            RecipeVersionComponentDocument(
              ingredientId: 'tomato',
              ingredientName: 'Tomato',
              ingredientType: 'INSUMO',
              grossQuantity: 20,
              netQuantity: 20,
              technicalShrinkPct: 0,
              componentUom: 'kg',
            ),
          ],
        );
        const tomato = Insumo(
          id: 'tomato',
          name: 'Tomato',
          consumptionUom: 'kg',
          stock: 30,
          averageCost: 18,
        );
        const finished = Insumo(
          id: producedInsumoId,
          name: 'Finished salsa',
          consumptionUom: 'kg',
          stock: 1,
          averageCost: 0,
        );

        when(
          mockRepo.getRecipeVersionDocumentById('rv-selected'),
        ).thenAnswer((_) async => selectedVersion);
        when(
          mockRepo.getInsumosByIds(['tomato']),
        ).thenAnswer((_) async => [tomato]);
        when(
          mockRepo.getInsumoById(producedInsumoId),
        ).thenAnswer((_) async => finished);

        final result = await engine.recordProductionClose(
          recipeProductId: productId,
          producedInsumoId: producedInsumoId,
          productionDocumentId: 'po-versioned',
          recipeVersionId: 'rv-selected',
          plannedQuantity: 4,
          actualQuantity: 5,
          outcome: 'COMPLETED',
          reason: 'PRODUCTION_CLOSE:po-versioned',
        );

        expect(result.totalConsumedCostNio, 180);
        expect(result.producedUnitCostNio, 36);
        expect(result.movements.first.quantity, -10);
        expect(result.movements.first.sourceDocumentId, 'po-versioned');
        verifyNever(mockRepo.getRecipeByProductId(productId));
      },
    );

    test(
      'completed close blocks before movements when a component has insufficient stock',
      () async {
        const productId = 'salsa-base';
        const producedInsumoId = 'finished-salsa';
        final recipe = [
          const Recipe(
            id: 'r-tomato',
            productId: productId,
            ingredientId: 'tomato',
            ingredientType: IngredientType.insumo,
            quantity: 2,
          ),
        ];
        const tomato = Insumo(
          id: 'tomato',
          name: 'Tomato',
          consumptionUom: 'kg',
          stock: 3,
          averageCost: 18,
        );

        when(
          mockRepo.getRecipeByProductId(productId),
        ).thenAnswer((_) async => recipe);
        when(
          mockRepo.getInsumosByIds(['tomato']),
        ).thenAnswer((_) async => [tomato]);

        await expectLater(
          engine.recordProductionClose(
            recipeProductId: productId,
            producedInsumoId: producedInsumoId,
            productionDocumentId: 'po-insufficient-completed',
            plannedQuantity: 2,
            actualQuantity: 2,
            outcome: 'COMPLETED',
            reason: 'PRODUCTION_CLOSE:insufficient-completed',
          ),
          throwsA(
            isA<StateError>().having(
              (error) => error.message,
              'message',
              contains('Insufficient stock for production component tomato'),
            ),
          ),
        );

        verifyNever(mockRepo.updateInsumoStock(any, any));
        verifyNever(mockRepo.saveMovement(any));
        verifyNever(mockRepo.getInsumoById(producedInsumoId));
      },
    );

    test(
      'failed close keeps zero-output semantics but still blocks unavailable components',
      () async {
        const productId = 'burned-sauce';
        const producedInsumoId = 'finished-sauce';
        final recipe = [
          const Recipe(
            id: 'r-base',
            productId: productId,
            ingredientId: 'base',
            ingredientType: IngredientType.insumo,
            quantity: 1.5,
          ),
        ];
        const base = Insumo(
          id: 'base',
          name: 'Base',
          consumptionUom: 'kg',
          stock: 1,
          averageCost: 40,
        );

        when(
          mockRepo.getRecipeByProductId(productId),
        ).thenAnswer((_) async => recipe);
        when(
          mockRepo.getInsumosByIds(['base']),
        ).thenAnswer((_) async => [base]);

        await expectLater(
          engine.recordProductionClose(
            recipeProductId: productId,
            producedInsumoId: producedInsumoId,
            productionDocumentId: 'po-insufficient-failed',
            plannedQuantity: 2,
            actualQuantity: 0,
            outcome: 'FAILED',
            reason: 'PRODUCTION_CLOSE:insufficient-failed',
          ),
          throwsA(
            isA<StateError>().having(
              (error) => error.message,
              'message',
              allOf(
                contains('Insufficient stock for production component base'),
                contains('requires 3.0'),
              ),
            ),
          ),
        );

        verifyNever(mockRepo.updateInsumoStock(any, any));
        verifyNever(mockRepo.saveMovement(any));
        verifyNever(mockRepo.getInsumoById(producedInsumoId));
      },
    );

    test(
      'customIngredientConsumptions overrides theoretical quantities and updates costs accordingly',
      () async {
        const productId = 'salsa-base';
        const producedInsumoId = 'finished-salsa';
        final selectedVersion = RecipeVersionDocument(
          id: 'rv-adjusted',
          productId: productId,
          productName: 'Salsa Base',
          versionNumber: 1,
          yieldQuantity: 10,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 7, 1),
          components: const [
            RecipeVersionComponentDocument(
              ingredientId: 'tomato',
              ingredientName: 'Tomato',
              ingredientType: 'INSUMO',
              grossQuantity: 20,
              netQuantity: 20,
              technicalShrinkPct: 0,
              componentUom: 'kg',
            ),
            RecipeVersionComponentDocument(
              ingredientId: 'salt',
              ingredientName: 'Salt',
              ingredientType: 'INSUMO',
              grossQuantity: 1,
              netQuantity: 1,
              technicalShrinkPct: 0,
              componentUom: 'kg',
            ),
          ],
        );
        const tomato = Insumo(
          id: 'tomato',
          name: 'Tomato',
          consumptionUom: 'kg',
          stock: 30,
          averageCost: 18,
        );
        const salt = Insumo(
          id: 'salt',
          name: 'Salt',
          consumptionUom: 'kg',
          stock: 5,
          averageCost: 10,
        );
        const finished = Insumo(
          id: producedInsumoId,
          name: 'Finished salsa',
          consumptionUom: 'kg',
          stock: 0,
          averageCost: 0,
        );

        when(
          mockRepo.getRecipeVersionDocumentById('rv-adjusted'),
        ).thenAnswer((_) async => selectedVersion);
        when(
          mockRepo.getInsumosByIds(['tomato', 'salt']),
        ).thenAnswer((_) async => [tomato, salt]);
        when(
          mockRepo.getInsumoById(producedInsumoId),
        ).thenAnswer((_) async => finished);

        // Theoretical for 5kg yield would be 10kg tomato and 0.5kg salt.
        // But the cook used 12kg tomato and 0.6kg salt (customIngredientConsumptions).
        final result = await engine.recordProductionClose(
          recipeProductId: productId,
          producedInsumoId: producedInsumoId,
          productionDocumentId: 'po-custom-consumption',
          recipeVersionId: 'rv-adjusted',
          plannedQuantity: 5,
          actualQuantity: 5,
          outcome: 'COMPLETED',
          reason: 'PRODUCTION_CLOSE:po-custom-consumption',
          customIngredientConsumptions: {'tomato': 12.0, 'salt': 0.6},
        );

        // Consumed cost: 12 * 18 + 0.6 * 10 = 216 + 6 = 222 NIO
        // Unit cost: 222 / 5 = 44.4 NIO/kg
        expect(result.totalConsumedCostNio, 222.0);
        expect(result.producedUnitCostNio, 44.4);
        expect(result.movements, hasLength(3));

        verify(
          mockRepo.updateInsumoStock('tomato', 18),
        ).called(1); // 30 - 12 = 18
        verify(
          mockRepo.updateInsumoStock('salt', 4.4),
        ).called(1); // 5 - 0.6 = 4.4
        verify(
          mockRepo.updateInsumoStock(producedInsumoId, 5),
        ).called(1); // 0 + 5 = 5
      },
    );
  });

  group('MovementEngine - recordProductShrinkage', () {
    test(
      'explodes a prepared product merma into ingredient deltas with frozen CPP and source metadata',
      () async {
        const productId = 'burger-plate';
        final recipe = [
          const Recipe(
            id: 'r-bun',
            productId: productId,
            ingredientId: 'bun',
            ingredientType: IngredientType.insumo,
            quantity: 2,
          ),
          const Recipe(
            id: 'r-patty',
            productId: productId,
            ingredientId: 'patty',
            ingredientType: IngredientType.insumo,
            quantity: 1,
          ),
        ];
        const bun = Insumo(
          id: 'bun',
          name: 'Bun',
          consumptionUom: 'unit',
          stock: 10,
          averageCost: 8.5,
        );
        const patty = Insumo(
          id: 'patty',
          name: 'Patty',
          consumptionUom: 'unit',
          stock: 5,
          averageCost: 45,
        );

        when(
          mockRepo.getRecipeByProductId(productId),
        ).thenAnswer((_) async => recipe);
        when(
          mockRepo.getInsumosByIds(['bun', 'patty']),
        ).thenAnswer((_) async => [bun, patty]);

        await engine.recordProductShrinkage(
          productId: productId,
          quantity: 2,
          reason: 'VENCIDO | observation:Expired plated meals',
        );

        verify(mockRepo.updateInsumoStock('bun', 6)).called(1);
        verify(mockRepo.updateInsumoStock('patty', 3)).called(1);
        verify(
          mockRepo.saveMovement(
            argThat(
              predicate<InventoryMovement>(
                (movement) =>
                    movement.insumoId == 'bun' &&
                    movement.type == MovementType.shrinkage &&
                    movement.quantity == -4 &&
                    movement.unitCostNio == 8.5 &&
                    movement.sourceDocumentType == 'PRODUCT_MERMA' &&
                    movement.sourceDocumentId == productId,
              ),
            ),
          ),
        ).called(1);
        verify(
          mockRepo.saveMovement(
            argThat(
              predicate<InventoryMovement>(
                (movement) =>
                    movement.insumoId == 'patty' &&
                    movement.quantity == -2 &&
                    movement.unitCostNio == 45 &&
                    movement.sourceDocumentType == 'PRODUCT_MERMA' &&
                    movement.sourceDocumentId == productId,
              ),
            ),
          ),
        ).called(1);
      },
    );

    test('recordShrinkage stamps author userId on saved kardex movement (issue #535)', () async {
      final insumo = createInsumo(
        id: 'cafe-audit',
        name: 'Café',
        stock: 550.0,
        parLevel: 500.0,
      );
      when(mockRepo.getInsumoById('cafe-audit')).thenAnswer((_) async => insumo);

      await engine.recordShrinkage(
        'cafe-audit',
        50.0,
        'DESECHO_COCINA | observation:Spill',
        userId: 'user-barista-1',
      );

      verify(
        mockRepo.saveMovement(
          argThat(
            predicate<InventoryMovement>(
              (m) =>
                  m.insumoId == 'cafe-audit' &&
                  m.quantity == -50.0 &&
                  m.userId == 'user-barista-1' &&
                  m.sourceDocumentType == 'INSUMO_MERMA',
            ),
          ),
        ),
      ).called(1);
    });

    test('recordProductShrinkage stamps author userId on all ingredient kardex movements (issue #535)', () async {
      const productId = 'burger-audit';
      final recipe = [
        const Recipe(
          id: 'r-audit-bun',
          productId: productId,
          ingredientId: 'bun-audit',
          ingredientType: IngredientType.insumo,
          quantity: 1,
        ),
      ];
      const bun = Insumo(
        id: 'bun-audit',
        name: 'Pan',
        consumptionUom: 'unit',
        stock: 10,
        averageCost: 5.0,
      );

      when(mockRepo.getRecipeByProductId(productId)).thenAnswer((_) async => recipe);
      when(mockRepo.getInsumosByIds(['bun-audit'])).thenAnswer((_) async => [bun]);

      await engine.recordProductShrinkage(
        productId: productId,
        quantity: 2,
        reason: 'DESECHO_COCINA | observation:Dropped',
        userId: 'user-cook-1',
      );

      verify(
        mockRepo.saveMovement(
          argThat(
            predicate<InventoryMovement>(
              (m) =>
                  m.insumoId == 'bun-audit' &&
                  m.quantity == -2 &&
                  m.userId == 'user-cook-1' &&
                  m.sourceDocumentType == 'PRODUCT_MERMA',
            ),
          ),
        ),
      ).called(1);
    });

    test(
      'allows virtual negative stock for product merma ingredient deltas',
      () async {
        const productId = 'sample-plate';
        final recipe = [
          const Recipe(
            id: 'r-cheese',
            productId: productId,
            ingredientId: 'cheese',
            ingredientType: IngredientType.insumo,
            quantity: 3,
          ),
        ];
        const cheese = Insumo(
          id: 'cheese',
          name: 'Cheese',
          consumptionUom: 'g',
          stock: 1,
          averageCost: 0.25,
        );

        when(
          mockRepo.getRecipeByProductId(productId),
        ).thenAnswer((_) async => recipe);
        when(
          mockRepo.getInsumosByIds(['cheese']),
        ).thenAnswer((_) async => [cheese]);

        await engine.recordProductShrinkage(
          productId: productId,
          quantity: 1,
          reason: 'DESECHO_COCINA | observation:Kitchen discard',
        );

        verify(mockRepo.updateInsumoStock('cheese', -2)).called(1);
        verify(
          mockRepo.saveMovement(
            argThat(
              predicate<InventoryMovement>(
                (movement) =>
                    movement.insumoId == 'cheese' &&
                    movement.previousStock == 1 &&
                    movement.newStock == -2 &&
                    movement.unitCostNio == 0.25,
              ),
            ),
          ),
        ).called(1);
      },
    );
  });

  group('MovementEngine - recordReversal', () {
    test('should increase stock correctly for a product reversal', () async {
      // GIVEN
      const productId = 'prod-1';
      final recipe = [
        const Recipe(
          id: 'r1',
          productId: productId,
          ingredientId: 'ins-1',
          ingredientType: IngredientType.insumo,
          quantity: 18.0,
        ),
      ];
      const initialInsumo = Insumo(
        id: 'ins-1',
        name: 'Café',
        consumptionUom: 'g',
        stock: 982.0, // After sale
        averageCost: 0.5,
      );

      when(
        mockRepo.getRecipeByProductId(productId),
      ).thenAnswer((_) async => recipe);
      when(
        mockRepo.getInsumosByIds(['ins-1']),
      ).thenAnswer((_) async => [initialInsumo]);

      // WHEN
      await engine.recordReversal(productId, 1, 'Canceled invoice');

      // THEN
      verify(
        mockRepo.saveMovement(
          argThat(
            predicate<InventoryMovement>((m) {
              return m.newStock == 1000.0 && m.type == MovementType.reversal;
            }),
          ),
        ),
      ).called(1);
    });
  });

  group('MovementEngine - Advanced Logic', () {
    test('should recursively descale sub-recipes', () async {
      // GIVEN
      const productId = 'vanilla-latte';
      final topRecipe = [
        const Recipe(
          id: 'r1',
          productId: productId,
          ingredientId: 'vanilla-syrup',
          ingredientType: IngredientType.product, // Sub-recipe
          quantity: 2.0,
        ),
      ];
      final subRecipe = [
        const Recipe(
          id: 'r2',
          productId: 'vanilla-syrup',
          ingredientId: 'sugar',
          ingredientType: IngredientType.insumo,
          quantity: 10.0,
        ),
      ];
      const initialSugar = Insumo(
        id: 'sugar',
        name: 'Sugar',
        consumptionUom: 'g',
        stock: 100.0,
        averageCost: 0.1,
      );

      when(
        mockRepo.getRecipeByProductId(productId),
      ).thenAnswer((_) async => topRecipe);
      when(
        mockRepo.getRecipeByProductId('vanilla-syrup'),
      ).thenAnswer((_) async => subRecipe);
      when(
        mockRepo.getInsumosByIds(['sugar']),
      ).thenAnswer((_) async => [initialSugar]);

      // WHEN
      await engine.recordSale(productId, 1);

      // THEN
      // 2.0 units of syrup * 10.0g of sugar = 20.0g sugar discounted
      verify(
        mockRepo.saveMovement(
          argThat(
            predicate<InventoryMovement>((m) {
              return m.insumoId == 'sugar' && m.newStock == 80.0;
            }),
          ),
        ),
      ).called(1);
    });

    test('should trigger PAR alert when stock falls below threshold', () async {
      // GIVEN
      const productId = 'prod-1';
      final recipe = [
        const Recipe(
          id: 'r1',
          productId: productId,
          ingredientId: 'ins-1',
          ingredientType: IngredientType.insumo,
          quantity: 50.0,
        ),
      ];
      const initialInsumo = Insumo(
        id: 'ins-1',
        name: 'Milk',
        consumptionUom: 'ml',
        stock: 100.0,
        averageCost: 0.1,
        parLevel: 60.0,
      );

      when(
        mockRepo.getRecipeByProductId(productId),
      ).thenAnswer((_) async => recipe);
      when(
        mockRepo.getInsumosByIds(['ins-1']),
      ).thenAnswer((_) async => [initialInsumo]);

      // WHEN
      await engine.recordSale(productId, 1); // Stock becomes 50.0 (< 60.0)

      // THEN
      verify(mockAlerts.notifyLowStock('Milk', 50.0, 60.0)).called(1);
    });

    test('should deduplicate PAR alerts in same session', () async {
      // GIVEN
      const productId = 'prod-1';
      final recipe = [
        const Recipe(
          id: 'r1',
          productId: productId,
          ingredientId: 'ins-1',
          ingredientType: IngredientType.insumo,
          quantity: 10.0,
        ),
      ];
      const initialInsumo = Insumo(
        id: 'ins-1',
        name: 'Milk',
        consumptionUom: 'ml',
        stock: 100.0,
        averageCost: 0.1,
        parLevel: 95.0,
      );

      when(
        mockRepo.getRecipeByProductId(productId),
      ).thenAnswer((_) async => recipe);
      when(
        mockRepo.getInsumosByIds(['ins-1']),
      ).thenAnswer((_) async => [initialInsumo]);

      // WHEN
      await engine.recordSale(productId, 1); // Stock 90 (Trigger alert)

      // Update stock for second call simulation
      when(
        mockRepo.getInsumosByIds(['ins-1']),
      ).thenAnswer((_) async => [initialInsumo.copyWith(stock: 90.0)]);
      await engine.recordSale(
        productId,
        1,
      ); // Stock 80 (Should NOT trigger alert again)

      // THEN
      verify(mockAlerts.notifyLowStock('Milk', any, any)).called(1);
    });
  });

  group('MovementEngine - PAR Alert Crossing Check', () {
    // Task 3.5: Tests for non-volatile crossing check

    test(
      'should fire alert when stock crosses from above to below PAR via shrinkage',
      () async {
        // GIVEN: Café with PAR level 500g and stock 550g (above PAR)
        final insumo = createInsumo(
          id: 'cafe-1',
          name: 'Café',
          stock: 550.0,
          parLevel: 500.0,
        );

        when(mockRepo.getInsumoById('cafe-1')).thenAnswer((_) async => insumo);

        // WHEN: Shrinkage of 100g reduces stock to 450g (crossing from 550 >= 500 to 450 < 500)
        await engine.recordShrinkage('cafe-1', 100.0, 'Spillage');

        // THEN: Alert should fire because crossing occurred
        verify(mockAlerts.notifyLowStock('Café', 450.0, 500.0)).called(1);
      },
    );

    test(
      'should fire one alert when stock is already below PAR via shrinkage',
      () async {
        // GIVEN: Leche with PAR level 2000ml and stock 1900ml (already below PAR)
        final insumo = createInsumo(
          id: 'leche-1',
          name: 'Leche',
          stock: 1900.0,
          parLevel: 2000.0,
        );

        when(mockRepo.getInsumoById('leche-1')).thenAnswer((_) async => insumo);

        // WHEN: Shrinkage of 100ml reduces stock to 1800ml (still below PAR)
        await engine.recordShrinkage('leche-1', 100.0, 'Expired');

        // THEN: Current engine behavior emits one alert the first time below PAR is processed
        verify(mockAlerts.notifyLowStock('Leche', 1800.0, 2000.0)).called(1);
      },
    );

    test(
      'should NOT fire alert when stock stays above PAR via shrinkage',
      () async {
        // GIVEN: Azúcar with PAR level 1000g and stock 1500g (well above PAR)
        final insumo = createInsumo(
          id: 'azucar-1',
          name: 'Azúcar',
          stock: 1500.0,
          parLevel: 1000.0,
        );

        when(
          mockRepo.getInsumoById('azucar-1'),
        ).thenAnswer((_) async => insumo);

        // WHEN: Shrinkage of 100g reduces stock to 1400g (still above PAR)
        await engine.recordShrinkage('azucar-1', 100.0, 'Sample');

        // THEN: Alert should NOT fire because stock is still above PAR
        verifyNever(mockAlerts.notifyLowStock(any, any, any));
      },
    );

    test(
      'should fire alert when stock crosses from above to below PAR via sale',
      () async {
        // GIVEN: Leche with PAR level 2000ml and stock 2100ml (above PAR)
        const productId = 'latte-1';
        final recipe = [
          const Recipe(
            id: 'r1',
            productId: productId,
            ingredientId: 'leche-1',
            ingredientType: IngredientType.insumo,
            quantity: 200.0, // Each latte uses 200ml
          ),
        ];
        final insumo = createInsumo(
          id: 'leche-1',
          name: 'Leche',
          stock: 2100.0,
          parLevel: 2000.0,
        );

        when(
          mockRepo.getRecipeByProductId(productId),
        ).thenAnswer((_) async => recipe);
        when(
          mockRepo.getInsumosByIds(['leche-1']),
        ).thenAnswer((_) async => [insumo]);

        // WHEN: Sale reduces stock from 2100 to 1900 (crossing from 2100 >= 2000 to 1900 < 2000)
        await engine.recordSale(productId, 1);

        // THEN: Alert should fire because crossing occurred
        verify(mockAlerts.notifyLowStock('Leche', 1900.0, 2000.0)).called(1);
      },
    );

    test(
      'should fire alert again after replenishment crosses back above PAR then below again',
      () async {
        // GIVEN: Leche starts at 1900ml (below PAR), then restocked to 2500ml
        final insumo = createInsumo(
          id: 'leche-1',
          name: 'Leche',
          stock: 2500.0, // After restocking
          parLevel: 2000.0,
        );

        when(mockRepo.getInsumoById('leche-1')).thenAnswer((_) async => insumo);

        // WHEN: Shrinkage of 600ml reduces stock from 2500 to 1900 (crossing from above to below)
        await engine.recordShrinkage('leche-1', 600.0, 'Quality check');

        // THEN: Alert should fire because crossing occurred again after restocking
        verify(mockAlerts.notifyLowStock('Leche', 1900.0, 2000.0)).called(1);
      },
    );

    test(
      'should NOT fire duplicate alert in same session when stock stays below PAR',
      () async {
        // GIVEN: Milk with PAR level 100ml and stock 90ml (already below PAR)
        final insumo = createInsumo(
          id: 'milk-1',
          name: 'Milk',
          stock: 90.0,
          parLevel: 100.0,
        );

        when(mockRepo.getInsumoById('milk-1')).thenAnswer((_) async => insumo);

        // WHEN: First shrinkage (90 -> 80, stays below PAR)
        await engine.recordShrinkage('milk-1', 10.0, 'Spill');

        // Update mock to return updated stock for second call
        when(
          mockRepo.getInsumoById('milk-1'),
        ).thenAnswer((_) async => insumo.copyWith(stock: 80.0));

        // Second shrinkage (80 -> 70, stays below PAR)
        await engine.recordShrinkage('milk-1', 10.0, 'Sample');

        // THEN: First event fires alert; second below-PAR event in same session is deduplicated
        verify(mockAlerts.notifyLowStock('Milk', 80.0, 100.0)).called(1);
      },
    );
  });

  group('MovementEngine - recordAdjustment', () {
    test(
      'should apply a positive compensating adjustment as a new movement',
      () async {
        final insumo = createInsumo(
          id: 'beans-1',
          name: 'Beans',
          stock: 5.0,
          parLevel: 3.0,
        );

        when(mockRepo.getInsumoById('beans-1')).thenAnswer((_) async => insumo);

        await engine.recordAdjustment(
          'beans-1',
          2.0,
          'Conteo físico | Motivo: Sobrante',
        );

        verify(mockRepo.updateInsumoStock('beans-1', 7.0)).called(1);
        verify(
          mockRepo.saveMovement(
            argThat(
              predicate<InventoryMovement>((m) {
                return m.type == MovementType.adjustment &&
                    m.quantity == 2.0 &&
                    m.previousStock == 5.0 &&
                    m.newStock == 7.0;
              }),
            ),
          ),
        ).called(1);
      },
    );

    test(
      'should apply a negative compensating adjustment and trigger PAR alert when crossing below',
      () async {
        final insumo = createInsumo(
          id: 'milk-1',
          name: 'Milk',
          stock: 10.0,
          parLevel: 9.0,
        );

        when(mockRepo.getInsumoById('milk-1')).thenAnswer((_) async => insumo);

        await engine.recordAdjustment(
          'milk-1',
          -2.0,
          'Conteo físico | Motivo: Faltante',
        );

        verify(mockRepo.updateInsumoStock('milk-1', 8.0)).called(1);
        verify(mockAlerts.notifyLowStock('Milk', 8.0, 9.0)).called(1);
        verify(
          mockRepo.saveMovement(
            argThat(
              predicate<InventoryMovement>((m) {
                return m.type == MovementType.adjustment &&
                    m.quantity == -2.0 &&
                    m.previousStock == 10.0 &&
                    m.newStock == 8.0;
              }),
            ),
          ),
        ).called(1);
      },
    );
  });

  group('MovementEngine - versioned BOM explosion (UC-05)', () {
    test(
      'uses versioned recipe document when recipeVersionId is provided',
      () async {
        const productId = 'burger-1';
        const versionId = 'rv-historical-1';

        final versionDocument = RecipeVersionDocument(
          id: versionId,
          productId: productId,
          productName: 'Burger',
          versionNumber: 2,
          yieldQuantity: 1,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 6, 1),
          components: [
            const RecipeVersionComponentDocument(
              ingredientId: 'beef-1',
              ingredientName: 'Beef',
              ingredientType: 'INSUMO',
              grossQuantity: 0.15,
              netQuantity: 0.15,
              technicalShrinkPct: 0,
            ),
          ],
        );

        const insumo = Insumo(
          id: 'beef-1',
          name: 'Beef',
          consumptionUom: 'kg',
          stock: 10.0,
          averageCost: 5.0,
        );

        when(
          mockRepo.getRecipeVersionDocumentById(versionId),
        ).thenAnswer((_) async => versionDocument);
        when(
          mockRepo.getInsumosByIds(['beef-1']),
        ).thenAnswer((_) async => [insumo]);

        final movements = await engine.getSaleMovements(
          productId,
          2.0,
          recipeVersionId: versionId,
        );

        // The simple recipe table must NOT be consulted when a version is bound
        verifyNever(mockRepo.getRecipeByProductId(productId));
        expect(movements, hasLength(1));
        expect(movements.first.insumoId, 'beef-1');
        expect(movements.first.newStock, 10.0 - (0.15 * 2));
      },
    );

    test(
      'maps SUB_RECIPE document components to existing sub-recipe path',
      () async {
        const productId = 'combo-1';
        const versionId = 'rv-combo-1';

        final versionDocument = RecipeVersionDocument(
          id: versionId,
          productId: productId,
          productName: 'Combo',
          versionNumber: 1,
          yieldQuantity: 1,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 6, 1),
          components: [
            const RecipeVersionComponentDocument(
              ingredientId: 'burger-1',
              ingredientName: 'Burger',
              ingredientType: 'SUB_RECIPE',
              grossQuantity: 1,
              netQuantity: 1,
              technicalShrinkPct: 0,
            ),
          ],
        );
        final subRecipe = [
          const Recipe(
            id: 'sub-r1',
            productId: 'burger-1',
            ingredientId: 'beef-1',
            ingredientType: IngredientType.insumo,
            quantity: 0.2,
          ),
        ];
        const insumo = Insumo(
          id: 'beef-1',
          name: 'Beef',
          consumptionUom: 'kg',
          stock: 10.0,
          averageCost: 5.0,
        );

        when(
          mockRepo.getRecipeVersionDocumentById(versionId),
        ).thenAnswer((_) async => versionDocument);
        when(
          mockRepo.getRecipeByProductId('burger-1'),
        ).thenAnswer((_) async => subRecipe);
        when(
          mockRepo.getInsumosByIds(['beef-1']),
        ).thenAnswer((_) async => [insumo]);

        final movements = await engine.getSaleMovements(
          productId,
          2.0,
          recipeVersionId: versionId,
        );

        expect(movements, hasLength(1));
        expect(movements.first.insumoId, 'beef-1');
        expect(movements.first.newStock, 10.0 - (0.2 * 2));
      },
    );

    test(
      'generates unique movement ids for multi-component versioned BOM',
      () async {
        const productId = 'burger-1';
        const versionId = 'rv-multi-1';

        final versionDocument = RecipeVersionDocument(
          id: versionId,
          productId: productId,
          productName: 'Burger',
          versionNumber: 1,
          yieldQuantity: 1,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 6, 1),
          components: [
            const RecipeVersionComponentDocument(
              ingredientId: 'beef-1',
              ingredientName: 'Beef',
              ingredientType: 'INSUMO',
              grossQuantity: 0.15,
              netQuantity: 0.15,
              technicalShrinkPct: 0,
            ),
            const RecipeVersionComponentDocument(
              ingredientId: 'bun-1',
              ingredientName: 'Bun',
              ingredientType: 'INSUMO',
              grossQuantity: 1,
              netQuantity: 1,
              technicalShrinkPct: 0,
            ),
          ],
        );

        when(
          mockRepo.getRecipeVersionDocumentById(versionId),
        ).thenAnswer((_) async => versionDocument);
        when(mockRepo.getInsumosByIds(['beef-1', 'bun-1'])).thenAnswer(
          (_) async => const [
            Insumo(
              id: 'beef-1',
              name: 'Beef',
              consumptionUom: 'kg',
              stock: 10.0,
              averageCost: 5.0,
            ),
            Insumo(
              id: 'bun-1',
              name: 'Bun',
              consumptionUom: 'unit',
              stock: 20.0,
              averageCost: 1.0,
            ),
          ],
        );

        final movements = await engine.getSaleMovements(
          productId,
          1,
          recipeVersionId: versionId,
        );

        expect(movements, hasLength(2));
        expect(movements.map((m) => m.id).toSet(), hasLength(2));
        expect(movements.every((m) => !m.id.contains(r'${')), isTrue);
      },
    );

    test(
      'falls back to simple recipe table when recipeVersionId is absent',
      () async {
        const productId = 'burger-1';
        final recipe = [
          const Recipe(
            id: 'r1',
            productId: productId,
            ingredientId: 'beef-1',
            ingredientType: IngredientType.insumo,
            quantity: 0.2,
          ),
        ];
        const insumo = Insumo(
          id: 'beef-1',
          name: 'Beef',
          consumptionUom: 'kg',
          stock: 10.0,
          averageCost: 5.0,
        );

        when(
          mockRepo.getRecipeByProductId(productId),
        ).thenAnswer((_) async => recipe);
        when(
          mockRepo.getInsumosByIds(['beef-1']),
        ).thenAnswer((_) async => [insumo]);

        final movements = await engine.getSaleMovements(productId, 1.0);

        verifyNever(mockRepo.getRecipeVersionDocumentById(any));
        verify(mockRepo.getRecipeByProductId(productId)).called(1);
        expect(movements, hasLength(1));
      },
    );

    test(
      'throws StateError when bound recipeVersionId document is missing',
      () async {
        const productId = 'burger-1';
        const versionId = 'rv-missing';

        when(
          mockRepo.getRecipeVersionDocumentById(versionId),
        ).thenAnswer((_) async => null);

        await expectLater(
          engine.getSaleMovements(productId, 1.0, recipeVersionId: versionId),
          throwsA(isA<StateError>()),
        );
      },
    );

    test('throws StateError when recipeVersionId belongs to another product '
        'before any movement is generated', () async {
      // The sale is for burger-1 but the bound recipeVersionId document
      // belongs to salad-1. The engine must refuse to apply salad-1's
      // BOM (wrong insumo deductions) to the burger-1 sale line.
      const productId = 'burger-1';
      const versionId = 'rv-salad-1';

      final versionDocument = RecipeVersionDocument(
        id: versionId,
        productId: 'salad-1',
        productName: 'Salad',
        versionNumber: 1,
        yieldQuantity: 1,
        technicalShrinkPct: 0,
        createdAt: DateTime(2026, 6, 1),
        components: [
          const RecipeVersionComponentDocument(
            ingredientId: 'lettuce-1',
            ingredientName: 'Lettuce',
            ingredientType: 'INSUMO',
            grossQuantity: 0.1,
            netQuantity: 0.1,
            technicalShrinkPct: 0,
          ),
        ],
      );

      when(
        mockRepo.getRecipeVersionDocumentById(versionId),
      ).thenAnswer((_) async => versionDocument);

      await expectLater(
        engine.getSaleMovements(productId, 1.0, recipeVersionId: versionId),
        throwsA(isA<StateError>()),
      );

      // No insumo must have been touched — the guard fails before the
      // explosion produces any movement.
      verifyNever(mockRepo.getInsumosByIds(any));
      verifyNever(mockRepo.saveMovement(any));
    });

    test(
      'records reversal movements using the historically bound recipeVersionId',
      () async {
        const productId = 'burger-1';
        const versionId = 'rv-rev-1';

        final versionDocument = RecipeVersionDocument(
          id: versionId,
          productId: productId,
          productName: 'Burger',
          versionNumber: 2,
          yieldQuantity: 1,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 6, 1),
          components: [
            const RecipeVersionComponentDocument(
              ingredientId: 'beef-1',
              ingredientName: 'Beef',
              ingredientType: 'INSUMO',
              grossQuantity: 0.15,
              netQuantity: 0.15,
              technicalShrinkPct: 0,
            ),
          ],
        );

        const insumo = Insumo(
          id: 'beef-1',
          name: 'Beef',
          consumptionUom: 'kg',
          stock: 9.7, // after a sale of 2 burgers (10 - 0.3)
          averageCost: 5.0,
        );

        when(
          mockRepo.getRecipeVersionDocumentById(versionId),
        ).thenAnswer((_) async => versionDocument);
        when(
          mockRepo.getInsumosByIds(['beef-1']),
        ).thenAnswer((_) async => [insumo]);

        final movements = await engine.getReversalMovements(
          productId,
          2.0,
          'Anulación Factura: 002',
          recipeVersionId: versionId,
        );

        expect(movements, hasLength(1));
        expect(movements.first.insumoId, 'beef-1');
        expect(movements.first.type, MovementType.reversal);
        // Reversal adds back 0.15 * 2 = 0.3 to the insumo stock.
        expect(movements.first.newStock, 9.7 + (0.15 * 2));
      },
    );
  });

  group('MovementEngine - cycle and depth protection', () {
    test('throws StateError on circular recipe (A contains A)', () async {
      const productId = 'recursive-1';
      final recipe = [
        const Recipe(
          id: 'r1',
          productId: productId,
          ingredientId: productId, // Self-reference
          ingredientType: IngredientType.product,
          quantity: 1.0,
        ),
      ];

      when(
        mockRepo.getRecipeByProductId(productId),
      ).thenAnswer((_) async => recipe);

      await expectLater(
        engine.recordSale(productId, 1),
        throwsA(isA<StateError>()),
      );
    });

    test(
      'throws StateError on transitive circular recipe (A -> B -> A)',
      () async {
        const productA = 'cycle-a';
        const productB = 'cycle-b';
        final recipeA = [
          const Recipe(
            id: 'r-a',
            productId: productA,
            ingredientId: productB,
            ingredientType: IngredientType.product,
            quantity: 1.0,
          ),
        ];
        final recipeB = [
          const Recipe(
            id: 'r-b',
            productId: productB,
            ingredientId: productA,
            ingredientType: IngredientType.product,
            quantity: 1.0,
          ),
        ];

        when(
          mockRepo.getRecipeByProductId(productA),
        ).thenAnswer((_) async => recipeA);
        when(
          mockRepo.getRecipeByProductId(productB),
        ).thenAnswer((_) async => recipeB);

        await expectLater(
          engine.recordSale(productA, 1),
          throwsA(isA<StateError>()),
        );
      },
    );

    test(
      'throws StateError on BOM depth overflow (chain deeper than max)',
      () async {
        // Build a chain: prod-0 -> prod-1 -> prod-2 -> ... -> prod-6 (>5 depth)
        const root = 'prod-0';
        for (var i = 0; i <= 6; i++) {
          final recipe = [
            Recipe(
              id: 'r-$i',
              productId: 'prod-$i',
              ingredientId: i < 6 ? 'prod-${i + 1}' : 'leaf-ins',
              ingredientType: i < 6
                  ? IngredientType.product
                  : IngredientType.insumo,
              quantity: 1.0,
            ),
          ];
          when(
            mockRepo.getRecipeByProductId('prod-$i'),
          ).thenAnswer((_) async => recipe);
        }

        await expectLater(
          engine.recordSale(root, 1),
          throwsA(isA<StateError>()),
        );
      },
    );
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Slice 2.2: versioned BOM quantity correctness (gross + yield scaling)
  // and UOM compatibility validation.
  // ─────────────────────────────────────────────────────────────────────────
  group('MovementEngine - versioned BOM gross/yield scaling (Slice 2.2)', () {
    test(
      'scales insumo consumption by saleQuantity / yieldQuantity using '
      'grossQuantity (recipe yields 10, gross 5kg, sell 2 -> deduct 1kg)',
      () async {
        const productId = 'soup-1';
        const versionId = 'rv-soup-yield';

        final versionDocument = RecipeVersionDocument(
          id: versionId,
          productId: productId,
          productName: 'Soup',
          versionNumber: 1,
          yieldQuantity: 10,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 6, 1),
          components: const [
            RecipeVersionComponentDocument(
              ingredientId: 'veg-1',
              ingredientName: 'Vegetables',
              ingredientType: 'INSUMO',
              grossQuantity: 5,
              netQuantity: 5,
              technicalShrinkPct: 0,
            ),
          ],
        );

        const insumo = Insumo(
          id: 'veg-1',
          name: 'Vegetables',
          consumptionUom: 'kg',
          stock: 100.0,
          averageCost: 2.0,
        );

        when(
          mockRepo.getRecipeVersionDocumentById(versionId),
        ).thenAnswer((_) async => versionDocument);
        when(
          mockRepo.getInsumosByIds(['veg-1']),
        ).thenAnswer((_) async => const [insumo]);

        final movements = await engine.getSaleMovements(
          productId,
          2.0,
          recipeVersionId: versionId,
        );

        expect(movements, hasLength(1));
        expect(movements.first.insumoId, 'veg-1');
        // 5 kg gross * 2 portions / 10 yield = 1.0 kg deducted.
        expect(movements.first.newStock, 100.0 - 1.0);
      },
    );

    test('uses grossQuantity (not netQuantity) for stock consumption when '
        'technical shrink is present', () async {
      // gross=10, shrink=20 -> net=8. Selling 1 of a 5-portion batch must
      // deduct gross/yield = 10/5 = 2.0 (the gross physically consumed),
      // NOT net/yield = 8/5 = 1.6.
      const productId = 'stew-1';
      const versionId = 'rv-stew-gross';

      final versionDocument = RecipeVersionDocument(
        id: versionId,
        productId: productId,
        productName: 'Stew',
        versionNumber: 1,
        yieldQuantity: 5,
        technicalShrinkPct: 0,
        createdAt: DateTime(2026, 6, 1),
        components: const [
          RecipeVersionComponentDocument(
            ingredientId: 'meat-1',
            ingredientName: 'Meat',
            ingredientType: 'INSUMO',
            grossQuantity: 10,
            netQuantity: 8,
            technicalShrinkPct: 20,
          ),
        ],
      );

      const insumo = Insumo(
        id: 'meat-1',
        name: 'Meat',
        consumptionUom: 'kg',
        stock: 50.0,
        averageCost: 3.0,
      );

      when(
        mockRepo.getRecipeVersionDocumentById(versionId),
      ).thenAnswer((_) async => versionDocument);
      when(
        mockRepo.getInsumosByIds(['meat-1']),
      ).thenAnswer((_) async => const [insumo]);

      final movements = await engine.getSaleMovements(
        productId,
        1.0,
        recipeVersionId: versionId,
      );

      expect(movements, hasLength(1));
      expect(movements.first.newStock, 50.0 - 2.0);
    });

    test('reversal scales add-back by saleQuantity / yieldQuantity using '
        'grossQuantity', () async {
      const productId = 'soup-1';
      const versionId = 'rv-soup-rev-yield';

      final versionDocument = RecipeVersionDocument(
        id: versionId,
        productId: productId,
        productName: 'Soup',
        versionNumber: 1,
        yieldQuantity: 10,
        technicalShrinkPct: 0,
        createdAt: DateTime(2026, 6, 1),
        components: const [
          RecipeVersionComponentDocument(
            ingredientId: 'veg-1',
            ingredientName: 'Vegetables',
            ingredientType: 'INSUMO',
            grossQuantity: 5,
            netQuantity: 5,
            technicalShrinkPct: 0,
          ),
        ],
      );

      const insumo = Insumo(
        id: 'veg-1',
        name: 'Vegetables',
        consumptionUom: 'kg',
        stock: 99.0, // after a 2-portion sale deducted 1kg from 100
        averageCost: 2.0,
      );

      when(
        mockRepo.getRecipeVersionDocumentById(versionId),
      ).thenAnswer((_) async => versionDocument);
      when(
        mockRepo.getInsumosByIds(['veg-1']),
      ).thenAnswer((_) async => const [insumo]);

      final movements = await engine.getReversalMovements(
        productId,
        2.0,
        'Anulación Factura: 010',
        recipeVersionId: versionId,
      );

      expect(movements, hasLength(1));
      expect(movements.first.type, MovementType.reversal);
      // Add back 5 * 2 / 10 = 1.0 kg.
      expect(movements.first.newStock, 99.0 + 1.0);
    });
  });

  group('MovementEngine - versioned BOM quantity validation (Slice 2.2)', () {
    RecipeVersionDocument docWith({
      required double yieldQuantity,
      double gross = 5,
      double net = 5,
      double shrink = 0,
    }) {
      return RecipeVersionDocument(
        id: 'rv-validate',
        productId: 'prod-validate',
        productName: 'Validate',
        versionNumber: 1,
        yieldQuantity: yieldQuantity,
        technicalShrinkPct: 0,
        createdAt: DateTime(2026, 6, 1),
        components: [
          RecipeVersionComponentDocument(
            ingredientId: 'ins-v',
            ingredientName: 'V',
            ingredientType: 'INSUMO',
            grossQuantity: gross,
            netQuantity: net,
            technicalShrinkPct: shrink,
          ),
        ],
      );
    }

    test(
      'throws StateError when yieldQuantity <= 0 before any movement',
      () async {
        final doc = docWith(yieldQuantity: 0);
        when(
          mockRepo.getRecipeVersionDocumentById('rv-validate'),
        ).thenAnswer((_) async => doc);

        await expectLater(
          engine.getSaleMovements(
            'prod-validate',
            1.0,
            recipeVersionId: 'rv-validate',
          ),
          throwsA(isA<StateError>()),
        );
        verifyNever(mockRepo.getInsumosByIds(any));
        verifyNever(mockRepo.saveMovement(any));
      },
    );

    test(
      'throws StateError when component grossQuantity <= 0 before any movement',
      () async {
        final doc = docWith(yieldQuantity: 10, gross: 0, net: 0);
        when(
          mockRepo.getRecipeVersionDocumentById('rv-validate'),
        ).thenAnswer((_) async => doc);

        await expectLater(
          engine.getSaleMovements(
            'prod-validate',
            1.0,
            recipeVersionId: 'rv-validate',
          ),
          throwsA(isA<StateError>()),
        );
        verifyNever(mockRepo.getInsumosByIds(any));
        verifyNever(mockRepo.saveMovement(any));
      },
    );

    test(
      'throws StateError when component technicalShrinkPct is out of [0,100)',
      () async {
        // shrink = 100 is invalid (must be < 100). net kept consistent so the
        // failure is isolated to the shrink-range guard.
        final doc = docWith(yieldQuantity: 10, gross: 5, net: 0, shrink: 100);
        when(
          mockRepo.getRecipeVersionDocumentById('rv-validate'),
        ).thenAnswer((_) async => doc);

        await expectLater(
          engine.getSaleMovements(
            'prod-validate',
            1.0,
            recipeVersionId: 'rv-validate',
          ),
          throwsA(isA<StateError>()),
        );
        verifyNever(mockRepo.getInsumosByIds(any));
        verifyNever(mockRepo.saveMovement(any));
      },
    );

    test(
      'throws StateError when netQuantity does not match gross*(1-shrink/100) within 4dp',
      () async {
        // gross=5, shrink=20 -> expected net 4.0; stored 3.5 is a mismatch.
        final doc = docWith(yieldQuantity: 10, gross: 5, net: 3.5, shrink: 20);
        when(
          mockRepo.getRecipeVersionDocumentById('rv-validate'),
        ).thenAnswer((_) async => doc);

        await expectLater(
          engine.getSaleMovements(
            'prod-validate',
            1.0,
            recipeVersionId: 'rv-validate',
          ),
          throwsA(isA<StateError>()),
        );
        verifyNever(mockRepo.getInsumosByIds(any));
        verifyNever(mockRepo.saveMovement(any));
      },
    );

    test(
      'accepts a netQuantity that matches gross*(1-shrink/100) at 4dp',
      () async {
        // gross=1, shrink=6 -> net = 0.94 (4dp). Valid document must explode.
        final doc = docWith(yieldQuantity: 10, gross: 1, net: 0.94, shrink: 6);
        const insumo = Insumo(
          id: 'ins-v',
          name: 'V',
          consumptionUom: 'kg',
          stock: 100.0,
          averageCost: 1.0,
        );
        when(
          mockRepo.getRecipeVersionDocumentById('rv-validate'),
        ).thenAnswer((_) async => doc);
        when(
          mockRepo.getInsumosByIds(['ins-v']),
        ).thenAnswer((_) async => const [insumo]);

        final movements = await engine.getSaleMovements(
          'prod-validate',
          10.0,
          recipeVersionId: 'rv-validate',
        );

        // 1 kg gross * 10 portions / 10 yield = 1.0 kg deducted.
        expect(movements, hasLength(1));
        expect(movements.first.newStock, 100.0 - 1.0);
      },
    );
  });

  group('MovementEngine - versioned BOM UOM compatibility (Slice 2.2)', () {
    test('treats a missing componentUom as the insumo base consumption UOM '
        '(backward compatible, factor 1)', () async {
      const productId = 'rice-1';
      const versionId = 'rv-rice-legacy';
      final versionDocument = RecipeVersionDocument(
        id: versionId,
        productId: productId,
        productName: 'Rice',
        versionNumber: 1,
        yieldQuantity: 10,
        technicalShrinkPct: 0,
        createdAt: DateTime(2026, 6, 1),
        components: const [
          // Legacy document: no componentUom.
          RecipeVersionComponentDocument(
            ingredientId: 'rice-ins',
            ingredientName: 'Rice',
            ingredientType: 'INSUMO',
            grossQuantity: 5,
            netQuantity: 5,
            technicalShrinkPct: 0,
          ),
        ],
      );
      const insumo = Insumo(
        id: 'rice-ins',
        name: 'Rice',
        consumptionUom: 'kg',
        stock: 100.0,
        averageCost: 1.0,
      );

      when(
        mockRepo.getRecipeVersionDocumentById(versionId),
      ).thenAnswer((_) async => versionDocument);
      when(
        mockRepo.getInsumosByIds(['rice-ins']),
      ).thenAnswer((_) async => const [insumo]);
      // No conversions registered — must NOT be consulted when UOM defaults
      // to the base unit.
      when(
        mockRepo.getConversionsByInsumoId('rice-ins'),
      ).thenAnswer((_) async => const <UomConversion>[]);

      final movements = await engine.getSaleMovements(
        productId,
        2.0,
        recipeVersionId: versionId,
      );

      expect(movements, hasLength(1));
      // 5 * 2 / 10 = 1.0 kg, no conversion applied.
      expect(movements.first.newStock, 100.0 - 1.0);
      verifyNever(mockRepo.getConversionsByInsumoId('rice-ins'));
    });

    test(
      'accepts an explicit componentUom equal to the insumo base consumption '
      'UOM (factor 1, no conversion lookup)',
      () async {
        const productId = 'rice-2';
        const versionId = 'rv-rice-sameuom';
        final versionDocument = RecipeVersionDocument(
          id: versionId,
          productId: productId,
          productName: 'Rice',
          versionNumber: 1,
          yieldQuantity: 10,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 6, 1),
          components: const [
            RecipeVersionComponentDocument(
              ingredientId: 'rice-ins',
              ingredientName: 'Rice',
              ingredientType: 'INSUMO',
              grossQuantity: 5,
              netQuantity: 5,
              technicalShrinkPct: 0,
              componentUom: 'kg',
            ),
          ],
        );
        const insumo = Insumo(
          id: 'rice-ins',
          name: 'Rice',
          consumptionUom: 'kg',
          stock: 100.0,
          averageCost: 1.0,
        );

        when(
          mockRepo.getRecipeVersionDocumentById(versionId),
        ).thenAnswer((_) async => versionDocument);
        when(
          mockRepo.getInsumosByIds(['rice-ins']),
        ).thenAnswer((_) async => const [insumo]);
        when(
          mockRepo.getConversionsByInsumoId('rice-ins'),
        ).thenAnswer((_) async => const <UomConversion>[]);

        final movements = await engine.getSaleMovements(
          productId,
          2.0,
          recipeVersionId: versionId,
        );

        expect(movements, hasLength(1));
        expect(movements.first.newStock, 100.0 - 1.0);
        verifyNever(mockRepo.getConversionsByInsumoId('rice-ins'));
      },
    );

    test('applies a registered UOM conversion with deterministic 4dp rounding '
        'when componentUom differs from the base consumption UOM', () async {
      const productId = 'beef-dish';
      const versionId = 'rv-beef-conv';
      final versionDocument = RecipeVersionDocument(
        id: versionId,
        productId: productId,
        productName: 'Beef Dish',
        versionNumber: 1,
        yieldQuantity: 10,
        technicalShrinkPct: 0,
        createdAt: DateTime(2026, 6, 1),
        components: const [
          RecipeVersionComponentDocument(
            ingredientId: 'beef-1',
            ingredientName: 'Beef',
            ingredientType: 'INSUMO',
            grossQuantity: 10, // expressed in lb
            netQuantity: 10,
            technicalShrinkPct: 0,
            componentUom: 'lb',
          ),
        ],
      );
      const insumo = Insumo(
        id: 'beef-1',
        name: 'Beef',
        consumptionUom: 'kg',
        stock: 100.0,
        averageCost: 5.0,
      );
      // 1 lb = 0.453592 kg (factor = base units per component unit).
      const conversion = UomConversion(
        id: 'uc-lb',
        insumoId: 'beef-1',
        unitName: 'lb',
        factor: 0.453592,
      );

      when(
        mockRepo.getRecipeVersionDocumentById(versionId),
      ).thenAnswer((_) async => versionDocument);
      when(
        mockRepo.getInsumosByIds(['beef-1']),
      ).thenAnswer((_) async => const [insumo]);
      when(
        mockRepo.getConversionsByInsumoId('beef-1'),
      ).thenAnswer((_) async => const [conversion]);

      final movements = await engine.getSaleMovements(
        productId,
        1.0,
        recipeVersionId: versionId,
      );

      expect(movements, hasLength(1));
      // 10 lb * 0.453592 kg/lb * 1 portion / 10 yield = 0.453592 -> 4dp 0.4536
      expect(movements.first.insumoId, 'beef-1');
      expect(movements.first.newStock, 100.0 - 0.4536);
      verify(mockRepo.getConversionsByInsumoId('beef-1')).called(1);
    });

    test('throws StateError when insumo componentUom is incompatible with the '
        'base consumption UOM and no conversion is registered', () async {
      const productId = 'beef-dish';
      const versionId = 'rv-beef-incompat';
      final versionDocument = RecipeVersionDocument(
        id: versionId,
        productId: productId,
        productName: 'Beef Dish',
        versionNumber: 1,
        yieldQuantity: 10,
        technicalShrinkPct: 0,
        createdAt: DateTime(2026, 6, 1),
        components: const [
          RecipeVersionComponentDocument(
            ingredientId: 'beef-1',
            ingredientName: 'Beef',
            ingredientType: 'INSUMO',
            grossQuantity: 10,
            netQuantity: 10,
            technicalShrinkPct: 0,
            componentUom: 'gal',
          ),
        ],
      );
      const insumo = Insumo(
        id: 'beef-1',
        name: 'Beef',
        consumptionUom: 'kg',
        stock: 100.0,
        averageCost: 5.0,
      );

      when(
        mockRepo.getRecipeVersionDocumentById(versionId),
      ).thenAnswer((_) async => versionDocument);
      when(
        mockRepo.getInsumosByIds(['beef-1']),
      ).thenAnswer((_) async => const [insumo]);
      when(
        mockRepo.getConversionsByInsumoId('beef-1'),
      ).thenAnswer((_) async => const <UomConversion>[]);

      await expectLater(
        engine.getSaleMovements(productId, 1.0, recipeVersionId: versionId),
        throwsA(isA<StateError>()),
      );
      // No movement must be persisted for a truly incompatible document.
      verifyNever(mockRepo.saveMovement(any));
    });

    test(
      'applies the per-component UOM factor (not a shared per-insumo factor) '
      'when duplicate components reference the same insumo with different '
      'valid UOMs',
      () async {
        // Slice 2.2 review blocker: two components both reference beef-1 — one
        // expressed in lb (converted), one in kg (base). Each line MUST carry
        // its own factor BEFORE aggregation; a per-insumo factor map would
        // reuse the wrong factor for one of the duplicate lines.
        const productId = 'beef-dish';
        const versionId = 'rv-beef-dup';
        final versionDocument = RecipeVersionDocument(
          id: versionId,
          productId: productId,
          productName: 'Beef Dish',
          versionNumber: 1,
          yieldQuantity: 10,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 6, 1),
          components: const [
            RecipeVersionComponentDocument(
              ingredientId: 'beef-1',
              ingredientName: 'Beef (lb)',
              ingredientType: 'INSUMO',
              grossQuantity: 10, // lb
              netQuantity: 10,
              technicalShrinkPct: 0,
              componentUom: 'lb',
            ),
            RecipeVersionComponentDocument(
              ingredientId: 'beef-1',
              ingredientName: 'Beef (kg)',
              ingredientType: 'INSUMO',
              grossQuantity: 2, // kg (base)
              netQuantity: 2,
              technicalShrinkPct: 0,
              componentUom: 'kg',
            ),
          ],
        );
        const insumo = Insumo(
          id: 'beef-1',
          name: 'Beef',
          consumptionUom: 'kg',
          stock: 100.0,
          averageCost: 5.0,
        );
        // 1 lb = 0.453592 kg (factor = base units per component unit).
        const conversion = UomConversion(
          id: 'uc-lb',
          insumoId: 'beef-1',
          unitName: 'lb',
          factor: 0.453592,
        );

        when(
          mockRepo.getRecipeVersionDocumentById(versionId),
        ).thenAnswer((_) async => versionDocument);
        when(
          mockRepo.getInsumosByIds(['beef-1']),
        ).thenAnswer((_) async => const [insumo]);
        when(
          mockRepo.getConversionsByInsumoId('beef-1'),
        ).thenAnswer((_) async => const [conversion]);

        final movements = await engine.getSaleMovements(
          productId,
          1.0,
          recipeVersionId: versionId,
        );

        expect(movements, hasLength(1));
        expect(movements.first.insumoId, 'beef-1');
        // Line 1 (lb): 10 * 0.453592 * (1/10) = 0.453592 -> 4dp 0.4536
        // Line 2 (kg): 2 * 1.0 * (1/10) = 0.2 -> 4dp 0.2
        // Aggregated AFTER conversion: 0.4536 + 0.2 = 0.6536
        // (A buggy per-insumo factor would reuse 1.0 for the lb line and
        // deduct 1.2 instead of 0.6536.)
        expect(movements.first.newStock, 100.0 - 0.6536);
        // The lb conversion must be looked up exactly once (for the lb line),
        // proving the kg line did not need it and the lb line did.
        verify(mockRepo.getConversionsByInsumoId('beef-1')).called(1);
      },
    );

    test(
      'matches UOM labels case- and whitespace-insensitively so " KG " equals '
      '"kg" (factor 1, no conversion lookup)',
      () async {
        const productId = 'rice-3';
        const versionId = 'rv-rice-normalized';
        final versionDocument = RecipeVersionDocument(
          id: versionId,
          productId: productId,
          productName: 'Rice',
          versionNumber: 1,
          yieldQuantity: 10,
          technicalShrinkPct: 0,
          createdAt: DateTime(2026, 6, 1),
          components: const [
            RecipeVersionComponentDocument(
              ingredientId: 'rice-ins',
              ingredientName: 'Rice',
              ingredientType: 'INSUMO',
              grossQuantity: 5,
              netQuantity: 5,
              technicalShrinkPct: 0,
              componentUom: ' KG ', // differs by case + whitespace
            ),
          ],
        );
        const insumo = Insumo(
          id: 'rice-ins',
          name: 'Rice',
          consumptionUom: 'kg',
          stock: 100.0,
          averageCost: 1.0,
        );

        when(
          mockRepo.getRecipeVersionDocumentById(versionId),
        ).thenAnswer((_) async => versionDocument);
        when(
          mockRepo.getInsumosByIds(['rice-ins']),
        ).thenAnswer((_) async => const [insumo]);
        when(
          mockRepo.getConversionsByInsumoId('rice-ins'),
        ).thenAnswer((_) async => const <UomConversion>[]);

        final movements = await engine.getSaleMovements(
          productId,
          2.0,
          recipeVersionId: versionId,
        );

        expect(movements, hasLength(1));
        // " KG " normalizes to "kg" == base -> factor 1, no conversion.
        // 5 * 2 / 10 = 1.0 kg deducted.
        expect(movements.first.newStock, 100.0 - 1.0);
        verifyNever(mockRepo.getConversionsByInsumoId('rice-ins'));
      },
    );

    test('throws StateError when a versioned insumo component references a '
        'missing local insumo before any movement is generated', () async {
      // Slice 2.2 review blocker: a versioned document must never silently
      // skip a missing insumo. Partial movement generation would corrupt
      // stock.
      const productId = 'burger-1';
      const versionId = 'rv-missing-insumo';
      final versionDocument = RecipeVersionDocument(
        id: versionId,
        productId: productId,
        productName: 'Burger',
        versionNumber: 1,
        yieldQuantity: 10,
        technicalShrinkPct: 0,
        createdAt: DateTime(2026, 6, 1),
        components: const [
          RecipeVersionComponentDocument(
            ingredientId: 'ghost-1',
            ingredientName: 'Ghost',
            ingredientType: 'INSUMO',
            grossQuantity: 5,
            netQuantity: 5,
            technicalShrinkPct: 0,
          ),
        ],
      );

      when(
        mockRepo.getRecipeVersionDocumentById(versionId),
      ).thenAnswer((_) async => versionDocument);
      // The insumo does not exist locally.
      when(
        mockRepo.getInsumosByIds(['ghost-1']),
      ).thenAnswer((_) async => const <Insumo>[]);

      await expectLater(
        engine.getSaleMovements(productId, 1.0, recipeVersionId: versionId),
        throwsA(isA<StateError>()),
      );

      // No movement must be persisted for a document with a missing insumo.
      verifyNever(mockRepo.saveMovement(any));
    });
  });

  group('MovementEngine - recordPurchase regularization observability (M5)', () {
    setUp(() {
      final insumo = createInsumo(id: 'ins-1', name: 'Café', stock: 10);
      when(mockRepo.getInsumoById('ins-1')).thenAnswer((_) async => insumo);
      when(mockRepo.updateInsumoStock('ins-1', 12)).thenAnswer((_) async {});
      when(mockRepo.updateInsumoCost(any, any)).thenAnswer((_) async {});
      when(mockRepo.saveMovement(any)).thenAnswer((_) async {});
    });

    test(
      'successful regularization persists the purchase without alerting',
      () async {
        engine = MovementEngineImpl(
          mockRepo,
          mockAlerts,
          regularizationService: _FakeRegularizationService(),
        );

        await engine.recordPurchase('ins-1', 2, 1.0);

        verify(mockRepo.saveMovement(any)).called(1);
        verifyNever(mockAlerts.publishAlert(any));
      },
    );

    test(
      'regularization failure is observable without failing the purchase',
      () async {
        engine = MovementEngineImpl(
          mockRepo,
          mockAlerts,
          regularizationService: _FakeRegularizationService(
            throwOnProcess: StateError('kardex queue down'),
          ),
        );

        // Must NOT throw even though regularization fails.
        await engine.recordPurchase('ins-1', 2, 1.0);

        // The purchase itself persisted: stock updated and movement saved.
        verify(mockRepo.updateInsumoStock('ins-1', 12)).called(1);
        verify(mockRepo.saveMovement(any)).called(1);

        // And the failure is observable through the alert service.
        final captured =
            verify(mockAlerts.publishAlert(captureAny)).captured.single
                as ForensicAlert;
        expect(captured.alertType, 'INVENTORY_REGULARIZATION_FAILED');
        expect(captured.severity, 'warning');
        expect(captured.sourceDocumentId, 'ins-1');
        expect(captured.sourceMovementId, isNotEmpty);
        expect(captured.metadata?['error'], contains('kardex queue down'));
      },
    );

    test(
      'P0-3: recordPurchase uses purchase cost when stock + qty == 0 (never NaN/Infinity)',
      () async {
        final insumo = Insumo(
          id: 'ins-zero',
          name: 'Leche',
          stock: -5.0,
          averageCost: 100.0,
          consumptionUom: 'L',
        );
        when(mockRepo.getInsumoById('ins-zero'))
            .thenAnswer((_) async => insumo);
        when(mockRepo.updateInsumoStock(any, any)).thenAnswer((_) async {});
        when(mockRepo.updateInsumoCost(any, any)).thenAnswer((_) async {});
        when(mockRepo.saveMovement(any)).thenAnswer((_) async {});

        await engine.recordPurchase('ins-zero', 5.0, 60.0);

        verify(mockRepo.updateInsumoStock('ins-zero', 0.0)).called(1);
        final savedCost =
            verify(mockRepo.updateInsumoCost('ins-zero', captureAny))
                .captured
                .single as double;
        expect(savedCost.isFinite, isTrue);
        expect(savedCost, 60.0);
      },
    );

    test(
      'P0-3: recordPurchase uses purchase cost when recovering from negative stock (never negative CPP)',
      () async {
        final insumo = Insumo(
          id: 'ins-neg',
          name: 'Cafe',
          stock: -10.0,
          averageCost: 100.0,
          consumptionUom: 'g',
        );
        when(mockRepo.getInsumoById('ins-neg'))
            .thenAnswer((_) async => insumo);
        when(mockRepo.updateInsumoStock(any, any)).thenAnswer((_) async {});
        when(mockRepo.updateInsumoCost(any, any)).thenAnswer((_) async {});
        when(mockRepo.saveMovement(any)).thenAnswer((_) async {});

        await engine.recordPurchase('ins-neg', 12.0, 60.0);

        verify(mockRepo.updateInsumoStock('ins-neg', 2.0)).called(1);
        verify(mockRepo.updateInsumoCost('ins-neg', 60.0)).called(1);
      },
    );
  });
}

/// M5 (Batch 3): minimal fake of the concrete regularization service so the
/// engine's post-purchase trigger can be exercised in both branches.
class _FakeRegularizationService implements NegativeStockRegularizationService {
  _FakeRegularizationService({this.throwOnProcess});

  final Object? throwOnProcess;

  @override
  Future<List<KardexRecalculateQueueEntity>> processPendingQueueForInsumo({
    required String insumoId,
    required MovementEntity triggerMovement,
    bool isClosedPeriod = false,
  }) async {
    final error = throwOnProcess;
    if (error != null) throw error;
    return const [];
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
