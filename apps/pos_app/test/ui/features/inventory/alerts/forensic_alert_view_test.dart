import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/models/human_authorization/assertion_v1.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_entity.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_lifecycle_outbox_entity.dart';
import 'package:pos_app/data/services/inventory/forensic_alert_lifecycle_outbox.dart';
import 'package:pos_app/domain/models/inventory/forensic_alert.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/security/device_sync_credential_record.dart';
import 'package:pos_app/domain/security/device_sync_credential_store.dart';
import 'package:pos_app/domain/security/ohac_authorization_port.dart';
import 'package:pos_app/presentation/services/alert_service_impl.dart';
import 'package:pos_app/ui/features/inventory/alerts/forensic_alert_view.dart';
import 'package:pos_app/ui/features/inventory/alerts/forensic_alert_view_model.dart';
import 'package:provider/provider.dart';

/// Issue #492 (T2/T7 verifier findings): real widget-tree behavior of the
/// forensic-alert lifecycle screen. The OHAC port, credential store, and
/// lifecycle outbox are hand-written fakes of the injected ports — the code
/// under test is the view itself, never faked.
class _FakeAuthRepository implements AuthRepository {
  _FakeAuthRepository(this._user);

  final User? _user;

  @override
  Future<User?> getCurrentUser() async => _user;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeCredentialStore implements DeviceSyncCredentialStore {
  const _FakeCredentialStore();

  @override
  Future<DeviceSyncCredentialRecord?> readCredential() async =>
      DeviceSyncCredentialRecord(
        credentialId: 'cred-1',
        tenantId: 'tenant-492',
        deviceId: 'TERM-492',
        renewalSecret: 'renewal-secret-material',
        credentialVersion: 1,
        expiresAt: DateTime.utc(2099, 1, 1),
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeOhacPort implements OhacAuthorizationPort {
  _FakeOhacPort(this._outcome);

  final OhacAssertionResult _outcome;
  OhacAuthorizationRequest? lastRequest;

  @override
  Future<OhacAssertionResult> authorizeOperation(
    OhacAuthorizationRequest request,
  ) async {
    lastRequest = request;
    return _outcome;
  }
}

class _FakeLifecycleOutbox implements ForensicAlertLifecycleOutbox {
  final appliedTransitions = <String>[];
  final updatedAlerts = <ForensicAlertEntity>[];
  final enqueuedEvents = <ForensicAlertLifecycleOutboxEntity>[];

  @override
  String get outboxId => ForensicAlertLifecycleOutbox.defaultOutboxId;

  @override
  Future<void> applyLocalTransitionAndEnqueue({
    required ForensicAlertEntity updatedAlert,
    required ForensicAlertLifecycleOutboxEntity outboxEvent,
  }) async {
    updatedAlerts.add(updatedAlert);
    enqueuedEvents.add(outboxEvent);
    appliedTransitions.add(outboxEvent.requestedTransition);
  }

  @override
  Future<int> nextLocalMonotonicSeq() async => 1;

  @override
  Future<int> countQuarantined() async => 0;

  @override
  Future<List<ForensicAlertLifecycleOutboxEntity>> getQuarantinedEvents() async =>
      const [];

  @override
  Future<void> drainSafely(String trigger) async {}

  @override
  Future<int?> lowestQuarantinedAssertionSequence() async => null;

  @override
  Future<int?> lowestUnconsumedAssertionSequence() async => null;

  @override
  Future<void> drainPending() async {}

  @override
  void start({Stream<bool>? connectivityStream}) {}

  @override
  Future<void> stop() async {}
}

void main() {
  late AlertServiceImpl alertService;
  late ForensicAlertViewModel viewModel;
  late _FakeLifecycleOutbox outbox;

  Widget buildApp({
    AuthRepository? authRepository,
    OhacAuthorizationPort? ohacPort,
    DeviceSyncCredentialStore? credentialStore,
  }) {
    return MaterialApp(
      home: MultiProvider(
        providers: [
          ChangeNotifierProvider<ForensicAlertViewModel>.value(
            value: viewModel,
          ),
          if (authRepository != null)
            Provider<AuthRepository>.value(value: authRepository),
          if (ohacPort != null) Provider<OhacAuthorizationPort>.value(value: ohacPort),
          Provider<ForensicAlertLifecycleOutbox>.value(value: outbox),
          if (credentialStore != null)
            Provider<DeviceSyncCredentialStore>.value(value: credentialStore),
        ],
        child: const ForensicAlertView(),
      ),
    );
  }

  setUp(() {
    alertService = AlertServiceImpl();
    viewModel = ForensicAlertViewModel(alertService);
    outbox = _FakeLifecycleOutbox();
  });

  tearDown(() {
    viewModel.dispose();
    alertService.dispose();
  });

  testWidgets(
      'renders an explicit empty state when no session alerts exist',
      (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    expect(
        find.text('Todavía no hay alertas activas para esta tienda.'),
        findsOneWidget);
    expect(find.text('Bandeja persistente de alertas.'), findsOneWidget);
  });

  testWidgets(
      'an active alert acknowledges through the full OHAC path and persists the local transition + outbox event',
      (tester) async {
    const manager = User(
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Gerente',
      role: UserRole.manager,
      isActive: true,
    );
    alertService.publishAlert(
      ForensicAlert(
        id: 'aaaaaaa1-1111-4111-8111-111111111101',
        alertType: 'LOW_STOCK',
        severity: 'high',
        message: 'Stock bajo en Base de Café.',
        createdAt: DateTime(2026, 6, 1, 10),
        metadata: const <String, dynamic>{
          'item': 'Base de Café',
          'currentStock': 1.5,
          'parLevel': 3.0,
          'originDocument': 'session-low-stock',
          'movementType': 'LOW_STOCK_THRESHOLD',
          'sourceMovementId': 'mov-1',
        },
      ),
    );

    final ohacPort = _FakeOhacPort(
      OhacAssertionAuthorized(
        OhacAssertionV1(
          schema: 'ohac.assertion.v1',
          assertionId: 'assertion-1',
          tenantId: 'tenant-492',
          terminalId: 'TERM-492',
          deviceCredentialId: 'cred-1',
          deviceCredentialVersion: '1',
          epochSequence: '1',
          epochDigest: 'sha256:${'e' * 64}',
          authorizerUserId: manager.id,
          operatorUserId: manager.id,
          authorizerRole: 'MANAGER',
          permissionsUsed: const ['inventory.alerts.lifecycle.manage'],
          operationType: 'forensic-alert.lifecycle.v1',
          operationSchema: 'forensic-alert.lifecycle.v1',
          operationDigest: 'sha256:${'d' * 64}',
          localAuthorizationSequence: '7',
          localAuditId: 'audit-1',
          localAuditEntryHash: 'sha256:${'h' * 64}',
          posBuild: 'pos-build-492',
          policySchema: 'ohac.staff-policy-epoch.v1',
          trustLevel: 'APPLICATION_SANDBOX_SOFTWARE',
          authorizedAt: '2026-12-18T03:00:00Z',
          digest: 'sha256:${'g' * 64}',
        ),
      ),
    );

    await tester.pumpWidget(buildApp(
      authRepository: _FakeAuthRepository(manager),
      ohacPort: ohacPort,
      credentialStore: const _FakeCredentialStore(),
    ));
    await tester.pumpAndSettle();

    expect(find.text('Stock bajo en Base de Café.'), findsOneWidget);
    expect(find.text('Activa'), findsOneWidget);
    expect(find.text('RECONOCER'), findsOneWidget);
    expect(find.text('RESOLVER'), findsOneWidget);

    await tester.tap(find.text('RECONOCER'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, 'Gerencia enterada');
    await tester.enterText(find.byType(TextField).last, '1234');
    await tester.tap(find.text('CONFIRMAR RECONOCIMIENTO'));
    await tester.pumpAndSettle();

    // Dialog closed after the authorized transition.
    expect(find.text('CONFIRMAR RECONOCIMIENTO'), findsNothing);

    // The OHAC port saw the fresh PIN and the dedicated lifecycle permission.
    expect(ohacPort.lastRequest, isNotNull);
    expect(ohacPort.lastRequest!.pin, '1234');
    expect(
      ohacPort.lastRequest!.permissionsUsed,
      contains('inventory.alerts.lifecycle.manage'),
    );

    // The local transition + outbox event were persisted atomically.
    expect(outbox.enqueuedEvents, hasLength(1));
    expect(outbox.enqueuedEvents.single.requestedTransition, 'acknowledged');
    expect(outbox.updatedAlerts.single.status, 'acknowledged');
    expect(outbox.updatedAlerts.single.note, 'Gerencia enterada');
    expect(
      outbox.updatedAlerts.single.acknowledgedAt,
      isNotNull,
    );
  });

  testWidgets(
      'without the OHAC providers no local lifecycle transition is persisted and an error is shown',
      (tester) async {
    const manager = User(
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Gerente',
      role: UserRole.manager,
      isActive: true,
    );
    alertService.publishAlert(
      ForensicAlert(
        id: 'aaaaaaa1-1111-4111-8111-111111111101',
        alertType: 'LOW_STOCK',
        severity: 'high',
        message: 'Stock bajo en Base de Café.',
        createdAt: DateTime(2026, 6, 1, 10),
      ),
    );

    // Auth repository + outbox exist, but the OHAC authorization port and
    // the device sync credential store are absent: the old local-only
    // fallback is gone (#492 S3) — the view must fail closed.
    await tester.pumpWidget(buildApp(
      authRepository: _FakeAuthRepository(manager),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('RECONOCER'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, 'Nota sin OHAC');
    await tester.enterText(find.byType(TextField).last, '1234');
    await tester.tap(find.text('CONFIRMAR RECONOCIMIENTO'));
    await tester.pumpAndSettle();

    expect(find.text('Autorización OHAC no disponible.'), findsOneWidget);
    expect(outbox.enqueuedEvents, isEmpty);
    expect(outbox.updatedAlerts, isEmpty);
    // The dialog stays open; the alert keeps its original state.
    expect(find.text('CONFIRMAR RECONOCIMIENTO'), findsOneWidget);
    expect(find.text('Activa'), findsOneWidget);
  });

  testWidgets(
      'an OHAC denial shows the denial reason and persists no transition',
      (tester) async {
    const manager = User(
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Gerente',
      role: UserRole.manager,
      isActive: true,
    );
    alertService.publishAlert(
      ForensicAlert(
        id: 'aaaaaaa1-1111-4111-8111-111111111101',
        alertType: 'LOW_STOCK',
        severity: 'high',
        message: 'Stock bajo en Base de Café.',
        createdAt: DateTime(2026, 6, 1, 10),
      ),
    );

    await tester.pumpWidget(buildApp(
      authRepository: _FakeAuthRepository(manager),
      ohacPort: _FakeOhacPort(
        const OhacAssertionDenied('OHAC_PIN_MISMATCH'),
      ),
      credentialStore: const _FakeCredentialStore(),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('RECONOCER'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, 'PIN errado');
    await tester.enterText(find.byType(TextField).last, '9999');
    await tester.tap(find.text('CONFIRMAR RECONOCIMIENTO'));
    await tester.pumpAndSettle();

    expect(find.textContaining('OHAC_PIN_MISMATCH'), findsOneWidget);
    expect(outbox.enqueuedEvents, isEmpty);
    expect(find.text('CONFIRMAR RECONOCIMIENTO'), findsOneWidget);
  });

  testWidgets(
      'a resolved alert renders no acknowledge or resolve action',
      (tester) async {
    alertService.publishAlert(
      ForensicAlert(
        id: 'alert-2',
        alertType: 'COUNT_VARIANCE',
        severity: 'critical',
        message: 'Conteo con variación relevante.',
        createdAt: DateTime(2026, 6, 2, 10),
        status: 'resolved',
        note: 'Compensado con ajuste aprobado',
        actorLabel: 'auditor-1',
        sourceDocumentId: 'count-1',
        sourceDocumentType: 'COUNT_SESSION',
        metadata: const <String, dynamic>{
          'item': 'Leche',
        },
      ),
    );

    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Todas'));
    await tester.pumpAndSettle();

    expect(find.text('Resuelta'), findsOneWidget);
    expect(find.text('Variación de conteo'), findsOneWidget);
    expect(find.text('COUNT_VARIANCE'), findsNothing);
    expect(find.text('Crítica'), findsOneWidget);
    expect(find.text('CRITICAL'), findsNothing);
    expect(
        find.text('Documento origen: COUNT_SESSION · count-1'), findsOneWidget);
    expect(find.text('Compensado con ajuste aprobado'), findsOneWidget);
    // #492 (S4): a resolved alert can only regress, so it exposes no
    // lifecycle action — not even a disabled one.
    expect(find.text('RECONOCER'), findsNothing);
    expect(find.text('RESOLVER'), findsNothing);
  });

  testWidgets(
      'a superseded alert renders no acknowledge or resolve action',
      (tester) async {
    alertService.publishAlert(
      ForensicAlert(
        id: 'alert-3',
        alertType: 'LARGE_SHRINKAGE',
        severity: 'high',
        message: 'Merma reemplazada por otra alerta.',
        createdAt: DateTime(2026, 6, 3, 10),
        status: 'superseded',
        metadata: const <String, dynamic>{'item': 'Harina'},
      ),
    );

    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Todas'));
    await tester.pumpAndSettle();

    expect(find.text('Reemplazada'), findsOneWidget);
    // #492 (S4): 'superseded' is system-only and rank 3; resolving or
    // acknowledging it locally would be a monotonic regression.
    expect(find.text('RECONOCER'), findsNothing);
    expect(find.text('RESOLVER'), findsNothing);
  });

  testWidgets(
      'an acknowledged alert offers resolution but not acknowledgement',
      (tester) async {
    alertService.publishAlert(
      ForensicAlert(
        id: 'alert-4',
        alertType: 'LOW_STOCK',
        severity: 'high',
        message: 'Stock bajo en Base de Café.',
        createdAt: DateTime(2026, 6, 4, 10),
        status: 'acknowledged',
        note: 'Gerencia enterada',
        metadata: const <String, dynamic>{},
      ),
    );

    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Reconocidas'));
    await tester.pumpAndSettle();

    expect(find.text('Reconocida'), findsOneWidget);
    expect(find.text('RECONOCER'), findsNothing);
    expect(find.text('RESOLVER'), findsOneWidget);
  });
}
