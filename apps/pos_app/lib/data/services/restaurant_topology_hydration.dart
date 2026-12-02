import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/sales/restaurant_area_entity.dart';
import 'package:pos_app/data/models/sales/restaurant_table_entity.dart';

/// Resultado de aplicar una proyección de áreas y mesas de restaurante a SQLite.
class RestaurantTopologyHydrationResult {
  final int areasApplied;
  final int tablesApplied;

  const RestaurantTopologyHydrationResult({
    this.areasApplied = 0,
    this.tablesApplied = 0,
  });
}

/// Hidrata `restaurant_areas` y `restaurant_tables` desde los deltas del backend
/// de forma idempotente y offline-first.
///
/// Reglas críticas de integridad:
/// 1. Nunca usar `INSERT OR REPLACE` (`insertArea`) sobre un área existente:
///    `restaurant_tables.area_id` tiene `ON DELETE CASCADE`, por lo que reemplazar
///    el área borraría en cascada todas sus mesas (incluidas mesas `OCUPADA`).
/// 2. Para mesas existentes, actualizar solo los atributos de topología
///    (`areaId`, `tableNumber`, `capacity`) preservando `status`,
///    `currentTicketId`, `activeGuests` y `openedAt` de la operación en piso.
class RestaurantTopologyHydration {
  const RestaurantTopologyHydration._();

  static Future<RestaurantTopologyHydrationResult> apply(
    AppDatabase database, {
    required List<Map<String, dynamic>> areas,
    required List<Map<String, dynamic>> tables,
  }) async {
    final incomingAreaIds = <String>{};
    var areasApplied = 0;

    for (var i = 0; i < areas.length; i++) {
      final raw = areas[i];
      final id = (raw['id']?.toString() ?? '').trim();
      if (id.isEmpty) continue;

      final name = (raw['name']?.toString() ?? '').trim();
      final resolvedName = name.isEmpty ? id : name;
      final rawOrder = raw['displayOrder'] ?? raw['sortOrder'];
      final displayOrder = rawOrder is num
          ? rawOrder.toInt()
          : (int.tryParse(rawOrder?.toString() ?? '') ?? i);
      final isActive = raw['isActive'] is bool ? raw['isActive'] as bool : true;

      incomingAreaIds.add(id);

      final existing = await database.restaurantAreaDao.getAreaById(id);
      if (existing != null) {
        await database.restaurantAreaDao.updateArea(
          RestaurantAreaEntity(
            id: id,
            name: resolvedName,
            displayOrder: displayOrder,
            isActive: isActive,
          ),
        );
      } else {
        await database.restaurantAreaDao.insertArea(
          RestaurantAreaEntity(
            id: id,
            name: resolvedName,
            displayOrder: displayOrder,
            isActive: isActive,
          ),
        );
      }
      areasApplied++;
    }

    // Desactivar áreas que ya no vienen en la topología sin borrarlas (para no
    // disparar ON DELETE CASCADE sobre mesas que aún tengan comandas abiertas).
    if (areasApplied > 0) {
      final existingAreas = await database.restaurantAreaDao.getAllAreas();
      for (final existing in existingAreas) {
        if (!incomingAreaIds.contains(existing.id) && existing.isActive) {
          await database.restaurantAreaDao.updateArea(
            RestaurantAreaEntity(
              id: existing.id,
              name: existing.name,
              displayOrder: existing.displayOrder,
              isActive: false,
            ),
          );
        }
      }
    }

    var tablesApplied = 0;
    for (final raw in tables) {
      final id = (raw['id']?.toString() ?? '').trim();
      final areaId = (raw['areaId']?.toString() ?? '').trim();
      if (id.isEmpty || areaId.isEmpty) continue;

      final tableNumberRaw =
          (raw['tableNumber']?.toString() ?? raw['name']?.toString() ?? '')
              .trim();
      final tableNumber = tableNumberRaw.isEmpty ? id : tableNumberRaw;
      final rawCapacity = raw['capacity'];
      final parsedCapacity = rawCapacity is num
          ? rawCapacity.toInt()
          : (int.tryParse(rawCapacity?.toString() ?? '') ?? 4);
      final capacity = parsedCapacity > 0 ? parsedCapacity : 4;

      final existing = await database.restaurantTableDao.getTableById(id);
      if (existing != null) {
        await database.restaurantTableDao.updateTable(
          RestaurantTableEntity(
            id: id,
            areaId: areaId,
            tableNumber: tableNumber,
            capacity: capacity,
            status: existing.status,
            currentTicketId: existing.currentTicketId,
            activeGuests: existing.activeGuests,
            openedAt: existing.openedAt,
          ),
        );
      } else {
        await database.restaurantTableDao.insertTable(
          RestaurantTableEntity(
            id: id,
            areaId: areaId,
            tableNumber: tableNumber,
            capacity: capacity,
            status: 'DISPONIBLE',
          ),
        );
      }
      tablesApplied++;
    }

    return RestaurantTopologyHydrationResult(
      areasApplied: areasApplied,
      tablesApplied: tablesApplied,
    );
  }
}
