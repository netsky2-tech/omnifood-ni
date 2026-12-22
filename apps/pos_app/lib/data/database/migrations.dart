import 'package:floor/floor.dart';
import 'package:sqflite/sqflite.dart' as sqflite;

Future<void> _createInventoryMovementAppendOnlyTriggers(
  sqflite.DatabaseExecutor database,
) async {
  await database.execute(
    'DROP TRIGGER IF EXISTS inventory_movements_block_update',
  );
  await database.execute('''
    CREATE TRIGGER IF NOT EXISTS inventory_movements_block_update
    BEFORE UPDATE ON inventory_movements
    FOR EACH ROW
    WHEN (
      OLD.id IS NOT NEW.id OR
      OLD.insumo_id IS NOT NEW.insumo_id OR
      OLD.type IS NOT NEW.type OR
      OLD.quantity IS NOT NEW.quantity OR
      OLD.previous_stock IS NOT NEW.previous_stock OR
      OLD.new_stock IS NOT NEW.new_stock OR
      OLD.timestamp IS NOT NEW.timestamp OR
      OLD.reason IS NOT NEW.reason OR
      OLD.user_id IS NOT NEW.user_id OR
      OLD.unit_cost_nio IS NOT NEW.unit_cost_nio OR
      OLD.source_document_type IS NOT NEW.source_document_type OR
      OLD.source_document_id IS NOT NEW.source_document_id OR
      OLD.origin_movement_id IS NOT NEW.origin_movement_id OR
      OLD.origin_invoice_item_id IS NOT NEW.origin_invoice_item_id OR
      OLD.batch_deductions IS NOT NEW.batch_deductions OR
      OLD.estado_costeo IS NOT NEW.estado_costeo OR
      OLD.intentos_count IS NOT NEW.intentos_count OR
      OLD.bloqueo_motivo IS NOT NEW.bloqueo_motivo OR
      OLD.autorizado_por_usuario_id IS NOT NEW.autorizado_por_usuario_id OR
      OLD.fecha_autorizacion IS NOT NEW.fecha_autorizacion OR
      OLD.delivery_owner IS NOT NEW.delivery_owner OR
      OLD.sale_id IS NOT NEW.sale_id OR
      OLD.sale_correlation_id IS NOT NEW.sale_correlation_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'inventory_movements core fields are append-only');
    END;
  ''');

  await database.execute('''
    CREATE TRIGGER IF NOT EXISTS inventory_movements_block_delete
    BEFORE DELETE ON inventory_movements
    BEGIN
      SELECT RAISE(ABORT, 'inventory_movements is append-only');
    END;
  ''');
}

Future<void> _createTopologyPersistenceTriggers(
  sqflite.DatabaseExecutor database,
) async {
  for (final table in ['topology_snapshots', 'emergency_topology_audits']) {
    final tableExists = await database.rawQuery(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
      [table],
    );
    if (tableExists.isNotEmpty) {
      await database.execute(
        "CREATE TRIGGER IF NOT EXISTS ${table}_block_update BEFORE UPDATE ON $table BEGIN SELECT RAISE(ABORT, '$table is immutable'); END",
      );
      await database.execute(
        "CREATE TRIGGER IF NOT EXISTS ${table}_block_delete BEFORE DELETE ON $table BEGIN SELECT RAISE(ABORT, '$table is append-only'); END",
      );
    }
  }
}

Future<void> _createAuthorityImmutabilityTriggers(
  sqflite.DatabaseExecutor database,
) async {
  await database.execute('''
    CREATE TRIGGER IF NOT EXISTS authority_recipe_versions_block_update
    BEFORE UPDATE ON authority_recipe_versions
    BEGIN
      SELECT RAISE(ABORT, 'Authority facts are immutable');
    END;
  ''');

  await database.execute('''
    CREATE TRIGGER IF NOT EXISTS authority_recipe_versions_block_delete
    BEFORE DELETE ON authority_recipe_versions
    BEGIN
      SELECT RAISE(ABORT, 'Authority facts cannot be deleted');
    END;
  ''');

  await database.execute('''
    CREATE TRIGGER IF NOT EXISTS authority_components_block_update
    BEFORE UPDATE ON authority_recipe_version_components
    BEGIN
      SELECT RAISE(ABORT, 'Authority facts are immutable');
    END;
  ''');

  await database.execute('''
    CREATE TRIGGER IF NOT EXISTS authority_components_block_delete
    BEFORE DELETE ON authority_recipe_version_components
    BEGIN
      SELECT RAISE(ABORT, 'Authority facts cannot be deleted');
    END;
  ''');
}

/// #613 Unit A — the ingestion-verdict table is append-only by the same
/// schema-level policy as the authority projections: rows are written
/// insert-if-absent and never edited or removed. Guarded by a sqlite_master
/// check (the topology pattern) because the callback also runs on databases
/// where the table does not exist yet.
Future<void> _createAuthorityIngestionVerdictImmutabilityTriggers(
  sqflite.DatabaseExecutor database,
) async {
  final tableExists = await database.rawQuery(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' "
    "AND name = 'authority_ingestion_verdicts'",
  );
  if (tableExists.isEmpty) return;

  await database.execute('''
    CREATE TRIGGER IF NOT EXISTS authority_ingestion_verdicts_block_update
    BEFORE UPDATE ON authority_ingestion_verdicts
    BEGIN
      SELECT RAISE(ABORT, 'Ingestion verdicts are append-only');
    END;
  ''');

  await database.execute('''
    CREATE TRIGGER IF NOT EXISTS authority_ingestion_verdicts_block_delete
    BEFORE DELETE ON authority_ingestion_verdicts
    BEGIN
      SELECT RAISE(ABORT, 'Ingestion verdicts cannot be deleted');
    END;
  ''');
}

final inventoryMovementAppendOnlyCallback = Callback(
  onCreate: (database, _) async {
    await _createInventoryMovementAppendOnlyTriggers(database);
    await _createAuthorityImmutabilityTriggers(database);
    await _createAuthorityIngestionVerdictImmutabilityTriggers(database);
    await _createTopologyPersistenceTriggers(database);
    await _createTopologyPersistenceTriggers(database);
    await _ensureHumanAuthorizationLocalIndexesAndTriggers(database);
    // T2a/T2b parity: a fresh install ends with the exact same customer_code
    // and Loyalty ledger identities a migrated database gets through
    // migration69_70 + migration70_71.
    await ensureCustomerCodeSchema(database);
    await ensureLoyaltyLedgerIdentitySchema(database);
  },
  onOpen: (database) async {
    await _createInventoryMovementAppendOnlyTriggers(database);
    await _createAuthorityImmutabilityTriggers(database);
    await _createAuthorityIngestionVerdictImmutabilityTriggers(database);
    await _ensureHumanAuthorizationLocalIndexesAndTriggers(database);
  },
);

/// Single source of truth for the OHAC local-delivery indexes and the
/// append-only triggers guarding `human_auth_policy_epochs`,
/// `human_auth_policy_entries` and `human_auth_local_events`.
///
/// This is called by both `migration52_53` (upgrade path) and
/// `inventoryMovementAppendOnlyCallback` (fresh-install path, where migrations
/// never run) precisely so a fresh install cannot drift from an upgraded one.
Future<void> _ensureHumanAuthorizationLocalIndexesAndTriggers(
  sqflite.DatabaseExecutor database,
) async {
  await database.execute('''
    CREATE INDEX IF NOT EXISTS index_human_auth_policy_entries_user
    ON human_auth_policy_entries (tenant_id, terminal_id, user_id)
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS index_human_auth_local_events_terminal
    ON human_auth_local_events (tenant_id, terminal_id, created_at)
  ''');

  // Immutability is a property of the schema, not a convention callers
  // remember: a policy artifact that could be edited in place would let the
  // stored epoch disagree with the digest the backend signed. The local event
  // log is append-only for the same reason.
  for (final table in [
    'human_auth_policy_epochs',
    'human_auth_policy_entries',
    'human_auth_local_events',
  ]) {
    await database.execute('''
      CREATE TRIGGER IF NOT EXISTS trg_${table}_no_update
      BEFORE UPDATE ON $table
      BEGIN
        SELECT RAISE(ABORT, '$table is append-only: update is forbidden');
      END
    ''');
    await database.execute('''
      CREATE TRIGGER IF NOT EXISTS trg_${table}_no_delete
      BEFORE DELETE ON $table
      BEGIN
        SELECT RAISE(ABORT, '$table is append-only: delete is forbidden');
      END
    ''');
  }
}

final migration10_11 = Migration(10, 11, (database) async {
  await database.execute(
    'ALTER TABLE inventory_movements ADD COLUMN batch_deductions TEXT',
  );
});

final migration11_12 = Migration(11, 12, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS security_profiles (
      user_id TEXT NOT NULL PRIMARY KEY,
      pin_hash TEXT,
      totp_secret_seed TEXT,
      is_totp_enabled INTEGER NOT NULL DEFAULT 0,
      is_pin_enabled INTEGER NOT NULL DEFAULT 1
    )
  ''');
});

final migration12_13 = Migration(12, 13, (database) async {
  await database.execute(
    "ALTER TABLE cashier_sessions ADD COLUMN tipo_modelo TEXT NOT NULL DEFAULT 'CAJA_CENTRAL'",
  );
  await database.execute(
    "UPDATE cashier_sessions SET tipo_modelo = 'CAJA_CENTRAL' WHERE tipo_modelo IS NULL OR tipo_modelo = ''",
  );
});

final migration13_14 = Migration(13, 14, (database) async {
  await database.execute(
    "ALTER TABLE audit_logs ADD COLUMN remote_ref_uuid TEXT",
  );
  await database.execute("""
    UPDATE audit_logs
    SET remote_ref_uuid = lower(
      hex(randomblob(4)) || '-' ||
      hex(randomblob(2)) || '-' ||
      '4' || substr(hex(randomblob(2)), 2) || '-' ||
      'a' || substr(hex(randomblob(2)), 2) || '-' ||
      hex(randomblob(6))
    )
    WHERE remote_ref_uuid IS NULL OR remote_ref_uuid = ''
  """);
});

final migration14_15 = Migration(14, 15, (database) async {
  await database.execute(
    "ALTER TABLE purchases ADD COLUMN invoice_date TEXT NOT NULL DEFAULT ''",
  );
  await database.execute(
    "ALTER TABLE purchases ADD COLUMN currency TEXT NOT NULL DEFAULT 'NIO'",
  );
  await database.execute(
    "ALTER TABLE purchases ADD COLUMN bcn_rate REAL NOT NULL DEFAULT 1",
  );
  await database.execute("ALTER TABLE purchases ADD COLUMN unit_cost_nio REAL");
  await database.execute(
    "ALTER TABLE purchases ADD COLUMN cpp_before_nio REAL",
  );
  await database.execute(
    "ALTER TABLE purchases ADD COLUMN projected_cpp_nio REAL",
  );
  await database.execute("ALTER TABLE purchases ADD COLUMN lot_code TEXT");
  await database.execute("ALTER TABLE purchases ADD COLUMN received_date TEXT");
  await database.execute(
    "ALTER TABLE purchases ADD COLUMN expiration_date TEXT",
  );
  await database.execute(
    "ALTER TABLE purchases ADD COLUMN requires_batch_tracking INTEGER NOT NULL DEFAULT 0",
  );
  await database.execute("ALTER TABLE batches ADD COLUMN received_date TEXT");
  await database.execute(
    "UPDATE purchases SET invoice_date = substr(timestamp, 1, 10) WHERE invoice_date = ''",
  );
});

final migration15_16 = Migration(15, 16, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS recipe_version_documents (
      id TEXT NOT NULL PRIMARY KEY,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      yield_quantity REAL NOT NULL,
      technical_shrink_pct REAL NOT NULL,
      created_at TEXT NOT NULL,
      version_note TEXT,
      published_at TEXT,
      components_json TEXT NOT NULL,
      is_synced INTEGER NOT NULL DEFAULT 0
    )
  ''');
  await database.execute('''
    CREATE TABLE IF NOT EXISTS production_order_documents (
      id TEXT NOT NULL PRIMARY KEY,
      recipe_version_id TEXT NOT NULL,
      recipe_product_id TEXT NOT NULL,
      recipe_product_name TEXT NOT NULL,
      produced_insumo_id TEXT NOT NULL,
      produced_insumo_name TEXT NOT NULL,
      planned_quantity REAL NOT NULL,
      actual_quantity REAL NOT NULL,
      produced_batch_number TEXT NOT NULL,
      produced_expiration_date TEXT NOT NULL,
      operation_date TEXT NOT NULL,
      status TEXT NOT NULL,
      variance_reason TEXT,
      closed_at TEXT,
      movement_references_json TEXT NOT NULL,
      is_synced INTEGER NOT NULL DEFAULT 0
    )
  ''');
});

final migration16_17 = Migration(16, 17, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS count_session_documents (
      id TEXT NOT NULL PRIMARY KEY,
      warehouse_id TEXT NOT NULL,
      warehouse_name TEXT NOT NULL,
      cutoff_at TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      notes TEXT,
      posted_at TEXT,
      movement_references_json TEXT NOT NULL,
      is_synced INTEGER NOT NULL DEFAULT 0
    )
  ''');
  await database.execute('''
    CREATE TABLE IF NOT EXISTS count_lines (
      id TEXT NOT NULL PRIMARY KEY,
      session_id TEXT NOT NULL,
      insumo_id TEXT NOT NULL,
      insumo_name TEXT NOT NULL,
      uom TEXT NOT NULL,
      theoretical_quantity REAL NOT NULL,
      approved_entry_index INTEGER,
      entries_json TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES count_session_documents(id) ON DELETE CASCADE
    )
  ''');
});

final migration17_18 = Migration(17, 18, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS forensic_alerts (
      id TEXT NOT NULL PRIMARY KEY,
      alert_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      actor_label TEXT,
      acted_at TEXT,
      source_movement_id TEXT,
      source_document_id TEXT,
      source_document_type TEXT,
      metadata_json TEXT,
      is_synced INTEGER NOT NULL DEFAULT 0
    )
  ''');
});

final migration18_19 = Migration(18, 19, (database) async {
  await database.execute('ALTER TABLE insumos ADD COLUMN stock_min REAL');
  await database.execute('ALTER TABLE insumos ADD COLUMN stock_max REAL');
});

final migration19_20 = Migration(19, 20, (database) async {
  await database.execute("ALTER TABLE products ADD COLUMN category TEXT");
  await database.execute(
    "ALTER TABLE products ADD COLUMN is_prepared INTEGER NOT NULL DEFAULT 0",
  );
  await database.execute("ALTER TABLE products ADD COLUMN created_at TEXT");
});

/// Creates the tenant-administrable master catalog table and seeds default
/// values so the tablet can operate offline on first provisioning. Every
/// seeded row is a normal editable row in `catalog_values` — nothing here is
/// hardcoded in the POS UI. Mirrors the backend `DEFAULT_CATALOG_SEED`.
final migration20_21 = Migration(20, 21, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS catalog_values (
      id TEXT NOT NULL PRIMARY KEY,
      catalog_type TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    )
  ''');
  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_type_code
    ON catalog_values (catalog_type, code)
  ''');

  for (final entry in _defaultCatalogSeed) {
    await database.rawInsert(
      'INSERT OR IGNORE INTO catalog_values '
      '(id, catalog_type, code, name, is_active, sort_order) '
      'VALUES (?, ?, ?, ?, ?, ?)',
      <Object>[
        entry.id,
        entry.type,
        entry.code,
        entry.name,
        1,
        entry.sortOrder,
      ],
    );
  }
});

class _CatalogSeedEntry {
  const _CatalogSeedEntry({
    required this.id,
    required this.type,
    required this.code,
    required this.name,
    required this.sortOrder,
  });
  final String id;
  final String type;
  final String code;
  final String name;
  final int sortOrder;
}

const List<_CatalogSeedEntry> _defaultCatalogSeed = <_CatalogSeedEntry>[
  // UOM (shared by inventory + sales)
  _CatalogSeedEntry(
    id: 'seed-uom-kg',
    type: 'UOM',
    code: 'kg',
    name: 'Kilogramo',
    sortOrder: 0,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-g',
    type: 'UOM',
    code: 'g',
    name: 'Gramo',
    sortOrder: 1,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-lb',
    type: 'UOM',
    code: 'lb',
    name: 'Libra',
    sortOrder: 2,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-oz',
    type: 'UOM',
    code: 'oz',
    name: 'Onza',
    sortOrder: 3,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-l',
    type: 'UOM',
    code: 'l',
    name: 'Litro',
    sortOrder: 4,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-ml',
    type: 'UOM',
    code: 'ml',
    name: 'Mililitro',
    sortOrder: 5,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-gal',
    type: 'UOM',
    code: 'gal',
    name: 'Galón',
    sortOrder: 6,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-un',
    type: 'UOM',
    code: 'un',
    name: 'Unidad',
    sortOrder: 7,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-doc',
    type: 'UOM',
    code: 'doc',
    name: 'Docena',
    sortOrder: 8,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-caja',
    type: 'UOM',
    code: 'caja',
    name: 'Caja',
    sortOrder: 9,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-paquete',
    type: 'UOM',
    code: 'paquete',
    name: 'Paquete',
    sortOrder: 10,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-saco',
    type: 'UOM',
    code: 'saco',
    name: 'Saco',
    sortOrder: 11,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-servicio',
    type: 'UOM',
    code: 'servicio',
    name: 'Servicio',
    sortOrder: 12,
  ),
  _CatalogSeedEntry(
    id: 'seed-uom-hora',
    type: 'UOM',
    code: 'hora',
    name: 'Hora',
    sortOrder: 13,
  ),
  // Inventory categories
  _CatalogSeedEntry(
    id: 'seed-icat-abarrotes',
    type: 'INVENTORY_CATEGORY',
    code: 'ABARROTOS',
    name: 'Abarrotes',
    sortOrder: 0,
  ),
  _CatalogSeedEntry(
    id: 'seed-icat-lacteos',
    type: 'INVENTORY_CATEGORY',
    code: 'LACTEOS',
    name: 'Lácteos',
    sortOrder: 1,
  ),
  _CatalogSeedEntry(
    id: 'seed-icat-carnes',
    type: 'INVENTORY_CATEGORY',
    code: 'CARNES',
    name: 'Carnes',
    sortOrder: 2,
  ),
  _CatalogSeedEntry(
    id: 'seed-icat-verduras',
    type: 'INVENTORY_CATEGORY',
    code: 'VERDURAS',
    name: 'Verduras',
    sortOrder: 3,
  ),
  _CatalogSeedEntry(
    id: 'seed-icat-frutas',
    type: 'INVENTORY_CATEGORY',
    code: 'FRUTAS',
    name: 'Frutas',
    sortOrder: 4,
  ),
  _CatalogSeedEntry(
    id: 'seed-icat-granos',
    type: 'INVENTORY_CATEGORY',
    code: 'GRANOS',
    name: 'Granos',
    sortOrder: 5,
  ),
  _CatalogSeedEntry(
    id: 'seed-icat-bebidas',
    type: 'INVENTORY_CATEGORY',
    code: 'BEBIDAS',
    name: 'Bebidas',
    sortOrder: 6,
  ),
  _CatalogSeedEntry(
    id: 'seed-icat-insumos-pos',
    type: 'INVENTORY_CATEGORY',
    code: 'INSUMOS_POS',
    name: 'Insumos POS',
    sortOrder: 7,
  ),
  _CatalogSeedEntry(
    id: 'seed-icat-otros',
    type: 'INVENTORY_CATEGORY',
    code: 'OTROS',
    name: 'Otros',
    sortOrder: 8,
  ),
  // Inventory types
  _CatalogSeedEntry(
    id: 'seed-itype-materia-prima',
    type: 'INVENTORY_TYPE',
    code: 'MATERIA_PRIMA',
    name: 'Materia prima',
    sortOrder: 0,
  ),
  _CatalogSeedEntry(
    id: 'seed-itype-empaque',
    type: 'INVENTORY_TYPE',
    code: 'EMPAQUE',
    name: 'Empaque',
    sortOrder: 1,
  ),
  _CatalogSeedEntry(
    id: 'seed-itype-no-comestible',
    type: 'INVENTORY_TYPE',
    code: 'NO_COMESTIBLE',
    name: 'No comestible',
    sortOrder: 2,
  ),
  // Sales product categories
  _CatalogSeedEntry(
    id: 'seed-pcat-comida',
    type: 'SALES_PRODUCT_CATEGORY',
    code: 'COMIDA',
    name: 'Comida',
    sortOrder: 0,
  ),
  _CatalogSeedEntry(
    id: 'seed-pcat-bebida-caliente',
    type: 'SALES_PRODUCT_CATEGORY',
    code: 'BEBIDA_CALIENTE',
    name: 'Bebida caliente',
    sortOrder: 1,
  ),
  _CatalogSeedEntry(
    id: 'seed-pcat-bebida-fria',
    type: 'SALES_PRODUCT_CATEGORY',
    code: 'BEBIDA_FRIA',
    name: 'Bebida fría',
    sortOrder: 2,
  ),
  _CatalogSeedEntry(
    id: 'seed-pcat-panaderia',
    type: 'SALES_PRODUCT_CATEGORY',
    code: 'PANADERIA',
    name: 'Panadería',
    sortOrder: 3,
  ),
  _CatalogSeedEntry(
    id: 'seed-pcat-snack',
    type: 'SALES_PRODUCT_CATEGORY',
    code: 'SNACK',
    name: 'Snack',
    sortOrder: 4,
  ),
  _CatalogSeedEntry(
    id: 'seed-pcat-retail',
    type: 'SALES_PRODUCT_CATEGORY',
    code: 'RETAIL',
    name: 'Retail',
    sortOrder: 5,
  ),
  _CatalogSeedEntry(
    id: 'seed-pcat-limpieza',
    type: 'SALES_PRODUCT_CATEGORY',
    code: 'LIMPIEZA',
    name: 'Limpieza',
    sortOrder: 6,
  ),
  _CatalogSeedEntry(
    id: 'seed-pcat-otros',
    type: 'SALES_PRODUCT_CATEGORY',
    code: 'OTROS',
    name: 'Otros',
    sortOrder: 7,
  ),
  // Sales product types
  _CatalogSeedEntry(
    id: 'seed-ptype-preparado',
    type: 'SALES_PRODUCT_TYPE',
    code: 'PREPARADO',
    name: 'Preparado (lleva receta/BOM)',
    sortOrder: 0,
  ),
  _CatalogSeedEntry(
    id: 'seed-ptype-reventa',
    type: 'SALES_PRODUCT_TYPE',
    code: 'REVENTA',
    name: 'Reventa directa',
    sortOrder: 1,
  ),
];

/// Adds per-line `recipe_version_id` to `invoice_items` so historical sales
/// keep the recipe version used at sale time (PRD UC-05). Nullable because
/// legacy rows and non-prepared products do not carry a version binding.
final migration21_22 = Migration(21, 22, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(invoice_items)');
  final hasRecipeVersionId = columns.any(
    (column) => column['name'] == 'recipe_version_id',
  );
  if (!hasRecipeVersionId) {
    await database.execute(
      'ALTER TABLE invoice_items ADD COLUMN recipe_version_id TEXT',
    );
  }
});

final migration22_23 = Migration(22, 23, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS inventory_movement_sync_state_legacy (
      movement_id TEXT NOT NULL PRIMARY KEY,
      sync_status TEXT NOT NULL,
      last_attempted_at TEXT,
      synced_at TEXT,
      last_error TEXT
    )
  ''');

  await database.execute('DELETE FROM inventory_movement_sync_state_legacy');

  await database.execute('''
    INSERT OR REPLACE INTO inventory_movement_sync_state_legacy (
      movement_id,
      sync_status,
      last_attempted_at,
      synced_at,
      last_error
    )
    SELECT
      id,
      CASE
        WHEN is_synced = 1 THEN 'synced'
        WHEN is_synced = -1 THEN 'failed'
      END,
      NULL,
      NULL,
      NULL
    FROM inventory_movements
    WHERE is_synced IN (1, -1)
  ''');

  await database.execute('DROP TABLE IF EXISTS inventory_movement_sync_state');
  await database.execute('DROP TABLE IF EXISTS inventory_movements_new');

  await database.execute('''
    CREATE TABLE inventory_movements_new (
      id TEXT NOT NULL PRIMARY KEY,
      insumo_id TEXT NOT NULL,
      type TEXT NOT NULL,
      quantity REAL NOT NULL,
      previous_stock REAL NOT NULL,
      new_stock REAL NOT NULL,
      timestamp TEXT NOT NULL,
      reason TEXT,
      user_id TEXT,
      batch_deductions TEXT
    )
  ''');

  await database.execute('''
    INSERT INTO inventory_movements_new (
      id,
      insumo_id,
      type,
      quantity,
      previous_stock,
      new_stock,
      timestamp,
      reason,
      user_id,
      batch_deductions
    )
    SELECT
      id,
      insumo_id,
      type,
      quantity,
      previous_stock,
      new_stock,
      timestamp,
      reason,
      user_id,
      batch_deductions
    FROM inventory_movements
  ''');

  await database.execute('DROP TABLE inventory_movements');
  await database.execute(
    'ALTER TABLE inventory_movements_new RENAME TO inventory_movements',
  );

  await database.execute('''
    CREATE TABLE IF NOT EXISTS inventory_movement_sync_state (
      movement_id TEXT NOT NULL PRIMARY KEY,
      sync_status TEXT NOT NULL,
      last_attempted_at TEXT,
      synced_at TEXT,
      last_error TEXT,
      FOREIGN KEY (movement_id) REFERENCES inventory_movements(id) ON DELETE CASCADE
    )
  ''');

  await database.execute('''
    INSERT OR REPLACE INTO inventory_movement_sync_state (
      movement_id,
      sync_status,
      last_attempted_at,
      synced_at,
      last_error
    )
    SELECT
      movement_id,
      sync_status,
      last_attempted_at,
      synced_at,
      last_error
    FROM inventory_movement_sync_state_legacy
  ''');

  await database.execute('DROP TABLE inventory_movement_sync_state_legacy');

  await _createInventoryMovementAppendOnlyTriggers(database);
});

final migration23_24 = Migration(23, 24, (database) async {
  await database.execute(
    "ALTER TABLE purchases ADD COLUMN invoice_number TEXT NOT NULL DEFAULT ''",
  );
});

final migration24_25 = Migration(24, 25, (database) async {
  await database.execute('ALTER TABLE purchases ADD COLUMN fx_rate_mode TEXT');
});

final migration25_26 = Migration(25, 26, (database) async {
  await database.execute(
    'ALTER TABLE purchases ADD COLUMN fiscal_authorization_code TEXT',
  );
});

final migration26_27 = Migration(26, 27, (database) async {
  final syncTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'inventory_movement_sync_state'",
  );
  final movementTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'inventory_movements'",
  );
  if (syncTable.isEmpty || movementTable.isEmpty) {
    return;
  }

  final columns = await database.rawQuery(
    'PRAGMA table_info(inventory_movement_sync_state)',
  );
  final existingColumnNames = columns
      .map((column) => column['name'] as String)
      .toSet();

  Future<void> addColumnIfMissing(String columnName, String definition) async {
    if (!existingColumnNames.contains(columnName)) {
      await database.execute(
        'ALTER TABLE inventory_movement_sync_state ADD COLUMN $definition',
      );
    }
  }

  await addColumnIfMissing('terminal_id', 'terminal_id TEXT');
  await addColumnIfMissing('flow_type', 'flow_type TEXT');
  await addColumnIfMissing('local_sequence', 'local_sequence INTEGER');
  await addColumnIfMissing('idempotency_key', 'idempotency_key TEXT');
  await addColumnIfMissing('last_result_code', 'last_result_code TEXT');

  // Legacy provenance fallback for rows created before durable sync metadata
  // existed. Runtime terminal identity still comes from the audit/device source.
  await database.execute('''
    INSERT OR IGNORE INTO inventory_movement_sync_state (
      movement_id,
      sync_status,
      terminal_id,
      flow_type,
      local_sequence,
      idempotency_key
    )
    SELECT
      id,
      'pending',
      'pos-standalone',
      'inventory',
      ROW_NUMBER() OVER (ORDER BY timestamp ASC, id ASC),
      'inventory:pos-standalone:' || id
    FROM inventory_movements
  ''');

  await database.execute('''
    UPDATE inventory_movement_sync_state
    SET
      terminal_id = COALESCE(NULLIF(terminal_id, ''), 'pos-standalone'),
      flow_type = COALESCE(NULLIF(flow_type, ''), 'inventory'),
      local_sequence = COALESCE(
        local_sequence,
        (
          SELECT ranked.sequence
          FROM (
            SELECT
              id,
              ROW_NUMBER() OVER (ORDER BY timestamp ASC, id ASC) AS sequence
            FROM inventory_movements
          ) ranked
          WHERE ranked.id = inventory_movement_sync_state.movement_id
        )
      ),
      idempotency_key = COALESCE(
        NULLIF(idempotency_key, ''),
        'inventory:pos-standalone:' || movement_id
      )
    WHERE movement_id IN (SELECT id FROM inventory_movements)
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS idx_movement_sync_state_stream_sequence
    ON inventory_movement_sync_state (terminal_id, flow_type, local_sequence)
    WHERE local_sequence IS NOT NULL
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS idx_movement_sync_state_idempotency_key
    ON inventory_movement_sync_state (idempotency_key)
    WHERE idempotency_key IS NOT NULL
  ''');
});

final migration27_28 = Migration(27, 28, (database) async {
  final movementTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'inventory_movements'",
  );
  if (movementTable.isEmpty) {
    return;
  }

  final columns = await database.rawQuery(
    'PRAGMA table_info(inventory_movements)',
  );
  final existingColumnNames = columns
      .map((column) => column['name'] as String)
      .toSet();

  Future<void> addColumnIfMissing(String columnName, String definition) async {
    if (!existingColumnNames.contains(columnName)) {
      await database.execute(
        'ALTER TABLE inventory_movements ADD COLUMN $definition',
      );
    }
  }

  await addColumnIfMissing('unit_cost_nio', 'unit_cost_nio REAL');
  await addColumnIfMissing('source_document_type', 'source_document_type TEXT');
  await addColumnIfMissing('source_document_id', 'source_document_id TEXT');
});

final migration28_29 = Migration(28, 29, (database) async {
  final table = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'production_order_documents'",
  );
  if (table.isEmpty) {
    return;
  }

  final columns = await database.rawQuery(
    'PRAGMA table_info(production_order_documents)',
  );
  final existingColumnNames = columns
      .map((column) => column['name'] as String)
      .toSet();

  Future<void> addColumnIfMissing(String columnName, String definition) async {
    if (!existingColumnNames.contains(columnName)) {
      await database.execute(
        'ALTER TABLE production_order_documents ADD COLUMN $definition',
      );
    }
  }

  await addColumnIfMissing(
    'outcome',
    "outcome TEXT NOT NULL DEFAULT 'COMPLETED'",
  );
  await addColumnIfMissing('failure_reason', 'failure_reason TEXT');
  await addColumnIfMissing('terminal_id', 'terminal_id TEXT');
  await addColumnIfMissing(
    'source_sequence',
    'source_sequence INTEGER NOT NULL DEFAULT 1',
  );
  await addColumnIfMissing(
    'idempotency_key',
    "idempotency_key TEXT NOT NULL DEFAULT ''",
  );
  await addColumnIfMissing(
    'payload_hash',
    "payload_hash TEXT NOT NULL DEFAULT ''",
  );
  await addColumnIfMissing(
    'total_consumed_cost_nio',
    'total_consumed_cost_nio REAL NOT NULL DEFAULT 0',
  );
  await addColumnIfMissing(
    'produced_unit_cost_nio',
    'produced_unit_cost_nio REAL NOT NULL DEFAULT 0',
  );

  await database.execute('''
    CREATE TABLE IF NOT EXISTS local_configs (
      key TEXT NOT NULL PRIMARY KEY,
      value TEXT NOT NULL,
      description TEXT
    )
  ''');

  const terminalDeviceIdKey = 'terminal_device_id';
  final terminalRows = await database.query(
    'local_configs',
    columns: ['value'],
    where: 'key = ?',
    whereArgs: [terminalDeviceIdKey],
    limit: 1,
  );
  var localTerminalId = terminalRows.isEmpty
      ? ''
      : (terminalRows.single['value'] as String?)?.trim() ?? '';
  if (localTerminalId.isEmpty) {
    final generatedRows = await database.rawQuery(
      "SELECT 'pos-local-' || lower(hex(randomblob(16))) AS value",
    );
    localTerminalId = generatedRows.single['value'] as String;
    await database.insert('local_configs', {
      'key': terminalDeviceIdKey,
      'value': localTerminalId,
      'description':
          'Stable offline-safe terminal identity generated on first install.',
    }, conflictAlgorithm: sqflite.ConflictAlgorithm.replace);
  }

  await database.rawUpdate(
    '''
    UPDATE production_order_documents
    SET terminal_id = ?
    WHERE terminal_id IS NULL OR terminal_id = ''
  ''',
    [localTerminalId],
  );

  await database.execute('''
    UPDATE production_order_documents
    SET
      source_sequence = (
        SELECT ranked.sequence
        FROM (
          SELECT
            id,
            ROW_NUMBER() OVER (
              PARTITION BY terminal_id
              ORDER BY operation_date ASC, id ASC
            ) AS sequence
          FROM production_order_documents
          WHERE is_synced = 0
        ) ranked
        WHERE ranked.id = production_order_documents.id
      ),
      idempotency_key = CASE
        WHEN idempotency_key = '' THEN 'production:' || terminal_id || ':' || id
        ELSE idempotency_key
      END,
      payload_hash = CASE
        WHEN payload_hash = '' THEN id || ':' || outcome || ':' || planned_quantity || ':' || actual_quantity
        ELSE payload_hash
      END
    WHERE is_synced = 0
  ''');

  await database.execute('''
    UPDATE production_order_documents
    SET
      source_sequence = (
        SELECT -ranked.sequence
        FROM (
          SELECT
            id,
            ROW_NUMBER() OVER (
              PARTITION BY terminal_id
              ORDER BY operation_date ASC, id ASC
            ) AS sequence
          FROM production_order_documents
          WHERE is_synced != 0
        ) ranked
        WHERE ranked.id = production_order_documents.id
      ),
      idempotency_key = CASE
        WHEN idempotency_key = '' THEN 'production:' || terminal_id || ':' || id
        ELSE idempotency_key
      END,
      payload_hash = CASE
        WHEN payload_hash = '' THEN id || ':' || outcome || ':' || planned_quantity || ':' || actual_quantity
        ELSE payload_hash
      END
    WHERE is_synced != 0
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS idx_production_order_documents_idempotency_key
    ON production_order_documents (idempotency_key)
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS idx_production_order_documents_terminal_source_sequence
    ON production_order_documents (terminal_id, source_sequence)
    WHERE source_sequence > 0
  ''');
});

final migration29_30 = Migration(29, 30, (database) async {
  Future<void> addColumnIfMissing(
    String tableName,
    String columnName,
    String definition,
  ) async {
    final table = await database.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
      [tableName],
    );
    if (table.isEmpty) return;

    final columns = await database.rawQuery('PRAGMA table_info($tableName)');
    final existingColumnNames = columns
        .map((column) => column['name'] as String)
        .toSet();
    if (!existingColumnNames.contains(columnName)) {
      await database.execute('ALTER TABLE $tableName ADD COLUMN $definition');
    }
  }

  await addColumnIfMissing(
    'invoices',
    'origin_invoice_id',
    'origin_invoice_id TEXT',
  );
  await addColumnIfMissing(
    'invoices',
    'refund_reason_policy',
    'refund_reason_policy TEXT',
  );
  await addColumnIfMissing('invoices', 'terminal_id', 'terminal_id TEXT');
  await addColumnIfMissing(
    'invoices',
    'source_sequence',
    'source_sequence INTEGER',
  );
  await addColumnIfMissing(
    'invoices',
    'idempotency_key',
    'idempotency_key TEXT',
  );
  await addColumnIfMissing('invoices', 'payload_hash', 'payload_hash TEXT');

  Future<bool> tableExists(String tableName) async {
    final table = await database.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
      [tableName],
    );
    return table.isNotEmpty;
  }

  await database.execute('''
    CREATE TABLE IF NOT EXISTS local_configs (
      key TEXT NOT NULL PRIMARY KEY,
      value TEXT NOT NULL,
      description TEXT
    )
  ''');

  const terminalDeviceIdKey = 'terminal_device_id';
  final terminalRows = await database.query(
    'local_configs',
    columns: ['value'],
    where: 'key = ?',
    whereArgs: [terminalDeviceIdKey],
    limit: 1,
  );
  var localTerminalId = terminalRows.isEmpty
      ? ''
      : (terminalRows.single['value'] as String?)?.trim() ?? '';
  if (localTerminalId.isEmpty) {
    final generatedRows = await database.rawQuery(
      "SELECT 'pos-local-' || lower(hex(randomblob(16))) AS value",
    );
    localTerminalId = generatedRows.single['value'] as String;
    await database.insert('local_configs', {
      'key': terminalDeviceIdKey,
      'value': localTerminalId,
      'description':
          'Stable offline-safe terminal identity generated on first install.',
    }, conflictAlgorithm: sqflite.ConflictAlgorithm.replace);
  }

  if (await tableExists('invoices')) {
    await database.rawUpdate(
      '''
      UPDATE invoices
      SET terminal_id = ?
      WHERE terminal_id IS NULL OR terminal_id = ''
    ''',
      [localTerminalId],
    );

    await database.execute('''
      UPDATE invoices
      SET
        source_sequence = (
          SELECT ranked.sequence
          FROM (
            SELECT
              id,
              ROW_NUMBER() OVER (
                PARTITION BY terminal_id
                ORDER BY created_at ASC, id ASC
              ) AS sequence
            FROM invoices
            WHERE sync_status = 'pending' AND type = 'regular'
          ) ranked
          WHERE ranked.id = invoices.id
        ),
        idempotency_key = CASE
          WHEN idempotency_key IS NULL OR idempotency_key = '' THEN 'sale:' || terminal_id || ':' || id
          ELSE idempotency_key
        END,
        payload_hash = CASE
          WHEN payload_hash IS NULL OR payload_hash = '' THEN id || ':' || invoice_number || ':' || total || ':' || created_at
          ELSE payload_hash
        END
      WHERE sync_status = 'pending' AND type = 'regular'
    ''');

    await database.execute('''
      UPDATE invoices
      SET
        source_sequence = (
          SELECT -ranked.sequence
          FROM (
            SELECT
              id,
              ROW_NUMBER() OVER (
                PARTITION BY terminal_id
                ORDER BY created_at ASC, id ASC
              ) AS sequence
            FROM invoices
            WHERE sync_status != 'pending' AND type = 'regular'
          ) ranked
          WHERE ranked.id = invoices.id
        ),
        idempotency_key = CASE
          WHEN idempotency_key IS NULL OR idempotency_key = '' THEN 'sale:' || terminal_id || ':' || id
          ELSE idempotency_key
        END,
        payload_hash = CASE
          WHEN payload_hash IS NULL OR payload_hash = '' THEN id || ':' || invoice_number || ':' || total || ':' || created_at
          ELSE payload_hash
        END
      WHERE sync_status != 'pending' AND type = 'regular'
    ''');
  }
  await addColumnIfMissing(
    'invoice_items',
    'origin_invoice_item_id',
    'origin_invoice_item_id TEXT',
  );
  await addColumnIfMissing(
    'inventory_movements',
    'origin_movement_id',
    'origin_movement_id TEXT',
  );
  await addColumnIfMissing(
    'inventory_movements',
    'origin_invoice_item_id',
    'origin_invoice_item_id TEXT',
  );

  if (await tableExists('invoices')) {
    await database.execute('''
      CREATE INDEX IF NOT EXISTS idx_invoices_origin_invoice_id
      ON invoices (origin_invoice_id)
      WHERE origin_invoice_id IS NOT NULL
    ''');
    await database.execute('''
      CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_terminal_source_sequence
      ON invoices (terminal_id, source_sequence)
      WHERE source_sequence > 0
    ''');
    await database.execute('''
      CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_idempotency_key
      ON invoices (idempotency_key)
      WHERE idempotency_key IS NOT NULL AND idempotency_key != ''
    ''');
  }
  if (await tableExists('invoice_items')) {
    await database.execute('''
      CREATE INDEX IF NOT EXISTS idx_invoice_items_origin_invoice_item_id
      ON invoice_items (origin_invoice_item_id)
      WHERE origin_invoice_item_id IS NOT NULL
    ''');
  }
  if (await tableExists('inventory_movements')) {
    await database.execute('''
      CREATE INDEX IF NOT EXISTS idx_inventory_movements_origin_invoice_item_id
      ON inventory_movements (origin_invoice_item_id)
      WHERE origin_invoice_item_id IS NOT NULL
    ''');
  }
});

final migration30_31 = Migration(30, 31, (database) async {
  final invoiceTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'invoices'",
  );
  if (invoiceTable.isEmpty) return;

  Future<void> addColumnIfMissing(
    String tableName,
    String columnName,
    String definition,
  ) async {
    final columns = await database.rawQuery('PRAGMA table_info($tableName)');
    final existingColumnNames = columns
        .map((column) => column['name'] as String)
        .toSet();
    if (!existingColumnNames.contains(columnName)) {
      await database.execute('ALTER TABLE $tableName ADD COLUMN $definition');
    }
  }

  await addColumnIfMissing(
    'invoices',
    'refund_reason_code',
    'refund_reason_code TEXT',
  );
  await addColumnIfMissing(
    'invoices',
    'authorized_by_user_id',
    'authorized_by_user_id TEXT',
  );
  await addColumnIfMissing(
    'invoices',
    'authorized_by_role',
    'authorized_by_role TEXT',
  );
});

final migration31_32 = Migration(31, 32, (database) async {
  final auditTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'audit_logs'",
  );
  if (auditTable.isNotEmpty) {
    final auditColumns = await database.rawQuery(
      'PRAGMA table_info(audit_logs)',
    );
    final existingAuditCols = auditColumns
        .map((column) => column['name'] as String)
        .toSet();
    if (!existingAuditCols.contains('hash_version')) {
      await database.execute(
        'ALTER TABLE audit_logs ADD COLUMN hash_version TEXT',
      );
    }
  }

  Future<void> addColumnIfMissing(
    String tableName,
    String columnName,
    String definition,
  ) async {
    final tables = await database.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '$tableName'",
    );
    if (tables.isEmpty) return;

    final columns = await database.rawQuery('PRAGMA table_info($tableName)');
    final existingColumnNames = columns
        .map((column) => column['name'] as String)
        .toSet();
    if (!existingColumnNames.contains(columnName)) {
      await database.execute('ALTER TABLE $tableName ADD COLUMN $definition');
    }
  }

  await addColumnIfMissing(
    'inventory_movements',
    'estado_costeo',
    'estado_costeo INTEGER NOT NULL DEFAULT 30',
  );
  await addColumnIfMissing(
    'inventory_movements',
    'intentos_count',
    'intentos_count INTEGER NOT NULL DEFAULT 0',
  );
  await addColumnIfMissing(
    'inventory_movements',
    'bloqueo_motivo',
    'bloqueo_motivo TEXT',
  );
  await addColumnIfMissing(
    'inventory_movements',
    'autorizado_por_usuario_id',
    'autorizado_por_usuario_id TEXT',
  );
  await addColumnIfMissing(
    'inventory_movements',
    'fecha_autorizacion',
    'fecha_autorizacion TEXT',
  );

  await database.execute('''
    CREATE TABLE IF NOT EXISTS `kardex_recalculate_queue` (
      `id` TEXT NOT NULL,
      `insumo_id` TEXT NOT NULL,
      `origin_movement_id` TEXT NOT NULL,
      `trigger_movement_id` TEXT NOT NULL,
      `status` TEXT NOT NULL,
      `attempts` INTEGER NOT NULL,
      `claimed_at` TEXT,
      `last_error` TEXT,
      `created_at` TEXT NOT NULL,
      `updated_at` TEXT NOT NULL,
      PRIMARY KEY (`id`)
    )
  ''');

  await database.execute('''
    CREATE TABLE IF NOT EXISTS `kardex_corrections` (
      `id` TEXT NOT NULL,
      `insumo_id` TEXT NOT NULL,
      `origin_movement_id` TEXT NOT NULL,
      `trigger_movement_id` TEXT NOT NULL,
      `previous_unit_cost_nio` REAL NOT NULL,
      `recalculated_unit_cost_nio` REAL NOT NULL,
      `delta_unit_cost_nio` REAL NOT NULL,
      `total_delta_cost_nio` REAL NOT NULL,
      `affected_quantity` REAL NOT NULL,
      `lineage_hash` TEXT NOT NULL,
      `authorized_by_user_id` TEXT,
      `authorized_by_role` TEXT,
      `authorization_method` TEXT,
      `created_at` TEXT NOT NULL,
      PRIMARY KEY (`id`)
    )
  ''');
});

final migration32_33 = Migration(32, 33, (database) async {
  final auditTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'audit_logs'",
  );
  if (auditTable.isNotEmpty) {
    final auditColumns = await database.rawQuery(
      'PRAGMA table_info(audit_logs)',
    );
    final existingAuditCols = auditColumns
        .map((column) => column['name'] as String)
        .toSet();
    if (!existingAuditCols.contains('has_metodo_autorizacion')) {
      await database.execute(
        'ALTER TABLE audit_logs ADD COLUMN has_metodo_autorizacion INTEGER',
      );
    }
    if (!existingAuditCols.contains('has_usuario_autorizador_id')) {
      await database.execute(
        'ALTER TABLE audit_logs ADD COLUMN has_usuario_autorizador_id INTEGER',
      );
    }
  }

  await database.execute('''
    CREATE TABLE IF NOT EXISTS `cashier_sessions` (
      `id` TEXT NOT NULL,
      `user_id` TEXT NOT NULL,
      `terminal_id` TEXT NOT NULL DEFAULT 'default-terminal',
      `opened_at` INTEGER NOT NULL,
      `tipo_modelo` TEXT NOT NULL DEFAULT 'CAJA_CENTRAL',
      `closed_at` INTEGER,
      `opening_balance_nio` REAL NOT NULL DEFAULT 0.0,
      `opening_balance_usd` REAL NOT NULL DEFAULT 0.0,
      `closing_counted_nio` REAL,
      `closing_counted_usd` REAL,
      `expected_nio` REAL NOT NULL DEFAULT 0.0,
      `expected_usd` REAL NOT NULL DEFAULT 0.0,
      `difference_nio` REAL,
      `difference_usd` REAL,
      `z_report_sequence` INTEGER,
      `is_closed` INTEGER NOT NULL DEFAULT 0,
      `supervisor_id` TEXT,
      `notes` TEXT,
      `sync_status` TEXT NOT NULL DEFAULT 'pending',
      PRIMARY KEY (`id`)
    )
  ''');
  await database.execute('''
    CREATE TABLE IF NOT EXISTS `cash_movements` (
      `id` TEXT NOT NULL,
      `shift_id` TEXT NOT NULL,
      `terminal_id` TEXT NOT NULL,
      `type` TEXT NOT NULL,
      `amount_nio` REAL NOT NULL,
      `amount_usd` REAL NOT NULL,
      `reason` TEXT NOT NULL,
      `authorized_by_user_id` TEXT,
      `timestamp` INTEGER NOT NULL,
      `sync_status` TEXT NOT NULL,
      PRIMARY KEY (`id`)
    )
  ''');
  final columns = await database.rawQuery(
    'PRAGMA table_info(cashier_sessions)',
  );
  final columnNames = columns.map((c) => c['name'] as String).toSet();
  if (!columnNames.contains('terminal_id')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `terminal_id` TEXT NOT NULL DEFAULT 'default-terminal'",
    );
  }
  if (!columnNames.contains('opening_balance_nio')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `opening_balance_nio` REAL NOT NULL DEFAULT 0.0",
    );
  }
  if (!columnNames.contains('opening_balance_usd')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `opening_balance_usd` REAL NOT NULL DEFAULT 0.0",
    );
  }
  if (!columnNames.contains('closing_counted_nio')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `closing_counted_nio` REAL",
    );
  }
  if (!columnNames.contains('closing_counted_usd')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `closing_counted_usd` REAL",
    );
  }
  if (!columnNames.contains('expected_nio')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `expected_nio` REAL NOT NULL DEFAULT 0.0",
    );
  }
  if (!columnNames.contains('expected_usd')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `expected_usd` REAL NOT NULL DEFAULT 0.0",
    );
  }
  if (!columnNames.contains('difference_nio')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `difference_nio` REAL",
    );
  }
  if (!columnNames.contains('difference_usd')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `difference_usd` REAL",
    );
  }
  if (!columnNames.contains('z_report_sequence')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `z_report_sequence` INTEGER",
    );
  }
  if (!columnNames.contains('supervisor_id')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `supervisor_id` TEXT",
    );
  }
  if (!columnNames.contains('notes')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `notes` TEXT",
    );
  }
  if (!columnNames.contains('sync_status')) {
    await database.execute(
      "ALTER TABLE `cashier_sessions` ADD COLUMN `sync_status` TEXT NOT NULL DEFAULT 'pending'",
    );
  }
});

final migration33_34 = Migration(33, 34, (database) async {
  final auditTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'audit_logs'",
  );
  if (auditTable.isNotEmpty) {
    final columns = await database.rawQuery('PRAGMA table_info(audit_logs)');
    final names = columns.map((column) => column['name'] as String).toSet();
    if (!names.contains('tenant_id')) {
      await database.execute(
        'ALTER TABLE audit_logs ADD COLUMN tenant_id TEXT',
      );
    }
    if (!names.contains('metadata_raw')) {
      await database.execute(
        'ALTER TABLE audit_logs ADD COLUMN metadata_raw TEXT',
      );
    }
  }

  final invoiceColumns = await database.rawQuery(
    "PRAGMA table_info(`invoices`)",
  );
  if (invoiceColumns.isNotEmpty) {
    final invColumnNames = invoiceColumns
        .map((col) => col['name'] as String)
        .toSet();

    if (!invColumnNames.contains('bcn_official_rate')) {
      await database.execute(
        "ALTER TABLE `invoices` ADD COLUMN `bcn_official_rate` REAL NOT NULL DEFAULT 36.6241",
      );
    }
    if (!invColumnNames.contains('commercial_rate')) {
      await database.execute(
        "ALTER TABLE `invoices` ADD COLUMN `commercial_rate` REAL NOT NULL DEFAULT 36.50",
      );
    }
    if (!invColumnNames.contains('total_usd')) {
      await database.execute(
        "ALTER TABLE `invoices` ADD COLUMN `total_usd` REAL NOT NULL DEFAULT 0.0",
      );
    }
  }

  final paymentColumns = await database.rawQuery(
    "PRAGMA table_info(`payments`)",
  );
  if (paymentColumns.isNotEmpty) {
    final payColumnNames = paymentColumns
        .map((col) => col['name'] as String)
        .toSet();

    if (!payColumnNames.contains('amount_nio')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `amount_nio` REAL NOT NULL DEFAULT 0.0",
      );
    }
    if (!payColumnNames.contains('change_given')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `change_given` REAL NOT NULL DEFAULT 0.0",
      );
    }
    if (!payColumnNames.contains('change_currency')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `change_currency` TEXT NOT NULL DEFAULT 'NIO'",
      );
    }
  }
});

final migration34_35 = Migration(34, 35, (database) async {
  final auditTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'audit_logs'",
  );
  if (auditTable.isNotEmpty) {
    await database.execute(
      'CREATE UNIQUE INDEX IF NOT EXISTS '
      'index_audit_logs_tenant_id_device_id_user_id_sequence_no '
      'ON audit_logs (tenant_id, device_id, user_id, sequence_no)',
    );
  }

  final paymentColumns = await database.rawQuery(
    "PRAGMA table_info(`payments`)",
  );
  if (paymentColumns.isNotEmpty) {
    final payColumnNames = paymentColumns
        .map((col) => col['name'] as String)
        .toSet();

    if (!payColumnNames.contains('voucher_code')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `voucher_code` TEXT",
      );
    }
    if (!payColumnNames.contains('card_brand')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `card_brand` TEXT",
      );
    }
    if (!payColumnNames.contains('card_type')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `card_type` TEXT",
      );
    }
    if (!payColumnNames.contains('bank_pos')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `bank_pos` TEXT",
      );
    }
    if (!payColumnNames.contains('reconciliation_status')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `reconciliation_status` TEXT",
      );
    }
    if (!payColumnNames.contains('last4')) {
      await database.execute("ALTER TABLE `payments` ADD COLUMN `last4` TEXT");
    }
    if (!payColumnNames.contains('batch_number')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `batch_number` TEXT",
      );
    }
    if (!payColumnNames.contains('reconciled_at')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `reconciled_at` INTEGER",
      );
    }
    if (!payColumnNames.contains('reconciled_by_user_id')) {
      await database.execute(
        "ALTER TABLE `payments` ADD COLUMN `reconciled_by_user_id` TEXT",
      );
    }
  }
});

final migration35_36 = Migration(35, 36, (database) async {
  // Create restaurant_areas table
  await database.execute('''
    CREATE TABLE IF NOT EXISTS `restaurant_areas` (
      `id` TEXT NOT NULL,
      `name` TEXT NOT NULL,
      `display_order` INTEGER NOT NULL,
      `is_active` INTEGER NOT NULL,
      PRIMARY KEY (`id`)
    )
  ''');

  // Create restaurant_tables table
  await database.execute('''
    CREATE TABLE IF NOT EXISTS `restaurant_tables` (
      `id` TEXT NOT NULL,
      `area_id` TEXT NOT NULL,
      `table_number` TEXT NOT NULL,
      `capacity` INTEGER NOT NULL,
      `status` TEXT NOT NULL,
      `current_ticket_id` TEXT,
      `active_guests` INTEGER,
      `opened_at` INTEGER,
      FOREIGN KEY (`area_id`) REFERENCES `restaurant_areas` (`id`) ON UPDATE NO ACTION ON DELETE CASCADE,
      PRIMARY KEY (`id`)
    )
  ''');

  // Alter hold_tickets columns
  final holdColumns = await database.rawQuery(
    "PRAGMA table_info(`hold_tickets`)",
  );
  if (holdColumns.isNotEmpty) {
    final holdColumnNames = holdColumns
        .map((col) => col['name'] as String)
        .toSet();

    if (!holdColumnNames.contains('updated_at')) {
      await database.execute(
        "ALTER TABLE `hold_tickets` ADD COLUMN `updated_at` INTEGER",
      );
    }
    if (!holdColumnNames.contains('table_id')) {
      await database.execute(
        "ALTER TABLE `hold_tickets` ADD COLUMN `table_id` TEXT",
      );
    }
    if (!holdColumnNames.contains('area_id')) {
      await database.execute(
        "ALTER TABLE `hold_tickets` ADD COLUMN `area_id` TEXT",
      );
    }
    if (!holdColumnNames.contains('waiter_id')) {
      await database.execute(
        "ALTER TABLE `hold_tickets` ADD COLUMN `waiter_id` TEXT",
      );
    }
    if (!holdColumnNames.contains('waiter_name')) {
      await database.execute(
        "ALTER TABLE `hold_tickets` ADD COLUMN `waiter_name` TEXT",
      );
    }
    if (!holdColumnNames.contains('guest_count')) {
      await database.execute(
        "ALTER TABLE `hold_tickets` ADD COLUMN `guest_count` INTEGER NOT NULL DEFAULT 1",
      );
    }
    if (!holdColumnNames.contains('version')) {
      await database.execute(
        "ALTER TABLE `hold_tickets` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1",
      );
    }
  }

  // Alter hold_ticket_items columns
  final itemColumns = await database.rawQuery(
    "PRAGMA table_info(`hold_ticket_items`)",
  );
  if (itemColumns.isNotEmpty) {
    final itemColumnNames = itemColumns
        .map((col) => col['name'] as String)
        .toSet();

    if (!itemColumnNames.contains('variant_id')) {
      await database.execute(
        "ALTER TABLE `hold_ticket_items` ADD COLUMN `variant_id` TEXT",
      );
    }
    if (!itemColumnNames.contains('notes')) {
      await database.execute(
        "ALTER TABLE `hold_ticket_items` ADD COLUMN `notes` TEXT",
      );
    }
    if (!itemColumnNames.contains('modifiers_json')) {
      await database.execute(
        "ALTER TABLE `hold_ticket_items` ADD COLUMN `modifiers_json` TEXT",
      );
    }
  }
});

final migration36_37 = Migration(36, 37, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS `kitchen_orders` (
      `id` TEXT NOT NULL,
      `ticket_id` TEXT NOT NULL,
      `table_number` TEXT,
      `table_name` TEXT,
      `waiter_name` TEXT,
      `station` TEXT NOT NULL,
      `status` TEXT NOT NULL,
      `created_at` INTEGER NOT NULL,
      `started_at` INTEGER,
      `ready_at` INTEGER,
      `served_at` INTEGER,
      `notes` TEXT,
      PRIMARY KEY (`id`)
    )
  ''');

  await database.execute('''
    CREATE TABLE IF NOT EXISTS `kitchen_order_items` (
      `id` TEXT NOT NULL,
      `kitchen_order_id` TEXT NOT NULL,
      `product_id` TEXT NOT NULL,
      `product_name` TEXT NOT NULL,
      `quantity` REAL NOT NULL,
      `status` TEXT NOT NULL,
      `notes` TEXT,
      `modifiers_json` TEXT,
      FOREIGN KEY (`kitchen_order_id`) REFERENCES `kitchen_orders` (`id`) ON DELETE CASCADE ON UPDATE NO ACTION,
      PRIMARY KEY (`id`)
    )
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS `idx_kitchen_orders_station_status`
    ON `kitchen_orders` (`station`, `status`)
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS `idx_kitchen_orders_ticket_id`
    ON `kitchen_orders` (`ticket_id`)
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS `idx_kitchen_order_items_order_id`
    ON `kitchen_order_items` (`kitchen_order_id`)
  ''');
});

final migration37_38 = Migration(37, 38, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS `customers` (
      `id` TEXT NOT NULL,
      `name` TEXT NOT NULL,
      `tax_id` TEXT,
      `phone` TEXT,
      `email` TEXT,
      `address` TEXT,
      `points_balance` REAL NOT NULL,
      `is_active` INTEGER NOT NULL,
      `created_at` INTEGER NOT NULL,
      `updated_at` INTEGER NOT NULL,
      `sync_status` TEXT NOT NULL,
      PRIMARY KEY (`id`)
    )
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS `idx_customers_tax_id`
    ON `customers` (`tax_id`)
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS `idx_customers_phone`
    ON `customers` (`phone`)
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS `idx_customers_name`
    ON `customers` (`name`)
  ''');
});

final migration38_39 = Migration(38, 39, (database) async {
  final tables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='promotions'",
  );
  if (tables.isNotEmpty) {
    final columns = await database.rawQuery('PRAGMA table_info(promotions)');
    final hasCol = columns.any((c) => c['name'] == 'target_category_id');
    if (!hasCol) {
      await database.execute(
        'ALTER TABLE `promotions` ADD COLUMN `target_category_id` TEXT',
      );
      await database.execute(
        'ALTER TABLE `promotions` ADD COLUMN `min_order_amount` REAL NOT NULL DEFAULT 0.0',
      );
      await database.execute(
        'ALTER TABLE `promotions` ADD COLUMN `days_of_week` TEXT',
      );
      await database.execute(
        'ALTER TABLE `promotions` ADD COLUMN `start_time` TEXT',
      );
      await database.execute(
        'ALTER TABLE `promotions` ADD COLUMN `end_time` TEXT',
      );
      await database.execute(
        'ALTER TABLE `promotions` ADD COLUMN `start_date` INTEGER',
      );
      await database.execute(
        'ALTER TABLE `promotions` ADD COLUMN `end_date` INTEGER',
      );
      await database.execute(
        'ALTER TABLE `promotions` ADD COLUMN `priority` INTEGER NOT NULL DEFAULT 0',
      );
      await database.execute(
        'ALTER TABLE `promotions` ADD COLUMN `is_stackable` INTEGER NOT NULL DEFAULT 1',
      );
    }
  }
});

final migration39_40 = Migration(39, 40, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS `customer_point_transactions` (
      `id` TEXT NOT NULL,
      `customer_id` TEXT NOT NULL,
      `invoice_id` TEXT,
      `type` TEXT NOT NULL,
      `points` REAL NOT NULL,
      `balance_after` REAL NOT NULL,
      `conversion_rate` REAL NOT NULL,
      `reason` TEXT,
      `created_at` INTEGER NOT NULL,
      `sync_status` TEXT NOT NULL,
      PRIMARY KEY (`id`)
    )
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS `idx_customer_point_transactions_customer_id`
    ON `customer_point_transactions` (`customer_id`)
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS `idx_customer_point_transactions_invoice_id`
    ON `customer_point_transactions` (`invoice_id`)
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS `idx_customer_point_transactions_created_at`
    ON `customer_point_transactions` (`created_at`)
  ''');
});

Future<void> _addColumnIfMissing(
  sqflite.DatabaseExecutor db,
  String tableName,
  String columnName,
  String definition,
) async {
  final table = await db.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
    [tableName],
  );
  if (table.isEmpty) return;
  final columns = await db.rawQuery('PRAGMA table_info($tableName)');
  final existingNames = columns.map((c) => c['name'] as String).toSet();
  if (!existingNames.contains(columnName)) {
    await db.execute('ALTER TABLE $tableName ADD COLUMN $definition');
  }
}

final migration40_41 = Migration(40, 41, (database) async {
  const table = 'customer_point_transactions';

  await _addColumnIfMissing(
    database,
    table,
    'loyalty_program_id',
    "loyalty_program_id TEXT",
  );
  await _addColumnIfMissing(database, table, 'ticket_id', "ticket_id TEXT");
  await _addColumnIfMissing(database, table, 'reward_id', "reward_id TEXT");
  await _addColumnIfMissing(
    database,
    table,
    'transaction_type',
    "transaction_type TEXT",
  );
  await _addColumnIfMissing(database, table, 'units', "units INTEGER");
  await _addColumnIfMissing(
    database,
    table,
    'reversal_of_transaction_id',
    "reversal_of_transaction_id TEXT",
  );
  await _addColumnIfMissing(
    database,
    table,
    'idempotency_key',
    "idempotency_key TEXT",
  );
  await _addColumnIfMissing(
    database,
    table,
    'source_event_id',
    "source_event_id TEXT",
  );
  await _addColumnIfMissing(
    database,
    table,
    'actor_user_id',
    "actor_user_id TEXT",
  );
  await _addColumnIfMissing(database, table, 'branch_id', "branch_id TEXT");
  await _addColumnIfMissing(database, table, 'terminal_id', "terminal_id TEXT");
  await _addColumnIfMissing(
    database,
    table,
    'program_version',
    "program_version INTEGER",
  );
  await _addColumnIfMissing(
    database,
    table,
    'reward_version',
    "reward_version INTEGER",
  );
  await _addColumnIfMissing(
    database,
    table,
    'commercial_snapshot',
    "commercial_snapshot TEXT",
  );
  await _addColumnIfMissing(database, table, 'origin', "origin TEXT");
  await _addColumnIfMissing(
    database,
    table,
    'occurred_at',
    "occurred_at INTEGER",
  );
  await _addColumnIfMissing(
    database,
    table,
    'recorded_at',
    "recorded_at INTEGER",
  );
  await _addColumnIfMissing(
    database,
    table,
    'legacy_imported',
    "legacy_imported INTEGER NOT NULL DEFAULT 0",
  );
});

final migration41_42 = Migration(41, 42, (database) async {
  // Create loyalty_programs table
  await database.execute('''
    CREATE TABLE IF NOT EXISTS loyalty_programs (
      id TEXT NOT NULL PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      program_type TEXT NOT NULL,
      status TEXT NOT NULL,
      starts_at INTEGER,
      ends_at INTEGER,
      earning_rule_json TEXT NOT NULL,
      eligibility_rule_json TEXT NOT NULL,
      config_version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  ''');

  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_loyalty_programs_tenant_id ON loyalty_programs (tenant_id)',
  );
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_loyalty_programs_status ON loyalty_programs (status)',
  );
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_loyalty_programs_program_type ON loyalty_programs (program_type)',
  );

  // Create loyalty_rewards table
  await database.execute('''
    CREATE TABLE IF NOT EXISTS loyalty_rewards (
      id TEXT NOT NULL PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      loyalty_program_id TEXT NOT NULL,
      name TEXT NOT NULL,
      reward_type TEXT NOT NULL,
      cost_units INTEGER NOT NULL,
      benefit_config_json TEXT NOT NULL,
      status TEXT NOT NULL,
      starts_at INTEGER,
      ends_at INTEGER,
      presentation_order INTEGER NOT NULL DEFAULT 0,
      config_version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  ''');

  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_loyalty_rewards_tenant_id ON loyalty_rewards (tenant_id)',
  );
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_loyalty_rewards_program_id ON loyalty_rewards (loyalty_program_id)',
  );
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_loyalty_rewards_status ON loyalty_rewards (status)',
  );
});

final migration42_43 = Migration(42, 43, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS fiscal_config_local (
      tenant_id TEXT PRIMARY KEY NOT NULL,
      revision INTEGER NOT NULL,
      fingerprint TEXT NOT NULL,
      payload TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  ''');
});

final migration43_44 = Migration(43, 44, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(products)');
  final columnNames = columns.map((col) => col['name'] as String).toSet();
  if (!columnNames.contains('tenant_id')) {
    await database.execute('ALTER TABLE products ADD COLUMN tenant_id TEXT');
  }
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_products_tenant_id ON products (tenant_id)',
  );
});

final migration44_45 = Migration(44, 45, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS activation_attempts_local (
      attempt_id TEXT NOT NULL PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      candidate_terminal_id TEXT NOT NULL,
      local_status TEXT NOT NULL,
      required_fiscal_revision INTEGER NOT NULL,
      required_fiscal_fingerprint TEXT NOT NULL,
      verification_product_id TEXT NOT NULL,
      verification_ticket_id TEXT,
      server_time_anchor_at TEXT,
      anchor_monotonic_ticks INTEGER,
      boot_session_id TEXT,
      assigned_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  ''');

  await database.execute('''
    CREATE TABLE IF NOT EXISTS activation_checks_local (
      id TEXT NOT NULL PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      activation_attempt_id TEXT NOT NULL,
      check_code TEXT NOT NULL,
      required INTEGER NOT NULL,
      status TEXT NOT NULL,
      evidence_type TEXT,
      evidence_ref TEXT,
      occurred_at TEXT,
      recorded_at TEXT NOT NULL,
      details_sanitized_json TEXT
    )
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS index_activation_checks_local_tenant_id_activation_attempt_id_check_code
    ON activation_checks_local (tenant_id, activation_attempt_id, check_code)
  ''');

  await database.execute('''
    CREATE TABLE IF NOT EXISTS first_successful_sale_claims (
      tenant_id TEXT NOT NULL PRIMARY KEY,
      terminal_id TEXT NOT NULL,
      ticket_id TEXT NOT NULL,
      activation_attempt_id TEXT,
      device_occurred_at TEXT NOT NULL,
      anchored_occurred_at TEXT,
      clock_confidence TEXT NOT NULL,
      server_time_anchor_id TEXT,
      pos_build TEXT,
      outbox_event_id TEXT NOT NULL,
      created_at_local TEXT NOT NULL
    )
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS index_first_successful_sale_claims_ticket_id
    ON first_successful_sale_claims (ticket_id)
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS index_first_successful_sale_claims_outbox_event_id
    ON first_successful_sale_claims (outbox_event_id)
  ''');
});

final migration45_46 = Migration(45, 46, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS activation_outbox_envelopes (
      id TEXT NOT NULL PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      activation_attempt_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      sync_status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      synced_at TEXT,
      last_error TEXT
    )
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS index_activation_outbox_envelopes_tenant_id_idempotency_key
    ON activation_outbox_envelopes (tenant_id, idempotency_key)
  ''');

  await database.execute('''
    CREATE INDEX IF NOT EXISTS index_activation_outbox_envelopes_tenant_id_activation_attempt_id
    ON activation_outbox_envelopes (tenant_id, activation_attempt_id)
  ''');
});

final migration46_47 = Migration(46, 47, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS first_customer_sale_observations (
      tenant_id TEXT NOT NULL PRIMARY KEY,
      terminal_id TEXT NOT NULL,
      ticket_id TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      outbox_event_id TEXT NOT NULL,
      created_at_local TEXT NOT NULL
    )
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS index_first_customer_sale_observations_ticket_id
    ON first_customer_sale_observations (ticket_id)
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS index_first_customer_sale_observations_outbox_event_id
    ON first_customer_sale_observations (outbox_event_id)
  ''');
});

final migration51_52 = Migration(51, 52, (database) async {
  final productsTable = await database.rawQuery(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'products'",
  );
  if (productsTable.isNotEmpty) {
    final cols = await database.rawQuery("PRAGMA table_info(products)");
    final colNames = cols.map((row) => row['name'] as String).toSet();
    if (!colNames.contains('inventory_policy')) {
      await database.execute(
        "ALTER TABLE `products` ADD COLUMN `inventory_policy` TEXT",
      );
    }
    if (!colNames.contains('direct_stock_insumo_id')) {
      await database.execute(
        "ALTER TABLE `products` ADD COLUMN `direct_stock_insumo_id` TEXT",
      );
    }
    if (!colNames.contains('tax_rate')) {
      await database.execute(
        "ALTER TABLE `products` ADD COLUMN `tax_rate` REAL NOT NULL DEFAULT 0.15",
      );
    }
    if (!colNames.contains('is_tax_exempt')) {
      await database.execute(
        "ALTER TABLE `products` ADD COLUMN `is_tax_exempt` INTEGER NOT NULL DEFAULT 0",
      );
    }
  }

  // Topology tables
  await database.execute(
    'CREATE TABLE IF NOT EXISTS topology_snapshots (id TEXT NOT NULL PRIMARY KEY, tenant_id TEXT NOT NULL, revision INTEGER NOT NULL, hash TEXT NOT NULL, payload TEXT NOT NULL, received_at TEXT NOT NULL)',
  );
  await database.execute(
    'CREATE TABLE IF NOT EXISTS shift_topology_bindings (shift_id TEXT NOT NULL PRIMARY KEY, tenant_id TEXT NOT NULL, snapshot_id TEXT NOT NULL, bound_at TEXT NOT NULL)',
  );
  await database.execute(
    'CREATE TABLE IF NOT EXISTS emergency_topology_audits (id TEXT NOT NULL PRIMARY KEY, tenant_id TEXT NOT NULL, shift_id TEXT NOT NULL, snapshot_id TEXT NOT NULL, actor_id TEXT NOT NULL, actor_role TEXT NOT NULL, device_id TEXT NOT NULL, reason TEXT NOT NULL, occurred_at TEXT NOT NULL)',
  );
  await _createTopologyPersistenceTriggers(database);

  // Fulfillment tables
  await database.execute(
    'CREATE TABLE IF NOT EXISTS fulfillment_records (id TEXT NOT NULL PRIMARY KEY, tenant_id TEXT NOT NULL, sale_id TEXT NOT NULL, topology_snapshot_id TEXT NOT NULL, topology_revision INTEGER NOT NULL, channel TEXT NOT NULL, route_state TEXT NOT NULL, delivery_state TEXT NOT NULL, lines_payload TEXT NOT NULL)',
  );
  await database.execute(
    'CREATE TABLE IF NOT EXISTS print_jobs (id TEXT NOT NULL PRIMARY KEY, tenant_id TEXT NOT NULL, fulfillment_id TEXT NOT NULL, document_kind TEXT NOT NULL, sequence INTEGER NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL, retry_count INTEGER NOT NULL, idempotency_key TEXT NOT NULL)',
  );
  await database.execute(
    'CREATE UNIQUE INDEX IF NOT EXISTS index_print_jobs_tenant_id_idempotency_key ON print_jobs (tenant_id, idempotency_key)',
  );
  await database.execute(
    'CREATE TABLE IF NOT EXISTS fulfillment_outbox_events (event_id TEXT NOT NULL PRIMARY KEY, tenant_id TEXT NOT NULL, device_id TEXT NOT NULL, source_sequence INTEGER NOT NULL, aggregate_type TEXT NOT NULL, aggregate_id TEXT NOT NULL, idempotency_key TEXT NOT NULL, payload_hash TEXT NOT NULL, topology_revision INTEGER NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL)',
  );
  await database.execute(
    'CREATE UNIQUE INDEX IF NOT EXISTS index_fulfillment_outbox_events_tenant_id_idempotency_key ON fulfillment_outbox_events (tenant_id, idempotency_key)',
  );
});

final migration52_53 = Migration(52, 53, (database) async {
  // OHAC local delivery persistence (design §4.2, §5, §6). Everything here is
  // additive: the legacy verifier projection is left exactly as it is
  // (decision 33), so a terminal that never negotiates OHAC is unaffected by
  // this migration.

  // Immutable policy artifacts. The verifier is stored exactly as received; it
  // is never transformed and it is read only inside the local authorization
  // path, never logged and never exposed.
  await database.execute('''
    CREATE TABLE IF NOT EXISTS human_auth_policy_epochs (
      tenant_id TEXT NOT NULL,
      terminal_id TEXT NOT NULL,
      sequence INTEGER NOT NULL,
      digest TEXT NOT NULL,
      previous_sequence INTEGER NOT NULL,
      previous_digest TEXT NOT NULL,
      schema TEXT NOT NULL,
      target_pos_build TEXT NOT NULL,
      publisher_backend_build TEXT NOT NULL,
      minimum_assertion_schema TEXT NOT NULL,
      payload TEXT NOT NULL,
      received_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, terminal_id, sequence)
    )
  ''');

  await database.execute('''
    CREATE TABLE IF NOT EXISTS human_auth_policy_entries (
      tenant_id TEXT NOT NULL,
      terminal_id TEXT NOT NULL,
      sequence INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL,
      role TEXT NOT NULL,
      permissions TEXT NOT NULL,
      verifier_algorithm TEXT NOT NULL,
      verifier_format_version TEXT NOT NULL,
      verifier_encoded TEXT NOT NULL,
      attempt_reset_generation TEXT NOT NULL,
      PRIMARY KEY (tenant_id, terminal_id, sequence, user_id)
    )
  ''');

  // Mutable terminal state, one row per terminal, guarded by a revision so a
  // transition is a compare-and-set rather than a blind write.
  await database.execute('''
    CREATE TABLE IF NOT EXISTS human_auth_terminal_state (
      tenant_id TEXT NOT NULL,
      terminal_id TEXT NOT NULL,
      state TEXT NOT NULL,
      active_sequence INTEGER NOT NULL,
      active_digest TEXT NOT NULL,
      revision INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, terminal_id)
    )
  ''');

  // Durable attempt state: it must survive process death, logout, a successful
  // sync, an epoch replacement, and an app upgrade.
  await database.execute('''
    CREATE TABLE IF NOT EXISTS human_auth_attempt_state (
      tenant_id TEXT NOT NULL,
      terminal_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      failure_timestamps TEXT NOT NULL,
      locked_until TEXT,
      reset_generation TEXT NOT NULL,
      local_authorization_sequence INTEGER NOT NULL,
      revision INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, terminal_id, user_id)
    )
  ''');

  // Append-only local event log.
  await database.execute('''
    CREATE TABLE IF NOT EXISTS human_auth_local_events (
      id TEXT NOT NULL PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      terminal_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      sequence INTEGER NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  ''');

  await _ensureHumanAuthorizationLocalIndexesAndTriggers(database);
});

final migration53_54 = Migration(53, 54, (database) async {
  // OHAC terminal-state extension (design §4.2): the candidate pair, the
  // server-confirmed floor, the negotiated builds and schemas, the integrity
  // classification, and the terminal-local authorization sequence. Additive
  // only; the other OHAC tables are untouched.
  //
  // "Absent" is a sentinel per column, not NULL: 0 for sequences that start
  // at 1, '' for digests and never-negotiated strings, and 0 / 'GENESIS' for
  // the floor of a terminal that has acknowledged nothing. No CHECK
  // constraint ties the sentinel pairs together: SQLite's ALTER TABLE ADD
  // COLUMN cannot add one without a full table rebuild, and a Floor @Entity
  // DDL cannot express one either, so a CHECK would exist only on the
  // upgrade path and reintroduce the install-versus-upgrade drift that
  // 0264fde had to repair. The pairing is a documented invariant enforced by
  // tests instead.
  //
  // Each ADD COLUMN is guarded by a PRAGMA check so the migration is safe to
  // re-run; SQLite has no ADD COLUMN IF NOT EXISTS (same pattern as
  // migration47_48).
  Future<void> addColumn(String column) async {
    final columns = await database.rawQuery('PRAGMA table_info(human_auth_terminal_state)');
    if (columns.any((row) => row['name'] == column.split(' ').first)) {
      return;
    }
    await database.execute(
      'ALTER TABLE human_auth_terminal_state ADD COLUMN $column',
    );
  }

  await addColumn('candidate_sequence INTEGER NOT NULL DEFAULT 0');
  await addColumn("candidate_digest TEXT NOT NULL DEFAULT ''");
  await addColumn('server_floor_sequence INTEGER NOT NULL DEFAULT 0');
  await addColumn("server_floor_digest TEXT NOT NULL DEFAULT 'GENESIS'");
  await addColumn("negotiated_pos_build TEXT NOT NULL DEFAULT ''");
  await addColumn("negotiated_backend_build TEXT NOT NULL DEFAULT ''");
  await addColumn("negotiated_policy_schema TEXT NOT NULL DEFAULT ''");
  await addColumn("negotiated_assertion_schema TEXT NOT NULL DEFAULT ''");
  await addColumn("integrity_classification TEXT NOT NULL DEFAULT ''");
  await addColumn('local_authorization_sequence INTEGER NOT NULL DEFAULT 0');
});

final migration54_55 = Migration(54, 55, (database) async {
  // B1a-4 (D-11): shift (turno) membership for invoices. Nullable and
  // permanent: historical rows cannot be backfilled because the data was
  // never recorded (D-9, owner-accepted). New sales get the id of the
  // cashier's own open session (user + terminal) at checkout; sales with no
  // matching open session persist null.
  //
  // Tradeoff, do not "fix" the missing FK here: SQLite's ALTER TABLE ADD
  // COLUMN cannot attach a FOREIGN KEY to an existing column without a full
  // table rebuild. Recreating the fiscal `invoices` table (unique indexes,
  // DGI numbering sequence, append-only #526 AC-11 policy) is not worth it
  // for this advisory guard column, so upgraded databases carry shift_id
  // without the FK while fresh installs get it from the Floor-generated DDL.
  // Same guarded pattern as migration53_54 (SQLite has no ADD COLUMN IF NOT
  // EXISTS), so the migration is safe to re-run.
  // Same pattern as the authority-immutability guard above (and 20 other
  // sqlite_master checks in this file): the fiscal table can legitimately
  // be absent on synthetic legacy upgrade paths (e.g. the sync_service
  // regression DB opens at version 24 and creates only the tables it
  // needs). Skip both statements when the table does not exist: a v54
  // database without `invoices` cannot contain invoice rows to migrate,
  // and fresh installs create the column from the Floor-generated DDL.
  // Real v54 installs always have the table (created in onCreate; no
  // migration ever drops invoices), so the guard cannot silently skip a
  // migration that should have run.
  final invoicesTables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'invoices'",
  );
  if (invoicesTables.isEmpty) return;
  final columns = await database.rawQuery('PRAGMA table_info(invoices)');
  final names = columns.map((column) => column['name'] as String).toSet();
  if (!names.contains('shift_id')) {
    await database.execute('ALTER TABLE invoices ADD COLUMN shift_id TEXT');
  }
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_invoices_shift_id ON invoices (shift_id)',
  );
  // D-12 (added in place, never as migration55_56: migration54_55 shipped
  // only on this branch and no device ever ran it). Same guarded pattern;
  // the sqlite_master guard above covers this statement too.
  if (!names.contains('local_issue_date')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN local_issue_date TEXT',
    );
  }
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_invoices_local_issue_date '
    'ON invoices (local_issue_date)',
  );
  // B1r (D-13, third in-place extension — still never shipped): the
  // immutable fiscal header snapshot for faithful reprints.
  if (!names.contains('fiscal_header_snapshot')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN fiscal_header_snapshot TEXT',
    );
  }
});

/// Batch 7 Slice 2 (PRD §21 / Architecture Spec §33.4 / AD-10): voluntary
/// tip snapshot columns on `invoices`. Nullable and permanent: historical
/// rows have no tip data and no backfill is permitted (#526 AC-11 — fiscal
/// facts are never fabricated). The tip is NOT part of the taxable total
/// (DGI INV-16.1); it is stored as issued and never recomputed.
///
/// Same guarded pattern as migration54_55 (SQLite has no ADD COLUMN IF NOT
/// EXISTS), so the migration is safe to re-run; and the same sqlite_master
/// guard (the fiscal table can legitimately be absent on synthetic legacy
/// upgrade paths), so a v56 database without `invoices` completes with
/// nothing to do — fresh installs create the columns from the
/// Floor-generated DDL.
final migration56_57 = Migration(56, 57, (database) async {
  final invoicesTables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'invoices'",
  );
  if (invoicesTables.isEmpty) return;
  final columns = await database.rawQuery('PRAGMA table_info(invoices)');
  final names = columns.map((column) => column['name'] as String).toSet();
  Future<void> addTipColumn(String name) async {
    if (!names.contains(name)) {
      await database.execute('ALTER TABLE invoices ADD COLUMN $name REAL');
    }
  }

  await addTipColumn('tip_amount_nio');
  await addTipColumn('tip_amount_usd');
  await addTipColumn('tip_percentage');
  await addTipColumn('tip_eligible_base_nio');
});

final migration57_58 = Migration(57, 58, (database) async {
  // #613 Unit A: append-only per-record ingestion verdicts for inert
  // recipes. Deliberately a separate table, not a column on
  // authority_recipe_versions: those projections are immutable by
  // BEFORE UPDATE/DELETE triggers and that immutability is deliberate.
  // Insert-if-absent keyed by (recipe_version_id, code): a re-pull of the
  // same inert version must never duplicate a verdict row. Safe to re-run.
  await database.execute('''
    CREATE TABLE IF NOT EXISTS authority_ingestion_verdicts (
      recipe_version_id TEXT NOT NULL,
      code TEXT NOT NULL,
      product_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (recipe_version_id, code)
    )
  ''');

  await _createAuthorityIngestionVerdictImmutabilityTriggers(database);
});

final migration58_59 = Migration(58, 59, (database) async {
  // B2d (design §5 step 4): the acknowledgement receipt of record on the
  // terminal state. After the 201 arrives, the confirmation transaction C
  // writes the receipt ID next to the promoted active pair, the server
  // floor and the revision in ONE atomic update, so §5.4's full receipt
  // reads back from one row.
  //
  // Nullable TEXT with no default — and that is a full parity, not a
  // divergence: the column is legitimately absent until a receipt arrives,
  // so no NOT NULL/DEFAULT trade-off exists (unlike the ten extension
  // columns of migration53_54, where SQLite's inability to add NOT NULL
  // without a default forces a documented upgrade-path-only default). The
  // Floor entity's generated DDL produces the identical nullable shape on
  // a fresh install; both shapes are pinned in
  // ohac_delivery_migration_test.dart and
  // ohac_delivery_install_parity_test.dart.
  //
  // Same guarded pattern as migration53_54 (SQLite has no ADD COLUMN IF
  // NOT EXISTS), so the migration is safe to re-run.
  final columns = await database.rawQuery(
    'PRAGMA table_info(human_auth_terminal_state)',
  );
  if (columns.any((row) => row['name'] == 'ack_receipt_id')) {
    return;
  }
  await database.execute(
    'ALTER TABLE human_auth_terminal_state ADD COLUMN ack_receipt_id TEXT',
  );
});

final migration59_60 = Migration(59, 60, (database) async {
  // B3 (design §5.1 lines 176/180, §11.5 decision 31): the drain-gate
  // deferral observation on the terminal state. §5.1 REQUIRES the deferral
  // to be observable as a terminal-state reason (`OHAC_ACK_DEFERRED_OUTBOX`,
  // §10) plus a retry-bound counter, and no column existed. Transaction S
  // writes both inside the atomic deferral write; transaction R resets them
  // when a new candidate is received; the successful flip clears the reason
  // and lets the count persist as history (see the entity fields).
  //
  // Nullable TEXT / INTEGER with no default — full parity, not a divergence:
  // the deferral is legitimately absent until the gate defers, so no
  // NOT NULL/DEFAULT trade-off exists (same shape argument as
  // migration58_59's ack_receipt_id). The Floor entity's generated DDL
  // produces the identical nullable shape on a fresh install; both shapes
  // are pinned in ohac_delivery_migration_test.dart and
  // ohac_delivery_install_parity_test.dart.
  //
  // Each ADD COLUMN is guarded individually (same pattern as migration56_57;
  // SQLite has no ADD COLUMN IF NOT EXISTS), so the migration is safe to
  // re-run.
  final columns = await database.rawQuery(
    'PRAGMA table_info(human_auth_terminal_state)',
  );
  final names = columns.map((row) => row['name'] as String).toSet();
  if (!names.contains('ack_deferral_reason')) {
    await database.execute(
      'ALTER TABLE human_auth_terminal_state ADD COLUMN ack_deferral_reason TEXT',
    );
  }
  if (!names.contains('ack_deferral_count')) {
    await database.execute(
      'ALTER TABLE human_auth_terminal_state ADD COLUMN ack_deferral_count INTEGER',
    );
  }
});

// T0.5c: the products table gains the nullable resolved-category identity
// column (`category_id` = catalog_values.id) shipped by the cloud product
// delta. Promotions match strictly by this id; the free-text `category`
// column stays for display. Nullable TEXT with no default — full parity with
// the Floor entity field: a product without a resolved category legitimately
// has null, so no NOT NULL/DEFAULT trade-off exists (same shape argument as
// migration59_60). Each guard (table existence + column probe) makes the
// migration safe to re-run (SQLite has no ADD COLUMN IF NOT EXISTS).
final migration60_61 = Migration(60, 61, (database) async {
  final tables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='products'",
  );
  if (tables.isEmpty) return;
  final columns = await database.rawQuery('PRAGMA table_info(products)');
  final names = columns.map((row) => row['name'] as String).toSet();
  if (!names.contains('category_id')) {
    await database.execute(
      'ALTER TABLE products ADD COLUMN category_id TEXT',
    );
  }
});

/// v61 → v62: modifier-group mirror tables (groups, options and the two
/// attachment tables). Fresh-install parity: the same CREATE IF NOT EXISTS
/// statements the entities generate, so a probe-style guard keeps the
/// migration re-runnable (second run must be a no-op).
final migration61_62 = Migration(61, 62, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS modifier_groups (
      id TEXT NOT NULL PRIMARY KEY,
      name TEXT NOT NULL,
      min_selected INTEGER NOT NULL,
      max_selected INTEGER NOT NULL,
      allow_quantities INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      is_active INTEGER NOT NULL
    )
  ''');
  await database.execute('''
    CREATE TABLE IF NOT EXISTS modifier_options (
      id TEXT NOT NULL PRIMARY KEY,
      group_id TEXT NOT NULL,
      name TEXT NOT NULL,
      price_delta REAL NOT NULL,
      is_default INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      is_active INTEGER NOT NULL
    )
  ''');
  await database.execute('''
    CREATE TABLE IF NOT EXISTS category_modifier_groups (
      id TEXT NOT NULL PRIMARY KEY,
      catalog_value_id TEXT NOT NULL,
      catalog_code TEXT NOT NULL,
      group_id TEXT NOT NULL,
      sort_order INTEGER NOT NULL
    )
  ''');
  await database.execute('''
    CREATE TABLE IF NOT EXISTS product_modifier_groups (
      id TEXT NOT NULL PRIMARY KEY,
      product_id TEXT NOT NULL,
      group_id TEXT NOT NULL,
      sort_order INTEGER NOT NULL
    )
  ''');
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_modifier_options_group_id ON modifier_options (group_id)',
  );
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_category_modifier_groups_catalog_value_id ON category_modifier_groups (catalog_value_id)',
  );
  await database.execute(
    'CREATE INDEX IF NOT EXISTS idx_product_modifier_groups_product_id ON product_modifier_groups (product_id)',
  );
});

/// v62 → v63: modifier quantity on the invoice-item modifiers table. The
/// column is NOT NULL DEFAULT 1 so every pre-quantity row (old invoices,
/// reprints) reads as one unit — the same default the domain model uses.
final migration62_63 = Migration(62, 63, (database) async {
  final tables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='invoice_item_modifiers'",
  );
  if (tables.isEmpty) return;
  final columns = await database.rawQuery('PRAGMA table_info(invoice_item_modifiers)');
  final names = columns.map((row) => row['name'] as String).toSet();
  if (!names.contains('quantity')) {
    await database.execute(
      'ALTER TABLE invoice_item_modifiers ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1',
    );
  }
});


final migration63_64 = Migration(63, 64, (database) async {
  // The payments table is only created by Floor's fresh-install schema —
  // no migration creates it — so a synthetic legacy fixture (or a device
  // whose schema predates the payments entity) has no table to alter.
  // An empty PRAGMA result means the table is absent: nothing to do.
  final columns = await database.rawQuery(
    'PRAGMA table_info(payments)',
  );
  if (columns.isEmpty) return;
  final names = columns.map((row) => row['name'] as String).toSet();
  if (!names.contains('reconciliation_sync_status')) {
    await database.execute(
      "ALTER TABLE payments ADD COLUMN reconciliation_sync_status TEXT NOT NULL DEFAULT 'synced'",
    );
  }
});

final migration64_65 = Migration(64, 65, (database) async {
  final columns = await database.rawQuery(
    'PRAGMA table_info(invoices)',
  );
  if (columns.isEmpty) return;
  final names = columns.map((row) => row['name'] as String).toSet();
  if (!names.contains('customer_name')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN customer_name TEXT',
    );
  }
  if (!names.contains('customer_tax_id')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN customer_tax_id TEXT',
    );
  }
});

/// v65 → v66: manual-override supervisor credential on payments. The typed
/// supervisor string moves OUT of reconciled_by_user_id (which keeps the real
/// operator on both the reconcile and override paths) into its own nullable
/// TEXT column — full parity with the backend's invoice_payments.
/// override_supervisor_ref (02cfd0ff): nullable, no default, no FK. Each
/// guard (table existence + column probe) keeps the migration safe to
/// re-run; old rows read back null, which is exactly the value normal
/// reconciliations carry.
final migration65_66 = Migration(65, 66, (database) async {
  final tables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='payments'",
  );
  if (tables.isEmpty) return;
  final columns = await database.rawQuery('PRAGMA table_info(payments)');
  final names = columns.map((row) => row['name'] as String).toSet();
  if (!names.contains('override_supervisor_ref')) {
    await database.execute(
      'ALTER TABLE payments ADD COLUMN override_supervisor_ref TEXT',
    );
  }
});

/// v66 → v67: per-line discount-origin breakdown on invoice_items. The
/// outbound sync payload is rebuilt from LOCAL rows at upload time
/// (getItemsByInvoiceId → toItemDomain → toSyncJson), so a breakdown that
/// only existed in memory at checkout would be lost for every offline-queued
/// sale. The discount-origin breakdown column is nullable TEXT JSON with no
/// default, mirroring inventory_snapshot_json; null = legacy/unknown. Each
/// guard (table existence + column probe) keeps the migration safe to
/// re-run; old rows read back null, which is exactly the legacy value.
final migration66_67 = Migration(66, 67, (database) async {
  final tables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='invoice_items'",
  );
  if (tables.isEmpty) return;
  final columns = await database.rawQuery('PRAGMA table_info(invoice_items)');
  final names = columns.map((row) => row['name'] as String).toSet();
  if (!names.contains('discount_origin_json')) {
    await database.execute(
      'ALTER TABLE invoice_items ADD COLUMN discount_origin_json TEXT',
    );
  }
});

/// Round-2 F-5b: the cashier's display name is SNAPSHOTTED on the shift at
/// open time, so the Z/X reports render the name as it was at the counter
/// instead of depending on a users-table lookup that silently failed on the
/// re-provisioned S23 ("Operador no disponible" on a shift whose cloud row
/// had the real cashier). Nullable on purpose: shifts opened before this
/// migration keep null (no backfill — the data was never recorded) and the
/// reports fall back to the existing id resolver.
final migration67_68 = Migration(67, 68, (database) async {
  final tables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='cashier_sessions'",
  );
  if (tables.isEmpty) return;
  final columns = await database.rawQuery('PRAGMA table_info(cashier_sessions)');
  final names = columns.map((row) => row['name'] as String).toSet();
  if (!names.contains('cashier_name')) {
    await database.execute(
      'ALTER TABLE cashier_sessions ADD COLUMN cashier_name TEXT',
    );
  }
});

/// Round-2 F-8d: credit notes used to store the GROSS negated as their
/// subtotal while regular sales store the subtotal NET of the discounts, so
/// the day summary (which sums both) never reconciled once a discounted
/// invoice was credited. The note's honest subtotal is the NET it reverses:
/// `subtotal = total - total_tax` by the same identity the sale path keeps.
/// Regular invoices are untouched (their subtotal is already net), and the
/// update is idempotent by construction.
final migration68_69 = Migration(68, 69, (database) async {
  final tables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='invoices'",
  );
  if (tables.isEmpty) return;
  await database.execute('''
    UPDATE invoices
    SET subtotal = total - total_tax
    WHERE type = 'creditNote'
      AND subtotal <> total - total_tax
  ''');
});

/// Name of the device-global, case-insensitive unique index on
/// `customers.customer_code` (tracker T2a). Declared once so the migration
/// and the fresh-install callback produce the identical definition.
const customerCodeUniqueIndexName =
    'idx_customers_customer_code_unique_nocase';

/// Ensures `customers.customer_code` exists and carries the device-global,
/// case-insensitive unique index. Declared once and reused by both the
/// 69->70 migration and the fresh-install [Callback] so a fresh Floor
/// `onCreate` install and a migrated database end with the exact same
/// schema (tracker T2a parity requirement). The index is partial: non-null
/// codes must be unique (case-insensitively), while legacy and unclassified
/// rows keep NULL and multiple NULLs remain allowed.
Future<void> ensureCustomerCodeSchema(sqflite.DatabaseExecutor database) async {
  await _addColumnIfMissing(
    database,
    'customers',
    'customer_code',
    'customer_code TEXT',
  );
  final table = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='customers'",
  );
  if (table.isEmpty) return;
  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS $customerCodeUniqueIndexName
    ON customers (customer_code COLLATE NOCASE)
    WHERE customer_code IS NOT NULL
  ''');
}

// --- T2b: database-enforced Loyalty ledger identity constraints (SQLite half) ---

/// Local ledger table carrying the V1 Loyalty identities (tracker T2b).
const loyaltyLedgerTableName = 'customer_point_transactions';

/// The four V1 identity indexes, named identically to the PostgreSQL
/// constraints so failure reports stay traceable across engines.
const loyaltyTxIdempotencyIndexName = 'uq_loyalty_tx_idempotency';
const loyaltyTxEarnIndexName = 'uq_loyalty_earn_ticket_program';
const loyaltyTxRedeemIndexName = 'uq_loyalty_redeem_ticket';
const loyaltyTxReversalIndexName = 'uq_loyalty_reversal_original';

/// Trigger names enforcing the V1 key semantics on every write.
const loyaltyTxTypeSemanticsInsertTriggerName =
    'trg_customer_point_transactions_type_semantics_insert';
const loyaltyTxTypeSemanticsUpdateTriggerName =
    'trg_customer_point_transactions_type_semantics_update';

/// One V1 ledger identity: the partial unique index name, its key columns and
/// the row predicate selecting the rows it covers. Declared once so the
/// 70->71 migration, the fresh-install callback and the drift guard all work
/// from a single authored definition.
class _LoyaltyLedgerIdentity {
  const _LoyaltyLedgerIdentity(this.indexName, this.keyColumns, this.predicate);

  final String indexName;
  final List<String> keyColumns;
  final String predicate;
}

/// Device-global adaptation of the arch §9.3 identities: the POS database is
/// device-bound and `customer_point_transactions` has no `tenant_id` (same
/// decision that scoped `customers.customer_code` locally in T2a), so the
/// tenant component of each PostgreSQL identity is carried by the device
/// itself. Predicates are case-insensitive because the SQLite textual forms
/// of `transaction_type` are the spec's uppercase 'EARN'/'REDEEM'/'REVERSAL'
/// while inbound cloud rows may carry the backend's lowercase enum forms.
/// Each type-scoped identity covers only rows that DECLARE that type; a row
/// whose `transaction_type` is NULL carries no V1 identity claim and is
/// covered by none of them (only the idempotency identity applies to it, and
/// only when it carries a key). No predicate references `legacy_imported`: it
/// grants no exemption, matching the PostgreSQL semantics landed in 5709931.
const _loyaltyLedgerIdentities = <_LoyaltyLedgerIdentity>[
  _LoyaltyLedgerIdentity(
    loyaltyTxIdempotencyIndexName,
    ['idempotency_key'],
    'idempotency_key IS NOT NULL',
  ),
  _LoyaltyLedgerIdentity(
    loyaltyTxEarnIndexName,
    ['ticket_id', 'loyalty_program_id'],
    "LOWER(transaction_type) = 'earn'",
  ),
  _LoyaltyLedgerIdentity(
    loyaltyTxRedeemIndexName,
    ['ticket_id'],
    "LOWER(transaction_type) = 'redeem'",
  ),
  _LoyaltyLedgerIdentity(
    loyaltyTxReversalIndexName,
    ['reversal_of_transaction_id'],
    "LOWER(transaction_type) = 'reversal'",
  ),
];

/// One §9.3 key-semantics rule with the WHERE clause selecting its offenders.
/// There is deliberately NO rule for `transaction_type IS NULL`: a NULL type
/// makes no V1 identity claim (legacy/transitional namespace), so it is
/// permitted on insert and update — this is what keeps the pre-V1 POS
/// earn/redeem write path, which persists `transaction_type` NULL, alive
/// after this upgrade.
class _LoyaltyShapeRule {
  const _LoyaltyShapeRule(this.kind, this.predicate, this.ruleText);

  final String kind;
  final String predicate;
  final String ruleText;
}

const _loyaltyLedgerShapeRules = <_LoyaltyShapeRule>[
  _LoyaltyShapeRule(
    'earn',
    "LOWER(transaction_type) = 'earn' AND "
        '(ticket_id IS NULL OR loyalty_program_id IS NULL)',
    'EARN requires non-null ticket_id and loyalty_program_id',
  ),
  _LoyaltyShapeRule(
    'redeem',
    "LOWER(transaction_type) = 'redeem' AND ticket_id IS NULL",
    'REDEEM requires non-null ticket_id',
  ),
  _LoyaltyShapeRule(
    'reversal',
    "LOWER(transaction_type) = 'reversal' AND "
        'reversal_of_transaction_id IS NULL',
    'REVERSAL requires non-null reversal_of_transaction_id',
  ),
  // --- Residual §9.3 shape clauses (follow-up #4, owner option A: enforce
  // the shipped-contract subset; the version/snapshot clauses stay deferred
  // because T4 legitimately writes reward-less REDEEM and snapshot-less
  // EARN rows) ---
  _LoyaltyShapeRule(
    'earn_units',
    "LOWER(transaction_type) = 'earn' AND (units IS NULL OR units <= 0)",
    'declared EARN requires units > 0',
  ),
  _LoyaltyShapeRule(
    'redeem_units',
    "LOWER(transaction_type) = 'redeem' AND (units IS NULL OR units >= 0)",
    'declared REDEEM requires units < 0',
  ),
  _LoyaltyShapeRule(
    'adjust_units',
    "LOWER(transaction_type) = 'adjust' AND (units IS NULL OR units = 0)",
    'declared ADJUST requires non-zero units',
  ),
  // A REVERSAL of a pre-V1 legacy row mirrors NULL units (the original had
  // no units); what it must never do is claim a zero delta.
  _LoyaltyShapeRule(
    'reversal_units',
    "LOWER(transaction_type) = 'reversal' AND units = 0",
    'declared REVERSAL requires non-zero units (NULL mirrors a legacy original)',
  ),
  _LoyaltyShapeRule(
    'declared_key',
    'transaction_type IS NOT NULL AND idempotency_key IS NULL',
    'a declared row requires a non-null idempotency_key',
  ),
  _LoyaltyShapeRule(
    'origin_domain',
    "origin IS NOT NULL AND LOWER(origin) NOT IN ('pos', 'cloud')",
    'origin, when present, is POS or CLOUD',
  ),
  // Follow-up #5: a declared type outside the §9.3 domain would evade every
  // shape rule above (none of them selects it) — reject it. The NULL legacy
  // namespace stays permitted.
  _LoyaltyShapeRule(
    'type_domain',
    "transaction_type IS NOT NULL AND LOWER(transaction_type) NOT IN "
        "('earn', 'redeem', 'adjust', 'reversal')",
    'a declared transaction_type is one of EARN/REDEEM/ADJUST/REVERSAL',
  ),
];

String _loyaltyIdentityIndexSql(_LoyaltyLedgerIdentity identity) =>
    'CREATE UNIQUE INDEX IF NOT EXISTS ${identity.indexName} '
    'ON $loyaltyLedgerTableName (${identity.keyColumns.join(', ')}) '
    'WHERE ${identity.predicate}';

String _loyaltyTypeSemanticsTriggerSql(String triggerName, String event) =>
    '''
    CREATE TRIGGER IF NOT EXISTS $triggerName
    BEFORE $event ON $loyaltyLedgerTableName
    FOR EACH ROW
    WHEN (
      (LOWER(NEW.transaction_type) = 'earn'
          AND (NEW.ticket_id IS NULL OR NEW.loyalty_program_id IS NULL))
      OR (LOWER(NEW.transaction_type) = 'redeem' AND NEW.ticket_id IS NULL)
      OR (LOWER(NEW.transaction_type) = 'reversal'
          AND NEW.reversal_of_transaction_id IS NULL)
      OR (LOWER(NEW.transaction_type) = 'earn'
          AND (NEW.units IS NULL OR NEW.units <= 0))
      OR (LOWER(NEW.transaction_type) = 'redeem'
          AND (NEW.units IS NULL OR NEW.units >= 0))
      OR (LOWER(NEW.transaction_type) = 'adjust'
          AND (NEW.units IS NULL OR NEW.units = 0))
      OR (LOWER(NEW.transaction_type) = 'reversal' AND NEW.units = 0)
      OR (NEW.transaction_type IS NOT NULL AND NEW.idempotency_key IS NULL)
      OR (NEW.origin IS NOT NULL
          AND LOWER(NEW.origin) NOT IN ('pos', 'cloud'))
      OR (NEW.transaction_type IS NOT NULL
          AND LOWER(NEW.transaction_type) NOT IN
              ('earn', 'redeem', 'adjust', 'reversal'))
    )
    BEGIN
      SELECT RAISE(ABORT,
        '${_loyaltyTypeSemanticsViolationMessage('row')}');
    END
  ''';

/// Readable rule text of the V1 key-semantics guard; [subject] reads "row"
/// inside the triggers.
String _loyaltyTypeSemanticsViolationMessage(String subject) =>
    'LOYALTY_LEDGER_TYPE_SEMANTICS_VIOLATION: $loyaltyLedgerTableName $subject '
    'violates the loyalty V1 key semantics (declared EARN needs ticket_id, '
    'loyalty_program_id and units > 0; declared REDEEM needs ticket_id and '
    'units < 0; declared ADJUST needs non-zero units; declared REVERSAL needs '
    'reversal_of_transaction_id and non-zero units; every declared row needs '
    'an idempotency_key; a declared type is one of EARN/REDEEM/ADJUST/'
    'REVERSAL; origin, when present, is POS or CLOUD; NULL '
    'transaction_type is the legacy/transitional namespace and stays '
    'permitted)';

/// Fails closed when any existing DECLARED-type row violates the §9.3 key
/// semantics, reporting one line per violated rule with counts and sample row
/// ids. Rows with NULL `transaction_type` are not violations: they make no V1
/// identity claim (see [_loyaltyLedgerShapeRules]).
Future<void> _assertLoyaltyTypeSemanticsHold(
  sqflite.DatabaseExecutor database,
) async {
  final violations = <String>[];
  for (final rule in _loyaltyLedgerShapeRules) {
    final rows = await database.rawQuery('''
      SELECT COUNT(*) AS occurrences,
             (SELECT GROUP_CONCAT(id) FROM (
                SELECT id FROM $loyaltyLedgerTableName
                 WHERE ${rule.predicate}
                 ORDER BY id LIMIT 10
              )) AS sample_ids
        FROM $loyaltyLedgerTableName
       WHERE ${rule.predicate}
    ''');
    final occurrences = rows.single['occurrences'] as int;
    if (occurrences == 0) continue;
    violations.add(
      '${rule.kind}: $occurrences row(s) — ${rule.ruleText}; '
      'sample row ids: ${rows.single['sample_ids']}',
    );
  }
  if (violations.isEmpty) return;
  throw StateError(
    '${_loyaltyTypeSemanticsViolationMessage('rows')}. ${violations.length} '
    'violated rule kind(s); offending rows are: ${violations.join('; ')}. '
    'Resolve these rows (complete their identity keys or re-classify them) '
    'before retrying; every declared row is covered — legacy_imported grants '
    'no exemption — and this migration will not delete, rewrite, or skip '
    'them.',
  );
}

/// Fails closed when pre-existing rows would violate one identity. SQLite
/// unique indexes treat NULL key parts as distinct exactly like PostgreSQL,
/// so NULL keyed rows are excluded from the scan; the shape guard makes NULL
/// identity keys impossible for EARN/REDEEM/REVERSAL rows once enforcement is
/// live. The scan never mutates rows.
Future<void> _assertNoLoyaltyIdentityConflicts(
  sqflite.DatabaseExecutor database,
  _LoyaltyLedgerIdentity identity,
) async {
  final keyList = identity.keyColumns.join(', ');
  final nullGuards =
      identity.keyColumns.map((column) => '$column IS NOT NULL').join(' AND ');
  final rows = await database.rawQuery('''
    WITH per_key AS (
      SELECT id, $keyList,
             COUNT(*) OVER (PARTITION BY $keyList) AS group_size
        FROM $loyaltyLedgerTableName
       WHERE ${identity.predicate} AND $nullGuards
    )
    SELECT
      (SELECT COUNT(*) FROM per_key WHERE group_size > 1) AS occurrences,
      (SELECT COUNT(*) FROM (
         SELECT DISTINCT $keyList FROM per_key WHERE group_size > 1
       )) AS offender_count,
      (SELECT GROUP_CONCAT(id) FROM (
         SELECT id FROM per_key WHERE group_size > 1 ORDER BY id LIMIT 10
       )) AS sample_ids
  ''');
  final occurrences = rows.single['occurrences'] as int;
  if (occurrences == 0) return;
  throw StateError(
    'LOYALTY_LEDGER_DUPLICATE_IDENTITY: cannot create ${identity.indexName} on '
    '$loyaltyLedgerTableName. ${rows.single['offender_count']} conflicting key '
    'group(s), $occurrences row(s) in conflict; sample row ids: '
    '${rows.single['sample_ids']}. Resolve these duplicate ledger rows '
    '(deduplicate or re-key them) before retrying; every row is covered by '
    'this identity — legacy_imported grants no exemption — and this migration '
    'will not delete, rewrite, or skip them.',
  );
}

/// Mirrors the PostgreSQL drift guard from 5709931: index names are
/// schema-unique in SQLite too, so a same-named index on another relation —
/// or on this table with any other definition — would make `IF NOT EXISTS`
/// silently no-op and leave the ledger without the identity.
Future<void> _assertLoyaltyIndexDefinitionMatches(
  sqflite.DatabaseExecutor database,
  _LoyaltyLedgerIdentity identity,
) async {
  final rows = await database.rawQuery(
    "SELECT tbl_name, sql FROM sqlite_master WHERE type='index' AND name=?",
    [identity.indexName],
  );
  if (rows.isEmpty) return;
  String normalize(String sql) =>
      sql.replaceAll(RegExp(r'\s+'), '').toLowerCase();
  final found = rows.first;
  final foundTable = found['tbl_name'] as String;
  final foundSql = (found['sql'] as String?) ?? '';
  if (foundTable == loyaltyLedgerTableName &&
      normalize(foundSql) == normalize(_loyaltyIdentityIndexSql(identity))) {
    return;
  }
  final where = foundTable == loyaltyLedgerTableName
      ? 'on $loyaltyLedgerTableName with a different definition'
      : "on relation '$foundTable'";
  throw StateError(
    'LOYALTY_LEDGER_INDEX_DRIFT: an index named ${identity.indexName} already '
    'exists $where; CREATE UNIQUE INDEX IF NOT EXISTS would silently no-op '
    'over it and leave $loyaltyLedgerTableName without this identity; drop or '
    'rename the drifted index first.',
  );
}

/// Ensures the V1 Loyalty ledger identities on `customer_point_transactions`
/// (tracker T2b, arch §5.3/§9.3): the four partial unique indexes plus a
/// trigger-based guard enforcing the §9.3 key semantics. Declared once and
/// reused by both the 70->71 migration and the fresh-install [Callback] so a
/// fresh Floor `onCreate` install and a migrated database end with the exact
/// same definitions (same parity pattern as `ensureCustomerCodeSchema`).
///
/// Shape-guard scoping (T2b production regression fix): the guard applies
/// ONLY to rows that DECLARE a V1 ledger type (`earn`, `redeem`, or
/// `reversal`). A row whose `transaction_type` is NULL is the
/// legacy/transitional namespace, not a V1 identity claim, so there is
/// nothing for it to evade and it stays permitted on insert and update; the
/// fail-closed upgrade scan likewise ignores it. This is not an evasion hole
/// for V1: V1 writers MUST set `transaction_type` (a V1 ledger movement is
/// defined by its declared type), and the identities themselves are partial
/// on the declared type, so a NULL-typed row is by definition outside the V1
/// namespace, carries no V1 identity semantics, and is consumed only as
/// legacy ledger history. A V1 row cannot dodge its key requirements without
/// renouncing its own type. `legacy_imported` grants no exemption anywhere.
///
/// Mechanism choice, per the T2b contract: SQLite cannot
/// `ALTER TABLE ADD CONSTRAINT`, and a CHECK would require the 12-step table
/// rebuild, which copies (rewrites) every ledger row — forbidden by the
/// fail-closed "never delete or rewrite ledger rows" rule — and would diverge
/// from the Floor-generated `onCreate` table (entities cannot declare
/// CHECKs), breaking fresh/migrated parity. The shape rule is therefore
/// enforced by BEFORE INSERT/UPDATE triggers; the tradeoff is that a trigger
/// lives outside the table DDL (it can be dropped independently and does not
/// show in `PRAGMA table_info`), which the drift-guarded indexes and this
/// single shared definition compensate for. Triggers are dropped and
/// recreated so a drifted same-named trigger is normalized on re-runs.
///
/// Fail-closed upgrade: before any DDL, existing rows that would violate an
/// identity or the key semantics abort with a readable report naming the
/// violated rule, offending counts and sample row ids. Ledger rows are never
/// deleted, rewritten, or skipped.
Future<void> ensureLoyaltyLedgerIdentitySchema(
  sqflite.DatabaseExecutor database,
) async {
  final table = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
    [loyaltyLedgerTableName],
  );
  if (table.isEmpty) return;
  await _assertLoyaltyTypeSemanticsHold(database);
  for (final identity in _loyaltyLedgerIdentities) {
    await _assertNoLoyaltyIdentityConflicts(database, identity);
    await _assertLoyaltyIndexDefinitionMatches(database, identity);
    await database.execute(_loyaltyIdentityIndexSql(identity));
  }
  for (final entry in {
    loyaltyTxTypeSemanticsInsertTriggerName: 'INSERT',
    loyaltyTxTypeSemanticsUpdateTriggerName: 'UPDATE',
  }.entries) {
    await database.execute('DROP TRIGGER IF EXISTS ${entry.key}');
    await database.execute(
      _loyaltyTypeSemanticsTriggerSql(entry.key, entry.value),
    );
  }
}

final migration69_70 = Migration(69, 70, (database) async {
  await ensureCustomerCodeSchema(database);
});

final migration70_71 = Migration(70, 71, (database) async {
  await ensureLoyaltyLedgerIdentitySchema(database);
});

/// Ledger cloud sender (arch §13.4): the durable per-row outbound sequence
/// the LOYALTY_LEDGER flow requires. Allocated once before the first send
/// and persisted on the append-only row, so a crash between allocation and
/// send replays the identical record (backend DUPLICATE) and no gap can be
/// minted. NULL = the row was never offered for sync.
final migration71_72 = Migration(71, 72, (database) async {
  await database.execute(
    'ALTER TABLE customer_point_transactions ADD COLUMN source_sequence INTEGER',
  );
});

/// Batch 3: Product image support. Adds nullable `image_url TEXT` to the
/// local SQLite `products` table so products can carry client-optimized WebP
/// thumbnails offline.
final migration72_73 = Migration(72, 73, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(products)');
  final hasImageUrl = columns.any(
    (column) => column['name'] == 'image_url',
  );
  if (!hasImageUrl) {
    await database.execute('ALTER TABLE products ADD COLUMN image_url TEXT');
  }
});

/// Convenio comercial: la promoción puede estar atada a un cliente/empresa.
/// Sin `target_customer_id` el engine del POS no puede aplicar el descuento a
/// la venta correcta, y sin `code`/`restriction_type`/`used_count` se pierde
/// la trazabilidad del acuerdo en el dispositivo offline.
final migration73_74 = Migration(73, 74, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(promotions)');
  // Legacy fixtures can predate the table entirely (the `promotions` mirror
  // arrived later); onCreate creates it with every column, so there is
  // nothing to alter. PRAGMA returns no rows for a missing table.
  if (columns.isEmpty) {
    return;
  }
  final existing = columns.map((column) => column['name']).toSet();
  if (!existing.contains('target_customer_id')) {
    await database.execute(
      'ALTER TABLE promotions ADD COLUMN target_customer_id TEXT',
    );
  }
  if (!existing.contains('code')) {
    await database.execute('ALTER TABLE promotions ADD COLUMN code TEXT');
  }
  if (!existing.contains('restriction_type')) {
    await database.execute(
      'ALTER TABLE promotions ADD COLUMN restriction_type TEXT',
    );
  }
  if (!existing.contains('used_count')) {
    await database.execute(
      'ALTER TABLE promotions ADD COLUMN used_count INTEGER NOT NULL DEFAULT 0',
    );
  }
});

final migration74_75 = Migration(74, 75, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(customers)');
  // A fresh install creates the table with the column via onCreate; legacy
  // fixtures may predate it. PRAGMA returns no rows for a missing table.
  if (columns.isEmpty) {
    return;
  }
  final existing = columns.map((column) => column['name']).toSet();
  if (!existing.contains('customer_type')) {
    await database.execute(
      'ALTER TABLE customers ADD COLUMN customer_type TEXT',
    );
  }
});

/// Issue #957: activation evidence contract stamped by the backend on the
/// attempt (1 = legacy invoice-based, 2 = invoice-free). Legacy rows keep 1.
final migration75_76 = Migration(75, 76, (database) async {
  final columns = await database.rawQuery(
    'PRAGMA table_info(activation_attempts_local)',
  );
  if (columns.isEmpty) {
    return;
  }
  final existing = columns.map((column) => column['name']).toSet();
  if (!existing.contains('contract_version')) {
    await database.execute(
      'ALTER TABLE activation_attempts_local '
      'ADD COLUMN contract_version INTEGER NOT NULL DEFAULT 1',
    );
  }
});

/// R21 / S18 — the projection stored recipe components that reference a
/// PRODUCT id (a SUB_RECIPE component) but the table's composite FK on
/// `insumo_id` → `authority_insumos` rejected every such insert, so a
/// multi-level recipe could never hydrate locally (the hydrator fails
/// mid-loop and leaves the version partially loaded, the #519 bug class).
///
/// SQLite cannot drop a constraint in place, so the table is rebuilt without
/// the insumo FK. Everything else is byte-identical: rows, the unique
/// (tenant, version, ordinal) index and the immutability triggers (dropped
/// with the old table, recreated after the rename). `version_id` keeps its
/// FK — a component still hangs off exactly one recipe version.
final migration76_77 = Migration(76, 77, (database) async {
  await database.execute('''
    CREATE TABLE authority_recipe_version_components_new (
      tenant_id TEXT NOT NULL,
      id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      insumo_id TEXT NOT NULL,
      gross_quantity REAL NOT NULL,
      technical_shrink_pct REAL NOT NULL,
      ingredient_type TEXT NOT NULL,
      component_name TEXT NOT NULL,
      component_uom TEXT,
      reference_version_id TEXT,
      PRIMARY KEY (tenant_id, id),
      FOREIGN KEY (tenant_id, version_id) REFERENCES authority_recipe_versions (tenant_id, id) ON DELETE CASCADE
    )
  ''');

  await database.execute('''
    INSERT INTO authority_recipe_version_components_new (
      tenant_id,
      id,
      version_id,
      ordinal,
      insumo_id,
      gross_quantity,
      technical_shrink_pct,
      ingredient_type,
      component_name,
      component_uom,
      reference_version_id
    )
    SELECT
      tenant_id,
      id,
      version_id,
      ordinal,
      insumo_id,
      gross_quantity,
      technical_shrink_pct,
      ingredient_type,
      component_name,
      component_uom,
      reference_version_id
    FROM authority_recipe_version_components
  ''');

  await database.execute('DROP TABLE authority_recipe_version_components');
  await database.execute(
    'ALTER TABLE authority_recipe_version_components_new '
    'RENAME TO authority_recipe_version_components',
  );

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS
      index_authority_recipe_version_components_tenant_id_version_id_ordinal
    ON authority_recipe_version_components (tenant_id, version_id, ordinal)
  ''');

  await _createAuthorityImmutabilityTriggers(database);
});

/// R23: Negative stock policy persistence. Adds `negative_stock_policy TEXT NOT NULL DEFAULT 'RESTRICT'`
/// to both `authority_insumos` and `insumos` tables.
final migration77_78 = Migration(77, 78, (database) async {
  final authorityColumns = await database.rawQuery('PRAGMA table_info(authority_insumos)');
  final hasAuthorityPolicy = authorityColumns.any(
    (column) => column['name'] == 'negative_stock_policy',
  );
  // A legacy database may predate the table entirely; onCreate creates it
  // with every column, so there is nothing to alter. PRAGMA returns no rows
  // for a missing table.
  if (authorityColumns.isNotEmpty && !hasAuthorityPolicy) {
    await database.execute(
      "ALTER TABLE authority_insumos ADD COLUMN negative_stock_policy TEXT NOT NULL DEFAULT 'RESTRICT'",
    );
  }

  final insumoColumns = await database.rawQuery('PRAGMA table_info(insumos)');
  final hasInsumoPolicy = insumoColumns.any(
    (column) => column['name'] == 'negative_stock_policy',
  );
  if (insumoColumns.isNotEmpty && !hasInsumoPolicy) {
    await database.execute(
      "ALTER TABLE insumos ADD COLUMN negative_stock_policy TEXT NOT NULL DEFAULT 'RESTRICT'",
    );
  }
});

/// R28: the modifier option's optional INVENTORY effect, mirrored locally
/// so the terminal can resolve the demand of a line (M3) and the sale can
/// carry the deviation (M2).
///
/// The columns are nullable and default to the price-only behaviour, so a
/// terminal that receives a catalogue WITHOUT the effect (an older backend)
/// keeps behaving exactly as before: every option reads as 'NONE' and the
/// stock is not touched.
final migration78_79 = Migration(78, 79, (database) async {
  final optionColumns = await database.rawQuery(
    'PRAGMA table_info(modifier_options)',
  );
  final hasEffect = optionColumns.any(
    (column) => column['name'] == 'inventory_effect',
  );
  // A legacy database may predate the table; onCreate creates it complete.
  if (optionColumns.isNotEmpty && !hasEffect) {
    await database.execute(
      "ALTER TABLE modifier_options ADD COLUMN inventory_effect TEXT NOT NULL DEFAULT 'NONE'",
    );
    await database.execute(
      'ALTER TABLE modifier_options ADD COLUMN effect_insumo_id TEXT',
    );
    await database.execute(
      'ALTER TABLE modifier_options ADD COLUMN effect_target_insumo_id TEXT',
    );
    await database.execute(
      'ALTER TABLE modifier_options ADD COLUMN effect_quantity REAL',
    );
    await database.execute(
      'ALTER TABLE modifier_options ADD COLUMN effect_factor REAL',
    );
  }

  // R28: the invoice line's DEVIATION RECORD. The local row used to keep
  // only the modifier's NAME, so after the sale neither the terminal nor
  // the cloud could tell WHICH option was sold. The option and group ids
  // are kept instead of a fresh UUID.
  final itemModifierColumns = await database.rawQuery(
    'PRAGMA table_info(invoice_item_modifiers)',
  );
  final hasOptionId = itemModifierColumns.any(
    (column) => column['name'] == 'option_id',
  );
  if (itemModifierColumns.isNotEmpty && !hasOptionId) {
    await database.execute(
      'ALTER TABLE invoice_item_modifiers ADD COLUMN option_id TEXT',
    );
    await database.execute(
      'ALTER TABLE invoice_item_modifiers ADD COLUMN group_id TEXT',
    );
    await database.execute(
      'ALTER TABLE invoice_item_modifiers ADD COLUMN inventory_effect TEXT',
    );
    await database.execute(
      'ALTER TABLE invoice_item_modifiers ADD COLUMN effect_insumo_id TEXT',
    );
    await database.execute(
      'ALTER TABLE invoice_item_modifiers ADD COLUMN effect_target_insumo_id TEXT',
    );
    await database.execute(
      'ALTER TABLE invoice_item_modifiers ADD COLUMN effect_quantity REAL',
    );
    await database.execute(
      'ALTER TABLE invoice_item_modifiers ADD COLUMN effect_factor REAL',
    );
  }
});

/// R28 (M4.1): the authority insumo's ACTIVE state travels with it, so a
/// deactivated insumo is not offered as stock to the terminal (an effect
/// that points at one must not apply — the SOHO guarantee, D6).
///
/// The entity grew the `isActive` column, but no migration carried it: a
/// terminal already at schema 76 therefore kept the old table shape and
/// EVERY insert into `authority_insumos` failed with
/// "table authority_insumos has no column named isActive" — the whole
/// authority projection stayed empty, so the terminal resolved neither the
/// recipe components nor the insumo names, and the inventory effect of a
/// line could not be resolved at all. A fresh install hid the defect
/// (Floor creates the table from the entity); only an upgrade exposed it.
///
/// The column is NOT NULL with a default of 1, matching the entity default:
/// an existing row that predates the state is treated as active, and the
/// next delta re-delivers the real state for it.
final migration79_80 = Migration(79, 80, (database) async {
  final authorityColumns = await database.rawQuery(
    'PRAGMA table_info(authority_insumos)',
  );
  final hasIsActive = authorityColumns.any(
    (column) => column['name'] == 'isActive',
  );
  if (authorityColumns.isNotEmpty && !hasIsActive) {
    await database.execute(
      "ALTER TABLE authority_insumos ADD COLUMN isActive INTEGER NOT NULL DEFAULT 1",
    );
  }
});

/// ME-04 (Unidad 3): the line's TRUTH about its inventory effect travels
/// with it, so a sold extra whose effect did not touch the stock is
/// reconcilable in the cloud and not only visible at the register.
///
/// Every column is NULLABLE and additive: a line written before this
/// migration (and a price-only line) keeps its exact shape, and the cloud
/// reads the absence as "this terminal says nothing about the effect".
final migration80_81 = Migration(80, 81, (database) async {
  final columns = await database.rawQuery(
    'PRAGMA table_info(invoice_item_modifiers)',
  );
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  const additions = <String, String>{
    'effect_status': 'TEXT',
    'effect_skip_reason': 'TEXT',
    'effect_quantity_source': 'TEXT',
    'effect_authorized_by': 'TEXT',
    'effect_authorization_method': 'TEXT',
    'effect_authorization_reason': 'TEXT',
  };
  for (final entry in additions.entries) {
    if (existing.contains(entry.key)) continue;
    await database.execute(
      'ALTER TABLE invoice_item_modifiers ADD COLUMN ${entry.key} ${entry.value}',
    );
  }
});

/// FD-01 (Unidad 3): what the CLOUD declared about each sale's inventory.
///
/// A separate column from `inventory_outcome` on purpose: the local outcome
/// is what THIS terminal computed (the enrichment warning counts it), and
/// this one is what the cloud declared after applying the sale
/// ('APPLIED_WITH_DIVERGENCE' ⇒ part of the stock was not backed and the
/// difference waits to be reconciled in the backoffice). One column for the
/// two truths would erase one of them.
///
/// NULLABLE and additive: a sale written before this migration (and a sale
/// the cloud accepted without a difference) keeps its exact shape, and the
/// absence reads as "the cloud said nothing".
final migration81_82 = Migration(81, 82, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(invoices)');
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('cloud_inventory_outcome')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN cloud_inventory_outcome TEXT',
    );
  }
});

/// FD-02: the LOT availability of each insumo (the sum of the remaining
/// stock of its lots) and whether it is managed by lots at all.
///
/// The terminal decides what it can sell and the cloud decides what it can
/// record; they were reading different numbers (the aggregate here, the
/// lots there). These two columns are what makes them read the SAME one.
///
/// NULLABLE and additive: an insumo written before this migration (and one
/// the cloud has not published yet) keeps its exact shape, and the absence
/// reads as "no lot information" — the terminal then keeps using the
/// aggregate, exactly as before.
final migration82_83 = Migration(82, 83, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(insumos)');
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('lot_available_stock')) {
    await database.execute(
      'ALTER TABLE insumos ADD COLUMN lot_available_stock REAL',
    );
  }
  if (!existing.contains('is_batch_managed')) {
    await database.execute(
      'ALTER TABLE insumos ADD COLUMN is_batch_managed INTEGER NOT NULL DEFAULT 0',
    );
  }
});

/// A-01: count lines declare whether their insumo is managed by lots, so
/// the terminal knows when an observation needs a lot without having to
/// re-fetch the insumo.
final migration83_84 = Migration(83, 84, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(count_lines)');
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('is_batch_managed')) {
    await database.execute(
      'ALTER TABLE count_lines ADD COLUMN is_batch_managed INTEGER NOT NULL DEFAULT 0',
    );
  }
});

/// #539 S4 (DT 09-2007 1.7/1.8): persist fiscal payment condition
/// ('CONTADO' | 'CREDITO') on invoices so every ticket states its condition.
final migration84_85 = Migration(84, 85, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(invoices)');
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('payment_condition')) {
    await database.execute(
      "ALTER TABLE invoices ADD COLUMN payment_condition TEXT NOT NULL DEFAULT 'CONTADO'",
    );
  }
});

/// #539 S3 (DT 09-2007 3.3.a/3.3.b): persist manual contingency invoice
/// cross-reference fields on invoices for outage back-entry.
final migration85_86 = Migration(85, 86, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(invoices)');
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('contingency_manual_series')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN contingency_manual_series TEXT',
    );
  }
  if (!existing.contains('contingency_manual_number')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN contingency_manual_number TEXT',
    );
  }
  if (!existing.contains('contingency_manual_issued_at')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN contingency_manual_issued_at TEXT',
    );
  }
});
/// Issue #946: códigos portadores canjeados en la venta. Aditiva y nullable:
/// las ventas anteriores quedan con NULL (no canjearon ningún código).
final migration86_87 = Migration(86, 87, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(invoices)');
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('applied_promotion_codes')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN applied_promotion_codes TEXT',
    );
  }
});
/// Issue #947: cupo máximo de usos del convenio. Aditiva y nullable: una
/// promoción anterior no fijaba cupo (null = ilimitado, el comportamiento
/// idéntico al actual), así que nada se backfilla.
final migration87_88 = Migration(87, 88, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(promotions)');
  // Legacy fixtures pueden preceder la tabla `promotions` completa; onCreate
  // la crea con todas las columnas. PRAGMA no devuelve filas si falta.
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('max_uses')) {
    await database.execute(
      'ALTER TABLE promotions ADD COLUMN max_uses INTEGER NULL',
    );
  }
});

final migration88_89 = Migration(88, 89, (database) async {
  // Issue #1132 (opción B): el payload de sync se construye desde filas
  // SQLite, así que los ids de las promociones aplicadas no-bearer deben
  // persistirse en la factura. Columna aditiva y nullable: las ventas
  // históricas no se rellenan porque no llevaron ids (misma política que
  // shift_id / applied_promotion_codes — los hechos fiscales no se fabrican).
  final columns = await database.rawQuery('PRAGMA table_info(invoices)');
  // Legacy fixtures pueden preceder la tabla `invoices` completa; onCreate
  // la crea con todas las columnas. PRAGMA no devuelve filas si falta.
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('applied_promotion_ids')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN applied_promotion_ids TEXT NULL',
    );
  }
});

final migration89_90 = Migration(89, 90, (database) async {
  // Issue #1136 (S8/T5): el espejo local de la promoción necesita la
  // ventana del cupo (`max_uses_period` + inicio de ventana) para evaluar
  // el conteo DENTRO de la ventana vigente con la MISMA fórmula del gate
  // del backend (D7, America/Managua). Columnas aditivas y nullable: las
  // filas históricas quedan acumuladas (D3), ningún dato se reescribe.
  final columns = await database.rawQuery('PRAGMA table_info(promotions)');
  // Legacy fixtures pueden preceder la tabla `promotions` completa; onCreate
  // la crea con todas las columnas. PRAGMA no devuelve filas si falta.
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('max_uses_period')) {
    await database.execute(
      'ALTER TABLE promotions ADD COLUMN max_uses_period TEXT NULL',
    );
  }
  if (!existing.contains('max_uses_window_started_at')) {
    await database.execute(
      'ALTER TABLE promotions ADD COLUMN max_uses_window_started_at TEXT NULL',
    );
  }
});
/// Issue #949 (S5): trazabilidad por línea de QUÉ promoción produjo la
/// porción positiva de descuento `promotion` de la línea. Columna aditiva y
/// nullable: las líneas históricas quedan sin atribución (null = nunca se
/// fabrica un id), ningún dato fiscal se reescribe.
final migration90_91 = Migration(90, 91, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(invoice_items)');
  // Legacy fixtures pueden preceder la tabla `invoice_items` completa;
  // onCreate la crea con todas las columnas. PRAGMA no devuelve filas si
  // falta.
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('promotion_id')) {
    await database.execute(
      'ALTER TABLE invoice_items ADD COLUMN promotion_id TEXT NULL',
    );
  }
});
/// Issue #954: snapshot del bloque LEALTAD impreso en la primera emisión.
/// Columna aditiva y nullable: las facturas emitidas antes del snapshot
/// quedan con NULL y su reimpresión sigue omitiendo el bloque (nunca se
/// recalcula un saldo histórico con el saldo ACTUAL del cliente).
final migration91_92 = Migration(91, 92, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(invoices)');
  // Legacy fixtures pueden preceder la tabla `invoices` completa; onCreate
  // la crea con todas las columnas. PRAGMA no devuelve filas si falta.
  if (columns.isEmpty) {
    return;
  }
  final existing = columns
      .map((column) => column['name'] as String?)
      .whereType<String>()
      .toSet();
  if (!existing.contains('loyalty_feedback_json')) {
    await database.execute(
      'ALTER TABLE invoices ADD COLUMN loyalty_feedback_json TEXT NULL',
    );
  }
});

/// Issue #924 (T4/D13): el registro LOCAL del vale en la factura y el outbox
/// durable de confirmaciones.
///
/// - `invoices` gana `voucher_code` / `voucher_id` / `voucher_redemption_id`
///   (aditivas y nullable: las facturas históricas quedan NULL — un hecho
///   fiscal nunca se fabrica). LOCAL-ONLY: nunca viajan en el payload de
///   sync; el backend recibe la confirmación por POST /vouchers/confirm.
/// - `voucher_confirm_outbox`: cola durable (una fila por factura, índice
///   único) que reintenta POST /vouchers/confirm tras una caída de red
///   inmediatamente posterior al commit (idempotente por factura en el
///   backend). Una venta abortada nunca encola.
final migration92_93 = Migration(92, 93, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(invoices)');
  // Legacy fixtures pueden preceder la tabla `invoices` completa; onCreate
  // la crea con todas las columnas. PRAGMA no devuelve filas si falta.
  if (columns.isNotEmpty) {
    final existing = columns
        .map((column) => column['name'] as String?)
        .whereType<String>()
        .toSet();
    for (final column in const [
      'voucher_code',
      'voucher_id',
      'voucher_redemption_id',
    ]) {
      if (!existing.contains(column)) {
        await database.execute(
          'ALTER TABLE invoices ADD COLUMN $column TEXT NULL',
        );
      }
    }
  }

  await database.execute('''
    CREATE TABLE IF NOT EXISTS voucher_confirm_outbox (
      id TEXT NOT NULL PRIMARY KEY,
      voucher_id TEXT NOT NULL,
      voucher_code TEXT,
      voucher_redemption_id TEXT,
      invoice_id TEXT NOT NULL,
      terminal_id TEXT,
      created_at INTEGER NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0
    )
  ''');
  await database.execute(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_voucher_confirm_outbox_invoice '
    'ON voucher_confirm_outbox (invoice_id)',
  );
});

/// Issue #492 (T3/S7): forensic alert lifecycle projection columns + durable
/// append-only OHAC lifecycle outbox.
final migration93_94 = Migration(93, 94, (database) async {
  final cols = await database.rawQuery('PRAGMA table_info(forensic_alerts)');
  final existing = cols.map((row) => row['name'] as String).toSet();
  if (existing.isNotEmpty) {
    final additions = <String, String>{
      'acknowledged_at': 'TEXT',
      'acknowledged_note': 'TEXT',
      'resolved_at': 'TEXT',
      'resolved_note': 'TEXT',
      'last_lifecycle_event_id': 'TEXT',
      'source_change_seq': 'TEXT',
    };
    for (final entry in additions.entries) {
      if (!existing.contains(entry.key)) {
        await database.execute(
          'ALTER TABLE forensic_alerts ADD COLUMN ${entry.key} ${entry.value}',
        );
      }
    }
  }

  await database.execute('''
    CREATE TABLE IF NOT EXISTS forensic_alert_lifecycle_outbox (
      id TEXT NOT NULL PRIMARY KEY,
      idempotency_key TEXT NOT NULL,
      alert_id TEXT NOT NULL,
      requested_transition TEXT NOT NULL,
      normalized_note TEXT NOT NULL,
      pos_acted_at TEXT NOT NULL,
      local_monotonic_seq INTEGER NOT NULL,
      operator_user_id TEXT NOT NULL,
      authorizer_user_id TEXT NOT NULL,
      source_alert_version TEXT NOT NULL,
      operation_digest TEXT NOT NULL,
      assertion_id TEXT NOT NULL,
      local_authorization_sequence INTEGER NOT NULL,
      assertion_json TEXT NOT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      next_retry_at INTEGER,
      last_reason_code TEXT,
      receipt_outcome TEXT,
      acceptance_seq TEXT,
      created_at INTEGER NOT NULL
    )
  ''');
  await database.execute(
    'CREATE UNIQUE INDEX IF NOT EXISTS index_forensic_alert_lifecycle_outbox_idempotency_key '
    'ON forensic_alert_lifecycle_outbox (idempotency_key)',
  );
  await database.execute(
    'CREATE INDEX IF NOT EXISTS index_forensic_alert_lifecycle_outbox_delivery_status_local_monotonic_seq '
    'ON forensic_alert_lifecycle_outbox (delivery_status, local_monotonic_seq)',
  );
  await database.execute(
    'CREATE INDEX IF NOT EXISTS index_forensic_alert_lifecycle_outbox_alert_id_delivery_status '
    'ON forensic_alert_lifecycle_outbox (alert_id, delivery_status)',
  );
});

/// Batch 3B (P2-9): track POS→cloud sync state on locally authored suppliers.
final migration94_95 = Migration(94, 95, (database) async {
  final cols = await database.rawQuery('PRAGMA table_info(suppliers)');
  final existing = cols.map((row) => row['name'] as String).toSet();
  if (existing.isNotEmpty && !existing.contains('sync_status')) {
    await database.execute(
      "ALTER TABLE suppliers ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'pending'",
    );
  }
});

/// Batch 3C (P2-9): persist purchase_uom and conversion_factor on insumos
/// so POS reflects cloud packaging/UoM conversions (e.g. caja -> 24 unidad,
/// lb -> 454 g, lb -> ml with density).
final migration95_96 = Migration(95, 96, (database) async {
  final cols = await database.rawQuery('PRAGMA table_info(insumos)');
  final existing = cols.map((row) => row['name'] as String).toSet();
  if (existing.isEmpty) return;
  if (!existing.contains('purchase_uom')) {
    await database.execute('ALTER TABLE insumos ADD COLUMN purchase_uom TEXT');
  }
  if (!existing.contains('conversion_factor')) {
    await database.execute(
      'ALTER TABLE insumos ADD COLUMN conversion_factor REAL NOT NULL DEFAULT 1.0',
    );
  }
});

final allMigrations = [
  migration10_11,
  migration11_12,
  migration12_13,
  migration13_14,
  migration14_15,
  migration15_16,
  migration16_17,
  migration17_18,
  migration18_19,
  migration19_20,
  migration20_21,
  migration21_22,
  migration22_23,
  migration23_24,
  migration24_25,
  migration25_26,
  migration26_27,
  migration27_28,
  migration28_29,
  migration29_30,
  migration30_31,
  migration31_32,
  migration32_33,
  migration33_34,
  migration34_35,
  migration35_36,
  migration36_37,
  migration37_38,
  migration38_39,
  migration39_40,
  migration40_41,
  migration41_42,
  migration42_43,
  migration43_44,
  migration44_45,
  migration45_46,
  migration46_47,
  migration47_48,
  migration48_49,
  migration49_50,
  migration50_51,
  migration51_52,
  migration52_53,
  migration53_54,
  migration54_55,
  migration55_56,
  migration56_57,
  migration57_58,
  migration58_59,
  migration59_60,
  migration60_61,
  migration61_62,
  migration62_63,
  migration63_64,
  migration64_65,
  migration65_66,
  migration66_67,
  migration67_68,
  migration68_69,
  migration69_70,
  migration70_71,
  migration71_72,
  migration72_73,
  migration73_74,
  migration74_75,
  migration75_76,
  migration76_77,
  migration77_78,
  migration78_79,
  migration79_80,
  migration80_81,
  migration81_82,
  migration82_83,
  migration83_84,
  migration84_85,
  migration85_86,
  migration86_87,
  migration87_88,
  migration88_89,
  migration89_90,
  migration90_91,
  migration91_92,
  migration92_93,
  migration93_94,
  migration94_95,
  migration95_96,
];

/// B2e D-3 — reconciliation of rows invented at 15% by the old fail-open
/// application-layer default.
///
/// Historical note: SQLite cannot ALTER COLUMN DEFAULT, so the schema-level
/// `tax_rate REAL NOT NULL` columns carry no invented default; the old 0.15
/// lived in the Dart constructors/mappers. Devices provisioned while that
/// default was active may hold product/invoice-item rows written at 15% even
/// though the operator never chose a rate.
///
/// The reconciliation is deliberately CONDITIONAL: only where the device's
/// persisted regime (`local_configs` key `tax_regime`) is CUOTA_FIJA can a
/// 15% rate be known-wrong for every receipt the terminal prints, so only
/// there are 0.15 rows rewritten to 0.0. Under REGIMEN_GENERAL a 0.15 row may
/// be a legitimately configured rate and is left untouched. When the regime
/// is unknown (missing key or table) the migration is a strict no-op —
/// fail-closed, never an unconditional rewrite.
///
/// Historical amounts (`invoice_items.tax_amount`, `total`, invoice totals)
/// are intentionally NOT recomputed: they are the historical record of what
/// the sale captured and DGI norms forbid rewriting issued documents; the
/// receipt/report layers already derive the displayed IVA from the regime.
final migration55_56 = Migration(55, 56, (database) async {
  final configsTable = await database.rawQuery(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'local_configs'",
  );
  if (configsTable.isEmpty) return;

  final regimeRows = await database.query(
    'local_configs',
    columns: ['value'],
    where: 'key = ?',
    whereArgs: ['tax_regime'],
    limit: 1,
  );
  final regime = regimeRows.isEmpty
      ? ''
      : ((regimeRows.single['value'] as String?) ?? '').trim();
  if (regime != 'CUOTA_FIJA') return;

  final productsTable = await database.rawQuery(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'products'",
  );
  if (productsTable.isNotEmpty) {
    await database.execute(
      'UPDATE products SET tax_rate = 0.0 WHERE tax_rate = 0.15',
    );
  }

  final itemsTable = await database.rawQuery(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'invoice_items'",
  );
  if (itemsTable.isNotEmpty) {
    await database.execute(
      'UPDATE invoice_items SET original_tax_rate = 0.0 '
      'WHERE original_tax_rate = 0.15',
    );
    await database.execute(
      'UPDATE invoice_items SET applied_tax_rate = 0.0 '
      'WHERE applied_tax_rate = 0.15',
    );
  }
});

/// Catalog mapping identity is additive: historical products remain usable.
final migration47_48 = Migration(47, 48, (database) async {
  final columns = await database.rawQuery('PRAGMA table_info(products)');
  final names = columns.map((column) => column['name'] as String).toSet();
  if (!names.contains('product_type')) {
    await database.execute(
      "ALTER TABLE products ADD COLUMN product_type TEXT NOT NULL DEFAULT 'SIMPLE'",
    );
  }
  if (!names.contains('mapping_version_id')) {
    await database.execute(
      'ALTER TABLE products ADD COLUMN mapping_version_id TEXT',
    );
  }
  if (!names.contains('insumo_id')) {
    await database.execute('ALTER TABLE products ADD COLUMN insumo_id TEXT');
  }
});

final migration48_49 = Migration(48, 49, (database) async {
  Future<void> add(String table, String column) async {
    final columns = await database.rawQuery('PRAGMA table_info($table)');
    if (columns.isNotEmpty &&
        !columns.any((row) => row['name'] == column.split(' ').first)) {
      await database.execute('ALTER TABLE $table ADD COLUMN $column');
    }
  }

  await add('invoices', 'inventory_policy_version TEXT');
  await add('invoices', 'inventory_outcome TEXT');
  await add('invoices', 'inventory_outcome_reason TEXT');
  await add('invoice_items', 'inventory_snapshot_version TEXT');
  await add('invoice_items', 'inventory_snapshot_json TEXT');
});

final migration49_50 = Migration(49, 50, (database) async {
  await database.execute('''
    CREATE TABLE IF NOT EXISTS authority_insumos (
      tenant_id TEXT NOT NULL,
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      uom TEXT NOT NULL,
      PRIMARY KEY (tenant_id, id)
    )
  ''');

  await database.execute('''
    CREATE TABLE IF NOT EXISTS authority_recipe_versions (
      tenant_id TEXT NOT NULL,
      id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      is_active INTEGER NOT NULL,
      publication_state TEXT NOT NULL,
      effective_from TEXT NOT NULL,
      effective_until TEXT,
      yield_quantity REAL NOT NULL,
      technical_shrink_pct REAL NOT NULL,
      published_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, id)
    )
  ''');

  await database.execute('''
    CREATE TABLE IF NOT EXISTS authority_recipe_version_components (
      tenant_id TEXT NOT NULL,
      id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      insumo_id TEXT NOT NULL,
      gross_quantity REAL NOT NULL,
      technical_shrink_pct REAL NOT NULL,
      ingredient_type TEXT NOT NULL,
      component_name TEXT NOT NULL,
      component_uom TEXT,
      reference_version_id TEXT,
      PRIMARY KEY (tenant_id, id),
      FOREIGN KEY (tenant_id, version_id) REFERENCES authority_recipe_versions (tenant_id, id) ON DELETE CASCADE,
      FOREIGN KEY (tenant_id, insumo_id) REFERENCES authority_insumos (tenant_id, id) ON DELETE RESTRICT
    )
  ''');

  await database.execute('''
    CREATE UNIQUE INDEX IF NOT EXISTS index_authority_recipe_version_components_tenant_id_version_id_ordinal
    ON authority_recipe_version_components (tenant_id, version_id, ordinal)
  ''');

  await _createAuthorityImmutabilityTriggers(database);
});

final migration50_51 = Migration(50, 51, (database) async {
  final movementTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='inventory_movements'",
  );
  if (movementTable.isEmpty) return;

  final columns = await database.rawQuery(
    'PRAGMA table_info(inventory_movements)',
  );
  final colNames = columns.map((c) => c['name'] as String).toSet();
  if (!colNames.contains('delivery_owner')) {
    await database.execute(
      "ALTER TABLE inventory_movements ADD COLUMN delivery_owner TEXT NOT NULL DEFAULT 'GENERIC_INVENTORY'",
    );
  }
  if (!colNames.contains('delivery_state')) {
    await database.execute(
      "ALTER TABLE inventory_movements ADD COLUMN delivery_state TEXT NOT NULL DEFAULT 'LOCAL_APPLIED'",
    );
  }
  if (!colNames.contains('sale_id')) {
    await database.execute(
      'ALTER TABLE inventory_movements ADD COLUMN sale_id TEXT',
    );
  }
  if (!colNames.contains('sale_correlation_id')) {
    await database.execute(
      'ALTER TABLE inventory_movements ADD COLUMN sale_correlation_id TEXT',
    );
  }

  await database.execute('''
    CREATE INDEX IF NOT EXISTS idx_inventory_movements_sale_correlation_id
    ON inventory_movements (sale_correlation_id)
  ''');
  await database.execute('''
    CREATE INDEX IF NOT EXISTS idx_inventory_movements_delivery_owner_state
    ON inventory_movements (delivery_owner, delivery_state)
  ''');
  await database.execute('''
    CREATE INDEX IF NOT EXISTS idx_inventory_movements_sale_id
    ON inventory_movements (sale_id)
  ''');

  await database.execute(
    'DROP TRIGGER IF EXISTS inventory_movements_block_update',
  );

  final tables = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='invoice_items'",
  );
  if (tables.isNotEmpty) {
    await database.execute('''
      UPDATE inventory_movements
      SET sale_id = (
        SELECT invoice_id FROM invoice_items WHERE invoice_items.id = inventory_movements.origin_invoice_item_id
      )
      WHERE origin_invoice_item_id IS NOT NULL AND sale_id IS NULL
    ''');
  }
  await database.execute('''
    UPDATE inventory_movements
    SET sale_id = source_document_id
    WHERE sale_id IS NULL AND source_document_id IS NOT NULL AND (source_document_type IN ('SALE', 'SALE_CANCEL') OR type IN ('sale', 'SALE'))
  ''');

  await database.execute('''
    UPDATE inventory_movements
    SET delivery_owner = 'SALE_SYNC', delivery_state = 'QUARANTINED'
    WHERE (
      (type IN ('sale', 'SALE') AND source_document_type IS NOT NULL AND source_document_type NOT IN ('SALE', 'SALE_CANCEL'))
      OR (source_document_type IN ('SALE', 'SALE_CANCEL') AND type NOT IN ('sale', 'SALE'))
      OR (
        (type IN ('sale', 'SALE') OR source_document_type IN ('SALE', 'SALE_CANCEL'))
        AND (
          sale_id IS NULL
          OR (
            (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='invoices') > 0
            AND NOT EXISTS (SELECT 1 FROM invoices WHERE invoices.id = inventory_movements.sale_id)
          )
        )
      )
    )
  ''');

  await database.execute('''
    UPDATE inventory_movements
    SET delivery_owner = 'SALE_SYNC'
    WHERE delivery_state != 'QUARANTINED'
      AND (
        type IN ('sale', 'SALE')
        OR source_document_type IN ('SALE', 'SALE_CANCEL')
        OR origin_invoice_item_id IS NOT NULL
        OR (reason IS NOT NULL AND reason LIKE 'Anulación Factura:%')
      )
  ''');

  await database.execute('''
    UPDATE inventory_movements
    SET delivery_owner = 'DOCUMENT_SYNC'
    WHERE delivery_state != 'QUARANTINED'
      AND delivery_owner != 'SALE_SYNC'
      AND (
        type IN ('purchase', 'PURCHASE', 'production', 'PRODUCTION')
        OR source_document_type IN ('PURCHASE', 'PRODUCTION')
      )
  ''');

  final syncStateTable = await database.rawQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='inventory_movement_sync_state'",
  );
  if (syncStateTable.isNotEmpty) {
    await database.execute('''
      UPDATE inventory_movements
      SET delivery_state = 'CLOUD_ACKNOWLEDGED'
      WHERE delivery_state != 'QUARANTINED'
        AND id IN (
          SELECT movement_id FROM inventory_movement_sync_state WHERE sync_status = 'synced'
        )
    ''');
  }

  await _createInventoryMovementAppendOnlyTriggers(database);
});
