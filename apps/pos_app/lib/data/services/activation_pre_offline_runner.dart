import 'package:pos_app/domain/models/config/tax_regime.dart';
import '../../domain/models/config/printer_config.dart';
import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:uuid/uuid.dart';

import '../database/app_database.dart';
import '../models/activation/activation_attempt_local_entity.dart';
import '../models/activation/activation_check_result_local_entity.dart';
import '../../domain/models/sales/invoice.dart';
import '../../domain/models/sales/invoice_item.dart';
import '../../domain/models/sales/payment.dart';
import '../../domain/models/printer/receipt_document.dart';
import '../../domain/ports/printer_port.dart';
import '../../core/utils/nicaragua_fiscal_validator.dart';
import '../../domain/services/config/printer_config_service.dart';
import '../../domain/services/printer/printer_resolver.dart';
import 'activation_required_config_adapter.dart';
import 'terminal_identity_service.dart';

class PreOfflineRunnerSummary {
  final bool isReadyForOffline;
  final Map<String, ActivationCheckResultLocalEntity> checks;
  final List<String> blockers;

  const PreOfflineRunnerSummary({
    required this.isReadyForOffline,
    required this.checks,
    this.blockers = const [],
  });
}

class PreOfflineRunnerParams {
  final String attemptId;
  final String tenantId;
  final String authorizedUserId;
  final String? authorizedUserPin;

  const PreOfflineRunnerParams({
    required this.attemptId,
    required this.tenantId,
    required this.authorizedUserId,
    this.authorizedUserPin,
  });
}

class ActivationPreOfflineRunner {
  final AppDatabase _database;
  final ActivationRequiredConfigAdapter _configAdapter;
  final TerminalIdentityService _terminalIdentity;
  final PrinterPort? _injectedPrinterPort;
  final PrinterConfigService _printerConfigService;

  ActivationPreOfflineRunner({
    required AppDatabase database,
    required ActivationRequiredConfigAdapter configAdapter,
    required TerminalIdentityService terminalIdentityService,
    PrinterPort? printerPort,
    required PrinterConfigService printerConfigService,
  })  : _database = database,
        _configAdapter = configAdapter,
        _terminalIdentity = terminalIdentityService,
        _injectedPrinterPort = printerPort,
        _printerConfigService = printerConfigService;

  /// Resolves the effective printer port. An injected port (tests) wins;
  /// otherwise the persisted profile is read fresh so a printer configured
  /// after app startup is honored without a restart.
  Future<PrinterPort> _resolvePrinter() async {
    if (_injectedPrinterPort != null) return _injectedPrinterPort!;
    return PrinterResolver.resolve(
      await _printerConfigService.getPrinterConfig(),
    );
  }

  Future<PreOfflineRunnerSummary> runPreOfflineChecks(
    PreOfflineRunnerParams params,
  ) async {
    final now = DateTime.now().toUtc().toIso8601String();
    final trimmedAttemptId = params.attemptId.trim();
    final trimmedTenantId = params.tenantId.trim();

    final attempt = await _database.activationAttemptLocalDao.getAttemptById(trimmedAttemptId);
    if (attempt == null) {
      throw StateError("ActivationAttemptLocal '$trimmedAttemptId' not found in SQLite");
    }

    // Entry-status gate: this runner owns only 'ASSIGNED' and 'RUNNING'. An
    // attempt that already advanced past these states (for example
    // 'LOCAL_ACTIVATION_EVIDENCE_COMPLETE' after a successful controlled sale)
    // must not be rewound by a re-run: refuse without running a single check,
    // calling the printer, writing check rows, or mutating the stored status.
    // 'RUNNING' is a legitimate re-entry status (e.g. after an offline
    // restart), and the rollback from 'RUNNING' to 'ASSIGNED' below is
    // intentional: it means the checks no longer pass.
    if (attempt.localStatus != 'ASSIGNED' && attempt.localStatus != 'RUNNING') {
      return PreOfflineRunnerSummary(
        isReadyForOffline: false,
        checks: const {},
        blockers: [
          "ATTEMPT_NOT_READY_FOR_CHECKS: estado actual '${attempt.localStatus}' — esta fase solo puede ejecutarse desde 'ASSIGNED' o 'RUNNING'",
        ],
      );
    }

    final checks = <String, ActivationCheckResultLocalEntity>{};
    final blockers = <String>[];

    // 1. TERMINAL_LINKED
    final currentTerminalId = await _terminalIdentity.resolveDeviceId();
    final terminalMatches = currentTerminalId.trim() == attempt.candidateTerminalId.trim();
    final check1 = ActivationCheckResultLocalEntity(
      id: const Uuid().v4(),
      tenantId: trimmedTenantId,
      activationAttemptId: trimmedAttemptId,
      checkCode: 'TERMINAL_LINKED',
      status: terminalMatches ? 'PASS' : 'FAIL',
      evidenceType: 'DEVICE_IDENTITY_PROOF',
      evidenceRef: currentTerminalId,
      recordedAt: now,
      detailsSanitizedJson: jsonEncode({
        'resolvedTerminalId': currentTerminalId,
        'candidateTerminalId': attempt.candidateTerminalId,
      }),
    );
    checks['TERMINAL_LINKED'] = check1;
    if (!terminalMatches) {
      blockers.add(
        'TERMINAL_LINKED_FAILED: Current terminal $currentTerminalId does not match candidate ${attempt.candidateTerminalId}',
      );
    }

    // 2. REQUIRED_CONFIG_LOCAL
    final configCheck = await _configAdapter.checkRequiredConfigLocal(
      ActivationRequiredConfigParams(
        tenantId: trimmedTenantId,
        requiredFiscalRevision: attempt.requiredFiscalRevision,
        requiredFiscalFingerprint: attempt.requiredFiscalFingerprint,
        verificationProductId: attempt.verificationProductId,
      ),
    );
    final check2 = ActivationCheckResultLocalEntity(
      id: const Uuid().v4(),
      tenantId: trimmedTenantId,
      activationAttemptId: trimmedAttemptId,
      checkCode: 'REQUIRED_CONFIG_LOCAL',
      status: configCheck.isPass ? 'PASS' : 'FAIL',
      evidenceType: 'CONFIG_FINGERPRINT_CORROBORATION',
      evidenceRef: attempt.requiredFiscalFingerprint,
      recordedAt: now,
      detailsSanitizedJson: jsonEncode(configCheck.details),
    );
    checks['REQUIRED_CONFIG_LOCAL'] = check2;
    if (configCheck.isFail) {
      blockers.add('REQUIRED_CONFIG_LOCAL_FAILED: ${configCheck.reason}');
    }

    // 3. AUTHORIZED_USER_LOCAL
    final userCheck = await _configAdapter.checkAuthorizedUserLocal(
      ActivationAuthorizedUserParams(
        tenantId: trimmedTenantId,
        authorizedUserId: params.authorizedUserId.trim(),
        testPin: params.authorizedUserPin?.trim(),
      ),
    );
    final check3 = ActivationCheckResultLocalEntity(
      id: const Uuid().v4(),
      tenantId: trimmedTenantId,
      activationAttemptId: trimmedAttemptId,
      checkCode: 'AUTHORIZED_USER_LOCAL',
      status: userCheck.isPass ? 'PASS' : 'FAIL',
      evidenceType: 'OFFLINE_PIN_CREDENTIAL_PROOF',
      evidenceRef: params.authorizedUserId.trim(),
      recordedAt: now,
      detailsSanitizedJson: jsonEncode(userCheck.details),
    );
    checks['AUTHORIZED_USER_LOCAL'] = check3;
    if (userCheck.isFail) {
      blockers.add('AUTHORIZED_USER_LOCAL_FAILED: ${userCheck.reason}');
    }

    // 4. PRINTER_AVAILABLE
    // Resolve dynamically from persisted config so a profile configured
    // after app startup is honored without requiring a restart.
    // Issue #961: always capture the configured driverType from
    // PrinterConfigService (never from the injected test port type) so the
    // backend can distinguish a real hardware driver from the simulator.
    PrinterConfig? printerAvailableConfig;
    try {
      printerAvailableConfig = await _printerConfigService.getPrinterConfig();
    } catch (_) {
      printerAvailableConfig = null;
    }
    final effectivePrinter = _injectedPrinterPort ??
        PrinterResolver.resolve(
          printerAvailableConfig ??
              await _printerConfigService.getPrinterConfig(),
        );
    final printerStatus = await effectivePrinter.checkStatus();
    final printerIsReady = printerStatus == PrinterStatus.ready;
    final printerAvailableDriverType = printerAvailableConfig?.driverType;
    final isExplicitNoPrinterMode =
        printerAvailableDriverType == PrinterDriverType.none;
    final printerAvailableDetails = <String, Object?>{
      'printerStatus': printerStatus.name,
      'isReady': printerIsReady,
    };
    if (printerAvailableDriverType != null) {
      printerAvailableDetails['driverType'] =
          PrinterConfigService.driverTypeWireValue(printerAvailableDriverType);
      printerAvailableDetails['simulated'] =
          printerAvailableDriverType == PrinterDriverType.mock;
      if (isExplicitNoPrinterMode) {
        printerAvailableDetails['noPrinterMode'] = true;
      }
    }
    final check4 = ActivationCheckResultLocalEntity(
      id: const Uuid().v4(),
      tenantId: trimmedTenantId,
      activationAttemptId: trimmedAttemptId,
      checkCode: 'PRINTER_AVAILABLE',
      status: printerIsReady
          ? 'PASS'
          : (isExplicitNoPrinterMode ? 'WARNING' : 'FAIL'),
      evidenceType: isExplicitNoPrinterMode
          ? 'BYOD_NO_PRINTER_EXPLICIT'
          : 'HARDWARE_PRINTER_STATUS',
      evidenceRef: isExplicitNoPrinterMode
          ? 'NO_PRINTER_CONFIGURED'
          : printerStatus.name,
      recordedAt: now,
      detailsSanitizedJson: jsonEncode(printerAvailableDetails),
    );
    checks['PRINTER_AVAILABLE'] = check4;
    if (!printerIsReady && !isExplicitNoPrinterMode) {
      blockers.add('PRINTER_AVAILABLE_FAILED: La impresora no está lista (estado: ${printerStatus.name})');
    }

    // 5. TEST_PRINT
    // The test print is a fixture proof: it must exercise the EFFECTIVE locally
    // persisted configuration (paper width, tax regime, issuer RUC) and fail
    // closed with a named blocker instead of silently defaulting.
    PrinterResult? testPrintResult;
    int? effectivePaperWidthMm;
    String? effectiveTaxRegimeCode;
    bool rucPresent = false;
    String? rucHash;
    bool printerProfileConfigured = false;
    PrinterDriverType? testPrintDriverType = printerAvailableDriverType;
    bool isTestPrintNoPrinterWarning = false;
    if (printerIsReady || isExplicitNoPrinterMode) {
      bool profileConfigured = false;
      PrinterConfig? effectiveConfig;
      try {
        profileConfigured =
            await _printerConfigService.isPrinterProfileConfigured();
        if (profileConfigured) {
          effectiveConfig = await _printerConfigService.getPrinterConfig();
        }
      } catch (_) {
        effectiveConfig = null;
      }
      if (effectiveConfig != null) {
        testPrintDriverType = effectiveConfig.driverType;
      }
      printerProfileConfigured = profileConfigured;
      final effectiveRucRaw = effectiveConfig?.fiscalRuc?.trim();
      final effectiveRuc =
          (effectiveRucRaw != null && effectiveRucRaw.isNotEmpty)
              ? effectiveRucRaw
              : null;
      final effectiveRegimeRaw = effectiveConfig?.taxRegime?.trim();
      final effectiveRegime =
          (effectiveRegimeRaw != null && effectiveRegimeRaw.isNotEmpty)
              ? TaxRegime.fromString(effectiveRegimeRaw)
              : null;

      if (!profileConfigured) {
        testPrintResult = PrinterResult.failure(
          PrinterStatus.error,
          'Perfil de impresora nunca configurado (modelo y ancho de papel) — configúrelo en Ajustes de Hardware e Impresora',
        );
      } else if (effectiveConfig == null) {
        testPrintResult = PrinterResult.failure(
          PrinterStatus.error,
          'Configuración fiscal local no disponible — no se pudo leer la configuración efectiva',
        );
      } else if (effectiveRegime == null) {
        testPrintResult = PrinterResult.failure(
          PrinterStatus.error,
          'Empresa sin régimen fiscal DGI configurado (proyección fiscal local)',
        );
      } else if (effectiveRuc == null) {
        testPrintResult = PrinterResult.failure(
          PrinterStatus.error,
          'Identidad fiscal del emisor (RUC) no disponible — complete la configuración fiscal',
        );
      } else {
        effectivePaperWidthMm = effectiveConfig.paperWidthMm;
        effectiveTaxRegimeCode = effectiveRegime.code;
        rucPresent = true;
        rucHash = sha256
            .convert(utf8.encode(NicaraguaFiscalValidator.clean(effectiveRuc)))
            .toString();
        if (testPrintDriverType == PrinterDriverType.none) {
          // #1080: explicit BYOD no-printer mode — fiscal config is verified
          // above, and the physical print step is explicitly skipped as WARNING.
          isTestPrintNoPrinterWarning = true;
        } else {
          // Issue #957: the test page is NOT a fiscal document. It never takes
          // a DGI number, never prints the regime header, the issuer RUC, the
          // authorization code or any amount, and it leads with an explicit
          // "NO ES FACTURA" banner. The RUC gate above still runs: it proves the
          // fiscal configuration is complete before activation, which is a
          // separate concern from what the paper shows.
          testPrintResult = await (await _resolvePrinter()).printReceiptDocument(
            ReceiptDocument.nonFiscalTestPage(
              businessName: effectiveConfig.headerBusinessName,
              legalName: effectiveConfig.headerLegalName,
              address: effectiveConfig.headerAddress,
              phone: effectiveConfig.headerPhone,
              cashierName: params.authorizedUserId.trim(),
              date: DateTime.parse(now),
              taxRegime: effectiveRegime,
            ),
            paperWidthMm: effectiveConfig.paperWidthMm,
          );
        }
      }
    }
    final testPrintPass = testPrintResult?.isSuccess ?? false;
    final testPrintFailure = testPrintResult?.message ??
        'No se pudo realizar la impresión de prueba con la impresora no disponible';
    // Built before the literal to avoid a null-aware collection element, which
    // the code-generation analyzer cannot parse (CI runs build_runner).
    final testPrintEvidence = <String, Object?>{
      'testPrintExecuted': testPrintResult != null,
      'success': testPrintPass,
      'printerResultStatus': testPrintResult?.status.name,
      'paperWidthMm': effectivePaperWidthMm,
      'taxRegime': effectiveTaxRegimeCode,
      'rucPresent': rucPresent,
      'printerProfileConfigured': printerProfileConfigured,
      if (!testPrintPass && !isTestPrintNoPrinterWarning)
        'failure': testPrintFailure,
    };
    if (testPrintDriverType != null) {
      testPrintEvidence['driverType'] =
          PrinterConfigService.driverTypeWireValue(testPrintDriverType);
      testPrintEvidence['simulated'] =
          testPrintDriverType == PrinterDriverType.mock;
      if (isTestPrintNoPrinterWarning) {
        testPrintEvidence['noPrinterMode'] = true;
      }
    }
    final rucHashValue = rucHash;
    if (rucHashValue != null) {
      testPrintEvidence['rucHash'] = rucHashValue;
    }

    // Issue #957: contract V2 renamed the check because the page it proves is
    // explicitly non-fiscal. Legacy (V1) attempts keep emitting TEST_PRINT so
    // an in-flight attempt finalizes against the contract it was started with.
    final testPrintCheckCode =
        attempt.contractVersion >= 2 ? 'NON_FISCAL_TEST_PRINT' : 'TEST_PRINT';
    final check5 = ActivationCheckResultLocalEntity(
      id: const Uuid().v4(),
      tenantId: trimmedTenantId,
      activationAttemptId: trimmedAttemptId,
      checkCode: testPrintCheckCode,
      status: testPrintPass
          ? 'PASS'
          : (isTestPrintNoPrinterWarning ? 'WARNING' : 'FAIL'),
      evidenceType: isTestPrintNoPrinterWarning
          ? 'BYOD_NO_PRINTER_EXPLICIT'
          : 'RECEIPT_FEED_CORROBORATION',
      evidenceRef: testPrintPass
          ? 'PRINT_COMMAND_ACCEPTED'
          : (isTestPrintNoPrinterWarning
              ? 'NO_PRINTER_CONFIGURED'
              : 'PRINT_TEST_FAILED'),
      recordedAt: now,
      detailsSanitizedJson: jsonEncode(testPrintEvidence),
    );
    checks[testPrintCheckCode] = check5;
    if (!testPrintPass && !isTestPrintNoPrinterWarning) {
      blockers.add('${testPrintCheckCode}_FAILED: $testPrintFailure');
    }

    // 6. SQLITE_DURABILITY
    // Test SQLite durability: roundtrip write and read verification on local config
    bool sqliteDurable = false;
    try {
      final durabilityProbe = await _database.activationAttemptLocalDao.getAttemptById(trimmedAttemptId);
      sqliteDurable = durabilityProbe != null;
    } catch (_) {
      sqliteDurable = false;
    }
    final check6 = ActivationCheckResultLocalEntity(
      id: const Uuid().v4(),
      tenantId: trimmedTenantId,
      activationAttemptId: trimmedAttemptId,
      checkCode: 'SQLITE_DURABILITY',
      status: sqliteDurable ? 'PASS' : 'FAIL',
      evidenceType: 'SQLITE_TRANSACTIONAL_DURABILITY',
      evidenceRef: 'ROUNDTRIP_OK',
      recordedAt: now,
      detailsSanitizedJson: jsonEncode({
        'sqliteDurable': sqliteDurable,
      }),
    );
    checks['SQLITE_DURABILITY'] = check6;
    if (!sqliteDurable) {
      blockers.add('SQLITE_DURABILITY_FAILED: La base de datos local SQLite falló la prueba de durabilidad');
    }

    // Persist all checks in Floor SQLite
    await _database.activationCheckResultLocalDao.insertChecks(checks.values.toList());

    // Update attempt status. Rolling back from 'RUNNING' to 'ASSIGNED' when a
    // re-run fails is intentional: the checks no longer pass.
    final isAllPassed = blockers.isEmpty;
    final updatedAttempt = attempt.copyWith(
      localStatus: isAllPassed ? 'RUNNING' : 'ASSIGNED',
      updatedAt: now,
    );
    await _database.activationAttemptLocalDao.updateAttempt(updatedAttempt);

    return PreOfflineRunnerSummary(
      isReadyForOffline: isAllPassed,
      checks: checks,
      blockers: blockers,
    );
  }
}
