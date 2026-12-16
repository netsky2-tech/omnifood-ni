import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { spawnSync } from 'child_process';

interface ManifestEntry {
  signature: string;
  reference: string;
}

interface Fixture {
  root: string;
  logPath: string;
  manifestPath: string;
}

describe('db-error-signatures script', () => {
  const scriptPath = join(__dirname, '../../../scripts/db-error-signatures.js');

  const postgresStartLine =
    '2026-12-16 21:24:59.487 UTC [49] LOG:  starting PostgreSQL 15.20 (Debian 15.20-1.pgdg13+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit';

  const makeFixture = (lines: string[], manifest?: string): Fixture => {
    const root = mkdtempSync(join(tmpdir(), 'omnifood-db-errors-'));
    const logPath = join(root, 'fixture.log');
    writeFileSync(
      logPath,
      [
        postgresStartLine,
        ...lines.map((line) =>
          line.startsWith('ERROR:')
            ? `2026-12-16 21:31:33.173 UTC [883] ${line}`
            : line,
        ),
        '',
      ].join('\n'),
    );
    const manifestPath = join(root, 'expected-db-errors.json');
    if (manifest !== undefined) {
      writeFileSync(manifestPath, manifest);
    }
    return { root, logPath, manifestPath };
  };

  const runScript = (fixture: Fixture, extraArgs: string[] = []) =>
    spawnSync(
      process.execPath,
      [
        scriptPath,
        '--root',
        fixture.root,
        '--log',
        fixture.logPath,
        '--manifest',
        fixture.manifestPath,
        ...extraArgs,
      ],
      { encoding: 'utf8' },
    );

  const signaturesOf = (stdout: string): string[] =>
    (JSON.parse(stdout) as { errors: ManifestEntry[] }).errors.map(
      (entry) => entry.signature,
    );

  it('normalizes UUIDs, standalone numbers, quoted values, at-character suffixes, ANSI codes and log prefixes away (issue #956 D3)', () => {
    const fixture = makeFixture([
      'lint-and-test\tStop containers\t2026-12-16T21:35:31.2497954Z 2026-12-16 21:24:59.794 UTC [123] ERROR:  tenant_capability_event is append-only',
      'ERROR:  inventory_kardex balance invariant violated: stock_after 8.0000 does not match running balance 7.0000 for tenant tenant-a insumo 00000000-0000-0000-0000-000000000001',
      'ERROR:  new row for relation "customer_point_transactions" violates check constraint "ck_loyalty_tx_v2_shape_residual"',
      'ERROR:  human_auth_terminal_ack_floor sequence regression from 1 to 0',
      "ERROR:  cannot set parameter 'work_mem' twice",
      'ERROR:  column mov.type does not exist at character 322',
      'ERROR:  inventory_remediation_receipts is append-only\x1b[39m',
    ]);

    try {
      const result = runScript(fixture, ['--print']);

      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      const signatures = signaturesOf(result.stdout);
      expect(signatures).toContain(
        'guard:tenant_capability_event is append-only',
      );
      expect(signatures).toContain(
        'guard:inventory_kardex balance invariant violated: stock_after <n>.<n> does not match running balance <n>.<n> for tenant tenant-a insumo <uuid>',
      );
      expect(signatures).toContain(
        'check:customer_point_transactions.ck_loyalty_tx_v2_shape_residual',
      );
      expect(signatures).toContain(
        'guard:human_auth_terminal_ack_floor sequence regression from <n> to <n>',
      );
      expect(signatures).toContain("guard:cannot set parameter '<v>' twice");
      expect(signatures).toContain('missing_column:mov.type');
      expect(signatures).toContain(
        'guard:inventory_remediation_receipts is append-only',
      );
      for (const signature of signatures) {
        expect(signature).not.toContain('at character');
        expect(signature).not.toContain('\x1b');
        expect(signature).not.toContain('UTC [123]');
      }
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('classifies every structured kind and falls back to guard:<text> (issue #956 D4)', () => {
    const fixture = makeFixture([
      'ERROR:  new row violates row-level security policy for table "audit_logs"',
      'ERROR:  new row violates row-level security policy (USING expression) for table "invoice_items"',
      'ERROR:  new row for relation "invoices" violates check constraint "chk_invoices_payment_condition"',
      'ERROR:  check constraint "chk_users_security_version_positive" of relation "users" is violated by some row',
      'ERROR:  duplicate key value violates unique constraint "uq_tenants_slug"',
      'ERROR:  insert or update on table "promotions" violates foreign key constraint "fk_promotions_target_category_tenant"',
      'ERROR:  update or delete on table "onboarding_activation_attempts" violates foreign key constraint "fk_device_sync_credentials_activation_attempt" on table "device_sync_credentials"',
      'ERROR:  null value in column "slug" of relation "tenants" violates not-null constraint',
      'ERROR:  relation "change_logs" does not exist',
      'ERROR:  column mov.type does not exist',
      'ERROR:  function hashtext(uuid) does not exist',
      'ERROR:  permission denied for table inventory_kardex',
      'ERROR:  invalid input syntax for type uuid: ""',
      'ERROR:  invalid input value for enum type',
      'ERROR:  current transaction is aborted, commands ignored until end of transaction block',
      'ERROR:  could not serialize access due to read/write dependencies among transactions',
      'ERROR:  injected audit insert failure',
    ]);

    try {
      const result = runScript(fixture, ['--print']);

      expect(result.status).toBe(0);
      expect(signaturesOf(result.stdout).sort()).toEqual(
        [
          'rls:audit_logs',
          'rls_using:invoice_items',
          'check:invoices.chk_invoices_payment_condition',
          'check_existing:users.chk_users_security_version_positive',
          'unique:uq_tenants_slug',
          'fk:promotions.fk_promotions_target_category_tenant',
          'fk_delete:onboarding_activation_attempts.fk_device_sync_credentials_activation_attempt->device_sync_credentials',
          'not_null:tenants.slug',
          'missing_relation:change_logs',
          'missing_column:mov.type',
          'missing_function:hashtext(uuid)',
          'permission:inventory_kardex',
          'invalid_input:uuid',
          'invalid_input:enum',
          'aborted_transaction',
          'serialization_failure',
          'guard:injected audit insert failure',
        ].sort(),
      );
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('fails on an undeclared signature, names it, and writes nothing (issue #956 S6)', () => {
    const manifest = `${JSON.stringify(
      {
        postgresMajor: 15,
        errors: [
          {
            signature:
              'guard:audit_logs is append-only: UPDATE/DELETE are forbidden',
            reference:
              'src/migrations/1764000000000-EnforceAuditLogImmutability.ts:12',
          },
        ],
      },
      null,
      2,
    )}\n`;
    const fixture = makeFixture(
      [
        'ERROR:  audit_logs is append-only: UPDATE/DELETE are forbidden',
        'ERROR:  injected audit insert failure',
      ],
      manifest,
    );

    try {
      const result = runScript(fixture);

      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(
        'FAIL: undeclared db error signature(s) — 1:',
      );
      expect(result.stderr).toContain(
        'UNDECLARED: guard:injected audit insert failure',
      );
      expect(readFileSync(fixture.manifestPath, 'utf8')).toBe(manifest);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('fails on a stale allowlist entry the log no longer emits (issue #956 S6)', () => {
    const manifest = `${JSON.stringify(
      {
        postgresMajor: 15,
        errors: [
          {
            signature:
              'guard:audit_logs is append-only: UPDATE/DELETE are forbidden',
            reference:
              'src/migrations/1764000000000-EnforceAuditLogImmutability.ts:12',
          },
          {
            signature: 'guard:injected audit insert failure',
            reference: 'unresolved',
          },
        ],
      },
      null,
      2,
    )}\n`;
    const fixture = makeFixture(
      ['ERROR:  audit_logs is append-only: UPDATE/DELETE are forbidden'],
      manifest,
    );

    try {
      const result = runScript(fixture);

      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(
        'FAIL: stale allowlist entry/entries — 1:',
      );
      expect(result.stderr).toContain(
        'STALE: guard:injected audit insert failure',
      );
      expect(readFileSync(fixture.manifestPath, 'utf8')).toBe(manifest);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('fails closed on a malformed allowlist manifest (issue #956 D2)', () => {
    const fixture = makeFixture(
      ['ERROR:  injected audit insert failure'],
      '{ not json',
    );

    try {
      const result = runScript(fixture);

      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(
        `FAIL: malformed db error manifest JSON: ${fixture.manifestPath}:`,
      );
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('fails closed when the log file is missing (issue #956 D2)', () => {
    const root = mkdtempSync(join(tmpdir(), 'omnifood-db-errors-'));
    const missingLog = join(root, 'no-such-container.log');
    const manifestPath = join(root, 'expected-db-errors.json');

    try {
      const result = spawnSync(
        process.execPath,
        [
          scriptPath,
          '--root',
          root,
          '--log',
          missingLog,
          '--manifest',
          manifestPath,
        ],
        { encoding: 'utf8' },
      );

      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(`FAIL: log file not found: ${missingLog}\n`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('fails closed when the manifest postgresMajor differs from the log (issue #956 D2)', () => {
    const manifest = `${JSON.stringify(
      {
        postgresMajor: 14,
        errors: [],
      },
      null,
      2,
    )}\n`;
    const fixture = makeFixture(
      ['ERROR:  injected audit insert failure'],
      manifest,
    );

    try {
      const result = runScript(fixture);

      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(
        'FAIL: postgresMajor mismatch: manifest declares 14, log reports 15.\n',
      );
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('rewrites the allowlist with --update, preserving references and deriving new ones (issue #956 D7)', () => {
    const fixture = makeFixture([
      'ERROR:  audit_logs is append-only: UPDATE/DELETE are forbidden',
      'ERROR:  human_auth_terminal_ack_floor sequence regression from 3 to 0',
      'ERROR:  injected audit insert failure',
    ]);
    const manifest = `${JSON.stringify(
      {
        postgresMajor: 15,
        errors: [
          {
            signature:
              'guard:audit_logs is append-only: UPDATE/DELETE are forbidden',
            reference: 'test/old.ts:9',
          },
        ],
      },
      null,
      2,
    )}\n`;
    writeFileSync(fixture.manifestPath, manifest);
    mkdirSync(join(fixture.root, 'src'), { recursive: true });
    writeFileSync(
      join(fixture.root, 'src', 'fixture.ts'),
      [
        "describe('fixture', () => {",
        "  it('regression', () => {",
        '    expect(() => run()).toThrow(',
        "      'human_auth_terminal_ack_floor sequence regression from 3 to 0',",
        '    );',
        '  });',
        '});',
        '',
      ].join('\n'),
    );

    try {
      const result = runScript(fixture, ['--update']);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        'OK: db error allowlist updated — wrote 3 signature(s) to expected-db-errors.json (1 resolved, 1 unresolved, 1 preserved).\n',
      );
      const written = JSON.parse(
        readFileSync(fixture.manifestPath, 'utf8'),
      ) as { postgresMajor: number; errors: ManifestEntry[] };
      expect(written.postgresMajor).toBe(15);
      expect(written.errors).toEqual([
        {
          signature:
            'guard:audit_logs is append-only: UPDATE/DELETE are forbidden',
          reference: 'test/old.ts:9',
        },
        {
          signature:
            'guard:human_auth_terminal_ack_floor sequence regression from <n> to <n>',
          reference: 'src/fixture.ts:3',
        },
        {
          signature: 'guard:injected audit insert failure',
          reference: 'unresolved',
        },
      ]);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('resolves still-unresolved signatures by literal fragment search and keeps unresolved when no fragment lands near an assertion (issue #956 D5)', () => {
    const fixture = makeFixture([
      'ERROR:  inventory_kardex balance invariant violated: stock_before 4.0000 does not match latest stock_after 5.0000 for tenant tenant-a insumo 00000000-0000-0000-0000-000000000001',
      'ERROR:  injected synthetic fragment fallback failure',
    ]);
    writeFileSync(
      fixture.manifestPath,
      `${JSON.stringify({ postgresMajor: 15, errors: [] }, null, 2)}\n`,
    );
    mkdirSync(join(fixture.root, 'src'), { recursive: true });
    writeFileSync(
      join(fixture.root, 'src', 'fixture.ts'),
      [
        "describe('fixture', () => {",
        "  it('corrupt running balance is refused', () => {",
        '    expect(() => run()).toThrow(',
        "      'inventory_kardex balance invariant violated: stock_before % does not match',",
        '    );',
        '  });',
        '});',
        '',
      ].join('\n'),
    );

    try {
      const result = runScript(fixture, ['--update']);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        'OK: db error allowlist updated — wrote 2 signature(s) to expected-db-errors.json (1 resolved, 1 unresolved, 0 preserved).\n',
      );
      const written = JSON.parse(
        readFileSync(fixture.manifestPath, 'utf8'),
      ) as { postgresMajor: number; errors: ManifestEntry[] };
      expect(written.errors).toEqual([
        {
          signature: 'guard:injected synthetic fragment fallback failure',
          reference: 'unresolved',
        },
        {
          signature:
            'guard:inventory_kardex balance invariant violated: stock_before <n>.<n> does not match latest stock_after <n>.<n> for tenant tenant-a insumo <uuid>',
          reference: 'src/fixture.ts:3',
        },
      ]);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('ignores application log lines that merely contain ERROR text and parses only the PostgreSQL-prefixed ERROR line (issue #956 blocker)', () => {
    const fixture = makeFixture([
      // Nest application WARN carrying `ERROR:`-like text (GitHub format),
      // exactly like /tmp/main-run-956.log:3825 — no PostgreSQL prefix.
      'lint-and-test\tRun unit tests\t2026-12-16T21:27:57.6075273Z \x1b[33m[Nest] 3220  - \x1b[39m12/16/2026, 9:27:57 PM \x1b[33m   WARN\x1b[39m \x1b[38;5;3m[CashShiftSyncIngestionService] \x1b[39m\x1b[33m[CASH-SHIFT-SYNC] movement id=cmv-001 tenant=tenant-1 status=FAILED code=PERSISTENCE_ERROR: invalid input value for enum type\x1b[39m',
      'ERROR:  tenant_capability_event is append-only',
    ]);

    try {
      const result = runScript(fixture, ['--print']);

      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      const signatures = signaturesOf(result.stdout);
      expect(signatures).toEqual([
        'guard:tenant_capability_event is append-only',
      ]);
      expect(signatures).not.toContain('invalid_input:enum');
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('ignores a PostgreSQL-prefixed STATEMENT line whose SQL text contains ERROR: literally (issue #956 blocker)', () => {
    const fixture = makeFixture([
      'ERROR:  tenant_capability_event is append-only',
      "2026-12-16 21:31:33.174 UTC [883] STATEMENT:  UPDATE tenant_capability_event SET state = 'ERROR: inside sql' WHERE id = 1",
      '2026-12-16 21:31:33.175 UTC [883] DETAIL: ERROR: is also in detail text',
    ]);

    try {
      const result = runScript(fixture, ['--print']);

      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      expect(signaturesOf(result.stdout)).toEqual([
        'guard:tenant_capability_event is append-only',
      ]);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('accepts an absent optional entry but still fails stale on an absent non-optional entry (issue #956 S1/S4)', () => {
    const manifest = `${JSON.stringify(
      {
        postgresMajor: 15,
        errors: [
          {
            signature:
              'guard:audit_logs is append-only: UPDATE/DELETE are forbidden',
            reference:
              'src/migrations/1764000000000-EnforceAuditLogImmutability.ts:12',
          },
          {
            signature:
              'guard:could not serialize access due to concurrent update',
            reference: 'test/promotions/usage-trace-1132.db.e2e-spec.ts:648',
            optional: true,
          },
          {
            signature: 'serialization_failure',
            reference: 'unresolved',
            optional: false,
          },
        ],
      },
      null,
      2,
    )}\n`;
    // The log emits only the declared append-only guard; both other entries
    // are absent, but only the non-optional one is stale.
    const fixture = makeFixture(
      ['ERROR:  audit_logs is append-only: UPDATE/DELETE are forbidden'],
      manifest,
    );

    try {
      const result = runScript(fixture);

      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(
        'FAIL: stale allowlist entry/entries — 1:',
      );
      expect(result.stderr).toContain('STALE: serialization_failure');
      expect(result.stderr).not.toContain(
        'STALE: guard:could not serialize access due to concurrent update',
      );
      expect(result.stderr).not.toContain('UNDECLARED:');
      expect(readFileSync(fixture.manifestPath, 'utf8')).toBe(manifest);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('keeps an absent optional entry with its reference on --update and stays idempotent (issue #956 S1/S4)', () => {
    const manifest = `${JSON.stringify(
      {
        postgresMajor: 15,
        errors: [
          {
            signature:
              'guard:could not serialize access due to concurrent update',
            reference: 'test/promotions/usage-trace-1132.db.e2e-spec.ts:648',
            optional: true,
          },
        ],
      },
      null,
      2,
    )}\n`;
    // The log emits only a signature that is NOT in the manifest yet.
    const fixture = makeFixture(
      ['ERROR:  injected audit insert failure'],
      manifest,
    );

    try {
      const first = runScript(fixture, ['--update']);
      expect(first.status).toBe(0);
      expect(first.stdout).toBe(
        'OK: db error allowlist updated — wrote 2 signature(s) to expected-db-errors.json (0 resolved, 1 unresolved, 1 preserved).\n',
      );
      const firstBody = readFileSync(fixture.manifestPath, 'utf8');
      expect(JSON.parse(firstBody)).toEqual({
        postgresMajor: 15,
        errors: [
          {
            signature:
              'guard:could not serialize access due to concurrent update',
            reference: 'test/promotions/usage-trace-1132.db.e2e-spec.ts:648',
            optional: true,
          },
          {
            signature: 'guard:injected audit insert failure',
            reference: 'unresolved',
          },
        ],
      });

      const second = runScript(fixture, ['--update']);
      expect(second.status).toBe(0);
      expect(second.stdout).toBe(
        'OK: db error allowlist updated — wrote 2 signature(s) to expected-db-errors.json (0 resolved, 0 unresolved, 2 preserved).\n',
      );
      expect(readFileSync(fixture.manifestPath, 'utf8')).toBe(firstBody);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('prints the manifest body without writing to the tree (issue #956 D7)', () => {
    const fixture = makeFixture(['ERROR:  injected audit insert failure']);

    try {
      const result = runScript(fixture, ['--print']);

      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      const printed = JSON.parse(result.stdout) as {
        postgresMajor: number;
        errors: ManifestEntry[];
      };
      expect(printed.postgresMajor).toBe(15);
      expect(printed.errors).toEqual([
        {
          signature: 'guard:injected audit insert failure',
          reference: 'unresolved',
        },
      ]);
      expect(existsSync(fixture.manifestPath)).toBe(false);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });
});
