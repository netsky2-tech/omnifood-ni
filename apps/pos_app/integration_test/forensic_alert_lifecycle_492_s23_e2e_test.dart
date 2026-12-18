import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_entity.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_lifecycle_outbox_entity.dart';
import 'package:pos_app/data/services/inventory/forensic_alert_lifecycle_outbox.dart';
import 'package:pos_app/domain/security/forensic_alert_lifecycle_contract.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
      'E2E-492: offline forensic alert lifecycle transition + atomic outbox survives restart on S23',
      (tester) async {
    final dir = await getApplicationDocumentsDirectory();
    final dbPath = '${dir.path}/e2e_492_forensic_lifecycle.db';
    final file = File(dbPath);
    if (file.existsSync()) {
      file.deleteSync();
    }

    var db = await $FloorAppDatabase.databaseBuilder(dbPath).build();
    final outbox = ForensicAlertLifecycleOutbox(
      dao: db.forensicAlertLifecycleOutboxDao,
      syncDio: Dio(),
    );

    const alertId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const eventId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const actorId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const actedAt = '2026-12-18T04:00:00Z';

    final canonical = buildForensicAlertLifecycleCanonicalPayload(
      lifecycleEventId: eventId,
      idempotencyKey: eventId,
      alertId: alertId,
      requestedTransition: 'acknowledged',
      note: 'Verificado offline en S23',
      posActedAt: actedAt,
      localMonotonicSeq: '1',
      operatorUserId: actorId,
      authorizerUserId: actorId,
      sourceAlertVersion: 'local',
    );
    expect(canonical, isNotNull);

    await outbox.applyLocalTransitionAndEnqueue(
      updatedAlert: const ForensicAlertEntity(
        id: alertId,
        alertType: 'LARGE_SHRINKAGE',
        severity: 'HIGH',
        message: 'Merma offline S23',
        createdAt: '2026-12-18T03:55:00Z',
        status: 'acknowledged',
        note: 'Verificado offline en S23',
        actorLabel: actorId,
        actedAt: actedAt,
        acknowledgedAt: actedAt,
        acknowledgedNote: 'Verificado offline en S23',
        lastLifecycleEventId: eventId,
      ),
      outboxEvent: ForensicAlertLifecycleOutboxEntity(
        id: eventId,
        idempotencyKey: eventId,
        alertId: alertId,
        requestedTransition: 'acknowledged',
        normalizedNote: 'Verificado offline en S23',
        posActedAt: actedAt,
        localMonotonicSeq: 1,
        operatorUserId: actorId,
        authorizerUserId: actorId,
        sourceAlertVersion: 'local',
        operationDigest: canonical!.digest,
        assertionId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        localAuthorizationSequence: 1,
        assertionJson: jsonEncode({'schema': 'ohac.assertion.v1'}),
        createdAt: DateTime.now().millisecondsSinceEpoch,
      ),
    );

    // Close DB and reopen to verify restart survival on physical SQLite.
    await db.close();
    db = await $FloorAppDatabase.databaseBuilder(dbPath).build();

    final alerts = await db.forensicAlertDao.findAllAlerts();
    expect(alerts, hasLength(1));
    expect(alerts.first.status, 'acknowledged');
    expect(alerts.first.acknowledgedNote, 'Verificado offline en S23');

    final pending =
        await db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
    expect(pending, hasLength(1));
    expect(pending.first.id, eventId);
    expect(pending.first.operationDigest, canonical.digest);

    await db.close();
    if (file.existsSync()) {
      file.deleteSync();
    }

    debugPrint('[E2E-492][RESULT] ALL_PASSED (7 assertions)');
  });
}
