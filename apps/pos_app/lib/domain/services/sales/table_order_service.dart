import 'package:uuid/uuid.dart';
import '../../../data/database/app_database.dart';
import '../../../data/mappers/sales_mapper.dart';
import '../../../data/models/sales/restaurant_table_entity.dart';
import '../../../data/models/user_entity.dart';
import '../../models/sales/cart_item.dart';
import '../../models/sales/hold_ticket.dart';

class OptimisticLockException implements Exception {
  final String message;
  OptimisticLockException([this.message = 'La comanda ha sido modificada por otra terminal. Por favor recárguela.']);

  @override
  String toString() => 'OptimisticLockException: $message';
}

class SplitOrderResult {
  final HoldTicket updatedSourceTicket;
  final HoldTicket newTicket;

  const SplitOrderResult({
    required this.updatedSourceTicket,
    required this.newTicket,
  });
}

class TableOrderService {
  final AppDatabase _database;
  final Uuid _uuid;

  TableOrderService(this._database, [Uuid? uuid]) : _uuid = uuid ?? const Uuid();

  Future<HoldTicket> parkOrder({
    String? id,
    String? tableId,
    String? areaId,
    required String name,
    String? waiterId,
    String? waiterName,
    int guestCount = 1,
    bool isGlobalTaxExempt = false,
    required List<CartItem> items,
  }) async {
    final ticketId = id ?? _uuid.v4();
    final now = DateTime.now();

    final domain = HoldTicket(
      id: ticketId,
      name: name,
      tableId: tableId,
      areaId: areaId,
      waiterId: waiterId,
      waiterName: waiterName,
      guestCount: guestCount,
      isGlobalTaxExempt: isGlobalTaxExempt,
      createdAt: now,
      updatedAt: now,
      version: 1,
      items: items,
    );

    final entity = SalesMapper.toHoldTicketEntity(domain);
    final itemEntities = SalesMapper.toHoldTicketItemEntities(domain);

    await _database.holdTicketDao.saveHoldTicket(entity, itemEntities);

    if (tableId != null) {
      await _database.restaurantTableDao.occupyTable(
        tableId,
        'OCUPADA',
        ticketId,
        guestCount,
        now.millisecondsSinceEpoch,
      );
    }

    return domain;
  }

  Future<HoldTicket?> getOrderById(String id) async {
    final entity = await _database.holdTicketDao.getHoldTicketById(id);
    if (entity == null) return null;

    final itemEntities = await _database.holdTicketDao.getItemsByHoldTicketId(id);
    return SalesMapper.toHoldTicketDomain(entity, itemEntities);
  }

  Future<HoldTicket?> getOrderByTableId(String tableId) async {
    final entity = await _database.holdTicketDao.getHoldTicketByTableId(tableId);
    if (entity == null) return null;

    final itemEntities = await _database.holdTicketDao.getItemsByHoldTicketId(entity.id);
    return SalesMapper.toHoldTicketDomain(entity, itemEntities);
  }

  Future<List<HoldTicket>> getAllOpenOrders() async {
    final entities = await _database.holdTicketDao.getAllHoldTickets();
    final List<HoldTicket> orders = [];

    for (final entity in entities) {
      final items = await _database.holdTicketDao.getItemsByHoldTicketId(entity.id);
      orders.add(SalesMapper.toHoldTicketDomain(entity, items));
    }

    return orders;
  }

  /// F1 (open accounts fix): wholesale replacement of a hold ticket's
  /// contents with [items]. The cart of a recalled account already IS the
  /// account's complete state, so re-parking must REPLACE, never accumulate.
  /// [name] is applied too, so a typed new name renames the same account
  /// (A4) instead of being discarded.
  /// Everything not replaceable (id, tableId, areaId, guestCount, waiter,
  /// tax exemption) is preserved from the STORED entity.
  Future<HoldTicket> replaceOrderItems({
    required String ticketId,
    required String name,
    required List<CartItem> items,
    required int expectedVersion,
  }) async {
    final entity = await _database.holdTicketDao.getHoldTicketById(ticketId);
    if (entity == null) {
      throw StateError('La comanda $ticketId no existe.');
    }

    if (entity.version != expectedVersion) {
      throw OptimisticLockException();
    }

    final currentItemEntities = await _database.holdTicketDao.getItemsByHoldTicketId(ticketId);
    final storedDomain = SalesMapper.toHoldTicketDomain(entity, currentItemEntities);

    final updatedDomain = storedDomain.copyWith(
      name: name,
      items: List<CartItem>.from(items),
      version: entity.version + 1,
      updatedAt: DateTime.now(),
    );

    final updatedEntity = SalesMapper.toHoldTicketEntity(updatedDomain);
    final updatedItemEntities = SalesMapper.toHoldTicketItemEntities(updatedDomain);

    await _database.holdTicketDao.saveHoldTicket(updatedEntity, updatedItemEntities);

    return updatedDomain;
  }

  Future<HoldTicket> mergeOrders({
    required String sourceTicketId,
    required String targetTicketId,
    required int targetExpectedVersion,
  }) async {
    final sourceTicket = await getOrderById(sourceTicketId);
    final targetTicket = await getOrderById(targetTicketId);

    if (sourceTicket == null || targetTicket == null) {
      throw StateError('Una de las comandas a fusionar no existe.');
    }

    if (targetTicket.version != targetExpectedVersion) {
      throw OptimisticLockException();
    }

    final combinedItems = List<CartItem>.from(targetTicket.items)..addAll(sourceTicket.items);
    final now = DateTime.now();

    final mergedTargetDomain = targetTicket.copyWith(
      items: combinedItems,
      version: targetTicket.version + 1,
      updatedAt: now,
    );

    final mergedEntity = SalesMapper.toHoldTicketEntity(mergedTargetDomain);
    final mergedItemEntities = SalesMapper.toHoldTicketItemEntities(mergedTargetDomain);

    await _database.holdTicketDao.saveHoldTicket(mergedEntity, mergedItemEntities);

    // Release source table if applicable
    if (sourceTicket.tableId != null) {
      await _database.restaurantTableDao.releaseTable(sourceTicket.tableId!);
    }

    // Delete source ticket
    await _database.holdTicketDao.deleteHoldTicketWithItems(sourceTicketId);

    return mergedTargetDomain;
  }

  Future<HoldTicket> transferOrder({
    required String ticketId,
    required String sourceTableId,
    required String targetTableId,
  }) async {
    final ticket = await getOrderById(ticketId);
    if (ticket == null) {
      throw StateError('La comanda $ticketId no existe.');
    }

    final now = DateTime.now();
    final updatedDomain = ticket.copyWith(
      tableId: targetTableId,
      updatedAt: now,
    );

    final updatedEntity = SalesMapper.toHoldTicketEntity(updatedDomain);
    final updatedItemEntities = SalesMapper.toHoldTicketItemEntities(updatedDomain);
    await _database.holdTicketDao.saveHoldTicket(updatedEntity, updatedItemEntities);

    await _database.restaurantTableDao.releaseTable(sourceTableId);
    await _database.restaurantTableDao.occupyTable(
      targetTableId,
      'OCUPADA',
      ticket.id,
      ticket.guestCount,
      now.millisecondsSinceEpoch,
    );

    return updatedDomain;
  }

  Future<SplitOrderResult> splitOrderItems({
    required String sourceTicketId,
    required List<CartItem> itemsToMove,
    String? targetTableId,
    String? targetAreaId,
    required String targetName,
    required int sourceExpectedVersion,
    String? targetWaiterId,
    String? targetWaiterName,
    int targetGuestCount = 1,
  }) async {
    final sourceTicket = await getOrderById(sourceTicketId);
    if (sourceTicket == null) {
      throw StateError('La comanda origen $sourceTicketId no existe.');
    }

    if (sourceTicket.version != sourceExpectedVersion) {
      throw OptimisticLockException();
    }

    // Filter out moved items from source
    final remainingItems = List<CartItem>.from(sourceTicket.items);
    for (final item in itemsToMove) {
      final index = remainingItems.indexWhere((it) =>
          it.productId == item.productId &&
          it.variantId == item.variantId &&
          it.notes == item.notes);
      if (index != -1) {
        remainingItems.removeAt(index);
      }
    }

    final now = DateTime.now();

    // 1. Update source ticket
    final updatedSourceDomain = sourceTicket.copyWith(
      items: remainingItems,
      version: sourceTicket.version + 1,
      updatedAt: now,
    );

    final updatedSourceEntity = SalesMapper.toHoldTicketEntity(updatedSourceDomain);
    final updatedSourceItems = SalesMapper.toHoldTicketItemEntities(updatedSourceDomain);
    await _database.holdTicketDao.saveHoldTicket(updatedSourceEntity, updatedSourceItems);

    // 2. Create new target ticket
    final newTicketId = _uuid.v4();
    final newTicketDomain = HoldTicket(
      id: newTicketId,
      name: targetName,
      tableId: targetTableId,
      areaId: targetAreaId ?? sourceTicket.areaId,
      waiterId: targetWaiterId ?? sourceTicket.waiterId,
      waiterName: targetWaiterName ?? sourceTicket.waiterName,
      guestCount: targetGuestCount,
      isGlobalTaxExempt: sourceTicket.isGlobalTaxExempt,
      createdAt: now,
      updatedAt: now,
      version: 1,
      items: itemsToMove,
    );

    final newTicketEntity = SalesMapper.toHoldTicketEntity(newTicketDomain);
    final newTicketItems = SalesMapper.toHoldTicketItemEntities(newTicketDomain);
    await _database.holdTicketDao.saveHoldTicket(newTicketEntity, newTicketItems);

    if (targetTableId != null) {
      await _database.restaurantTableDao.occupyTable(
        targetTableId,
        'OCUPADA',
        newTicketId,
        targetGuestCount,
        now.millisecondsSinceEpoch,
      );
    }

    return SplitOrderResult(
      updatedSourceTicket: updatedSourceDomain,
      newTicket: newTicketDomain,
    );
  }

  Future<void> liquidateOrder(String ticketId) async {
    final ticket = await getOrderById(ticketId);
    if (ticket?.tableId != null) {
      await _database.restaurantTableDao.releaseTable(ticket!.tableId!);
    }
    await _database.holdTicketDao.deleteHoldTicketWithItems(ticketId);
  }

  /// F9 (#777): Consolidate 2+ open accounts into [targetTicketId].
  /// Preserves target's name, waiter, table, area, and global tax exemption,
  /// combines all items, releases any source tables, and deletes source tickets.
  Future<HoldTicket> mergeMultipleOrders({
    required String targetTicketId,
    required List<String> sourceTicketIds,
    required int targetExpectedVersion,
  }) async {
    final uniqueSourceIds = sourceTicketIds
        .map((id) => id.trim())
        .where((id) => id.isNotEmpty)
        .toSet()
        .toList();

    if (uniqueSourceIds.isEmpty) {
      throw ArgumentError('Debe seleccionar al menos una cuenta para fusionar.');
    }
    if (uniqueSourceIds.contains(targetTicketId)) {
      throw ArgumentError('No se puede fusionar una cuenta consigo misma.');
    }

    final targetTicket = await getOrderById(targetTicketId);
    if (targetTicket == null) {
      throw StateError('La cuenta destino ya no existe.');
    }
    if (targetTicket.version != targetExpectedVersion) {
      throw OptimisticLockException();
    }

    final List<HoldTicket> sourceTickets = [];
    for (final sourceId in uniqueSourceIds) {
      final source = await getOrderById(sourceId);
      if (source == null) {
        throw StateError('Una de las cuentas seleccionadas ya no existe.');
      }
      sourceTickets.add(source);
    }

    final combinedItems = <CartItem>[
      ...targetTicket.items,
      for (final src in sourceTickets) ...src.items,
    ];

    final updatedTarget = targetTicket.copyWith(
      items: combinedItems,
      version: targetTicket.version + 1,
      updatedAt: DateTime.now(),
    );

    final entity = SalesMapper.toHoldTicketEntity(updatedTarget);
    final itemEntities = SalesMapper.toHoldTicketItemEntities(updatedTarget);
    await _database.holdTicketDao.saveHoldTicket(entity, itemEntities);

    for (final src in sourceTickets) {
      if (src.tableId != null) {
        await _database.restaurantTableDao.releaseTable(src.tableId!);
      }
      await _database.holdTicketDao.deleteHoldTicketWithItems(src.id);
    }

    return updatedTarget;
  }

  /// F9 (#777): Transfer an open account's table and/or waiter assignment.
  Future<HoldTicket> transferAccount({
    required String ticketId,
    String? targetTableId,
    bool clearTable = false,
    String? waiterId,
    String? waiterName,
    bool clearWaiter = false,
    required int expectedVersion,
  }) async {
    final ticket = await getOrderById(ticketId);
    if (ticket == null) {
      throw StateError('La cuenta ya no existe.');
    }
    if (ticket.version != expectedVersion) {
      throw OptimisticLockException();
    }

    final now = DateTime.now();
    String? newTableId = ticket.tableId;
    String? newAreaId = ticket.areaId;

    if (clearTable) {
      if (ticket.tableId != null) {
        await _database.restaurantTableDao.releaseTable(ticket.tableId!);
      }
      newTableId = null;
      newAreaId = null;
    } else if (targetTableId != null && targetTableId != ticket.tableId) {
      final targetTable =
          await _database.restaurantTableDao.getTableById(targetTableId);
      if (targetTable == null) {
        throw StateError('La mesa destino no existe.');
      }
      if (targetTable.status != 'DISPONIBLE' &&
          targetTable.currentTicketId != ticket.id) {
        throw StateError('La mesa destino está ocupada.');
      }
      if (ticket.tableId != null) {
        await _database.restaurantTableDao.releaseTable(ticket.tableId!);
      }
      await _database.restaurantTableDao.occupyTable(
        targetTable.id,
        'OCUPADA',
        ticket.id,
        ticket.guestCount,
        now.millisecondsSinceEpoch,
      );
      newTableId = targetTable.id;
      newAreaId = targetTable.areaId;
    }

    String? newWaiterId = ticket.waiterId;
    String? newWaiterName = ticket.waiterName;
    if (clearWaiter) {
      newWaiterId = null;
      newWaiterName = null;
    } else if (waiterId != null || waiterName != null) {
      newWaiterId = waiterId;
      newWaiterName = waiterName;
    }

    final updated = ticket.copyWith(
      tableId: newTableId,
      areaId: newAreaId,
      waiterId: newWaiterId,
      waiterName: newWaiterName,
      version: ticket.version + 1,
      updatedAt: now,
    );

    final entity = SalesMapper.toHoldTicketEntity(updated);
    final itemEntities = SalesMapper.toHoldTicketItemEntities(updated);
    await _database.holdTicketDao.saveHoldTicket(entity, itemEntities);

    return updated;
  }

  /// F9 (#777): Split an open account into two accounts by exact line indices.
  /// Remaining items stay on [sourceTicketId] renamed to [firstAccountName];
  /// [selectedIndices] move to a new account named [secondAccountName].
  Future<SplitOrderResult> splitAccountByIndices({
    required String sourceTicketId,
    required Set<int> selectedIndices,
    required String firstAccountName,
    required String secondAccountName,
    required int expectedVersion,
  }) async {
    final trimmedFirst = firstAccountName.trim();
    final trimmedSecond = secondAccountName.trim();
    if (trimmedFirst.isEmpty || trimmedSecond.isEmpty) {
      throw ArgumentError('Ambas cuentas deben tener un nombre válido.');
    }

    final sourceTicket = await getOrderById(sourceTicketId);
    if (sourceTicket == null) {
      throw StateError('La cuenta origen ya no existe.');
    }
    if (sourceTicket.version != expectedVersion) {
      throw OptimisticLockException();
    }
    if (sourceTicket.items.length < 2) {
      throw ArgumentError(
        'La cuenta necesita al menos 2 líneas para poder dividirse.',
      );
    }
    if (selectedIndices.isEmpty ||
        selectedIndices.length >= sourceTicket.items.length) {
      throw ArgumentError(
        'Debe seleccionar al menos 1 línea y dejar al menos 1 en la cuenta original.',
      );
    }
    for (final idx in selectedIndices) {
      if (idx < 0 || idx >= sourceTicket.items.length) {
        throw ArgumentError('Índice de línea fuera de rango: $idx');
      }
    }

    final firstItems = <CartItem>[];
    final secondItems = <CartItem>[];
    for (var i = 0; i < sourceTicket.items.length; i++) {
      if (selectedIndices.contains(i)) {
        secondItems.add(sourceTicket.items[i]);
      } else {
        firstItems.add(sourceTicket.items[i]);
      }
    }

    final now = DateTime.now();

    final firstTicket = sourceTicket.copyWith(
      name: trimmedFirst,
      items: firstItems,
      version: sourceTicket.version + 1,
      updatedAt: now,
    );
    await _database.holdTicketDao.saveHoldTicket(
      SalesMapper.toHoldTicketEntity(firstTicket),
      SalesMapper.toHoldTicketItemEntities(firstTicket),
    );

    final secondTicket = HoldTicket(
      id: _uuid.v4(),
      name: trimmedSecond,
      tableId: null,
      areaId: null,
      waiterId: sourceTicket.waiterId,
      waiterName: sourceTicket.waiterName,
      guestCount: 1,
      isGlobalTaxExempt: sourceTicket.isGlobalTaxExempt,
      createdAt: now,
      updatedAt: now,
      version: 1,
      items: secondItems,
    );
    await _database.holdTicketDao.saveHoldTicket(
      SalesMapper.toHoldTicketEntity(secondTicket),
      SalesMapper.toHoldTicketItemEntities(secondTicket),
    );

    return SplitOrderResult(
      updatedSourceTicket: firstTicket,
      newTicket: secondTicket,
    );
  }

  Future<List<RestaurantTableEntity>> getAvailableTablesForTransfer(
    String? currentTableId,
  ) async {
    final all = await _database.restaurantTableDao.getAllTables();
    return all
        .where(
          (t) => t.status == 'DISPONIBLE' || t.id == currentTableId,
        )
        .toList();
  }

  Future<List<UserEntity>> getActiveWaiters() {
    return _database.userDao.findAllActiveUsers();
  }
}
