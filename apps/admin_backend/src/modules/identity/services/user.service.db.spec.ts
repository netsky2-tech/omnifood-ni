import { randomUUID } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { AuditLog } from '../entities/audit-log.entity';
import { SecurityProfile } from '../entities/security-profile.entity';
import { User, UserRole } from '../entities/user.entity';
import { UserSession } from '../entities/user-session.entity';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { UserService } from './user.service';
import { AuthService } from './auth.service';
import { AuthAuditService } from './auth-audit.service';
import type { IdentityJwtConfig } from '../config/identity-jwt.config';

const connection = {
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: Number(process.env.DB_PORT ?? '5432'),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_DATABASE ?? 'omnifood',
};

const jwtConfig: IdentityJwtConfig = {
  secret: 'test-only-jwt-secret-with-at-least-thirty-two-bytes',
  issuer: 'omnifood-admin-test',
  audience: 'omnifood-pos-test',
  accessTokenTtlSeconds: 3600,
  refreshTokenTtlSeconds: 604800,
  clockToleranceSeconds: 5,
  algorithm: 'HS256',
};

interface PersistedSession {
  security_version: number;
  hashed_refresh_token: null;
  refresh_token_family_id: null;
  refresh_token_revoked_at: Date | null;
}

interface MutationUserState {
  name: string;
  security_version: number;
  hashed_refresh_token: string;
  refresh_token_family_id: string;
  refresh_token_revoked_at: Date | null;
}

interface ProfileRow {
  user_id: string;
}

interface AuditRow {
  target_id: string;
}

// Fixture mirror of migration 1809040000000: mutating user-service paths mark
// human_auth_tenant_publication_state inside their transaction, so every
// hand-built schema that exercises one needs the table (columns and primary
// key; the spec user bypasses row-level security as the table owner).
async function createMarkerTable(
  bootstrap: DataSource,
  schema: string,
): Promise<void> {
  await bootstrap.query(`CREATE TABLE "${schema}".human_auth_tenant_publication_state (
        tenant_id varchar(128) PRIMARY KEY,
        dirty boolean NOT NULL DEFAULT true,
        revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
        marked_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        published_at timestamptz NULL,
        updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await bootstrap.query(`CREATE TABLE "${schema}".user_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        user_id uuid NOT NULL,
        family_id uuid UNIQUE NOT NULL,
        hashed_refresh_token varchar NOT NULL,
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        last_used_at timestamptz,
        user_agent varchar(512),
        ip_address varchar(64),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now())`);
}

async function createClient(schema: string): Promise<DataSource> {
  const dataSource = new DataSource({
    type: 'postgres',
    ...connection,
    schema,
    entities: [User, UserSession, AuditLog, SecurityProfile, Tenant],
    extra: { max: 1 },
  });
  await dataSource.initialize();
  // Mutating paths reach human_auth_tenant_publication_state through raw SQL,
  // which ignores TypeORM's schema option; point search_path at the test
  // schema so the raw statements resolve it (same convention as
  // auth.service.db.spec.ts). Schema-qualified entity queries are unaffected.
  await dataSource.query(`SET search_path TO "${schema}"`);
  return dataSource;
}

function createService(dataSource: DataSource): UserService {
  const authService = new AuthService(
    dataSource.getRepository(User),
    new JwtService(),
    dataSource,
    jwtConfig,
    new AuthAuditService(dataSource.getRepository(AuditLog), dataSource),
  );
  return new UserService(
    dataSource.getRepository(User),
    dataSource.getRepository(AuditLog),
    dataSource.getRepository(SecurityProfile),
    dataSource,
    authService,
  );
}

describe('UserService atomic mutations (db)', () => {
  it('serializes concurrent sensitive changes and persists one revocation boundary', async () => {
    const schema = `jwt_mutation_${randomUUID().replace(/-/g, '')}`;
    const bootstrap = new DataSource({ type: 'postgres', ...connection });
    const userId = randomUUID();
    let first: DataSource | undefined;
    let second: DataSource | undefined;
    try {
      await bootstrap.initialize();
      await bootstrap.query(`CREATE SCHEMA "${schema}"`);
      await bootstrap.query(`CREATE TABLE "${schema}".users (
        id uuid PRIMARY KEY, tenant_id text NOT NULL, name text NOT NULL, email text, password_hash text, role text NOT NULL, is_active boolean NOT NULL DEFAULT true,
        hashed_refresh_token text, security_version integer NOT NULL DEFAULT 1,
        refresh_token_family_id uuid, refresh_token_revoked_at timestamptz,
        attempt_reset_generation bigint NOT NULL DEFAULT 0,
        created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())`);
      await bootstrap.query(`CREATE TABLE "${schema}".audit_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id text, user_id text,
        action text, target_type text, target_id text, device_id text, timestamp timestamptz,
        metadata jsonb, sequence_no integer DEFAULT 1, prev_hash text DEFAULT 'GENESIS',
        entry_hash text DEFAULT 'test', metodo_autorizacion text,
        usuario_autorizador_id text, forensic_status text DEFAULT 'ACTIVE',
        hash_version varchar)`);
      await createMarkerTable(bootstrap, schema);
      await bootstrap.query(
        `INSERT INTO "${schema}".users (id, tenant_id, name, email, role, hashed_refresh_token, refresh_token_family_id)
         VALUES ($1, 'tenant-1', 'Cashier', 'cashier@omnifood.ni', 'CASHIER', 'verifier', $2)`,
        [userId, randomUUID()],
      );
      first = await createClient(schema);
      second = await createClient(schema);
      await Promise.all([
        createService(first).update(
          userId,
          { role: UserRole.MANAGER },
          'tenant-1',
          'admin-1',
        ),
        createService(second).update(
          userId,
          { password: 'Password123!' },
          'tenant-1',
          'admin-1',
        ),
      ]);
      const rows = (await first.query(
        `SELECT security_version, hashed_refresh_token, refresh_token_family_id, refresh_token_revoked_at FROM "${schema}".users WHERE id = $1`,
        [userId],
      )) as unknown;
      expect(rows).toEqual([
        expect.objectContaining({
          security_version: 3,
          hashed_refresh_token: null,
          refresh_token_family_id: null,
        }),
      ]);
      const sessionRows = rows as Array<{
        refresh_token_revoked_at: Date | null;
      }>;
      expect(sessionRows[0].refresh_token_revoked_at).toBeInstanceOf(Date);
      await first.destroy();
      first = await createClient(schema);
      const persisted = await first.query<PersistedSession[]>(
        `SELECT security_version, hashed_refresh_token, refresh_token_family_id, refresh_token_revoked_at FROM "${schema}".users WHERE id = $1`,
        [userId],
      );
      expect(persisted[0]).toMatchObject({
        security_version: 3,
        hashed_refresh_token: null,
        refresh_token_family_id: null,
      });
      expect(persisted[0].refresh_token_revoked_at).toBeInstanceOf(Date);
    } finally {
      await Promise.all([first?.destroy(), second?.destroy()]);
      if (bootstrap.isInitialized) {
        await bootstrap.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await bootstrap.destroy();
      }
    }
  });

  it.each([
    'profile persistence',
    'refresh revocation',
    'audit insert',
  ] as const)(
    'rejects %s faults without persisting partial mutation state',
    async (fault) => {
      const schema = `jwt_fault_${randomUUID().replace(/-/g, '')}`;
      const bootstrap = new DataSource({ type: 'postgres', ...connection });
      const userId = randomUUID();
      const familyId = randomUUID();
      let client: DataSource | undefined;
      try {
        await bootstrap.initialize();
        await bootstrap.query(`CREATE SCHEMA "${schema}"`);
        await bootstrap.query(
          `CREATE TABLE "${schema}".users (id uuid PRIMARY KEY, tenant_id text NOT NULL, name text NOT NULL, email text, password_hash text, role text NOT NULL, is_active boolean NOT NULL DEFAULT true, hashed_refresh_token text, security_version integer NOT NULL DEFAULT 1, refresh_token_family_id uuid, refresh_token_revoked_at timestamptz, attempt_reset_generation bigint NOT NULL DEFAULT 0, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())`,
        );
        await bootstrap.query(
          `CREATE TABLE "${schema}".security_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text UNIQUE NOT NULL, pin_hash text, totp_secret_seed text, is_totp_enabled boolean DEFAULT false, is_pin_enabled boolean DEFAULT true, custom_permissions jsonb DEFAULT '[]'::jsonb, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())`,
        );
        await bootstrap.query(
          `CREATE TABLE "${schema}".audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id text, user_id text, action text, target_type text, target_id text, device_id text, timestamp timestamptz, metadata jsonb, sequence_no integer DEFAULT 1, prev_hash text DEFAULT 'GENESIS', entry_hash text DEFAULT 'test', metodo_autorizacion text, usuario_autorizador_id text, forensic_status text DEFAULT 'ACTIVE', hash_version varchar)`,
        );
        await createMarkerTable(bootstrap, schema);
        await bootstrap.query(
          `INSERT INTO "${schema}".users (id, tenant_id, name, email, role, hashed_refresh_token, refresh_token_family_id) VALUES ($1, 'tenant-1', 'Cashier', 'cashier@omnifood.ni', 'CASHIER', 'original-verifier', $2)`,
          [userId, familyId],
        );
        const table =
          fault === 'profile persistence'
            ? 'security_profiles'
            : fault === 'audit insert'
              ? 'audit_logs'
              : 'users';
        const event =
          fault === 'audit insert' || fault === 'profile persistence'
            ? 'INSERT'
            : 'UPDATE';
        const condition =
          fault === 'refresh revocation'
            ? ' WHEN (NEW.hashed_refresh_token IS NULL)'
            : '';
        await bootstrap.query(
          `CREATE FUNCTION "${schema}".fail_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected ${fault} failure'; END; $$; CREATE TRIGGER fail_mutation BEFORE ${event} ON "${schema}".${table} FOR EACH ROW${condition} EXECUTE FUNCTION "${schema}".fail_mutation()`,
        );
        client = await createClient(schema);

        await expect(
          createService(client).update(
            userId,
            { password: 'Password123!', pin: '654321' },
            'tenant-1',
            'admin-1',
          ),
        ).rejects.toThrow(`injected ${fault} failure`);
        await client.destroy();
        client = await createClient(schema);
        const users = await client.query<MutationUserState[]>(
          `SELECT name, security_version, hashed_refresh_token, refresh_token_family_id, refresh_token_revoked_at FROM "${schema}".users WHERE id = $1`,
          [userId],
        );
        const profiles = await client.query<ProfileRow[]>(
          `SELECT user_id FROM "${schema}".security_profiles WHERE user_id = $1`,
          [userId],
        );
        const audits = await client.query<AuditRow[]>(
          `SELECT target_id FROM "${schema}".audit_logs WHERE target_id = $1`,
          [userId],
        );
        expect(users).toEqual([
          expect.objectContaining({
            name: 'Cashier',
            security_version: 1,
            hashed_refresh_token: 'original-verifier',
            refresh_token_family_id: familyId,
            refresh_token_revoked_at: null,
          }),
        ]);
        expect(profiles).toEqual([]);
        expect(audits).toEqual([]);
      } finally {
        await client?.destroy();
        if (bootstrap.isInitialized) {
          await bootstrap.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
          await bootstrap.destroy();
        }
      }
    },
  );

  it('rolls the whole mutation back when publication marking fails', async () => {
    const schema = `jwt_mark_${randomUUID().replace(/-/g, '')}`;
    const bootstrap = new DataSource({ type: 'postgres', ...connection });
    const userId = randomUUID();
    const familyId = randomUUID();
    let client: DataSource | undefined;
    try {
      await bootstrap.initialize();
      await bootstrap.query(`CREATE SCHEMA "${schema}"`);
      await bootstrap.query(
        `CREATE TABLE "${schema}".users (id uuid PRIMARY KEY, tenant_id text NOT NULL, name text NOT NULL, email text, password_hash text, role text NOT NULL, is_active boolean NOT NULL DEFAULT true, hashed_refresh_token text, security_version integer NOT NULL DEFAULT 1, refresh_token_family_id uuid, refresh_token_revoked_at timestamptz, attempt_reset_generation bigint NOT NULL DEFAULT 0, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())`,
      );
      await bootstrap.query(
        `CREATE TABLE "${schema}".security_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text UNIQUE NOT NULL, pin_hash text, totp_secret_seed text, is_totp_enabled boolean DEFAULT false, is_pin_enabled boolean DEFAULT true, custom_permissions jsonb DEFAULT '[]'::jsonb, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())`,
      );
      await bootstrap.query(
        `CREATE TABLE "${schema}".audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id text, user_id text, action text, target_type text, target_id text, device_id text, timestamp timestamptz, metadata jsonb, sequence_no integer DEFAULT 1, prev_hash text DEFAULT 'GENESIS', entry_hash text DEFAULT 'test', metodo_autorizacion text, usuario_autorizador_id text, forensic_status text DEFAULT 'ACTIVE', hash_version varchar)`,
      );
      await createMarkerTable(bootstrap, schema);
      await bootstrap.query(
        `INSERT INTO "${schema}".users (id, tenant_id, name, email, role, hashed_refresh_token, refresh_token_family_id) VALUES ($1, 'tenant-1', 'Cashier', 'cashier@omnifood.ni', 'CASHIER', 'original-verifier', $2)`,
        [userId, familyId],
      );
      await bootstrap.query(
        `CREATE FUNCTION "${schema}".fail_mark() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected publication-marking failure'; END; $$; CREATE TRIGGER fail_mark BEFORE INSERT ON "${schema}".human_auth_tenant_publication_state FOR EACH ROW EXECUTE FUNCTION "${schema}".fail_mark()`,
      );
      client = await createClient(schema);

      await expect(
        createService(client).update(
          userId,
          { password: 'Password123!', pin: '654321' },
          'tenant-1',
          'admin-1',
        ),
      ).rejects.toThrow('injected publication-marking failure');

      await client.destroy();
      client = await createClient(schema);
      const users = await client.query<MutationUserState[]>(
        `SELECT name, security_version, hashed_refresh_token, refresh_token_family_id, refresh_token_revoked_at FROM "${schema}".users WHERE id = $1`,
        [userId],
      );
      const profiles = await client.query<ProfileRow[]>(
        `SELECT user_id FROM "${schema}".security_profiles WHERE user_id = $1`,
        [userId],
      );
      const audits = await client.query<AuditRow[]>(
        `SELECT target_id FROM "${schema}".audit_logs WHERE target_id = $1`,
        [userId],
      );
      expect(users).toEqual([
        expect.objectContaining({
          name: 'Cashier',
          security_version: 1,
          hashed_refresh_token: 'original-verifier',
          refresh_token_family_id: familyId,
          refresh_token_revoked_at: null,
        }),
      ]);
      expect(profiles).toEqual([]);
      expect(audits).toEqual([]);
    } finally {
      await client?.destroy();
      if (bootstrap.isInitialized) {
        await bootstrap.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await bootstrap.destroy();
      }
    }
  });
});
