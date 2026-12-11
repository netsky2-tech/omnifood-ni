import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/services/restaurant_topology_hydration.dart';
import 'package:pos_app/domain/models/sales/cart_item.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:pos_app/ui/features/sales/tables/table_layout_view_model.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  late AppDatabase database;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
  });

  tearDown(() async {
    await database.close();
  });

  List<Map<String, dynamic>> sampleAreas() => [
        {
          'id': 'SALON_PRINCIPAL',
          'name': 'Salón Principal',
          'displayOrder': 0,
          'isActive': true,
        },
        {
          'id': 'TERRAZA',
          'name': 'Terraza',
          'displayOrder': 1,
          'isActive': true,
        },
      ];

  List<Map<String, dynamic>> sampleTables() => [
        for (var i = 1; i <= 6; i++)
          {
            'id': 'M-0$i',
            'areaId': 'SALON_PRINCIPAL',
            'tableNumber': 'M-0$i',
            'capacity': 4,
          },
        for (var i = 1; i <= 4; i++)
          {
            'id': 'T-0$i',
            'areaId': 'TERRAZA',
            'tableNumber': 'T-0$i',
            'capacity': 4,
          },
      ];

  test(
    'hydrates restaurant areas and 10 tables and exposes them in TableLayoutViewModel',
    () async {
      final result = await RestaurantTopologyHydration.apply(
        database,
        areas: sampleAreas(),
        tables: sampleTables(),
      );

      expect(result.areasApplied, equals(2));
      expect(result.tablesApplied, equals(10));

      final vm = TableLayoutViewModel(database: database, autoLoad: false);
      await vm.loadData();

      expect(vm.areas.map((a) => a.id), equals(['SALON_PRINCIPAL', 'TERRAZA']));
      expect(vm.tables, hasLength(10));
      expect(vm.tables.every((t) => t.status == 'DISPONIBLE'), isTrue);
    },
  );

  test(
    're-hydrating does not trigger ON DELETE CASCADE and preserves OCUPADA floor state',
    () async {
      await RestaurantTopologyHydration.apply(
        database,
        areas: sampleAreas(),
        tables: sampleTables(),
      );

      const openedAt = 1764680000000;
      await database.restaurantTableDao.occupyTable(
        'M-01',
        'OCUPADA',
        'ticket-1007',
        3,
        openedAt,
      );

      // Re-hydrate with updated area name and table capacity.
      await RestaurantTopologyHydration.apply(
        database,
        areas: [
          {
            'id': 'SALON_PRINCIPAL',
            'name': 'Salón Central',
            'displayOrder': 0,
            'isActive': true,
          },
          {
            'id': 'TERRAZA',
            'name': 'Terraza',
            'displayOrder': 1,
            'isActive': true,
          },
        ],
        tables: [
          {
            'id': 'M-01',
            'areaId': 'SALON_PRINCIPAL',
            'tableNumber': 'M-01',
            'capacity': 6,
          },
          ...sampleTables().where((t) => t['id'] != 'M-01'),
        ],
      );

      final allTables = await database.restaurantTableDao.getAllTables();
      expect(allTables, hasLength(10));

      final m01 = await database.restaurantTableDao.getTableById('M-01');
      expect(m01, isNotNull);
      expect(m01!.capacity, equals(6));
      expect(m01.status, equals('OCUPADA'));
      expect(m01.currentTicketId, equals('ticket-1007'));
      expect(m01.activeGuests, equals(3));
      expect(m01.openedAt, equals(openedAt));

      final salon =
          await database.restaurantAreaDao.getAreaById('SALON_PRINCIPAL');
      expect(salon?.name, equals('Salón Central'));
    },
  );

  test(
    'omitted areas are deactivated rather than deleted to protect occupied tables',
    () async {
      await RestaurantTopologyHydration.apply(
        database,
        areas: sampleAreas(),
        tables: sampleTables(),
      );

      await RestaurantTopologyHydration.apply(
        database,
        areas: [sampleAreas().first],
        tables: sampleTables().where((t) => t['areaId'] == 'SALON_PRINCIPAL').toList(),
      );

      final terra = await database.restaurantAreaDao.getAreaById('TERRAZA');
      expect(terra, isNotNull);
      expect(terra!.isActive, isFalse);

      final activeAreas = await database.restaurantAreaDao.getActiveAreas();
      expect(activeAreas.map((a) => a.id), equals(['SALON_PRINCIPAL']));
    },
  );

  test(
    'offline restart & full table lifecycle: park order -> OCUPADA -> reload VM -> liquidate -> DISPONIBLE',
    () async {
      await RestaurantTopologyHydration.apply(
        database,
        areas: sampleAreas(),
        tables: sampleTables(),
      );

      final orderService = TableOrderService(database);
      final ticket = await orderService.parkOrder(
        tableId: 'M-02',
        areaId: 'SALON_PRINCIPAL',
        name: 'Mesa M-02',
        guestCount: 2,
        items: const [
          CartItem(
            productId: 'prod-1',
            productName: 'Gallo Pinto con Queso',
            quantity: 2,
            unitPrice: 120,
            taxRate: 0,
          ),
        ],
      );

      // Simulate restart: new TableLayoutViewModel reading same SQLite offline.
      final restartedVm =
          TableLayoutViewModel(database: database, autoLoad: false);
      await restartedVm.loadData();

      final occupiedTable =
          restartedVm.tables.firstWhere((t) => t.id == 'M-02');
      expect(occupiedTable.status, equals('OCUPADA'));
      expect(occupiedTable.currentTicketId, equals(ticket.id));
      expect(restartedVm.getTableTotal('M-02'), equals(240.0));

      // Liquidate order (checkout completes) -> table released back to DISPONIBLE.
      await orderService.liquidateOrder(ticket.id);
      await restartedVm.loadData();

      final releasedTable =
          restartedVm.tables.firstWhere((t) => t.id == 'M-02');
      expect(releasedTable.status, equals('DISPONIBLE'));
      expect(releasedTable.currentTicketId, isNull);
      expect(restartedVm.getTicketForTable('M-02'), isNull);
    },
  );
}
