import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/services/inventory/theoretical_availability_calculator.dart';
import 'package:pos_app/ui/features/sales/widgets/checkout_availability_banner.dart';
import 'package:pos_app/ui/features/sales/widgets/product_card.dart';

void main() {
  const sampleProduct = Product(
    id: 'prod-cortado',
    name: 'Cortado',
    uom: 'UND',
    stock: 0,
    averageCost: 20,
    sellPrice: 70,
    productType: 'COMPOUND',
  );

  Widget wrap(Widget child) => MaterialApp(
        home: Scaffold(
          body: SizedBox(width: 220, height: 280, child: child),
        ),
      );

  group('ProductCard theoretical availability badge', () {
    testWidgets('renders numeric badge for available (>3) without blocking tap', (tester) async {
      var tapped = false;
      await tester.pumpWidget(
        wrap(
          ProductCard(
            product: sampleProduct,
            availability: const ProductTheoreticalAvailability(
              productId: 'prod-cortado',
              status: TheoreticalAvailabilityStatus.available,
              availablePortions: 12,
            ),
            onTap: () => tapped = true,
          ),
        ),
      );

      expect(find.byKey(const Key('product_availability_badge_prod-cortado')), findsOneWidget);
      expect(find.text('12'), findsOneWidget);

      await tester.tap(find.byType(ProductCard));
      expect(tapped, isTrue);
    });

    testWidgets('renders ~N low-stock badge for available (<=3)', (tester) async {
      await tester.pumpWidget(
        wrap(
          ProductCard(
            product: sampleProduct,
            availability: const ProductTheoreticalAvailability(
              productId: 'prod-cortado',
              status: TheoreticalAvailabilityStatus.available,
              availablePortions: 2,
            ),
            onTap: () {},
          ),
        ),
      );

      expect(find.byKey(const Key('product_availability_badge_prod-cortado')), findsOneWidget);
      expect(find.text('~2'), findsOneWidget);
    });

    testWidgets('renders 0 badge for outOfStock and still fires onTap (never blocks)', (tester) async {
      var tapped = false;
      await tester.pumpWidget(
        wrap(
          ProductCard(
            product: sampleProduct,
            availability: const ProductTheoreticalAvailability(
              productId: 'prod-cortado',
              status: TheoreticalAvailabilityStatus.outOfStock,
              availablePortions: 0,
              hasNegativeStock: true,
            ),
            onTap: () => tapped = true,
          ),
        ),
      );

      expect(find.byKey(const Key('product_availability_badge_prod-cortado')), findsOneWidget);
      expect(find.text('0'), findsOneWidget);

      await tester.tap(find.byType(ProductCard));
      expect(tapped, isTrue);
    });

    testWidgets('renders no badge when status is unknown', (tester) async {
      await tester.pumpWidget(
        wrap(
          ProductCard(
            product: sampleProduct,
            availability: const ProductTheoreticalAvailability.unknown(
              productId: 'prod-cortado',
              reason: TheoreticalAvailabilityUnknownReason.pendingRecipe,
            ),
            onTap: () {},
          ),
        ),
      );

      expect(find.byKey(const Key('product_availability_badge_prod-cortado')), findsNothing);
    });
  });

  group('CheckoutAvailabilityBanner', () {
    testWidgets('collapses when bottlenecks list is empty', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: CheckoutAvailabilityBanner(bottlenecks: []),
          ),
        ),
      );

      expect(find.byKey(const Key('checkout_availability_banner')), findsNothing);
    });

    testWidgets('renders bottlenecks in order with affected product names', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CheckoutAvailabilityBanner(
              bottlenecks: [
                CheckoutBottleneckItem(
                  insumoId: 'ins-milk',
                  insumoName: 'Leche Entera',
                  uom: 'L',
                  currentStock: 0.20,
                  cartRequired: 0.30,
                  projectedRemaining: -0.10,
                  remainingPortionsAfterCart: 0,
                  affectedProductNames: const ['Cortado'],
                ),
                CheckoutBottleneckItem(
                  insumoId: 'ins-coffee',
                  insumoName: 'Café Molido',
                  uom: 'kg',
                  currentStock: 0.054,
                  cartRequired: 0.036,
                  projectedRemaining: 0.018,
                  remainingPortionsAfterCart: 1,
                  affectedProductNames: const ['Cortado'],
                ),
              ],
            ),
          ),
        ),
      );

      expect(find.byKey(const Key('checkout_availability_banner')), findsOneWidget);
      expect(find.text('Se agota primero (teórico)'), findsOneWidget);
      expect(
        find.text('• Leche Entera: agotado tras esta venta (Cortado)'),
        findsOneWidget,
      );
      expect(
        find.text('• Café Molido: quedan ~1 porc. (Cortado)'),
        findsOneWidget,
      );
    });
  });
}
