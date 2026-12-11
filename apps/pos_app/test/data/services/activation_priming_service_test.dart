import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/fiscal_config_local_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/ports/activation_priming_port.dart';
import 'package:pos_app/data/services/activation_priming_service.dart';
import 'package:pos_app/data/services/activation_required_config_adapter.dart';
import 'package:pos_app/data/services/fiscal_inbox_handler.dart';
import 'package:pos_app/domain/services/sales/dgi_numbering_service.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Fake priming port handing the service a pre-built payload (or a thrown
/// failure), so the service's application logic is exercised against the real
/// in-memory SQLite database through the real DAOs.
class _FakePrimingPort extends ActivationPrimingPort {
  TerminalPrimingPayload? payload;
  Object? thrown;

  /// Records the cursor the service proposed, so tests can pin that the
  /// terminal offers its local fiscal cursor to the backend tripwire (D-6 /
  /// #526 unit B5) and that a fresh terminal proposes nothing.
  int? lastProposedSequence;
  int fetchCallCount = 0;

  @override
  Future<TerminalPrimingPayload> fetchPrimingPayload({
    int? proposedSequence,
  }) async {
    fetchCallCount++;
    lastProposedSequence = proposedSequence;
    final error = thrown;
    if (error != null) throw error;
    return payload!;
  }
}

void main() {
  late AppDatabase database;
  late _FakePrimingPort primingPort;
  late ActivationPrimingService service;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  Map<String, dynamic> fiscalEnvelope({
    int revision = 3,
    String fingerprint = 'fiscal-fp-sha256-abc',
  }) =>
      {
        'tenantId': 'tenant-founder-01',
        'businessName': 'Fonda La Patrona',
        'fiscalRegime': 'RIM',
        'configVersion': {
          'revision': revision,
          'fingerprint': fingerprint,
        },
        'taxRate': 15,
        'pricesIncludeTax': true,
        'ruc': 'J0310000123456',
        'commercialFxSpread': 36.5,
      };

  TerminalPrimingPayload payload({
    List<Map<String, dynamic>>? products,
    List<Map<String, dynamic>>? catalogValues,
    Map<String, dynamic>? fiscalConfig,
    bool includeFiscalConfig = true,
    bool omitCategoryId = false,
    bool clearCategoryId = false,
    int? highestSequenceNumber,
    List<Map<String, dynamic>>? restaurantAreas,
    List<Map<String, dynamic>>? restaurantTables,
    double? bcnOfficialExchangeRate,
  }) {
    final json = <String, dynamic>{
      'status': 'success',
      'serverTime': '2026-09-21T10:00:00.000Z',
      'currentVersion': 7,
      'deltas': <String, dynamic>{
            'products': products ??
              [
                {
                  'id': 'prod-uuid-1',
                  'name': 'Gallo Pinto Tradicional',
                  'uom': 'PLATO',
                  'stock': 10,
                  'averageCost': 40,
                  'sellPrice': 75,
                  'isActive': true,
                  'productType': 'SIMPLE',
                  'createdAt': '2026-09-21T09:00:00.000Z',
                  'tenantId': 'tenant-founder-01',
                  // T0.5c: the priming payload carries the resolved category
                  // identity (catalog_values.id); it must land on the entity.
                  // Omitted (older backend) must preserve a previously
                  // resolved id; an explicit null must clear it.
                  if (!omitCategoryId)
                    'categoryId':
                        clearCategoryId ? null : 'cat-uuid-plato-1',
                },
              ],
            'catalogValues': catalogValues ??
                <Map<String, dynamic>>[
                  {
                    'id': 'cat-1',
                    'catalogType': 'UOM',
                    'code': 'PLATO',
                    'name': 'Plato',
                    'isActive': true,
                    'sortOrder': 1,
                  },
                ],
            'fiscalConfig': includeFiscalConfig
                ? (fiscalConfig ?? fiscalEnvelope())
                : null,
      },
    };
    // Assigned outside the literal: the newer analyzer suggests the Dart
    // 3.8+ null-aware element marker for a collection-if, while the CI
    // runner's Dart SDK cannot parse that marker yet.
    if (highestSequenceNumber != null) {
      json['highestSequenceNumber'] = highestSequenceNumber;
    }
    if (restaurantAreas != null) {
      (json['deltas'] as Map<String, dynamic>)['restaurantAreas'] =
          restaurantAreas;
    }
    if (restaurantTables != null) {
      (json['deltas'] as Map<String, dynamic>)['restaurantTables'] =
          restaurantTables;
    }
    if (bcnOfficialExchangeRate != null) {
      json['bcnOfficialExchangeRate'] = bcnOfficialExchangeRate;
    }
    return TerminalPrimingPayload.fromJson(json);
  }

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    primingPort = _FakePrimingPort();
    service = ActivationPrimingService(
      database: database,
      primingPort: primingPort,
    );
  });

  tearDown(() async {
    await database.close();
  });

  group('D-6 / #526 unit B5: the terminal proposes its fiscal cursor', () {
    test('a configured cursor is offered to the backend tripwire', () async {
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_current_number', value: '6'),
      );
      primingPort.payload = payload();

      await service.primeTerminal();

      expect(primingPort.lastProposedSequence, 6,
          reason: 'the local cursor is what the cloud compares against its MAX; '
              'omitting it would leave the tripwire unable to refuse');
    });

    test('a fresh device proposes nothing and is never self-blocked', () async {
      primingPort.payload = payload();

      await service.primeTerminal();

      expect(primingPort.lastProposedSequence, isNull,
          reason: 'no local cursor means nothing to compare; the request must '
              'stay the legacy one so a fresh terminal cannot block itself');
    });

    test('a refused proposal propagates the named recovery state and applies '
        'nothing locally', () async {
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_current_number', value: '3'),
      );
      primingPort.thrown = const FiscalSequenceRecoveryRequiredError(
        'Fiscal sequence recovery required: the cloud already holds invoice '
        'sequence 5 for this tenant.',
        highestSequenceNumber: 5,
        proposedSequence: 3,
      );

      await expectLater(
        service.primeTerminal(),
        throwsA(isA<FiscalSequenceRecoveryRequiredError>()),
      );

      expect(primingPort.lastProposedSequence, 3);
      final cursor =
          await database.localConfigDao.getConfigByKey('dgi_current_number');
      expect(cursor!.value, '3',
          reason: 'AC-3: a refusal never renumbers the cursor');
      expect(await database.productDao.findAllActiveProducts(), isEmpty,
          reason: 'a refused priming must not half-apply the catalog');
    });
  });

  group('L1-10b — ActivationPrimingService.primeTerminal', () {
    test('records the tenant-wide cloud highest sequence for the D-6 seed '
        '(replacement/reinstall handoff to the controlled sale runner)',
        () async {
      // The runner seeds a fresh terminal's fiscal series at
      // `dgi_cloud_highest_sequence + 1`; priming is the step that writes
      // that key from the payload's highestSequenceNumber. Without this
      // write a replacement terminal restarts at 1 and collides with
      // already-issued folios.
      primingPort.payload = payload(
        includeFiscalConfig: false,
        highestSequenceNumber: 42,
      );

      await service.primeTerminal();

      final stored = await database.localConfigDao
          .getConfigByKey('dgi_cloud_highest_sequence');
      expect(stored, isNotNull,
          reason: 'the replacement chain breaks silently when priming fails '
              'to record the cloud highest sequence');
      expect(stored!.value, '42');
    });

    test(
        'applies products and catalog values and the fiscal projection through the real DAOs',
        () async {
      primingPort.payload = payload();

      final result = await service.primeTerminal();

      expect(result.appliedProducts, equals(1));
      expect(result.appliedCatalogValues, equals(1));
      expect(result.fiscalEnvelopePresent, isTrue);
      expect(result.fiscalOutcome, isNotNull);
      expect(result.fiscalOutcome!.status, FiscalInboxStatus.applied);

      final product =
          await database.productDao.findProductById('prod-uuid-1');
      expect(product, isNotNull);
      expect(product!.name, equals('Gallo Pinto Tradicional'));
      expect(product.uom, equals('PLATO'));
      expect(product.sellPrice, equals(75.0));
      expect(product.tenantId, equals('tenant-founder-01'));
      // T0.5c: the resolved category id survives priming into the entity.
      expect(product.categoryId, equals('cat-uuid-plato-1'));

      final catalogValue =
          await database.catalogValueDao.findByTypeAndCode('UOM', 'PLATO');
      expect(catalogValue, isNotNull);
      expect(catalogValue!.id, equals('cat-1'));
      expect(catalogValue.name, equals('Plato'));

      final fiscal =
          await database.fiscalConfigLocalDao.getByTenantId('tenant-founder-01');
      expect(fiscal, isNotNull);
      expect(fiscal!.revision, equals(3));
      expect(fiscal.fingerprint, equals('fiscal-fp-sha256-abc'));
    });

    test(
        'B2e D-3: product payload without taxRate stores fail-closed 0.0, never an invented 15%',
        () async {
      primingPort.payload = payload(
        products: [
          {
            'id': 'prod-no-rate',
            'name': 'Producto sin tarifa explícita',
            'uom': 'UND',
            'stock': 5,
            'averageCost': 20,
            'sellPrice': 40,
            'isActive': true,
            'productType': 'SIMPLE',
            'tenantId': 'tenant-founder-01',
          },
        ],
      );

      await service.primeTerminal();

      final product =
          await database.productDao.findProductById('prod-no-rate');
      expect(product, isNotNull);
      // Fail-closed: a product without an explicit synced rate is treated as
      // exempt. The active regime (receipt/calculator layer) decides whether
      // IVA applies — the default itself must never invent 15%.
      expect(product!.taxRate, equals(0.0));
    });

    test(
        'applied product fingerprint matches the pinned activation fingerprint',
        () async {
      primingPort.payload = payload();

      await service.primeTerminal();

      final product =
          await database.productDao.findProductById('prod-uuid-1');
      expect(product, isNotNull);
      // Pinned with computeProductFingerprint — the exact code
      // REQUIRED_CONFIG_LOCAL uses to compare against the attempt's pin.
      // Any drift in the priming field mapping breaks this assertion loudly
      // instead of leaving a silently unactivatable terminal.
      expect(
        ActivationRequiredConfigAdapter.computeProductFingerprint(
          product!,
          tenantId: 'tenant-founder-01',
        ),
        equals('1569fe3cd0389f8f5713e9cc49fe49d13f78ca7f46776f58189d5e77a047596e'),
      );
    });

    test(
        'NEVER writes last_inbound_sync_version and records priming under a distinct key',
        () async {
      primingPort.payload = payload();

      await service.primeTerminal();

      final inboundCursor =
          await database.localConfigDao.getConfigByKey('last_inbound_sync_version');
      expect(inboundCursor, isNull,
          reason:
              'Priming delivers only a subset of delta types; advancing the '
              'inbound sync cursor would make the later full device sync skip '
              'users, recipes and insumos.');

      final primingMarker = await database.localConfigDao
          .getConfigByKey(ActivationPrimingService.primingVersionKey);
      expect(primingMarker, isNotNull);
      expect(primingMarker!.value, equals('7'));
    });

    test(
        'propagates the named payload failure and applies nothing on a malformed payload',
        () async {
      primingPort.thrown = const TerminalPrimingPayloadException(
        'TERMINAL_PRIMING_DELTAS_MISSING',
        'Priming payload is missing the deltas object',
      );

      await expectLater(
        service.primeTerminal(),
        throwsA(
          isA<TerminalPrimingPayloadException>().having(
            (e) => e.code,
            'code',
            'TERMINAL_PRIMING_DELTAS_MISSING',
          ),
        ),
      );

      final product =
          await database.productDao.findProductById('prod-uuid-1');
      expect(product, isNull);
      final fiscal =
          await database.fiscalConfigLocalDao.getByTenantId('tenant-founder-01');
      expect(fiscal, isNull);
      final primingMarker = await database.localConfigDao
          .getConfigByKey(ActivationPrimingService.primingVersionKey);
      expect(primingMarker, isNull);
    });

    test('completes without error and reports no fiscal envelope when absent',
        () async {
      primingPort.payload = payload(includeFiscalConfig: false);

      final result = await service.primeTerminal();

      expect(result.fiscalEnvelopePresent, isFalse);
      expect(result.fiscalOutcome, isNull);
      final fiscal =
          await database.fiscalConfigLocalDao.getByTenantId('tenant-founder-01');
      expect(fiscal, isNull);
    });

    test('surfaces the named fiscal integrity conflict instead of half-applying',
        () async {
      // A same-revision/different-fingerprint conflict is a named, fail-closed
      // error from FiscalInboxHandler — priming must not swallow it. The
      // conflict is detected against the canonical local fiscal snapshot row.
      await database.fiscalConfigLocalDao.insertOrReplace(
        FiscalConfigLocalEntity(
          tenantId: 'tenant-founder-01',
          revision: 3,
          fingerprint: 'fiscal-fp-local-0001',
          payload: jsonEncode(
            fiscalEnvelope(fingerprint: 'fiscal-fp-local-0001'),
          ),
          appliedAt: '2026-09-21T08:00:00.000Z',
        ),
      );
      primingPort.payload = payload(
        fiscalConfig: fiscalEnvelope(fingerprint: 'fiscal-fp-tampered-00'),
      );

      await expectLater(
        service.primeTerminal(),
        throwsA(isA<FiscalIntegrityConflictException>()),
      );
    });

    test(
        're-priming preserves fields the priming payload does not carry, like the inbound projection',
        () async {
      primingPort.payload = payload();
      await service.primeTerminal();

      // Simulate a field only another path wrote (e.g. device sync), then
      // re-prime: the faithful mapping falls back to the stored value.
      final stored =
          await database.productDao.findProductById('prod-uuid-1');
      await database.productDao.insertProducts([
        _copyWithSku(stored!, 'SKU-KEPT'),
      ]);

      primingPort.payload = payload();
      await service.primeTerminal();

      final reprimed =
          await database.productDao.findProductById('prod-uuid-1');
      expect(reprimed!.sku, equals('SKU-KEPT'));
    });

    test(
        'T0.5c: sin categoryId conserva el id resuelto y null explicito lo limpia',
        () async {
      // Fase 1: poblar la entidad con el id resuelto.
      primingPort.payload = payload();
      await service.primeTerminal();

      // Payload SIN la key (backend anterior a T0.5'b): el id previamente
      // resuelto debe conservarse, no borrarse en silencio (R3-001).
      primingPort.payload = payload(omitCategoryId: true);
      await service.primeTerminal();
      final kept =
          await database.productDao.findProductById('prod-uuid-1');
      expect(kept!.categoryId, equals('cat-uuid-plato-1'));

      // null explicito: valor autoritativo, limpia el id (un fallback
      // `?? existing` cegaria este camino y dejaria ids obsoletos).
      primingPort.payload = payload(clearCategoryId: true);
      await service.primeTerminal();
      final cleared =
          await database.productDao.findProductById('prod-uuid-1');
      expect(cleared!.categoryId, isNull);
    });

    test(
        'primeIfNeededAfterLogin primes FX + BCN rate + initializes DGI sequence at max(cloud)+1 when empty after wipe (#566, #1007)',
        () async {
      primingPort.payload = payload(
        highestSequenceNumber: 15,
        bcnOfficialExchangeRate: 36.6243,
      );

      final didPrime = await service.primeIfNeededAfterLogin();

      expect(didPrime, isTrue);
      final seqRow =
          await database.localConfigDao.getConfigByKey('dgi_current_number');
      expect(seqRow?.value, equals('16'));
      final bcnRow = await database.localConfigDao
          .getConfigByKey('bcn_official_exchange_rate');
      expect(bcnRow?.value, equals('36.6243'));

      // Second call when FX, BCN rate, and DGI sequence are present is a fast no-op.
      final didPrimeAgain = await service.primeIfNeededAfterLogin();
      expect(didPrimeAgain, isFalse);
    });

    test(
        'primeTerminal hydrates restaurantAreas, restaurantTables, and bcn_official_exchange_rate without overwriting existing DGI cursor (#1007)',
        () async {
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_current_number', value: '99'),
      );
      primingPort.payload = payload(
        highestSequenceNumber: 15,
        bcnOfficialExchangeRate: 36.6243,
        restaurantAreas: [
          {
            'id': 'SALON_PRINCIPAL',
            'name': 'Salón Principal',
            'displayOrder': 0,
            'isActive': true,
          },
        ],
        restaurantTables: [
          {
            'id': 'M-01',
            'areaId': 'SALON_PRINCIPAL',
            'tableNumber': 'M-01',
            'capacity': 4,
          },
        ],
      );

      await service.primeTerminal();

      final seqRow =
          await database.localConfigDao.getConfigByKey('dgi_current_number');
      expect(seqRow?.value, equals('99'));
      final bcnRow = await database.localConfigDao
          .getConfigByKey('bcn_official_exchange_rate');
      expect(bcnRow?.value, equals('36.6243'));
      final areas = await database.restaurantAreaDao.getActiveAreas();
      expect(areas.map((a) => a.id), equals(['SALON_PRINCIPAL']));
      final tables = await database.restaurantTableDao.getAllTables();
      expect(tables.map((t) => t.id), equals(['M-01']));
    });

    test(
        '#1058: projects dgiPrefix and computes max(highestSequenceNumber + 1, dgiInitialSequence) while preserving DGI-09 local prefix',
        () async {
      primingPort.payload = payload(
        highestSequenceNumber: 24,
        fiscalConfig: {
          'tenantId': 'tenant-founder-01',
          'businessName': 'Café Piloto',
          'ruc': 'J0310000001234',
          'fiscalRegime': 'CUOTA_FIJA',
          'taxRate': 0.0,
          'pricesIncludeTax': true,
          'commercialFxSpread': 36.5,
          'dgiPrefix': 'A-',
          'dgiInitialSequence': 10,
          'configVersion': {
            'revision': 4,
            'fingerprint': 'fiscal-fp-sha256-1058',
          },
          'generatedAt': '2026-12-09T12:00:00.000Z',
        },
      );

      await service.primeTerminal();

      final prefixRow =
          await database.localConfigDao.getConfigByKey('dgi_prefix');
      final seqRow =
          await database.localConfigDao.getConfigByKey('dgi_current_number');
      expect(prefixRow?.value, equals('A-'));
      expect(seqRow?.value, equals('25'));
    });

    test(
        '#1058 DGI-09: preserves locally configured dgi_prefix on multi-terminal setup',
        () async {
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_prefix', value: 'B-'),
      );
      primingPort.payload = payload(
        highestSequenceNumber: 0,
        fiscalConfig: {
          'tenantId': 'tenant-founder-01',
          'businessName': 'Café Piloto',
          'ruc': 'J0310000001234',
          'fiscalRegime': 'CUOTA_FIJA',
          'taxRate': 0.0,
          'pricesIncludeTax': true,
          'commercialFxSpread': 36.5,
          'dgiPrefix': 'A-',
          'dgiInitialSequence': 100,
          'configVersion': {
            'revision': 5,
            'fingerprint': 'fiscal-fp-sha256-1058b',
          },
          'generatedAt': '2026-12-09T12:00:00.000Z',
        },
      );

      await service.primeTerminal();

      final prefixRow =
          await database.localConfigDao.getConfigByKey('dgi_prefix');
      final seqRow =
          await database.localConfigDao.getConfigByKey('dgi_current_number');
      expect(prefixRow?.value, equals('B-'));
      expect(seqRow?.value, equals('100'));
    });
  });
}

ProductEntity _copyWithSku(ProductEntity source, String sku) {
  return ProductEntity(
    id: source.id,
    name: source.name,
    uom: source.uom,
    stock: source.stock,
    averageCost: source.averageCost,
    sellPrice: source.sellPrice,
    isActive: source.isActive,
    sku: sku,
    barcode: source.barcode,
    category: source.category,
    categoryId: source.categoryId,
    isPrepared: source.isPrepared,
    productType: source.productType,
    mappingVersionId: source.mappingVersionId,
    insumoId: source.insumoId,
    createdAt: source.createdAt,
    inventoryPolicy: source.inventoryPolicy,
    directStockInsumoId: source.directStockInsumoId,
    taxRate: source.taxRate,
    isTaxExempt: source.isTaxExempt,
    tenantId: source.tenantId,
  );
}
