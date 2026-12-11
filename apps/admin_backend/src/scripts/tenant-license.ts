/**
 * Issue #1008 — Audited internal CLI for offline license status, hardware
 * custody registration, and Ed25519 keypair generation.
 *
 * Usage:
 *   npm run license:manage -- --action=generate-keypair
 *   npm run license:manage -- --action=status --tenant=<uuid|slug>
 *   npm run license:manage -- --action=set-status --tenant=<uuid|slug> \
 *     --status=SUSPENDED --actor=soporte@nhilos.com --reason="Mora 30 días"
 *   npm run license:manage -- --action=set-custody --tenant=<uuid|slug> \
 *     --terminal=<terminalId> --ownership=LOANED --actor=ops@nhilos.com \
 *     --reason="Entrega en comodato" --serial=SN-Q80-001 --model="MIRAY Q80"
 *   npm run license:manage -- --action=history --tenant=<uuid|slug>
 */
import { generateKeyPairSync } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../core/app/app.module';
import {
  LicenseOperationRejectedError,
  LicensingService,
} from '../modules/licensing/licensing.service';
import {
  isHardwareOwnershipMode,
  isLicenseStatus,
} from '../modules/licensing/licensing.types';
import { Tenant } from '../modules/tenant/entities/tenant.entity';

class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

function parseArgs(argv: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      continue;
    }
    const eqIndex = token.indexOf('=');
    if (eqIndex !== -1) {
      const key = token.slice(2, eqIndex);
      const val = token.slice(eqIndex + 1);
      result[key] = val;
    } else {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        result[key] = next;
        i += 1;
      } else {
        result[key] = 'true';
      }
    }
  }
  return result;
}

function requireArg(args: Record<string, string>, key: string): string {
  const val = args[key]?.trim();
  if (!val) {
    throw new CliUsageError(`Falta el argumento obligatorio --${key}`);
  }
  return val;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveTenantId(
  dataSource: DataSource,
  tenantRef: string,
): Promise<string> {
  if (UUID_REGEX.test(tenantRef)) {
    const row = await dataSource
      .getRepository(Tenant)
      .findOne({ where: { id: tenantRef } });
    if (!row) {
      throw new CliUsageError(`Tenant no encontrado: ${tenantRef}`);
    }
    return row.id;
  }
  const row = await dataSource
    .getRepository(Tenant)
    .findOne({ where: { slug: tenantRef } });
  if (!row) {
    throw new CliUsageError(`Tenant no encontrado por slug: ${tenantRef}`);
  }
  return row.id;
}

function printGeneratedKeypair(): void {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const privatePem = privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString()
    .trim();
  const escapedPem = privatePem.replace(/\n/g, '\\n');
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const rawPublicKeyBase64 = spkiDer.subarray(-32).toString('base64');

  console.log(
    JSON.stringify(
      {
        keyId: 'v1',
        envPrivateKeyPemEscaped: escapedPem,
        flutterDartDefinePublicKeyB64: rawPublicKeyBase64,
      },
      null,
      2,
    ),
  );
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const action = args.action?.trim();

  if (!action) {
    throw new CliUsageError(
      'Especifique --action=generate-keypair|status|set-status|set-custody|history',
    );
  }

  if (action === 'generate-keypair') {
    printGeneratedKeypair();
    return;
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const dataSource = app.get(DataSource);
    const licensingService = app.get(LicensingService);
    const tenantRef = requireArg(args, 'tenant');
    const tenantId = await resolveTenantId(dataSource, tenantRef);

    if (action === 'status') {
      const state = await licensingService.getTenantLicenseState(tenantId);
      const custody = await licensingService.listTerminalCustody(tenantId);
      console.log(JSON.stringify({ state, custody }, null, 2));
      return;
    }

    if (action === 'history') {
      const limit = args.limit ? Number(args.limit) : 50;
      const events = await licensingService.listLicenseEvents(
        tenantId,
        Number.isFinite(limit) ? limit : 50,
      );
      console.log(JSON.stringify(events, null, 2));
      return;
    }

    if (action === 'set-status') {
      const status = requireArg(args, 'status').toUpperCase();
      if (!isLicenseStatus(status)) {
        throw new CliUsageError(
          `--status inválido (${status}). Use ACTIVE, GRACE o SUSPENDED.`,
        );
      }
      const actor = requireArg(args, 'actor');
      const reason = requireArg(args, 'reason');
      const graceDays = args['grace-days']
        ? Number(args['grace-days'])
        : undefined;
      const graceOverrideUntil = args['grace-until']
        ? new Date(args['grace-until'])
        : undefined;

      if (graceOverrideUntil && Number.isNaN(graceOverrideUntil.getTime())) {
        throw new CliUsageError('--grace-until debe ser una fecha ISO válida');
      }

      const updated = await licensingService.setTenantLicenseStatus({
        tenantId,
        licenseStatus: status,
        actor,
        reason,
        graceDays,
        graceOverrideUntil,
      });
      console.log(JSON.stringify(updated, null, 2));
      return;
    }

    if (action === 'set-custody') {
      const terminalId = requireArg(args, 'terminal');
      const ownership = requireArg(args, 'ownership').toUpperCase();
      if (!isHardwareOwnershipMode(ownership)) {
        throw new CliUsageError(
          `--ownership inválido (${ownership}). Use BYOD, SOLD, FINANCED o LOANED.`,
        );
      }
      const actor = requireArg(args, 'actor');
      const reason = requireArg(args, 'reason');
      const financingBalanceNio =
        args['financing-balance'] !== undefined
          ? Number(args['financing-balance'])
          : undefined;

      const updated = await licensingService.upsertTerminalCustody({
        tenantId,
        terminalId,
        ownershipMode: ownership,
        actor,
        reason,
        serialNumber: args.serial,
        hardwareModel: args.model,
        financingBalanceNio,
        notes: args.notes,
      });
      console.log(JSON.stringify(updated, null, 2));
      return;
    }

    throw new CliUsageError(`Acción desconocida: ${action}`);
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    if (error instanceof CliUsageError) {
      console.error(error.message);
    } else if (error instanceof LicenseOperationRejectedError) {
      console.error(`${error.code}: ${error.message}`);
    } else {
      console.error('Error inesperado:', error);
    }
    process.exitCode = 1;
  });
}
