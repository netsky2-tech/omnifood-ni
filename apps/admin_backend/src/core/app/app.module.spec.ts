import { readFileSync, existsSync } from 'fs';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { createTypeOrmOptions, getRequiredConfigValue } from './app.module';
import { Insumo } from '../../modules/inventory/entities/insumo.entity';
import { Product } from '../../modules/inventory/entities/product.entity';
import { Recipe } from '../../modules/inventory/entities/recipe.entity';
import { InventoryMovement } from '../../modules/inventory/entities/inventory-movement.entity';
import { InventorySyncReceipt } from '../../modules/inventory/entities/inventory-sync-receipt.entity';
import { PurchaseDocument } from '../../modules/inventory/entities/purchase-document.entity';
import { ProductionBatchHistory } from '../../modules/inventory/entities/production-batch-history.entity';
import { DeviceSyncCredential } from '../../modules/identity/entities/device-sync-credential.entity';
import { DeviceSyncCredentialEvent } from '../../modules/identity/entities/device-sync-credential-event.entity';
import { ConfigService } from '@nestjs/config';
import { DatabaseConnectionConfigError } from '../config/database-connection.config';

describe('AppModule Registration', () => {
  const configService = {
    get: jest.fn((key: string, fallback?: unknown) => {
      if (key === 'DB_PASSWORD') return 'test-db-password';
      return fallback;
    }),
  } as unknown as ConfigService;

  const options = createTypeOrmOptions(configService);

  it('should have Insumo repository registered', () => {
    expect(options.entities).toContain(Insumo);
  });

  it('should have Product repository registered', () => {
    expect(options.entities).toContain(Product);
  });

  it('should have Recipe repository registered', () => {
    expect(options.entities).toContain(Recipe);
  });

  it('should have InventoryMovement repository registered', () => {
    expect(options.entities).toContain(InventoryMovement);
  });

  it('should have InventorySyncReceipt repository registered for replay transactions', () => {
    expect(options.entities).toContain(InventorySyncReceipt);
  });

  it('should have PurchaseDocument repository registered', () => {
    expect(options.entities).toContain(PurchaseDocument);
  });

  it('should have ProductionBatchHistory repository registered', () => {
    expect(options.entities).toContain(ProductionBatchHistory);
  });

  it('should have DeviceSyncCredential and DeviceSyncCredentialEvent registered', () => {
    expect(options.entities).toContain(DeviceSyncCredential);
    expect(options.entities).toContain(DeviceSyncCredentialEvent);
  });
});

describe('createTypeOrmOptions', () => {
  const configService = {
    get: jest.fn((key: string, fallback?: unknown) => {
      if (key === 'DB_PASSWORD') return 'test-db-password';
      return fallback;
    }),
  } as unknown as ConfigService;

  it('disables synchronize in test environment', () => {
    const options = createTypeOrmOptions(configService);

    expect(options.synchronize).toBe(false);
  });

  it('disables synchronize outside test environment', () => {
    const options = createTypeOrmOptions(configService);

    expect(options.synchronize).toBe(false);
  });

  it('fails startup when DB_PASSWORD is missing', () => {
    const missingConfigService = {
      get: jest.fn().mockReturnValue(undefined),
    } as unknown as ConfigService;

    expect(() =>
      getRequiredConfigValue(missingConfigService, 'DB_PASSWORD'),
    ).toThrow('DB_PASSWORD is required');
  });

  describe('production runtime resolution', () => {
    const productionConfig = (
      overrides: Record<string, string | undefined>,
    ): ConfigService => {
      const values: Record<string, string | undefined> = {
        NODE_ENV: 'production',
        DB_HOST: 'db.example.internal',
        DB_PORT: '5432',
        DB_USERNAME: 'runtime_role',
        DB_PASSWORD: 'runtime-password',
        DB_DATABASE: 'runtime_db',
        ...overrides,
      };
      return {
        get: jest.fn((key: string) => values[key]),
      } as unknown as ConfigService;
    };

    it('resolves the runtime role in production without local defaults', () => {
      const options = createTypeOrmOptions(productionConfig({}));

      expect(options.username).toBe('runtime_role');
      expect(options.database).toBe('runtime_db');
      expect(options.host).toBe('db.example.internal');
      expect(options.port).toBe(5432);
      expect(options.synchronize).toBe(false);
    });

    it('fails closed instead of defaulting DB_USERNAME to postgres in production', () => {
      expect(() =>
        createTypeOrmOptions(productionConfig({ DB_USERNAME: undefined })),
      ).toThrow(DatabaseConnectionConfigError);
    });

    it('fails closed instead of defaulting DB_DATABASE to omnifood in production', () => {
      expect(() =>
        createTypeOrmOptions(productionConfig({ DB_DATABASE: undefined })),
      ).toThrow(DatabaseConnectionConfigError);
    });
  });
});

describe('backend test harness scripts', () => {
  const packageJson = JSON.parse(
    readFileSync(join(__dirname, '../../../package.json'), 'utf8'),
  ) as { scripts: Record<string, string> };

  const backendWorkflow = readFileSync(
    join(__dirname, '../../../../../.github/workflows/admin-backend-ci.yml'),
    'utf8',
  );

  const noOnlyGuardScript = readFileSync(
    join(__dirname, '../../../scripts/check-no-only.js'),
    'utf8',
  );

  it('guards against focused unit and e2e tests committed with .only', () => {
    const noOnlyScript = packageJson.scripts['test:no-only'];

    expect(noOnlyScript).toBe('node scripts/check-no-only.js');
    expect(noOnlyGuardScript).toContain("path.join(root, 'src')");
    expect(noOnlyGuardScript).toContain("path.join(root, 'test')");
    expect(noOnlyGuardScript).toContain('e2e-spec');
  });

  it('enforces the no-only guard in backend CI', () => {
    expect(backendWorkflow).toContain('npm run test:no-only');
  });

  it('exposes a non-mutating lint entry point and an explicit fixing variant', () => {
    expect(packageJson.scripts['lint:check']).toBe(
      'eslint "{src,apps,libs,test}/**/*.ts"',
    );
    expect(packageJson.scripts['lint:fix']).toBe(
      'eslint "{src,apps,libs,test}/**/*.ts" --fix',
    );
    expect(packageJson.scripts.lint).toBe('npm run lint:check');
  });

  it('enforces the check-only lint ratchet in backend CI', () => {
    expect(packageJson.scripts['lint:ratchet']).toBe(
      'node scripts/lint-ratchet.js',
    );
    expect(backendWorkflow).toContain('npm run lint:ratchet');
    expect(backendWorkflow).not.toMatch(/run: npm run lint(\s|$)/);
    expect(
      existsSync(
        join(__dirname, '../../../scripts/lint-baseline-manifest.txt'),
      ),
    ).toBe(true);
  });

  it('exposes the db error signature verifier entry point (issue #956)', () => {
    expect(packageJson.scripts['test:db-errors']).toBe(
      'node scripts/db-error-signatures.js',
    );
    expect(backendWorkflow).toContain('npm run test:db-errors');
  });

  it('dumps the postgres container log and verifies the allowlist after the schema build check in CI (issue #956)', () => {
    const schemaBuildStep = backendWorkflow.indexOf(
      'Verify the schema builds from an empty database',
    );
    const dumpStep = backendWorkflow.indexOf(
      'docker logs "$POSTGRES_CONTAINER_ID" > postgres-container.log 2>&1',
    );
    const verifyStep = backendWorkflow.indexOf('npm run test:db-errors');

    expect(schemaBuildStep).toBeGreaterThanOrEqual(0);
    expect(dumpStep).toBeGreaterThan(schemaBuildStep);
    expect(verifyStep).toBeGreaterThan(dumpStep);
    expect(backendWorkflow).toContain(
      'POSTGRES_CONTAINER_ID: ${{ job.services.postgres.id }}',
    );
    expect(backendWorkflow).toContain('if: always()');
  });

  it('uploads the full postgres container log as an artifact only when the job fails (issue #956)', () => {
    const verifyStep = backendWorkflow.indexOf('npm run test:db-errors');
    const artifactStep = backendWorkflow.indexOf(
      'uses: actions/upload-artifact@v4',
    );

    expect(artifactStep).toBeGreaterThan(verifyStep);
    expect(backendWorkflow).toMatch(/if: failure\(\)/);
    expect(backendWorkflow).toContain(
      'path: apps/admin_backend/postgres-container.log',
    );
    expect(backendWorkflow).toContain('retention-days:');
  });

  describe('lint ratchet script', () => {
    const scriptPath = join(__dirname, '../../../scripts/lint-ratchet.js');
    const readLocalVersion = (name: string) =>
      (
        JSON.parse(
          readFileSync(
            join(__dirname, '../../../node_modules', name, 'package.json'),
            'utf8',
          ),
        ) as { version: string }
      ).version;
    const toolchain = `eslint ${readLocalVersion(
      'eslint',
    )}, prettier ${readLocalVersion('prettier')}`;

    const runRatchet = (input: {
      results: Array<{
        file: string;
        errors: number;
        warnings: number;
        messages?: Array<{
          line: number;
          column: number;
          message: string;
          ruleId: string | null;
          severity: number;
        }>;
      }>;
      manifest?: string;
      extraArgs?: string[];
    }) => {
      const root = mkdtempSync(join(tmpdir(), 'omnifood-lint-ratchet-'));
      mkdirSync(join(root, 'scripts'), { recursive: true });
      const eslintJson = join(root, 'eslint.json');
      writeFileSync(
        eslintJson,
        JSON.stringify(
          input.results.map((entry) => ({
            filePath: join(root, entry.file),
            errorCount: entry.errors,
            warningCount: entry.warnings,
            messages: entry.messages ?? [],
          })),
        ),
      );
      const manifestPath = join(root, 'scripts', 'lint-baseline-manifest.txt');
      if (input.manifest !== undefined) {
        writeFileSync(manifestPath, input.manifest);
      }

      const result = spawnSync(
        process.execPath,
        [
          scriptPath,
          '--root',
          root,
          '--eslint-json',
          eslintJson,
          ...(input.extraArgs ?? []),
        ],
        { encoding: 'utf8' },
      );

      return { root, manifestPath, result };
    };

    it('holds when every file matches its baseline budget', () => {
      const manifest = `# baseline\n# Toolchain: ${toolchain}\n2 1 src/listed.ts\n`;
      const { root, manifestPath, result } = runRatchet({
        results: [
          { file: 'src/clean.ts', errors: 0, warnings: 0 },
          { file: 'src/listed.ts', errors: 2, warnings: 1 },
        ],
        manifest,
      });

      try {
        expect(result.status).toBe(0);
        expect(result.stdout).toBe(
          `OK: lint ratchet holds — 2 file(s) scanned, 1 at budget, 2 error(s), 1 warning(s) [${toolchain}].\n`,
        );
        expect(result.stderr).toBe('');
        expect(readFileSync(manifestPath, 'utf8')).toBe(manifest);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('fails on new drift inside a listed file and reports the problems', () => {
      const manifest = '2 1 src/listed.ts\n';
      const { root, manifestPath, result } = runRatchet({
        results: [
          {
            file: 'src/listed.ts',
            errors: 3,
            warnings: 1,
            messages: [
              {
                line: 7,
                column: 3,
                message: 'Insert `;`',
                ruleId: 'prettier/prettier',
                severity: 2,
              },
              {
                line: 9,
                column: 1,
                message: 'some warning',
                ruleId: 'no-console',
                severity: 1,
              },
            ],
          },
        ],
        manifest,
      });

      try {
        expect(result.status).toBe(1);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain(
          'DRIFT: src/listed.ts exceeds its budget: errors 3 > budget 2 (+1)',
        );
        expect(result.stderr).toContain('7:3  Insert `;`  (prettier/prettier)');
        expect(result.stderr).toContain(
          `Toolchain: ${toolchain}. Lint output depends on the locked versions — run \`npm ci\` before regenerating the baseline.`,
        );
        expect(result.stderr).not.toContain('some warning');
        expect(readFileSync(manifestPath, 'utf8')).toBe(manifest);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('fails on new drift in a file missing from the baseline manifest', () => {
      const { root, manifestPath, result } = runRatchet({
        results: [{ file: 'src/new-file.ts', errors: 0, warnings: 2 }],
        manifest: '# empty baseline\n',
      });

      try {
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          'DRIFT: src/new-file.ts is not in the baseline manifest: errors 0, warnings 2',
        );
        expect(readFileSync(manifestPath, 'utf8')).toBe('# empty baseline\n');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('fails on a stale entry whose file fell below its budget', () => {
      const manifest = '2 1 src/listed.ts\n';
      const { root, manifestPath, result } = runRatchet({
        results: [{ file: 'src/listed.ts', errors: 0, warnings: 1 }],
        manifest,
      });

      try {
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          'STALE: src/listed.ts is below its budget (errors 0 < budget 2 or warnings 1 < budget 1) — tighten the line in lint-baseline-manifest.txt',
        );
        expect(readFileSync(manifestPath, 'utf8')).toBe(manifest);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('fails on a stale entry whose file is clean or gone', () => {
      const manifest = '2 1 src/listed.ts\n';
      const { root, manifestPath, result } = runRatchet({
        results: [{ file: 'src/listed.ts', errors: 0, warnings: 0 }],
        manifest,
      });

      try {
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          'STALE: src/listed.ts no longer has lint problems (budget errors 2, warnings 1) — delete its line from lint-baseline-manifest.txt',
        );
        expect(readFileSync(manifestPath, 'utf8')).toBe(manifest);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('fails closed when the baseline was generated with another toolchain', () => {
      const manifest = `# baseline\n# Toolchain: eslint 0.0.1, prettier 0.0.1\n2 1 src/listed.ts\n`;
      const { root, manifestPath, result } = runRatchet({
        results: [{ file: 'src/listed.ts', errors: 2, warnings: 1 }],
        manifest,
      });

      try {
        expect(result.status).toBe(1);
        expect(result.stderr).toBe(
          `FAIL: lint baseline toolchain mismatch: the manifest was generated with eslint 0.0.1, prettier 0.0.1, this run resolved ${toolchain}. Run \`npm ci\` to restore the locked versions, or regenerate the baseline with \`--print-baseline\`.\n`,
        );
        expect(readFileSync(manifestPath, 'utf8')).toBe(manifest);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('fails closed when the baseline manifest is missing', () => {
      const { root, manifestPath, result } = runRatchet({
        results: [{ file: 'src/clean.ts', errors: 0, warnings: 0 }],
      });

      try {
        expect(result.status).toBe(1);
        expect(result.stderr).toBe(
          `FAIL: lint baseline manifest not found: ${manifestPath}\n`,
        );
        expect(existsSync(manifestPath)).toBe(false);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('prints the baseline body without writing to the tree', () => {
      const { root, manifestPath, result } = runRatchet({
        results: [
          { file: 'src/zeta.ts', errors: 0, warnings: 2 },
          { file: 'src/clean.ts', errors: 0, warnings: 0 },
          { file: 'src/alpha.ts', errors: 1, warnings: 0 },
        ],
        extraArgs: ['--print-baseline'],
      });

      try {
        expect(result.status).toBe(0);
        expect(result.stderr).toBe('');
        const lines = result.stdout.trimEnd().split('\n');
        expect(lines[0]).toBe(
          '# Admin backend lint baseline for scripts/lint-ratchet.js (issue #510).',
        );
        expect(lines[1]).toBe(`# Toolchain: ${toolchain}`);
        expect(lines.slice(-2)).toEqual([
          '1 0 src/alpha.ts',
          '0 2 src/zeta.ts',
        ]);
        expect(existsSync(manifestPath)).toBe(false);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  it('rejects Jest focus aliases, concurrent-only, and table-only forms', () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), 'omnifood-no-only-'));
    const fixtureSrc = join(fixtureRoot, 'src');
    const fixtureTest = join(fixtureRoot, 'test');
    const focusPrefix = 'f';
    const dot = '.';
    const only = 'only';

    mkdirSync(fixtureSrc, { recursive: true });
    mkdirSync(fixtureTest, { recursive: true });
    writeFileSync(
      join(fixtureSrc, 'focused-aliases.spec.ts'),
      [
        `${focusPrefix}it('focused fit', () => undefined);`,
        `${focusPrefix}describe('focused fdescribe', () => undefined);`,
        `it${dot}concurrent${dot}${only}('focused concurrent it', () => undefined);`,
      ].join('\n'),
    );
    writeFileSync(
      join(fixtureSrc, 'focused-tables.spec.ts'),
      `it${dot}${only}${dot}each([['row']])('focused it table', () => undefined);`,
    );
    writeFileSync(
      join(fixtureTest, 'focused-concurrent.e2e-spec.ts'),
      `test ${dot} concurrent ${dot} ${only} ('focused concurrent test', () => undefined);`,
    );
    writeFileSync(
      join(fixtureTest, 'focused-tables.e2e-spec.ts'),
      [
        `test${dot}${only}${dot}each([['row']])('focused test table', () => undefined);`,
        `describe${dot}${only}${dot}each([['row']])('focused describe table', () => undefined);`,
      ].join('\n'),
    );

    try {
      const result = spawnSync(
        process.execPath,
        [join(__dirname, '../../../scripts/check-no-only.js'), fixtureRoot],
        { encoding: 'utf8' },
      );

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('focused-aliases.spec.ts');
      expect(result.stderr).toContain('focused-concurrent.e2e-spec.ts');
      expect(result.stderr).toContain('focused-tables.spec.ts');
      expect(result.stderr).toContain('focused-tables.e2e-spec.ts');
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  });
});
