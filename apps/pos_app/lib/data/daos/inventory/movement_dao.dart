import 'package:floor/floor.dart';
import '../../models/inventory/movement_entity.dart';

@dao
abstract class MovementDao {
  @Query('SELECT * FROM inventory_movements ORDER BY timestamp DESC')
  Future<List<MovementEntity>> findAllMovements();

  @Query('''
    SELECT inventory_movements.*
    FROM inventory_movements
    LEFT JOIN inventory_movement_sync_state
      ON inventory_movement_sync_state.movement_id = inventory_movements.id
    WHERE inventory_movement_sync_state.sync_status IS NULL
      OR inventory_movement_sync_state.sync_status != 'synced'
    ORDER BY CASE WHEN inventory_movement_sync_state.local_sequence IS NULL THEN 1 ELSE 0 END ASC,
      inventory_movement_sync_state.local_sequence ASC,
      inventory_movements.timestamp ASC,
      inventory_movements.id ASC
  ''')
  Future<List<MovementEntity>> findUnsyncedMovements();

  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertMovement(MovementEntity movement);

  @Query(
    'SELECT * FROM inventory_movements WHERE type = :type ORDER BY timestamp DESC LIMIT :limit',
  )
  Future<List<MovementEntity>> findMovementsByType(String type, int limit);

  @Query('SELECT * FROM inventory_movements WHERE id = :id LIMIT 1')
  Future<MovementEntity?> findMovementById(String id);

  @Query('SELECT COUNT(*) FROM inventory_movements')
  Future<int?> countMovements();

  @Query(
    'SELECT * FROM inventory_movements ORDER BY timestamp DESC, id DESC LIMIT :limit OFFSET :offset',
  )
  Future<List<MovementEntity>> findMovementsPage(int limit, int offset);

  @Query(
    'SELECT * FROM inventory_movements WHERE timestamp >= :fromIso AND timestamp <= :toIso ORDER BY timestamp DESC, id DESC LIMIT :limit OFFSET :offset',
  )
  Future<List<MovementEntity>> findMovementsByDateRange(
    String fromIso,
    String toIso,
    int limit,
    int offset,
  );

  @Query('''
    SELECT inventory_movements.*
    FROM inventory_movements
    LEFT JOIN inventory_movement_sync_state
      ON inventory_movement_sync_state.movement_id = inventory_movements.id
    WHERE (inventory_movement_sync_state.sync_status IS NULL
        OR inventory_movement_sync_state.sync_status != 'synced')
      AND inventory_movements.delivery_owner = 'GENERIC_INVENTORY'
      AND inventory_movements.delivery_state NOT IN ('QUARANTINED', 'CLOUD_ACKNOWLEDGED')
      AND LOWER(inventory_movements.type) NOT IN ('sale', 'venta', 'purchase', 'purchase_receipt', 'compra')
      AND (inventory_movements.source_document_type IS NULL
        OR inventory_movements.source_document_type NOT IN ('SALE', 'SALE_CANCEL'))
      AND (inventory_movements.reason IS NULL
        OR (inventory_movements.reason NOT LIKE 'COUNT_SESSION:%'
          AND inventory_movements.reason NOT LIKE 'Anulación Factura:%'))
    ORDER BY CASE WHEN inventory_movement_sync_state.local_sequence IS NULL THEN 1 ELSE 0 END ASC,
      inventory_movement_sync_state.local_sequence ASC,
      inventory_movements.timestamp ASC,
      inventory_movements.id ASC
    LIMIT :limit
  ''')
  Future<List<MovementEntity>> findUnsyncedGenericOutboxMovementsLimited(
    int limit,
  );

  @Query('''
    SELECT COUNT(*)
    FROM inventory_movements
    LEFT JOIN inventory_movement_sync_state
      ON inventory_movement_sync_state.movement_id = inventory_movements.id
    WHERE (inventory_movement_sync_state.sync_status IS NULL
        OR inventory_movement_sync_state.sync_status != 'synced')
      AND inventory_movements.delivery_owner = 'GENERIC_INVENTORY'
      AND inventory_movements.delivery_state NOT IN ('QUARANTINED', 'CLOUD_ACKNOWLEDGED')
      AND LOWER(inventory_movements.type) NOT IN ('sale', 'venta', 'purchase', 'purchase_receipt', 'compra')
      AND (inventory_movements.source_document_type IS NULL
        OR inventory_movements.source_document_type NOT IN ('SALE', 'SALE_CANCEL'))
      AND (inventory_movements.reason IS NULL
        OR (inventory_movements.reason NOT LIKE 'COUNT_SESSION:%'
          AND inventory_movements.reason NOT LIKE 'Anulación Factura:%'))
  ''')
  Future<int?> countUnsyncedGenericOutboxMovements();
}
