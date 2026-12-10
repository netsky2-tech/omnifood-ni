import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/sales/restaurant_area_entity.dart';
import 'package:pos_app/data/models/sales/restaurant_table_entity.dart';
import 'package:pos_app/data/models/user_entity.dart';
import 'package:pos_app/domain/models/sales/cart_item.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  late AppDatabase database;
  late TableOrderService service;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    service = TableOrderService(database);

    await database.restaurantAreaDao.insertAreas([
      RestaurantAreaEntity(
        id: 'area-1',
        name: 'Salón',
        displayOrder: 1,
      ),
    ]);

    await database.restaurantTableDao.insertTables([
      RestaurantTableEntity(
        id: 'tbl-3',
        areaId: 'area-1',
        tableNumber: '3',
        capacity: 4,
        status: 'DISPONIBLE',
      ),
      RestaurantTableEntity(
        id: 'tbl-4',
        areaId: 'area-1',
        tableNumber: '4',
        capacity: 4,
        status: 'DISPONIBLE',
      ),
    ]);

    await database.userDao.insertUsers([
      UserEntity(
        id: 'waiter-1',
        name: 'Juan Mesero',
        role: 'WAITER',
        pinHash: 'hash',
        isActive: true,
      ),
      UserEntity(
        id: 'waiter-2',
        name: 'María Mesera',
        role: 'WAITER',
        pinHash: 'hash',
        isActive: true,
      ),
    ]);
  });

  tearDown(() async {
    await database.close();
  });

  CartItem makeItem(
    String id,
    String name,
    double qty,
    double price, {
    List<Modifier> modifiers = const [],
  }) {
    return CartItem(
      productId: id,
      productName: name,
      quantity: qty,
      unitPrice: price,
      taxRate: 0.15,
      selectedModifiers: modifiers,
    );
  }

  double sumGross(List<CartItem> items) =>
      items.fold<double>(0.0, (sum, i) => sum + i.grossAmount);

  test('Merge A + B + C combines all items, preserves target metadata, releases source tables, and sums totals', () async {
    final accA = await service.parkOrder(
      name: 'Cuenta A',
      tableId: 'tbl-3',
      areaId: 'area-1',
      waiterId: 'waiter-1',
      waiterName: 'Juan Mesero',
      isGlobalTaxExempt: true,
      items: [makeItem('p1', 'Café', 2, 50)], // 100
    );
    final accB = await service.parkOrder(
      name: 'Cuenta B',
      tableId: 'tbl-4',
      areaId: 'area-1',
      items: [makeItem('p2', 'Tostada', 1, 75)], // 75
    );
    final accC = await service.parkOrder(
      name: 'Cuenta C',
      items: [makeItem('p3', 'Jugo', 1, 45)], // 45
    );

    final merged = await service.mergeMultipleOrders(
      targetTicketId: accA.id,
      sourceTicketIds: [accB.id, accC.id],
      targetExpectedVersion: accA.version,
    );

    expect(merged.name, 'Cuenta A');
    expect(merged.waiterId, 'waiter-1');
    expect(merged.waiterName, 'Juan Mesero');
    expect(merged.tableId, 'tbl-3');
    expect(merged.isGlobalTaxExempt, isTrue);
    expect(merged.items.length, 3);
    expect(sumGross(merged.items), closeTo(220.0, 0.001));

    final openOrders = await service.getAllOpenOrders();
    expect(openOrders.map((o) => o.id).toList(), [accA.id]);

    final tbl4 = await database.restaurantTableDao.getTableById('tbl-4');
    expect(tbl4?.status, 'DISPONIBLE');

    // Merge then liquidate/sell clears only merged account
    await service.liquidateOrder(merged.id);
    expect(await service.getAllOpenOrders(), isEmpty);
    final tbl3 = await database.restaurantTableDao.getTableById('tbl-3');
    expect(tbl3?.status, 'DISPONIBLE');
  });

  test('Transfer A from Mesa 3 -> Mesa 4 + waiter reassignment preserves items/total and updates tables on sell', () async {
    final accA = await service.parkOrder(
      name: 'Cuenta Mesa 3',
      tableId: 'tbl-3',
      areaId: 'area-1',
      waiterId: 'waiter-1',
      waiterName: 'Juan Mesero',
      items: [makeItem('p1', 'Espresso', 2, 60)], // 120
    );

    final transferred = await service.transferAccount(
      ticketId: accA.id,
      targetTableId: 'tbl-4',
      waiterId: 'waiter-2',
      waiterName: 'María Mesera',
      expectedVersion: accA.version,
    );

    expect(transferred.tableId, 'tbl-4');
    expect(transferred.areaId, 'area-1');
    expect(transferred.waiterId, 'waiter-2');
    expect(transferred.waiterName, 'María Mesera');
    expect(transferred.items.length, 1);
    expect(sumGross(transferred.items), closeTo(120.0, 0.001));

    final tbl3 = await database.restaurantTableDao.getTableById('tbl-3');
    final tbl4 = await database.restaurantTableDao.getTableById('tbl-4');
    expect(tbl3?.status, 'DISPONIBLE');
    expect(tbl4?.status, 'OCUPADA');
    expect(tbl4?.currentTicketId, accA.id);

    // Transfer then sell releases NEW table (Mesa 4)
    await service.liquidateOrder(transferred.id);
    final tbl4AfterSell = await database.restaurantTableDao.getTableById('tbl-4');
    expect(tbl4AfterSell?.status, 'DISPONIBLE');
  });

  test('Split A by indices creates A1 + A2 with exact item subsets and total = original total', () async {
    final modExtra = const Modifier(
      id: 'm1',
      name: 'Leche Almendras',
      extraPrice: 20,
    );
    final accA = await service.parkOrder(
      name: 'Mesa 3',
      tableId: 'tbl-3',
      areaId: 'area-1',
      waiterId: 'waiter-1',
      waiterName: 'Juan Mesero',
      items: [
        makeItem('p1', 'Latte', 1, 80, modifiers: [modExtra]), // 100
        makeItem('p2', 'Latte', 1, 80), // 80 (same product, different modifiers)
        makeItem('p3', 'Brownie', 1, 70), // 70
      ],
    );

    final originalTotal = sumGross(accA.items); // 250

    final splitResult = await service.splitAccountByIndices(
      sourceTicketId: accA.id,
      selectedIndices: {1, 2},
      firstAccountName: 'Mesa 3 (A1)',
      secondAccountName: 'Mesa 3 (A2)',
      expectedVersion: accA.version,
    );

    expect(splitResult.updatedSourceTicket.name, 'Mesa 3 (A1)');
    expect(splitResult.updatedSourceTicket.items.length, 1);
    expect(sumGross(splitResult.updatedSourceTicket.items), closeTo(100.0, 0.001));

    expect(splitResult.newTicket.name, 'Mesa 3 (A2)');
    expect(splitResult.newTicket.items.length, 2);
    expect(sumGross(splitResult.newTicket.items), closeTo(150.0, 0.001));

    expect(
      sumGross(splitResult.updatedSourceTicket.items) +
          sumGross(splitResult.newTicket.items),
      closeTo(originalTotal, 0.001),
    );

    final allOpen = await service.getAllOpenOrders();
    expect(allOpen.length, 2);

    // Rejects splitting all items
    await expectLater(
      () => service.splitAccountByIndices(
        sourceTicketId: splitResult.newTicket.id,
        selectedIndices: {0, 1},
        firstAccountName: 'X',
        secondAccountName: 'Y',
        expectedVersion: splitResult.newTicket.version,
      ),
      throwsArgumentError,
    );
  });
}
