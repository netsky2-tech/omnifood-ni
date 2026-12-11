import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/ui/features/sales/widgets/product_card_thumbnail.dart';

/// The demo terminal provisions products from the backend template, so most of
/// them carry no `image_url`. These cases pin the resolution order:
/// stored image → bundled asset by product name → category glyph.
void main() {
  Future<void> pumpThumbnail(
    WidgetTester tester, {
    required String productName,
    String? imageUrl,
  }) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ProductCardThumbnail(
            productName: productName,
            imageUrl: imageUrl,
            size: 64,
          ),
        ),
      ),
    );
    await tester.pump();
  }

  group('normalizeProductName', () {
    test('quita acentos, mayúsculas y puntuación', () {
      expect(
        ProductCardThumbnail.normalizeProductName('Sándwich Jamón y Queso'),
        'sandwich jamon y queso',
      );
      expect(
        ProductCardThumbnail.normalizeProductName('Frappé de Café 12oz'),
        'frappe de cafe 12oz',
      );
      expect(
        ProductCardThumbnail.normalizeProductName('Queque Holandés rebanada'),
        'queque holandes rebanada',
      );
    });

    test('resuelve la ruta del asset para el catálogo demo', () {
      expect(
        ProductCardThumbnail.bundledPhotoFor('Gaseosa en Lata 355ml'),
        'assets/products/gaseosa-lata-355ml.webp',
      );
      expect(
        ProductCardThumbnail.bundledPhotoFor('Producto Inexistente'),
        isNull,
      );
    });
  });

  testWidgets('sin image_url usa la foto empaquetada del producto',
      (tester) async {
    await pumpThumbnail(tester, productName: 'Espresso Simple');

    final image = tester.widget<Image>(find.byType(Image));
    expect(image.image, isA<AssetImage>());
    expect(
      (image.image as AssetImage).assetName,
      'assets/products/espresso-simple.jpg',
    );
    tester.takeException();
  });

  testWidgets('una imagen guardada gana sobre la empaquetada', (tester) async {
    await pumpThumbnail(
      tester,
      productName: 'Espresso Simple',
      imageUrl: 'https://example.com/foto.jpg',
    );

    // The stored image is the first (outer) widget; the bundled asset only
    // appears as the error fallback of a request that cannot resolve.
    final images = tester.widgetList<Image>(find.byType(Image)).toList();
    expect(images.first.image, isA<NetworkImage>());
    tester.takeException();
  });

  testWidgets('si la imagen de red no carga cae a la foto empaquetada',
      (tester) async {
    await pumpThumbnail(
      tester,
      productName: 'Espresso Simple',
      imageUrl: 'https://example.invalid/foto.jpg',
    );
    // TestWidgetsFlutterBinding answers every HTTP request with 400, which is
    // exactly the airplane-mode shape: the remote photo cannot load.
    await tester.pumpAndSettle();

    final hasBundled = find
        .byWidgetPredicate((widget) =>
            widget is Image &&
            widget.image is AssetImage &&
            (widget.image as AssetImage).assetName ==
                'assets/products/espresso-simple.jpg')
        .evaluate()
        .isNotEmpty;
    expect(hasBundled, isTrue,
        reason: 'La foto empaquetada debe sustituir a la URL que no carga.');
    tester.takeException();
  });

  testWidgets('sin foto empaquetada cae al glifo de categoría', (tester) async {
    await pumpThumbnail(
      tester,
      productName: 'Producto Sin Foto',
      imageUrl: null,
    );

    expect(find.byType(Image), findsNothing);
    tester.takeException();
  });
}
