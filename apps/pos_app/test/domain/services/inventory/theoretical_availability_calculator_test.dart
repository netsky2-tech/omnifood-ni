import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/services/inventory/theoretical_availability_calculator.dart';
import 'package:pos_app/domain/usecases/inventory/sale_inventory_outcome_planner.dart';

void main() {
  const calculator = TheoreticalAvailabilityCalculator();

  group('TheoreticalAvailabilityCalculator.calculateForProduct', () {
    test('returns unknown(notTracked) for noImpact simple products', () {
      final result = calculator.calculateForProduct(
        productId: 'prod-untracked',
        disposition: SaleLineDisposition.noImpact,
        bindings: const [],
        stockByInsumoId: const {},
      );

      expect(result.status, TheoreticalAvailabilityStatus.unknown);
      expect(result.availablePortions, isNull);
      expect(
        result.unknownReason,
        TheoreticalAvailabilityUnknownReason.notTracked,
      );
      expect(result.hasNegativeStock, isFalse);
    });

    test('returns unknown(pendingRecipe) when published recipe is missing', () {
      final result = calculator.calculateForProduct(
        productId: 'prod-pending',
        disposition: SaleLineDisposition.pendingRecipe,
        bindings: const [],
        stockByInsumoId: const {},
      );

      expect(result.status, TheoreticalAvailabilityStatus.unknown);
      expect(result.availablePortions, isNull);
      expect(
        result.unknownReason,
        TheoreticalAvailabilityUnknownReason.pendingRecipe,
      );
    });

    test('returns unknown(unresolvedBom) when bindings are empty or insumo missing', () {
      final emptyBindings = calculator.calculateForProduct(
        productId: 'prod-1',
        disposition: SaleLineDisposition.recipe,
        bindings: const [],
        stockByInsumoId: const {},
        recipeVersionId: 'rv-1',
      );
      expect(emptyBindings.status, TheoreticalAvailabilityStatus.unknown);
      expect(
        emptyBindings.unknownReason,
        TheoreticalAvailabilityUnknownReason.unresolvedBom,
      );

      final missingStock = calculator.calculateForProduct(
        productId: 'prod-1',
        disposition: SaleLineDisposition.recipe,
        bindings: [
          AvailabilityBinding(insumoId: 'ins-milk', quantityPerSaleUnit: 0.2),
        ],
        stockByInsumoId: const {},
        recipeVersionId: 'rv-1',
      );
      expect(missingStock.status, TheoreticalAvailabilityStatus.unknown);
      expect(
        missingStock.unknownReason,
        TheoreticalAvailabilityUnknownReason.unresolvedBom,
      );
    });

    test('picks minimum floor across multi-insumo recipe bindings', () {
      final result = calculator.calculateForProduct(
        productId: 'prod-cortado',
        disposition: SaleLineDisposition.recipe,
        bindings: [
          AvailabilityBinding(insumoId: 'ins-coffee', quantityPerSaleUnit: 0.018),
          AvailabilityBinding(insumoId: 'ins-milk', quantityPerSaleUnit: 0.15),
        ],
        stockByInsumoId: {
          'ins-coffee': const InsumoStockSnapshot(
            insumoId: 'ins-coffee',
            name: 'Café Molido',
            uom: 'kg',
            stock: 1.0, // 55 portions
          ),
          'ins-milk': const InsumoStockSnapshot(
            insumoId: 'ins-milk',
            name: 'Leche Entera',
            uom: 'L',
            stock: 0.35, // floor(0.35 / 0.15) = 2 portions
          ),
        },
        recipeVersionId: 'rv-cortado',
      );

      expect(result.status, TheoreticalAvailabilityStatus.available);
      expect(result.availablePortions, 2);
      expect(result.hasNegativeStock, isFalse);
      expect(result.limitingInsumoId, 'ins-milk');
      expect(result.limitingInsumoName, 'Leche Entera');
      expect(result.limitingInsumoStock, 0.35);
      expect(result.limitingInsumoUom, 'L');
      expect(result.recipeVersionId, 'rv-cortado');
    });

    test('handles IEEE-754 floating point boundary with epsilon', () {
      // 0.6 / 0.3 in IEEE-754 can evaluate slightly below 2.0 or 0.3 / 0.1 == 2.9999999999999996
      final result = calculator.calculateForProduct(
        productId: 'prod-float',
        disposition: SaleLineDisposition.recipe,
        bindings: [
          AvailabilityBinding(insumoId: 'ins-1', quantityPerSaleUnit: 0.1),
        ],
        stockByInsumoId: {
          'ins-1': const InsumoStockSnapshot(
            insumoId: 'ins-1',
            name: 'Jarabe',
            uom: 'L',
            stock: 0.3,
          ),
        },
        recipeVersionId: 'rv-1',
      );

      expect(result.status, TheoreticalAvailabilityStatus.available);
      expect(result.availablePortions, 3);
    });

    test('clamps negative insumo stock to 0 and marks hasNegativeStock', () {
      final result = calculator.calculateForProduct(
        productId: 'prod-cortado',
        disposition: SaleLineDisposition.recipe,
        bindings: [
          AvailabilityBinding(insumoId: 'ins-coffee', quantityPerSaleUnit: 0.018),
          AvailabilityBinding(insumoId: 'ins-milk', quantityPerSaleUnit: 0.15),
        ],
        stockByInsumoId: {
          'ins-coffee': const InsumoStockSnapshot(
            insumoId: 'ins-coffee',
            name: 'Café Molido',
            uom: 'kg',
            stock: 1.0,
          ),
          'ins-milk': const InsumoStockSnapshot(
            insumoId: 'ins-milk',
            name: 'Leche Entera',
            uom: 'L',
            stock: -3.0,
          ),
        },
        recipeVersionId: 'rv-cortado',
      );

      expect(result.status, TheoreticalAvailabilityStatus.outOfStock);
      expect(result.availablePortions, 0);
      expect(result.hasNegativeStock, isTrue);
      expect(result.limitingInsumoId, 'ins-milk');
    });

    test('calculates direct-stock simple product availability', () {
      final result = calculator.calculateForProduct(
        productId: 'prod-water',
        disposition: SaleLineDisposition.direct,
        bindings: [
          AvailabilityBinding(insumoId: 'ins-water', quantityPerSaleUnit: 1.0),
        ],
        stockByInsumoId: {
          'ins-water': const InsumoStockSnapshot(
            insumoId: 'ins-water',
            name: 'Agua Pura 600ml',
            uom: 'UND',
            stock: 5.0,
          ),
        },
        mappingVersionId: 'mv-water',
      );

      expect(result.status, TheoreticalAvailabilityStatus.available);
      expect(result.availablePortions, 5);
      expect(result.mappingVersionId, 'mv-water');
    });
  });

  group('TheoreticalAvailabilityCalculator.calculateCheckoutBottlenecks', () {
    test('aggregates shared insumos across cart lines and sorts exhausted first', () {
      final bottlenecks = calculator.calculateCheckoutBottlenecks(
        cartLines: const [
          CheckoutDemandLine(
            productId: 'prod-cortado',
            productName: 'Cortado',
            quantity: 2,
          ),
          CheckoutDemandLine(
            productId: 'prod-latte',
            productName: 'Latte',
            quantity: 1,
          ),
        ],
        bindingsByProductId: {
          'prod-cortado': [
            AvailabilityBinding(insumoId: 'ins-milk', quantityPerSaleUnit: 0.15),
            AvailabilityBinding(insumoId: 'ins-coffee', quantityPerSaleUnit: 0.018),
          ],
          'prod-latte': [
            AvailabilityBinding(insumoId: 'ins-milk', quantityPerSaleUnit: 0.25),
            AvailabilityBinding(insumoId: 'ins-coffee', quantityPerSaleUnit: 0.018),
          ],
        },
        stockByInsumoId: {
          'ins-milk': const InsumoStockSnapshot(
            insumoId: 'ins-milk',
            name: 'Leche Entera',
            uom: 'L',
            stock: 0.40, // cart uses 2*0.15 + 1*0.25 = 0.55 -> remaining -0.15 (exhausted)
          ),
          'ins-coffee': const InsumoStockSnapshot(
            insumoId: 'ins-coffee',
            name: 'Café Molido',
            uom: 'kg',
            stock: 0.09, // cart uses 0.054 -> remaining 0.036 -> 2 portions left
          ),
        },
      );

      expect(bottlenecks, hasLength(2));
      expect(bottlenecks.first.insumoId, 'ins-milk');
      expect(bottlenecks.first.remainingPortionsAfterCart, 0);
      expect(bottlenecks.first.projectedRemaining, closeTo(-0.15, 1e-9));
      expect(bottlenecks.first.affectedProductNames, ['Cortado', 'Latte']);

      expect(bottlenecks[1].insumoId, 'ins-coffee');
      expect(bottlenecks[1].remainingPortionsAfterCart, 2);
    });

    test('excludes insumos with plenty of remaining portions', () {
      final bottlenecks = calculator.calculateCheckoutBottlenecks(
        cartLines: const [
          CheckoutDemandLine(
            productId: 'prod-cortado',
            productName: 'Cortado',
            quantity: 1,
          ),
        ],
        bindingsByProductId: {
          'prod-cortado': [
            AvailabilityBinding(insumoId: 'ins-coffee', quantityPerSaleUnit: 0.018),
          ],
        },
        stockByInsumoId: {
          'ins-coffee': const InsumoStockSnapshot(
            insumoId: 'ins-coffee',
            name: 'Café Molido',
            uom: 'kg',
            stock: 5.0,
          ),
        },
      );

      expect(bottlenecks, isEmpty);
    });
  });
}
