import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { InboundSyncController } from '../../src/modules/sales/controllers/inbound-sync.controller';
import { InboundSyncService } from '../../src/modules/sales/services/inbound-sync.service';
import { Product } from '../../src/modules/inventory/entities/product.entity';
import { CatalogValue } from '../../src/modules/catalog/entities/catalog-value.entity';
import { Insumo } from '../../src/modules/inventory/entities/insumo.entity';
import { UomConversion } from '../../src/modules/inventory/entities/uom-conversion.entity';
import { Recipe } from '../../src/modules/inventory/entities/recipe.entity';
import { RecipeVersion } from '../../src/modules/inventory/entities/recipe-version.entity';
import { RecipeDetail } from '../../src/modules/inventory/entities/recipe-detail.entity';
import { ForensicAlert } from '../../src/modules/inventory/entities/forensic-alert.entity';
import { User } from '../../src/modules/identity/entities/user.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { LoyaltyProgram } from '../../src/modules/loyalty/entities/loyalty-program.entity';
import { RewardDefinition } from '../../src/modules/loyalty/entities/reward-definition.entity';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';
import {
  DEVICE_SYNC_JWT_CONFIG,
  type DeviceSyncJwtConfig,
} from '../../src/modules/identity/config/device-sync-jwt.config';
import { DeviceSyncCredential } from '../../src/modules/identity/entities/device-sync-credential.entity';
import { ActivationAttempt } from '../../src/modules/onboarding/entities/activation-attempt.entity';
import { AddForensicAlertChangeSequence1812000000000 } from '../../src/migrations/1812000000000-AddForensicAlertChangeSequence';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';
import {
  provisionDeviceSyncCredential,
  signDeviceSyncAccessToken,
  type ProvisionedDeviceSyncCredential,
} from '../support/device-sync-e2e.helper';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';

/**
 * Issue #489 (S2, S4, S7, S9, S10): the durable forensic-alert inbound
 * cursor, exercised end-to-end against a REAL migration-built PostgreSQL
 * schema (`createMigrationBuiltSchemaFixture`) with the real Nest HTTP
 * boundary — real `InboundSyncController`, real `SyncTransportGuard` (device
 * credential read from the migration-built tables), real global
 * `ValidationPipe` (whitelist + forbidNonWhitelisted + transform), and the
 * real `runInTenantTransaction` tenant binding. The Nest connection runs as
 * the fixture's restricted runtime role (NOSUPERUSER NOBYPASSRLS), so every
 * query is RLS-evaluated exactly as production.
 *
 * No mock anywhere: alerts are inserted through real SQL against the
 * migration-built `forensic_alerts` (whose BEFORE INSERT OR UPDATE trigger
 * assigns `change_seq`), and the projection is read through the real
 * endpoint.
 */
describe('GET /v1/sync/inbound/deltas — forensic alert cursor (issue #489)', () => {
  jest.setTimeout(240000);

  let app: INestApplication<App>;
  let adminSource: DataSource;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let deviceToken: string;
  let provisioned: ProvisionedDeviceSyncCredential;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const deviceId = 'terminal-489-forensic-1';

  const postgresConnection = {
    type: 'postgres' as const,
    host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
    port: Number(process.env.DB_PORT?.trim() ?? 5432),
    username: process.env.DB_USERNAME?.trim() ?? 'postgres',
    password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
    database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
  };

  const ENTITIES = [
    Tenant,
    DeviceSyncCredential,
    ActivationAttempt,
    Product,
    CatalogValue,
    Insumo,
    UomConversion,
    Recipe,
    RecipeVersion,
    RecipeDetail,
    User,
    SecurityProfile,
    LoyaltyProgram,
    RewardDefinition,
    ForensicAlert,
  ];

  const jwtConfig: DeviceSyncJwtConfig = {
    secret: 'test-only-jwt-secret-with-at-least-thirty-two-bytes',
    issuer: 'omnifood-admin',
    audience: 'omnifood-device-sync',
    accessTokenTtlSeconds: 900,
    renewalTtlSeconds: 2592000,
    clockToleranceSeconds: 5,
    algorithm: 'HS256',
  };

  interface AlertDelta {
    id: string;
    alertType: string;
    severity: string;
    message: string;
    actorRole: string | null;
    resolvedAt: string | null;
    createdAt: string;
  }

  interface DeltasResponse {
    status: string;
    currentVersion: number;
    alertCursor: string;
    deltas: { alerts: AlertDelta[] };
  }

  /** Inserts one alert row and returns its trigger-assigned change_seq. */
  const insertAlert = async (
    tenantId: string,
    alertType: string,
    createdAt: Date,
    resolvedAt?: Date,
  ): Promise<{ id: string; changeSeq: string }> => {
    const rows: Array<{ id: string; change_seq: string }> =
      await adminSource.query(
        `INSERT INTO forensic_alerts
         (tenant_id, alert_type, severity, actor_role, message, metadata, resolved_at, created_at)
       VALUES ($1, $2, 'high', 'MANAGER', $3, NULL, $4, $5)
       RETURNING id, change_seq`,
        [
          tenantId,
          alertType,
          `Alert ${alertType} ${createdAt.toISOString()}`,
          resolvedAt ?? null,
          createdAt,
        ],
      );
    const row = rows[0];
    if (!row) throw new Error('Alert insert returned no row');
    return { id: row.id, changeSeq: String(row.change_seq) };
  };

  /** Resolves a change_seq by alert id (verification helper). */
  const readChangeSeq = async (id: string): Promise<string> => {
    const rows: Array<{ change_seq: string }> = await adminSource.query(
      `SELECT change_seq FROM forensic_alerts WHERE id = $1`,
      [id],
    );
    return String(rows[0].change_seq);
  };

  type DeltasPage = {
    status: number;
    body: Partial<DeltasResponse> & Record<string, unknown>;
  };

  const pull = async (query = ''): Promise<DeltasPage> => {
    const res = await request(app.getHttpServer())
      .get(`/v1/sync/inbound/deltas?types=alerts${query}`)
      .set('Authorization', `Bearer ${deviceToken}`);
    return { status: res.status, body: res.body as DeltasPage['body'] };
  };

  const alertsOf = (page: DeltasPage): AlertDelta[] =>
    page.body.deltas?.alerts ?? [];

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: ['forensic_alerts', 'tenants', 'device_sync_credentials'],
    });

    // Admin (superuser) seeding connection: schema/fixtures setup only.
    adminSource = new DataSource({
      ...postgresConnection,
      schema: fixture.schema,
      entities: ENTITIES,
      synchronize: false,
      extra: {
        allowExitOnIdle: true,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await adminSource.initialize();

    for (const [tenantId, label] of [
      [tenantAId, 'Cursor Tenant A'],
      [tenantBId, 'Cursor Tenant B'],
    ] as const) {
      await adminSource.query(
        `INSERT INTO tenants (id, name, slug, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, true, now(), now())`,
        [
          tenantId,
          label,
          normalizeTenantSlug(`${label}-${tenantId.slice(0, 8)}`),
        ],
      );
    }

    provisioned = await provisionDeviceSyncCredential(adminSource, {
      tenantId: tenantAId,
      deviceId,
      schema: fixture.schema,
    });

    // Real Nest boundary on the RESTRICTED runtime role: the migration-built
    // schema owns every table, the runtime role cannot bypass RLS, and the
    // controller's runInTenantTransaction binds app.tenant_id exactly as
    // production does.
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        JwtModule.register({
          secret: jwtConfig.secret,
          signOptions: {
            expiresIn: '15m',
            issuer: jwtConfig.issuer,
            audience: jwtConfig.audience,
          },
        }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: postgresConnection.host,
          port: postgresConnection.port,
          username: fixture.runtimeRoleName,
          password: fixture.runtimeRolePassword,
          database: postgresConnection.database,
          entities: ENTITIES,
          synchronize: false,
          extra: {
            allowExitOnIdle: true,
            options: `-c search_path=${fixture.schema},public`,
          },
        }),
        TypeOrmModule.forFeature([
          Product,
          CatalogValue,
          Insumo,
          Recipe,
          RecipeVersion,
          RecipeDetail,
          User,
          LoyaltyProgram,
        ]),
      ],
      controllers: [InboundSyncController],
      providers: [
        InboundSyncService,
        SyncTransportGuard,
        Reflector,
        { provide: DEVICE_SYNC_JWT_CONFIG, useValue: jwtConfig },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    deviceToken = signDeviceSyncAccessToken(app, provisioned);
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
      if (adminSource?.isInitialized) {
        // Credentials before their activation attempt, inside a transaction
        // bound to the owning tenant (device_sync_credentials is FORCE RLS).
        await adminSource.transaction(async (manager) => {
          await manager.query("SELECT set_config('app.tenant_id', $1, true)", [
            tenantAId,
          ]);
          await manager.query(
            `DELETE FROM device_sync_credentials WHERE tenant_id = $1`,
            [tenantAId],
          );
          await manager.query(
            `DELETE FROM onboarding_activation_attempts WHERE tenant_id = $1`,
            [tenantAId],
          );
        });
        await adminSource.query(
          `DELETE FROM forensic_alerts WHERE tenant_id IN ($1, $2)`,
          [tenantAId, tenantBId],
        );
        await adminSource.query(`DELETE FROM tenants WHERE id IN ($1, $2)`, [
          tenantAId,
          tenantBId,
        ]);
        await adminSource.destroy();
      }
      if (fixture) await fixture.close();
    } catch (error) {
      // Cleanup best effort; a failing teardown must never mask the tests.
      process.stderr.write(
        `teardown note: ${error instanceof Error ? error.message : String(error)}\n`,
      );
    }
  });

  describe('S2 — same-timestamp rows and continuation semantics', () => {
    it('delivers alerts sharing an exact created_at in change_seq order with none skipped', async () => {
      const sharedCreatedAt = new Date('2026-12-17T09:00:00.000Z');
      const first = await insertAlert(
        tenantAId,
        'SHARED_TS_A',
        sharedCreatedAt,
      );
      const second = await insertAlert(
        tenantAId,
        'SHARED_TS_B',
        sharedCreatedAt,
      );
      const third = await insertAlert(
        tenantAId,
        'SHARED_TS_C',
        sharedCreatedAt,
      );
      const byId = new Map([
        [first.id, first],
        [second.id, second],
        [third.id, third],
      ]);

      // Legacy pull: all three delivered (inclusive cursor, replayable).
      const legacy = await pull();
      expect(legacy.status).toBe(200);
      expect(legacy.body.alertCursor).toBe('0');
      const legacyIds = alertsOf(legacy).map((a) => a.id);
      for (const alert of [first, second, third]) {
        expect(legacyIds).toContain(alert.id);
      }

      // Cursor mode from the beginning: strict change_seq order.
      const fullPage = await pull('&alertCursor=0');
      expect(fullPage.status).toBe(200);
      const fullIds = alertsOf(fullPage)
        .filter((a) => byId.has(a.id))
        .map((a) => a.id);
      expect(fullIds).toEqual([first.id, second.id, third.id]);
      const seqs = alertsOf(fullPage)
        .filter((a) => byId.has(a.id))
        .map((a) => Number(readChangeSeqCache(a.id, byId)));
      // change_seq strictly increases along the page.
      expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
      expect(new Set(seqs).size).toBe(seqs.length);

      // Continuation from the first row's change_seq: exactly the remaining
      // two, in order — nothing skipped, nothing replayed.
      const afterFirst = await pull(`&alertCursor=${first.changeSeq}`);
      expect(afterFirst.status).toBe(200);
      const afterFirstIds = alertsOf(afterFirst)
        .filter((a) => byId.has(a.id))
        .map((a) => a.id);
      expect(afterFirstIds).toEqual([second.id, third.id]);
      expect(afterFirst.body.alertCursor).toBe(third.changeSeq);
    });

    it('returns the last delivered change_seq as the continuation cursor', async () => {
      const shared = await insertAlert(
        tenantAId,
        'CURSOR_LAST_TS',
        new Date('2026-12-17T09:05:00.000Z'),
      );
      const page = await pull('&alertCursor=0');
      const delivered = alertsOf(page).find((a) => a.id === shared.id);
      expect(delivered).toBeDefined();
      // The response cursor is the tenant's last change_seq, so continuing
      // from it can never re-deliver this page.
      expect(page.body.alertCursor).toBe(shared.changeSeq);
    });
  });

  describe('S9 — retry/restart, backfill, cross-tenant, resolution', () => {
    it('is idempotent on restart/retry: the same cursor returns the same page', async () => {
      const page = await pull('&alertCursor=0');
      const retry = await pull('&alertCursor=0');
      expect(retry.status).toBe(page.status);
      expect(alertsOf(retry).map((a) => a.id)).toEqual(
        alertsOf(page).map((a) => a.id),
      );
      expect(retry.body.alertCursor).toBe(page.body.alertCursor);
    });

    it('is idempotent when the cursor is empty (echo, no rewind)', async () => {
      const beyond = await pull('&alertCursor=999999999999');
      expect(beyond.status).toBe(200);
      expect(alertsOf(beyond)).toEqual([]);
      // The echo, not a rewind: a lost-response retry cannot re-deliver
      // pages the terminal already applied.
      expect(beyond.body.alertCursor).toBe('999999999999');
    });

    it('delivers an alert inserted later with an OLDER created_at (backfill-safe, S4)', async () => {
      // Advance the cursor past the current history first.
      const before = await pull('&alertCursor=0');
      const advancedCursor = before.body.alertCursor;
      expect(advancedCursor).not.toBe('0');

      // A backfilled alert arrives later carrying a created_at that PREDATES
      // the shared watermark — the timestamp cursor can never serve it.
      const lateBackfill = await insertAlert(
        tenantAId,
        'LATE_BACKFILL_TS',
        new Date('2020-01-01T00:00:00.000Z'),
      );
      const lateSeq = await readChangeSeq(lateBackfill.id);
      expect(Number(lateSeq)).toBeGreaterThan(Number(advancedCursor));

      const after = await pull(`&alertCursor=${advancedCursor}`);
      expect(after.status).toBe(200);
      const delivered = alertsOf(after).find((a) => a.id === lateBackfill.id);
      expect(delivered).toBeDefined();
      expect(after.body.alertCursor).toBe(lateSeq);
    });

    it('never returns tenant B alerts to tenant A (cross-tenant isolation)', async () => {
      const tenantBAlert = await insertAlert(
        tenantBId,
        'TENANT_B_ONLY_TS',
        new Date('2026-12-17T09:10:00.000Z'),
      );

      for (const query of ['', '&alertCursor=0']) {
        const page = await pull(query);
        expect(page.status).toBe(200);
        const ids = alertsOf(page).map((a) => a.id);
        expect(ids).not.toContain(tenantBAlert.id);
        // And nothing at all is bound to another tenant.
        for (const alert of alertsOf(page)) {
          expect(alert.id).not.toBe(tenantBAlert.id);
        }
      }
    });

    it('redelivers a resolved alert with resolvedAt after the change_seq bump (D5)', async () => {
      const alert = await insertAlert(
        tenantAId,
        'RESOLUTION_TS',
        new Date('2026-12-17T09:15:00.000Z'),
      );
      // Deliver it, then resolve it in the cloud: the UPDATE bumps
      // change_seq, so the next pull redelivers it with the resolution.
      const before = await pull('&alertCursor=0');
      const beforeDelivered = alertsOf(before).find((a) => a.id === alert.id);
      expect(beforeDelivered?.resolvedAt).toBeNull();

      await adminSource.query(
        `UPDATE forensic_alerts SET resolved_at = now() WHERE id = $1`,
        [alert.id],
      );
      const bumpedSeq = await readChangeSeq(alert.id);
      expect(Number(bumpedSeq)).toBeGreaterThan(Number(alert.changeSeq));

      const after = await pull(`&alertCursor=${before.body.alertCursor}`);
      const redelivered = alertsOf(after).find((a) => a.id === alert.id);
      expect(redelivered).toBeDefined();
      expect(redelivered?.resolvedAt).not.toBeNull();
      expect(after.body.alertCursor).toBe(bumpedSeq);
    });
  });

  describe('S7 — legacy mode and wire contract', () => {
    it('keeps the legacy created_at >= sinceVersion filter INCLUSIVE and returns alertCursor "0"', async () => {
      const boundaryMs = Date.parse('2026-12-17T09:20:00.000Z');
      const boundaryAlert = await insertAlert(
        tenantAId,
        'BOUNDARY_INCLUSIVE_TS',
        new Date(boundaryMs),
      );
      const olderAlert = await insertAlert(
        tenantAId,
        'OLDER_THAN_BOUNDARY_TS',
        new Date(boundaryMs - 60_000),
      );

      const page = await pull(`&sinceVersion=${boundaryMs}`);
      expect(page.status).toBe(200);
      const ids = alertsOf(page).map((a) => a.id);
      // Inclusive on purpose: an alert created exactly at the watermark is
      // never silently dropped (legacy overlap is idempotent insert-if-absent).
      expect(ids).toContain(boundaryAlert.id);
      expect(ids).not.toContain(olderAlert.id);
      // Legacy mode tells the client to start cursor pulls from "0", which
      // replays the tenant's alert history once, losslessly.
      expect(page.body.alertCursor).toBe('0');
      expect(typeof page.body.currentVersion).toBe('number');
    });

    it('answers 400 for a malformed alertCursor before any query', async () => {
      const page = await pull('&alertCursor=abc');
      expect(page.status).toBe(400);
    });

    it('answers 401 without a device token', async () => {
      const res = await request(app.getHttpServer()).get(
        '/v1/sync/inbound/deltas?types=alerts',
      );
      expect(res.status).toBe(401);
    });
  });

  describe('S10 — migration idempotence against the migration-built schema', () => {
    it('has the column, trigger, index and sequence, and re-running up() is safe', async () => {
      const objects: Array<Record<string, boolean>> = await adminSource.query(
        `SELECT
           to_regclass('forensic_alerts') IS NOT NULL AS table_exists,
           EXISTS (
             SELECT 1 FROM pg_attribute
              WHERE attrelid = 'forensic_alerts'::regclass
                AND attname = 'change_seq' AND NOT attisdropped
           ) AS column_exists,
           EXISTS (
             SELECT 1 FROM pg_trigger
              WHERE tgrelid = 'forensic_alerts'::regclass
                AND tgname = 'forensic_alerts_assign_change_seq'
           ) AS trigger_exists,
           EXISTS (
             SELECT 1 FROM pg_indexes
              WHERE schemaname = current_schema()
                AND indexname = 'idx_forensic_alerts_tenant_change_seq'
           ) AS index_exists,
           EXISTS (
             SELECT 1 FROM pg_class
              WHERE relname = 'forensic_alerts_change_seq' AND relkind = 'S'
           ) AS sequence_exists`,
      );
      expect(objects[0]).toEqual({
        table_exists: true,
        column_exists: true,
        trigger_exists: true,
        index_exists: true,
        sequence_exists: true,
      });

      // Re-running the migration up on the migration-built schema must
      // converge without error (D7): guards are IF NOT EXISTS / OR REPLACE /
      // DROP+CREATE and the backfill touches only NULL rows.
      const migrationRunner = adminSource.createQueryRunner();
      try {
        await migrationRunner.connect();
        await expect(
          new AddForensicAlertChangeSequence1812000000000().up(migrationRunner),
        ).resolves.toBeUndefined();
      } finally {
        await migrationRunner.release();
      }

      // The trigger survived the re-run and still assigns fresh sequence
      // values to new writes.
      const post = await insertAlert(
        tenantAId,
        'POST_RERUN_TS',
        new Date('2026-12-17T09:25:00.000Z'),
      );
      expect(Number(post.changeSeq)).toBeGreaterThan(0);
    });
  });
});

/** Small ordering helper for the same-timestamp assertions. */
function readChangeSeqCache(
  id: string,
  byId: Map<string, { changeSeq: string }>,
): string {
  return byId.get(id)?.changeSeq ?? '0';
}
