import 'dart:developer' as developer;

import '../database/app_database.dart';
import '../models/catalog/catalog_value_entity.dart';
import '../models/inventory/product_entity.dart';
import '../models/local_config_entity.dart';
import '../ports/activation_priming_port.dart';
import 'fiscal_inbox_handler.dart';
import 'restaurant_topology_hydration.dart';
import 'sales/dgi_numbering_service_impl.dart';
import '../../core/utils/numeric_utils.dart';

/// The outcome of applying a priming payload to the local database.
class ActivationPrimingResult {
  final String status;
  final int appliedProducts;
  final int appliedCatalogValues;

  /// Whether the payload carried a fiscal snapshot envelope at all. A tenant
  /// without fiscal setup legitimately primes without one; the later
  /// `REQUIRED_CONFIG_LOCAL` check fails closed in that case.
  final bool fiscalEnvelopePresent;

  /// The named outcome of `FiscalInboxHandler.handleFiscalEnvelope`, null
  /// when no fiscal envelope was present in the payload.
  final FiscalInboxOutcome? fiscalOutcome;

  /// The server's inbound version at priming time. Recorded ONLY under
  /// [ActivationPrimingService.primingVersionKey], never under
  /// `last_inbound_sync_version`.
  final int serverCurrentVersion;

  const ActivationPrimingResult({
    required this.status,
    required this.appliedProducts,
    required this.appliedCatalogValues,
    required this.fiscalEnvelopePresent,
    required this.fiscalOutcome,
    required this.serverCurrentVersion,
  });
}

/// L1-10b: primes a fresh terminal with its tenant's catalog and fiscal
/// projection BEFORE activation runs, breaking the bootstrap cycle (#469):
/// a pilot POS starts empty, the device credential requires a finalized
/// activation attempt, and finalizing requires a local catalog and fiscal
/// projection that normally only arrive over device-gated `/v1/sync/*`.
///
/// The payload comes from the human-authenticated
/// `GET onboarding/terminals/priming` surface and is applied to local SQLite
/// through the real DAOs, using the same entity and field mapping the inbound
/// device projection in `SyncService` uses for products and catalog values,
/// and `FiscalInboxHandler.handleFiscalEnvelope` for the fiscal envelope.
///
/// CRITICAL CONSTRAINT: this path deliberately does NOT write
/// `last_inbound_sync_version`. That key is the cursor for subsequent delta
/// pulls, and priming delivers only a subset of delta types (no users, no
/// recipes, no insumos). Advancing the cursor here would make the later full
/// device sync skip every type priming never delivered and leave a silently
/// incomplete terminal. Priming's delivered version is recorded under
/// [primingVersionKey], a distinct key, instead.
class ActivationPrimingService {
  /// Distinct marker key for the priming-delivered inbound version. Never a
  /// substitute for, and never written to, `last_inbound_sync_version`.
  static const String primingVersionKey = 'last_priming_inbound_version';

  static const String _inboundSyncCursorKey = 'last_inbound_sync_version';

  final AppDatabase _database;
  final ActivationPrimingPort _primingPort;
  final FiscalInboxHandler? _fiscalInboxHandler;

  ActivationPrimingService({
    required AppDatabase database,
    required ActivationPrimingPort primingPort,
    FiscalInboxHandler? fiscalInboxHandler,
  })  : _database = database,
        _primingPort = primingPort,
        _fiscalInboxHandler = fiscalInboxHandler;

  /// Fetches the priming payload and applies it to local SQLite. A malformed
  /// or partial payload raises [TerminalPrimingPayloadException]; a fiscal
  /// application conflict raises the handler's named exceptions — both let
  /// the caller block activation instead of proceeding half-primed.
  Future<ActivationPrimingResult> primeTerminal() async {
    // D-6 / #526 unit B5: offer this terminal's local fiscal cursor to the
    // backend replay tripwire BEFORE any local application. When the cloud
    // already issued that sequence — or cannot read its own MAX — the port
    // raises [FiscalSequenceRecoveryRequiredError] and the caller blocks
    // activation with an operator-visible message. The cursor is never
    // renumbered here: refusal is a stop, not a clamp. A fresh terminal with
    // no cursor proposes nothing and cannot be self-blocked.
    final cursorEntity =
        await _database.localConfigDao.getConfigByKey('dgi_current_number');
    final proposedSequence = int.tryParse(cursorEntity?.value ?? '');

    final payload = await _primingPort.fetchPrimingPayload(
      proposedSequence: proposedSequence,
    );

    // 1. Products — faithful dedicated applier using the same entity and
    //    field mapping as the inbound projection in SyncService (including
    //    the existing-row fallbacks for fields the payload does not carry).
    final productEntities = <ProductEntity>[];
    for (final map in payload.products) {
      final id = map['id'] as String;
      final existing = await _database.productDao.findProductById(id);
      final rawType = map['productType'] as String?;
      final pType = (rawType == 'COMPOUND' || rawType == 'PREPARED')
          ? rawType!
          : 'SIMPLE';
      productEntities.add(
        ProductEntity(
          id: id,
          name: map['name'] as String,
          uom: map['uom'] as String? ?? 'UND',
          stock: asDouble(map['stock']) ?? 0.0,
          averageCost: asDouble(map['averageCost']) ?? 0.0,
          sellPrice: asDouble(map['sellPrice']) ?? 0.0,
          isActive: map['isActive'] as bool? ?? true,
          sku: map['sku'] as String? ?? existing?.sku,
          barcode: map['barcode'] as String? ?? existing?.barcode,
          category: map['category'] as String? ?? existing?.category,
          // T0.5c: absent key (older backend) keeps the previously resolved
          // id; an explicit null is authoritative and clears it. A plain
          // `?? existing` fallback could never clear a stale id.
          categoryId: map.containsKey('categoryId')
              ? map['categoryId']?.toString()
              : existing?.categoryId,
          isPrepared: pType == 'PREPARED' || pType == 'COMPOUND',
          productType: pType,
          mappingVersionId: map['mappingVersionId'] as String?,
          insumoId: map['insumoId'] as String?,
          createdAt: map['createdAt']?.toString() ?? existing?.createdAt,
          tenantId: map['tenantId'] as String? ?? existing?.tenantId,
          taxRate: asDouble(map['taxRate']) ?? 0.0,
          isTaxExempt: map['isTaxExempt'] as bool? ?? false,
          inventoryPolicy:
              map['inventoryPolicy'] as String? ?? existing?.inventoryPolicy,
          directStockInsumoId:
              map['directStockInsumoId'] as String? ?? existing?.directStockInsumoId,
        ),
      );
    }

    if (productEntities.isNotEmpty) {
      await _database.productDao.insertProducts(productEntities);
    }

    // 2. Catalog Values — same mapping as the inbound projection.
    final catalogEntities = payload.catalogValues
        .map((map) {
          return CatalogValueEntity(
            id: map['id'] as String,
            catalogType: map['catalogType'] as String,
            code: map['code'] as String,
            name: map['name'] as String,
            isActive: map['isActive'] as bool? ?? true,
            sortOrder: asInt(map['sortOrder']) ?? 0,
          );
        })
        .toList(growable: false);

    if (catalogEntities.isNotEmpty) {
      await _database.catalogValueDao.insertCatalogValues(catalogEntities);
    }

    // 3. Fiscal configuration projection through the fiscal inbox handler.
    //    Fail closed: the default throwOnConflict=true surfaces the handler's
    //    named integrity/staleness exceptions so the caller blocks activation
    //    rather than activating on an unverified fiscal projection.
    final fiscalEnvelope = payload.fiscalEnvelope;
    FiscalInboxOutcome? fiscalOutcome;
    if (fiscalEnvelope != null) {
      final handler = _fiscalInboxHandler ?? FiscalInboxHandler(_database);
      fiscalOutcome = await handler.handleFiscalEnvelope(fiscalEnvelope);
    }

    // 3b. D-6: record the highest sequence issued in cloud for this tenant.
    //     When a terminal is reinstalled or replaced, the fiscal sequence must
    //     advance beyond this value rather than restarting at 1.
    if (payload.highestSequenceNumber > 0) {
      await _database.localConfigDao.saveConfig(
        LocalConfigEntity(
          key: 'dgi_cloud_highest_sequence',
          value: payload.highestSequenceNumber.toString(),
          description:
              'Highest invoice sequence already issued in cloud for this tenant (D-6). '
              'Used to seed fiscal sequence on reinstalled terminals.',
        ),
      );
    }

    // 3c. Auto-initialize local DGI sequence ONLY when absent or blank (never
    //     overwriting an existing valid or corrupt non-empty cursor per D-1/D-18).
    final isCursorAbsentOrBlank =
        cursorEntity == null || cursorEntity.value.trim().isEmpty;
    if (isCursorAbsentOrBlank) {
      final existingPrefixRow =
          await _database.localConfigDao.getConfigByKey('dgi_prefix');
      final existingPrefix = existingPrefixRow?.value.trim() ?? '';
      final cloudPrefix =
          fiscalEnvelope?['dgiPrefix']?.toString().trim() ?? '';
      final resolvedPrefix =
          existingPrefix.isNotEmpty ? existingPrefix : cloudPrefix;
      final cloudInitialSeq = asInt(fiscalEnvelope?['dgiInitialSequence']);
      final minFromCloud = payload.highestSequenceNumber >= 0
          ? payload.highestSequenceNumber + 1
          : 1;
      final nextStart =
          (cloudInitialSeq != null && cloudInitialSeq > minFromCloud)
              ? cloudInitialSeq
              : minFromCloud;
      await DgiNumberingServiceImpl(
        _database.localConfigDao,
      ).initializeRange(
        prefix: resolvedPrefix,
        start: nextStart,
      );
    }

    // 3d. BCN official exchange rate projection (when delivered by priming).
    final bcnRate = payload.bcnOfficialExchangeRate;
    if (bcnRate != null && bcnRate.isFinite && bcnRate > 0) {
      await _database.localConfigDao.saveConfig(
        LocalConfigEntity(
          key: 'bcn_official_exchange_rate',
          value: bcnRate.toString(),
          description: 'Projected BCN official exchange rate from priming',
        ),
      );
    }

    // 3e. Restaurant areas & tables topology projection (RESTAURANT / HYBRID).
    if (payload.restaurantAreas != null) {
      await RestaurantTopologyHydration.apply(
        _database,
        areas: payload.restaurantAreas!,
        tables: payload.restaurantTables ?? const [],
      );
    }

    // 4. Record that priming happened — under the DISTINCT priming key. The
    //    inbound sync cursor `last_inbound_sync_version` is deliberately not
    //    touched: priming delivers a subset of delta types, and advancing
    //    that cursor would skip users, recipes and insumos on the later full
    //    device sync, leaving a silently incomplete terminal.
    await _database.localConfigDao.saveConfig(
      LocalConfigEntity(
        key: primingVersionKey,
        value: payload.currentVersion.toString(),
        description:
            'Inbound version delivered by activation priming (subset of delta '
            'types). The device sync cursor $_inboundSyncCursorKey is '
            'deliberately not advanced here.',
      ),
    );

    developer.log(
      '[PRIMING] applied=true products=${productEntities.length} '
      'catalogValues=${catalogEntities.length} '
      'fiscalPresent=${fiscalEnvelope != null} '
      'version=${payload.currentVersion}',
      name: 'ActivationPrimingService',
    );

    return ActivationPrimingResult(
      status: payload.status,
      appliedProducts: productEntities.length,
      appliedCatalogValues: catalogEntities.length,
      fiscalEnvelopePresent: fiscalEnvelope != null,
      fiscalOutcome: fiscalOutcome,
      serverCurrentVersion: payload.currentVersion,
    );
  }

  /// Ensures a wiped/reactivated terminal (#566) automatically receives the
  /// tenant's fiscal projection (FX rates, DGI metadata) and initializes its
  /// local DGI sequence cursor at `max(cloud issued) + 1` on its first online
  /// login, without repeating the activation wizard or restarting at folio 1.
  ///
  /// Returns `false` immediately when both the fiscal projection and DGI
  /// cursor are already present locally (zero network overhead on normal
  /// logins).
  Future<bool> primeIfNeededAfterLogin() async {
    final currentSeqRow =
        await _database.localConfigDao.getConfigByKey('dgi_current_number');
    final currentSeq = int.tryParse(currentSeqRow?.value.trim() ?? '');
    final fxRow = await _database.localConfigDao
        .getConfigByKey(FiscalProjectionKeys.commercialExchangeRate);
    final bcnFxRow = await _database.localConfigDao
        .getConfigByKey('bcn_official_exchange_rate');
    final hasFx = (fxRow?.value.trim().isNotEmpty ?? false);
    final hasBcnFx = (bcnFxRow?.value.trim().isNotEmpty ?? false);
    final hasSeq = currentSeq != null && currentSeq >= 1;

    if (hasSeq && hasFx && hasBcnFx) {
      return false;
    }

    await primeTerminal();

    final seqAfterPrimeRow =
        await _database.localConfigDao.getConfigByKey('dgi_current_number');
    final seqAfterPrime = int.tryParse(seqAfterPrimeRow?.value.trim() ?? '');
    if (seqAfterPrime == null || seqAfterPrime < 1) {
      final cloudHighestRow = await _database.localConfigDao
          .getConfigByKey('dgi_cloud_highest_sequence');
      final cloudHighest = int.tryParse(cloudHighestRow?.value.trim() ?? '') ?? 0;
      final existingPrefixRow =
          await _database.localConfigDao.getConfigByKey('dgi_prefix');
      final nextStart = cloudHighest >= 0 ? cloudHighest + 1 : 1;

      await DgiNumberingServiceImpl(
        _database.localConfigDao,
      ).initializeRange(
        prefix: existingPrefixRow?.value ?? '',
        start: nextStart,
      );
    }

    return true;
  }
}
