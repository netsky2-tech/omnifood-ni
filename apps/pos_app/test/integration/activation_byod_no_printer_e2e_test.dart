import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/activation/activation_attempt_local_entity.dart';
import 'package:pos_app/data/models/fiscal_config_local_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/security_profile_entity.dart';
import 'package:pos_app/data/models/user_entity.dart';
import 'package:pos_app/data/services/activation_pre_offline_runner.dart';
import 'package:pos_app/data/services/activation_required_config_adapter.dart';
import 'package:pos_app/data/services/local_auth_service.dart';
import 'package:pos_app/data/services/terminal_identity_service.dart';
import 'package:pos_app/domain/models/config/printer_config.dart';
import 'package:pos_app/domain/services/config/printer_config_service.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  group('BYOD no-printer activation pre-offline E2E (Real SQLite, #1080)', () {
    const tenantId = 'tenant-byod-1080';
    const attemptId = 'attempt-byod-1080';
    const terminalId = 'byod-s23-1080';
    const userId = 'user-owner-1080';
    const pin = '123456';
    const fiscalFingerprint = 'fp-byod-1080';

    late Directory tempDir;
    late AppDatabase db;
    late PrinterConfigService printerConfigService;
    late ActivationPreOfflineRunner runner;

    Future<void> seedBaseLocalState({required bool includeRuc}) async {
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'terminal_device_id', value: terminalId),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_prefix', value: '001-001-01'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_current_number', value: '1'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_range_end', value: '500'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'tax_regime', value: 'CUOTA_FIJA'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'commercial_exchange_rate', value: '36.50'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'bcn_official_exchange_rate', value: '36.6241'),
      );
      if (includeRuc) {
        await db.localConfigDao.saveConfig(
          LocalConfigEntity(
            key: PrinterConfigService.fiscalRucKey,
            value: 'J0310000001080',
          ),
        );
      }

      await db.fiscalConfigLocalDao.applyFiscalConfig(
        const FiscalConfigLocalEntity(
          tenantId: tenantId,
          revision: 1,
          fingerprint: fiscalFingerprint,
          payload: '{"businessName":"Cafe BYOD","ruc":"J0310000001080"}',
          appliedAt: '2026-12-09T10:00:00.000Z',
        ),
      );

      final localAuth = LocalAuthService();
      await db.userDao.insertUsers([
        UserEntity(
          id: userId,
          name: 'Owner BYOD',
          role: 'ADMIN',
          pinHash: '',
          isActive: true,
          tenantId: tenantId,
        ),
      ]);
      await db.securityProfileDao.insertProfiles([
        SecurityProfileEntity(
          userId: userId,
          pinHash: localAuth.hashPin(pin),
          isPinEnabled: true,
          isTotpEnabled: false,
        ),
      ]);

      await db.productDao.insertProducts([
        ProductEntity(
          id: 'prod-1080',
          name: 'Cafe Americano BYOD',
          uom: 'UND',
          stock: 10.0,
          averageCost: 20.0,
          sellPrice: 60.0,
          isActive: true,
          isPrepared: false,
          productType: 'SIMPLE',
          taxRate: 0.15,
          isTaxExempt: false,
          tenantId: tenantId,
        ),
      ]);

      await db.activationAttemptLocalDao.insertOrReplace(
        const ActivationAttemptLocalEntity(
          attemptId: attemptId,
          tenantId: tenantId,
          candidateTerminalId: terminalId,
          localStatus: 'ASSIGNED',
          requiredFiscalRevision: 1,
          requiredFiscalFingerprint: fiscalFingerprint,
          verificationProductId: 'prod-1080',
          assignedAt: '2026-12-09T10:00:00.000Z',
          updatedAt: '2026-12-09T10:00:00.000Z',
          contractVersion: 2,
        ),
      );
    }

    setUp(() async {
      tempDir = await Directory.systemTemp.createTemp('pos_byod_1080_');
      final dbPath = p.join(tempDir.path, 'pos_byod_1080.db');
      db = await $FloorAppDatabase.databaseBuilder(dbPath).build();
      printerConfigService = PrinterConfigService(db.localConfigDao);
      runner = ActivationPreOfflineRunner(
        database: db,
        configAdapter: ActivationRequiredConfigAdapter(database: db),
        terminalIdentityService: TerminalIdentityService(db.localConfigDao),
        printerConfigService: printerConfigService,
      );
    });

    tearDown(() async {
      printerConfigService.dispose();
      await db.close();
      if (tempDir.existsSync()) {
        await tempDir.delete(recursive: true);
      }
    });

    test(
      'PrinterDriverType.none passes pre-offline with explicit WARNING evidence and promotes attempt to RUNNING',
      () async {
        await seedBaseLocalState(includeRuc: true);
        await printerConfigService.confirmPrinterProfile(
          driverType: PrinterDriverType.none,
          paperWidthMm: 58,
        );
        await printerConfigService.savePrinterConfig(
          const PrinterConfig(
            driverType: PrinterDriverType.none,
            paperWidthMm: 58,
            taxRegime: 'CUOTA_FIJA',
            fiscalRuc: 'J0310000001080',
          ),
        );

        final summary = await runner.runPreOfflineChecks(
          const PreOfflineRunnerParams(
            attemptId: attemptId,
            tenantId: tenantId,
            authorizedUserId: userId,
            authorizedUserPin: pin,
          ),
        );

        expect(summary.blockers, isEmpty);
        expect(summary.isReadyForOffline, isTrue);

        final printerAvail = summary.checks['PRINTER_AVAILABLE']!;
        expect(printerAvail.status, 'WARNING');
        expect(printerAvail.evidenceType, 'BYOD_NO_PRINTER_EXPLICIT');
        expect(printerAvail.evidenceRef, 'NO_PRINTER_CONFIGURED');
        final availJson = jsonDecode(printerAvail.detailsSanitizedJson!)
            as Map<String, dynamic>;
        expect(availJson['driverType'], 'NONE');
        expect(availJson['noPrinterMode'], isTrue);
        expect(availJson['simulated'], isFalse);

        final testPrint = summary.checks['NON_FISCAL_TEST_PRINT']!;
        expect(testPrint.status, 'WARNING');
        expect(testPrint.evidenceType, 'BYOD_NO_PRINTER_EXPLICIT');
        expect(testPrint.evidenceRef, 'NO_PRINTER_CONFIGURED');
        final printJson = jsonDecode(testPrint.detailsSanitizedJson!)
            as Map<String, dynamic>;
        expect(printJson['driverType'], 'NONE');
        expect(printJson['noPrinterMode'], isTrue);
        expect(printJson['simulated'], isFalse);
        expect(printJson['rucPresent'], isTrue);

        final persistedAttempt =
            await db.activationAttemptLocalDao.getAttemptById(attemptId);
        expect(persistedAttempt?.localStatus, 'RUNNING');
      },
    );

    test(
      'PrinterDriverType.none still fails closed when issuer RUC is missing',
      () async {
        await seedBaseLocalState(includeRuc: false);
        await printerConfigService.confirmPrinterProfile(
          driverType: PrinterDriverType.none,
          paperWidthMm: 58,
        );
        await printerConfigService.savePrinterConfig(
          const PrinterConfig(
            driverType: PrinterDriverType.none,
            paperWidthMm: 58,
            taxRegime: 'CUOTA_FIJA',
          ),
        );

        final summary = await runner.runPreOfflineChecks(
          const PreOfflineRunnerParams(
            attemptId: attemptId,
            tenantId: tenantId,
            authorizedUserId: userId,
            authorizedUserPin: pin,
          ),
        );

        expect(summary.isReadyForOffline, isFalse);
        expect(
          summary.blockers,
          anyElement(contains('NON_FISCAL_TEST_PRINT_FAILED')),
        );
        expect(summary.checks['NON_FISCAL_TEST_PRINT']?.status, 'FAIL');
      },
    );

    test(
      'PrinterDriverType.mock still stamps simulated=true (#961 intact)',
      () async {
        await seedBaseLocalState(includeRuc: true);
        await printerConfigService.confirmPrinterProfile(
          driverType: PrinterDriverType.mock,
          paperWidthMm: 58,
        );
        await printerConfigService.savePrinterConfig(
          const PrinterConfig(
            driverType: PrinterDriverType.mock,
            paperWidthMm: 58,
            taxRegime: 'CUOTA_FIJA',
            fiscalRuc: 'J0310000001080',
          ),
        );

        final summary = await runner.runPreOfflineChecks(
          const PreOfflineRunnerParams(
            attemptId: attemptId,
            tenantId: tenantId,
            authorizedUserId: userId,
            authorizedUserPin: pin,
          ),
        );

        final availJson = jsonDecode(
          summary.checks['PRINTER_AVAILABLE']!.detailsSanitizedJson!,
        ) as Map<String, dynamic>;
        expect(availJson['driverType'], 'MOCK');
        expect(availJson['simulated'], isTrue);
        expect(availJson.containsKey('noPrinterMode'), isFalse);
      },
    );
  });
}
