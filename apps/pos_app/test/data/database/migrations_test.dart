import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Batch 7 Slice 2 (PRD §21 / Architecture Spec §33.4 / AD-10): the upgrade
/// path that gives `invoices` the voluntary tip snapshot columns via
/// `migration56_57`.
///
/// The columns are nullable and permanent: historical rows cannot be
/// backfilled because no tip was captured at issuance (same policy as
/// shift_id, #526 AC-11 forbids fabricating fiscal facts).
void main() {
  late String dbPath;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    dbPath =
        '${await databaseFactory.getDatabasesPath()}/tip_migration_test.db';
    await databaseFactory.deleteDatabase(dbPath);
  });

  tearDown(() async {
    await databaseFactory.deleteDatabase(dbPath);
  });

  /// Minimal version-56 shape of `invoices`: enough fiscal columns to insert
  /// a representative legacy row. The real v56 schema has more columns, but
  /// the migration only appends the four nullable tip columns.
  Future<dynamic> openV56Database() async {
    final db = await databaseFactory.openDatabase(
      dbPath,
      options: OpenDatabaseOptions(
        version: 56,
        onCreate: (database, version) async {
          await database.execute('''
            CREATE TABLE invoices (
              id TEXT NOT NULL PRIMARY KEY,
              invoice_number TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              user_id TEXT NOT NULL,
              subtotal REAL NOT NULL,
              total_tax REAL NOT NULL,
              total REAL NOT NULL,
              is_canceled INTEGER NOT NULL,
              sync_status TEXT NOT NULL,
              payment_status TEXT NOT NULL,
              type TEXT NOT NULL,
              global_tax_override INTEGER NOT NULL
            )
          ''');
        },
      ),
    );
    await db.insert('invoices', {
      'id': 'legacy-invoice-1',
      'invoice_number': '001-001-01-00000001',
      'created_at':
          DateTime.parse('2026-01-15T10:00:00Z').millisecondsSinceEpoch,
      'user_id': 'cashier-legacy',
      'subtotal': 100.0,
      'total_tax': 15.0,
      'total': 115.0,
      'is_canceled': 0,
      'sync_status': 'synced',
      'payment_status': 'paid',
      'type': 'regular',
      'global_tax_override': 0,
    });
    return db;
  }

  const tipColumns = [
    'tip_amount_nio',
    'tip_amount_usd',
    'tip_percentage',
    'tip_eligible_base_nio',
  ];

  test('migration56_57 adds the four nullable tip columns to invoices',
      () async {
    final db = await openV56Database();

    await migration56_57.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(invoices)');
    final colNames = columns.map((c) => c['name'] as String).toSet();
    for (final name in tipColumns) {
      expect(colNames, contains(name), reason: name);
    }

    // Nullable is mandatory: no NOT NULL, no default. Existing rows keep
    // nulls forever (no backfill, #526 AC-11).
    for (final name in tipColumns) {
      final column = columns.firstWhere((c) => c['name'] == name);
      expect(column['notnull'], 0, reason: name);
      expect(column['dflt_value'], isNull, reason: name);
    }

    await db.close();
  });

  test('migration56_57 leaves pre-existing invoices intact with null tips',
      () async {
    final db = await openV56Database();

    await migration56_57.migrate(db);

    final rows = await db.query(
      'invoices',
      where: 'id = ?',
      whereArgs: ['legacy-invoice-1'],
    );
    expect(rows, hasLength(1));
    final row = rows.first;
    // The legacy fiscal record is untouched; the new columns read as null.
    expect(row['subtotal'], 100.0);
    expect(row['total'], 115.0);
    expect(row['invoice_number'], '001-001-01-00000001');
    for (final name in tipColumns) {
      expect(row[name], isNull, reason: name);
    }

    await db.close();
  });

  test('migration56_57 accepts new rows with tip values after the upgrade',
      () async {
    final db = await openV56Database();

    await migration56_57.migrate(db);

    await db.insert('invoices', {
      'id': 'tipped-invoice-1',
      'invoice_number': '001-001-01-00000002',
      'created_at':
          DateTime.parse('2026-01-15T11:00:00Z').millisecondsSinceEpoch,
      'user_id': 'cashier-legacy',
      'subtotal': 100.0,
      'total_tax': 0.0,
      'total': 100.0,
      'is_canceled': 0,
      'sync_status': 'pending',
      'payment_status': 'paid',
      'type': 'regular',
      'global_tax_override': 0,
      'tip_amount_nio': 10.0,
      'tip_amount_usd': 0.27,
      'tip_percentage': 10.0,
      'tip_eligible_base_nio': 100.0,
    });

    final rows = await db.query(
      'invoices',
      where: 'id = ?',
      whereArgs: ['tipped-invoice-1'],
    );
    expect(rows, hasLength(1));
    expect(rows.first['tip_amount_nio'], 10.0);
    expect(rows.first['tip_amount_usd'], 0.27);
    expect(rows.first['tip_percentage'], 10.0);
    expect(rows.first['tip_eligible_base_nio'], 100.0);

    await db.close();
  });

  test('migration56_57 is safe to re-run (guarded ADD COLUMN)', () async {
    final db = await openV56Database();

    await migration56_57.migrate(db);
    await migration56_57.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(invoices)');
    for (final name in tipColumns) {
      final matches = columns.where((c) => c['name'] == name).toList();
      expect(matches, hasLength(1), reason: name);
    }

    await db.close();
  });

  // Same guard direction as migration54_55 (#548): with the `invoices` table
  // absent (synthetic legacy schemas, e.g. the sync_service regression DB),
  // the migration completes and creates NOTHING.
  test(
      'migration56_57 completes without throwing when invoices does not exist',
      () async {
    final legacyPath =
        '${await databaseFactory.getDatabasesPath()}/tip_no_invoices_test.db';
    await databaseFactory.deleteDatabase(legacyPath);
    final db = await databaseFactory.openDatabase(
      legacyPath,
      options: OpenDatabaseOptions(
        version: 56,
        onCreate: (database, version) async {
          await database.execute(
            'CREATE TABLE purchases (id TEXT NOT NULL PRIMARY KEY)',
          );
        },
      ),
    );

    await migration56_57.migrate(db);

    final tables = await db.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    final tableNames = tables.map((row) => row['name'] as String).toSet();
    expect(tableNames, isNot(contains('invoices')));
    expect(tableNames, contains('purchases'));

    await db.close();
    await databaseFactory.deleteDatabase(legacyPath);
  });

  // T0.5c: minimal version-60 shape of `products` — enough columns to insert
  // a representative legacy row. The migration only appends the nullable
  // category_id column (resolved catalog_values.id carried by the cloud
  // product delta).
  Future<dynamic> openV60Database() async {
    final db = await databaseFactory.openDatabase(
      dbPath,
      options: OpenDatabaseOptions(
        version: 60,
        onCreate: (database, version) async {
          await database.execute('''
            CREATE TABLE products (
              id TEXT NOT NULL PRIMARY KEY,
              name TEXT NOT NULL,
              uom TEXT NOT NULL,
              stock REAL NOT NULL,
              average_cost REAL NOT NULL,
              sell_price REAL NOT NULL,
              is_active INTEGER NOT NULL,
              category TEXT,
              is_prepared INTEGER NOT NULL,
              product_type TEXT NOT NULL,
              tax_rate REAL NOT NULL,
              is_tax_exempt INTEGER NOT NULL
            )
          ''');
        },
      ),
    );
    await db.insert('products', {
      'id': 'prod-legacy-1',
      'name': 'Café Legacy',
      'uom': 'UND',
      'stock': 10.0,
      'average_cost': 5.0,
      'sell_price': 20.0,
      'is_active': 1,
      'category': 'Bebidas',
      'is_prepared': 0,
      'product_type': 'SIMPLE',
      'tax_rate': 0.0,
      'is_tax_exempt': 1,
    });
    return db;
  }

  test('migration60_61 adds the nullable category_id column to products',
      () async {
    final db = await openV60Database();

    await migration60_61.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(products)');
    final column = columns.firstWhere((c) => c['name'] == 'category_id');
    // Nullable TEXT, no default — full parity with the Floor entity field:
    // a product without a resolved category legitimately has null.
    expect(column['notnull'], 0);
    expect(column['dflt_value'], isNull);

    await db.close();
  });

  test('migration60_61 leaves legacy product rows intact with null category_id',
      () async {
    final db = await openV60Database();

    await migration60_61.migrate(db);

    final rows = await db.query(
      'products',
      where: 'id = ?',
      whereArgs: ['prod-legacy-1'],
    );
    expect(rows, hasLength(1));
    final row = rows.first;
    // The legacy free-text display category is untouched; the new identity
    // column reads as null (matches no non-global promotion until synced).
    expect(row['category'], 'Bebidas');
    expect(row['category_id'], isNull);

    await db.close();
  });

  test('migration60_61 is safe to re-run (guarded ADD COLUMN)', () async {
    final db = await openV60Database();

    await migration60_61.migrate(db);
    await migration60_61.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(products)');
    final matches = columns.where((c) => c['name'] == 'category_id').toList();
    expect(matches, hasLength(1));

    await db.close();
  });

  // Same guard direction as migration54_55 (#548): with the `products` table
  // absent (synthetic legacy schemas, e.g. the sync_service regression DB),
  // the migration completes and creates NOTHING.
  test(
      'migration60_61 completes without throwing when products does not exist',
      () async {
    final legacyPath =
        '${await databaseFactory.getDatabasesPath()}/category_id_no_products_test.db';
    await databaseFactory.deleteDatabase(legacyPath);
    final db = await databaseFactory.openDatabase(
      legacyPath,
      options: OpenDatabaseOptions(
        version: 60,
        onCreate: (database, version) async {
          await database.execute(
            'CREATE TABLE purchases (id TEXT NOT NULL PRIMARY KEY)',
          );
        },
      ),
    );

    await migration60_61.migrate(db);

    final tables = await db.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    final tableNames = tables.map((row) => row['name'] as String).toSet();
    expect(tableNames, isNot(contains('products')));
    expect(tableNames, contains('purchases'));

    await db.close();
    await databaseFactory.deleteDatabase(legacyPath);
  });

  test('allMigrations is a contiguous chain that ends where AppDatabase opens',
      () async {
    // WHY this shape: this test used to pin "migration64_65 is the newest link"
    // by number and identity, so it rotted silently the moment migration65_66
    // landed — it sat red until the discount-origin unit happened to run it.
    // The durable invariants are the ones that cannot rot: the chain has no gap
    // or overlap, and its end is exactly the version Floor opens the database
    // with. The hazard it catches is the real one: bumping the schema version
    // without registering its migration, which makes every existing device
    // "upgrade" to a version whose column was never added, silently.
    expect(allMigrations, isNotEmpty);
    expect(allMigrations.first.startVersion, 10);

    final startVersions = <int>{};
    for (var i = 0; i < allMigrations.length; i++) {
      final migration = allMigrations[i];
      expect(migration.endVersion, greaterThan(migration.startVersion));
      expect(
        startVersions.add(migration.startVersion),
        isTrue,
        reason: 'two migrations start at v${migration.startVersion}',
      );
      if (i > 0) {
        expect(
          migration.startVersion,
          allMigrations[i - 1].endVersion,
          reason: 'gap or overlap between v${allMigrations[i - 1].endVersion} '
              'and v${migration.startVersion}',
        );
      }
    }

    final database =
        await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    addTearDown(database.close);
    expect(
      await database.database.getVersion(),
      allMigrations.last.endVersion,
      reason: 'AppDatabase.version must be the end of the registered chain',
    );
  });

  const namedInvoiceColumns = [
    'customer_name',
    'customer_tax_id',
  ];

  Future<dynamic> openV64Database() async {
    final db = await databaseFactory.openDatabase(
      dbPath,
      options: OpenDatabaseOptions(
        version: 64,
        onCreate: (database, version) async {
          await database.execute('''
            CREATE TABLE invoices (
              id TEXT NOT NULL PRIMARY KEY,
              invoice_number TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              user_id TEXT NOT NULL,
              subtotal REAL NOT NULL,
              total_tax REAL NOT NULL,
              total REAL NOT NULL,
              is_canceled INTEGER NOT NULL,
              sync_status TEXT NOT NULL,
              payment_status TEXT NOT NULL,
              type TEXT NOT NULL,
              global_tax_override INTEGER NOT NULL
            )
          ''');
        },
      ),
    );
    await db.insert('invoices', {
      'id': 'legacy-invoice-v64',
      'invoice_number': '001-001-01-00000010',
      'created_at':
          DateTime.parse('2026-03-01T10:00:00Z').millisecondsSinceEpoch,
      'user_id': 'cashier-legacy',
      'subtotal': 100.0,
      'total_tax': 15.0,
      'total': 115.0,
      'is_canceled': 0,
      'sync_status': 'synced',
      'payment_status': 'paid',
      'type': 'regular',
      'global_tax_override': 0,
    });
    return db;
  }

  test('migration64_65 adds customer_name and customer_tax_id to invoices',
      () async {
    final db = await openV64Database();

    await migration64_65.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(invoices)');
    final names = columns.map((row) => row['name'] as String).toSet();
    for (final col in namedInvoiceColumns) {
      expect(names, contains(col), reason: 'missing $col');
    }

    await db.close();
  });

  test(
      'migration64_65 leaves pre-existing invoices intact with null customer info',
      () async {
    final db = await openV64Database();

    await migration64_65.migrate(db);

    final rows = await db.query(
      'invoices',
      where: 'id = ?',
      whereArgs: ['legacy-invoice-v64'],
    );
    expect(rows, hasLength(1));
    final row = rows.first;
    expect(row['customer_name'], isNull);
    expect(row['customer_tax_id'], isNull);

    await db.close();
  });

  test('migration64_65 accepts new rows with customer values after upgrade',
      () async {
    final db = await openV64Database();

    await migration64_65.migrate(db);

    await db.insert('invoices', {
      'id': 'named-invoice-1',
      'invoice_number': '001-001-01-00000011',
      'created_at': DateTime.now().millisecondsSinceEpoch,
      'user_id': 'cashier-1',
      'subtotal': 200.0,
      'total_tax': 30.0,
      'total': 230.0,
      'is_canceled': 0,
      'sync_status': 'pending',
      'payment_status': 'paid',
      'type': 'regular',
      'global_tax_override': 0,
      'customer_name': 'Juan Perez',
      'customer_tax_id': '001-120590-0001A',
    });

    final rows = await db.query(
      'invoices',
      where: 'id = ?',
      whereArgs: ['named-invoice-1'],
    );
    expect(rows, hasLength(1));
    expect(rows.first['customer_name'], 'Juan Perez');
    expect(rows.first['customer_tax_id'], '001-120590-0001A');

    await db.close();
  });

  test('migration64_65 is safe to re-run (guarded ADD COLUMN)', () async {
    final db = await openV64Database();

    await migration64_65.migrate(db);
    await migration64_65.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(invoices)');
    for (final name in namedInvoiceColumns) {
      final matches = columns.where((c) => c['name'] == name).toList();
      expect(matches, hasLength(1), reason: name);
    }

    await db.close();
  });

  test(
      'migration64_65 completes without throwing when invoices does not exist',
      () async {
    final legacyPath =
        '${await databaseFactory.getDatabasesPath()}/named_no_invoices_test.db';
    await databaseFactory.deleteDatabase(legacyPath);
    final db = await databaseFactory.openDatabase(
      legacyPath,
      options: OpenDatabaseOptions(
        version: 64,
        onCreate: (database, version) async {
          await database.execute(
            'CREATE TABLE other_table (id TEXT NOT NULL PRIMARY KEY)',
          );
        },
      ),
    );

    await migration64_65.migrate(db);

    final tables = await db.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    final tableNames = tables.map((row) => row['name'] as String).toSet();
    expect(tableNames, isNot(contains('invoices')));

    await db.close();
    await databaseFactory.deleteDatabase(legacyPath);
  });

  test('migration72_73 adds the nullable image_url column to products',
      () async {
    final db = await openV60Database();

    await migration72_73.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(products)');
    final column = columns.firstWhere((c) => c['name'] == 'image_url');
    expect(column['notnull'], 0);
    expect(column['dflt_value'], isNull);

    await db.close();
  });

  test('migration72_73 is safe to re-run (idempotent)', () async {
    final db = await openV60Database();

    await migration72_73.migrate(db);
    await migration72_73.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(products)');
    final matches = columns.where((c) => c['name'] == 'image_url').toList();
    expect(matches, hasLength(1));

    await db.close();
  });

  // Convenio comercial: la promoción atada a un cliente necesita cuatro
  // columnas nuevas. Sin ellas el delta del cloud no tiene dónde guardar
  // `target_customer_id` y el descuento nunca se aplica en el POS.
  Future<dynamic> openLegacyPromotionsDatabase() async {
    final path = '${dbPath}_promotions';
    final db = await databaseFactory.openDatabase(
      path,
      options: OpenDatabaseOptions(
        version: 73,
        onCreate: (database, version) async {
          await database.execute('''
            CREATE TABLE promotions (
              id TEXT NOT NULL PRIMARY KEY,
              name TEXT NOT NULL,
              type TEXT NOT NULL,
              target_product_id TEXT,
              target_category_id TEXT,
              buy_quantity INTEGER NOT NULL,
              get_quantity INTEGER NOT NULL,
              discount_value REAL NOT NULL,
              min_order_amount REAL NOT NULL,
              days_of_week TEXT,
              start_time TEXT,
              end_time TEXT,
              start_date INTEGER,
              end_date INTEGER,
              priority INTEGER NOT NULL,
              is_stackable INTEGER NOT NULL,
              is_active INTEGER NOT NULL
            )
          ''');
        },
      ),
    );
    return db;
  }

  test('migration73_74 adds the convenio columns to promotions', () async {
    final db = await openLegacyPromotionsDatabase();

    await migration73_74.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(promotions)');
    final byName = {for (final c in columns) c['name']: c};

    // El vínculo con el cliente es nullable (una promoción normal no lo usa)
    // y sin default: null significa "no es un convenio".
    expect(byName['target_customer_id'], isNotNull);
    expect(byName['target_customer_id']['notnull'], 0);
    expect(byName['target_customer_id']['dflt_value'], isNull);

    expect(byName['code'], isNotNull);
    expect(byName['code']['notnull'], 0);

    expect(byName['restriction_type'], isNotNull);
    expect(byName['restriction_type']['notnull'], 0);

    // used_count NO puede ser null: es un contador que el engine y los
    // reportes leen como entero.
    expect(byName['used_count'], isNotNull);
    expect(byName['used_count']['notnull'], 1);
    expect(byName['used_count']['dflt_value'], '0');

    await db.close();
    await databaseFactory.deleteDatabase('${dbPath}_promotions');
  });

  test('migration73_74 is safe to re-run (idempotent)', () async {
    final db = await openLegacyPromotionsDatabase();

    await migration73_74.migrate(db);
    await migration73_74.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(promotions)');
    for (final name in [
      'target_customer_id',
      'code',
      'restriction_type',
      'used_count',
    ]) {
      final matches = columns.where((c) => c['name'] == name).toList();
      expect(matches, hasLength(1), reason: '$name duplicada');
    }

    await db.close();
    await databaseFactory.deleteDatabase('${dbPath}_promotions');
  });

  // Regresión: un fixture legacy puede no tener la tabla `promotions` (el
  // mirror llegó después). La migración debe salir en silencio: onCreate la
  // crea ya completa, así que no hay nada que alterar ni motivo para romper
  // la apertura de la base.
  test('migration73_74 completes without throwing when promotions does not exist',
      () async {
    final db = await openV60Database();

    await expectLater(
      migration73_74.migrate(db),
      completes,
    );

    await db.close();
  });

  Future<dynamic> openLegacyCountLinesDatabase() async {
    final path = '${dbPath}_count_lines';
    await databaseFactory.deleteDatabase(path);
    final db = await databaseFactory.openDatabase(
      path,
      options: OpenDatabaseOptions(
        version: 83,
        onCreate: (database, version) async {
          await database.execute('''
            CREATE TABLE count_lines (
              id TEXT NOT NULL PRIMARY KEY,
              session_id TEXT NOT NULL,
              insumo_id TEXT NOT NULL,
              insumo_name TEXT NOT NULL,
              uom TEXT NOT NULL,
              theoretical_quantity REAL NOT NULL,
              approved_entry_index INTEGER,
              entries_json TEXT NOT NULL
            )
          ''');
        },
      ),
    );
    return db;
  }

  test('migration83_84 adds is_batch_managed to count_lines', () async {
    final db = await openLegacyCountLinesDatabase();

    await migration83_84.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(count_lines)');
    final byName = {for (final c in columns) c['name']: c};

    expect(byName['is_batch_managed'], isNotNull);
    expect(byName['is_batch_managed']['notnull'], 1);
    expect(byName['is_batch_managed']['dflt_value'], '0');

    await db.close();
    await databaseFactory.deleteDatabase('${dbPath}_count_lines');
  });

  test('migration83_84 is safe to re-run (idempotent)', () async {
    final db = await openLegacyCountLinesDatabase();

    await migration83_84.migrate(db);
    await migration83_84.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(count_lines)');
    final matches =
        columns.where((c) => c['name'] == 'is_batch_managed').toList();
    expect(matches, hasLength(1), reason: 'is_batch_managed duplicada');

    await db.close();
    await databaseFactory.deleteDatabase('${dbPath}_count_lines');
  });

  test(
      'migration83_84 completes without throwing when count_lines does not exist',
      () async {
    final db = await openV60Database();

    await expectLater(migration83_84.migrate(db), completes);

    await db.close();
  });

  // Issue #947: el cupo de usos (max_uses) llega a la base local como columna
  // aditiva y nullable: una promoción anterior no fijaba cupo (null =
  // ilimitado, comportamiento idéntico al actual), así que nada se backfilla.
  /// Shape v87 de `promotions`: columnas exactas que el esquema 87 creaba
  /// (ver `app_database.g.dart`), con una fila legada representativa.
  Future<dynamic> openV87PromotionsDatabase() async {
    final path = '${dbPath}_promotions_87';
    await databaseFactory.deleteDatabase(path);
    final db = await databaseFactory.openDatabase(
      path,
      options: OpenDatabaseOptions(
        version: 87,
        onCreate: (database, version) async {
          await database.execute('''
            CREATE TABLE promotions (
              id TEXT NOT NULL PRIMARY KEY,
              name TEXT NOT NULL,
              type TEXT NOT NULL,
              target_product_id TEXT,
              target_category_id TEXT,
              target_customer_id TEXT,
              code TEXT,
              restriction_type TEXT,
              used_count INTEGER NOT NULL,
              buy_quantity INTEGER NOT NULL,
              get_quantity INTEGER NOT NULL,
              discount_value REAL NOT NULL,
              min_order_amount REAL NOT NULL,
              days_of_week TEXT,
              start_time TEXT,
              end_time TEXT,
              start_date INTEGER,
              end_date INTEGER,
              priority INTEGER NOT NULL,
              is_stackable INTEGER NOT NULL,
              is_active INTEGER NOT NULL
            )
          ''');
        },
      ),
    );
    await db.insert('promotions', {
      'id': 'promo-legacy-87',
      'name': 'Convenio legado',
      'type': 'percentageDiscount',
      'used_count': 4,
      'buy_quantity': 0,
      'get_quantity': 0,
      'discount_value': 10.0,
      'min_order_amount': 0.0,
      'priority': 5,
      'is_stackable': 1,
      'is_active': 1,
    });
    return db;
  }

  test('migration87_88 adds a nullable max_uses column to promotions (#947)',
      () async {
    final db = await openV87PromotionsDatabase();

    await migration87_88.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(promotions)');
    final byName = {for (final c in columns) c['name']: c};

    expect(byName['max_uses'], isNotNull);
    // Nullable y sin default: null significa "cupo no fijado = ilimitado".
    expect(byName['max_uses']['notnull'], 0);
    expect(byName['max_uses']['dflt_value'], isNull);

    await db.close();
    await databaseFactory.deleteDatabase('${dbPath}_promotions_87');
  });

  test('migration87_88 preserves pre-existing promotion rows (#947)', () async {
    final db = await openV87PromotionsDatabase();

    await migration87_88.migrate(db);

    final rows = await db.query(
      'promotions',
      where: 'id = ?',
      whereArgs: ['promo-legacy-87'],
    );
    expect(rows, hasLength(1));
    expect(rows.first['name'], 'Convenio legado');
    expect(rows.first['used_count'], 4);
    // La fila legada no fijaba cupo: se lee como null (ilimitada).
    expect(rows.first['max_uses'], isNull);

    await db.close();
    await databaseFactory.deleteDatabase('${dbPath}_promotions_87');
  });

  test('migration87_88 is safe to re-run (guarded ADD COLUMN)', () async {
    final db = await openV87PromotionsDatabase();

    await migration87_88.migrate(db);
    await migration87_88.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(promotions)');
    final matches = columns.where((c) => c['name'] == 'max_uses').toList();
    expect(matches, hasLength(1), reason: 'max_uses duplicada');

    await db.close();
    await databaseFactory.deleteDatabase('${dbPath}_promotions_87');
  });

  // Mismo sentido de guardia que migration73_74: sin la tabla `promotions`
  // (fixtures legacy previos al mirror) la migración sale en silencio.
  test(
      'migration87_88 completes without throwing when promotions does not exist',
      () async {
    final db = await openV60Database();

    await expectLater(migration87_88.migrate(db), completes);

    await db.close();
  });
}
