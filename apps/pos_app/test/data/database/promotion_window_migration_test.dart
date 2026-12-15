import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #1136 (S8/T5): the upgrade path that gives `promotions` the two
/// nullable cap-window columns (`max_uses_period`, `max_uses_window_started_at`)
/// via `migration89_90`.
///
/// Both columns are additive and nullable: historical rows keep their
/// accumulated-cap semantics (D3 — ninguna promoción existente cambia de
/// semántica), and the window facts only arrive from the inbound sync delta.
void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  late String dbPath;

  setUp(() async {
    dbPath =
        '${await databaseFactory.getDatabasesPath()}/promotion_window_migration_test.db';
    await databaseFactory.deleteDatabase(dbPath);
  });

  tearDown(() async {
    await databaseFactory.deleteDatabase(dbPath);
  });

  /// Minimal version-89 shape of `promotions` (pre-#1136 columns only).
  Future<dynamic> openV89Database() async {
    final db = await databaseFactory.openDatabase(
      dbPath,
      options: OpenDatabaseOptions(
        version: 89,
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
              used_count INTEGER NOT NULL DEFAULT 0,
              max_uses INTEGER NULL,
              buy_quantity INTEGER NOT NULL DEFAULT 0,
              get_quantity INTEGER NOT NULL DEFAULT 0,
              discount_value REAL NOT NULL DEFAULT 0.0,
              min_order_amount REAL NOT NULL DEFAULT 0.0,
              days_of_week TEXT,
              start_time TEXT,
              end_time TEXT,
              start_date INTEGER,
              end_date INTEGER,
              priority INTEGER NOT NULL DEFAULT 0,
              is_stackable INTEGER NOT NULL DEFAULT 1,
              is_active INTEGER NOT NULL DEFAULT 1
            )
          ''');
        },
      ),
    );
    await db.insert('promotions', {
      'id': 'promo-legacy-v89',
      'name': 'Convenio acumulado',
      'type': 'convenio',
      'code': 'CONV-A',
      'used_count': 4,
      'max_uses': 50,
    });
    return db;
  }

  test(
      'migration89_90 adds both nullable window columns exactly once and is safe to re-run',
      () async {
    final db = await openV89Database();

    await migration89_90.migrate(db);
    // The guarded ADD COLUMN must tolerate a second run: on a real device
    // the migration can be re-invoked after an interrupted upgrade.
    await migration89_90.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(promotions)');
    final names = columns.map((c) => c['name'] as String).toList();
    for (final col in ['max_uses_period', 'max_uses_window_started_at']) {
      final matches = names.where((n) => n == col).toList();
      expect(matches, hasLength(1),
          reason: '$col must exist exactly once after re-running');
    }
    final periodColumn = columns
        .firstWhere((c) => c['name'] == 'max_uses_period');
    // Nullable TEXT, no default — full parity with the Floor entity fields.
    expect(periodColumn['notnull'], 0);
    expect(periodColumn['dflt_value'], isNull);
    final windowColumn = columns
        .firstWhere((c) => c['name'] == 'max_uses_window_started_at');
    expect(windowColumn['notnull'], 0);
    expect(windowColumn['dflt_value'], isNull);

    await db.close();
  });

  test('migration89_90 leaves pre-existing promotions intact and accumulated',
      () async {
    final db = await openV89Database();

    await migration89_90.migrate(db);

    final rows = await db.query(
      'promotions',
      where: 'id = ?',
      whereArgs: ['promo-legacy-v89'],
    );
    expect(rows, hasLength(1));
    // D3: the legacy accumulated cap survives untouched; the window columns
    // read as null (accumulated semantics).
    expect(rows.first['used_count'], 4);
    expect(rows.first['max_uses'], 50);
    expect(rows.first['max_uses_period'], isNull);
    expect(rows.first['max_uses_window_started_at'], isNull);

    await db.close();
  });

  test('migration89_90 accepts windowed rows after the upgrade', () async {
    final db = await openV89Database();

    await migration89_90.migrate(db);

    await db.insert('promotions', {
      'id': 'promo-window-90',
      'name': 'Convenio mensual',
      'type': 'convenio',
      'used_count': 12,
      'max_uses': 50,
      'max_uses_period': 'month',
      'max_uses_window_started_at': '2026-08-01T06:00:00.000Z',
    });

    final rows = await db.query(
      'promotions',
      where: 'id = ?',
      whereArgs: ['promo-window-90'],
    );
    expect(rows, hasLength(1));
    expect(rows.first['max_uses_period'], 'month');
    expect(rows.first['max_uses_window_started_at'],
        '2026-08-01T06:00:00.000Z');

    await db.close();
  });

  // Same guard direction as migration54_55/86_87: with the `promotions`
  // table absent (synthetic legacy schemas), the migration completes and
  // creates NOTHING.
  test('migration89_90 completes without throwing when promotions is absent',
      () async {
    final legacyPath =
        '${await databaseFactory.getDatabasesPath()}/promotion_window_no_table_test.db';
    await databaseFactory.deleteDatabase(legacyPath);
    final db = await databaseFactory.openDatabase(
      legacyPath,
      options: OpenDatabaseOptions(
        version: 89,
        onCreate: (database, version) async {
          await database.execute(
            'CREATE TABLE other_table (id TEXT NOT NULL PRIMARY KEY)',
          );
        },
      ),
    );

    await migration89_90.migrate(db);

    final tables = await db.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    final tableNames = tables.map((row) => row['name'] as String).toSet();
    expect(tableNames, isNot(contains('promotions')));
    expect(tableNames, contains('other_table'));

    await db.close();
    await databaseFactory.deleteDatabase(legacyPath);
  });
}
