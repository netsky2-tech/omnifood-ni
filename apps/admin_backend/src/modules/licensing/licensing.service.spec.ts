import { generateKeyPairSync } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { DataSource, EntityManager } from 'typeorm';
import { getLicensingConfig } from './config/licensing.config';
import { TenantLicenseEvent } from './entities/tenant-license-event.entity';
import { TenantLicenseState } from './entities/tenant-license-state.entity';
import { TerminalHardwareCustody } from './entities/terminal-hardware-custody.entity';
import { LicenseSigningService } from './license-signing.service';
import {
  LicenseOperationRejectedError,
  LicensingService,
} from './licensing.service';
import type { HardwareOwnershipMode, LicenseStatus } from './licensing.types';

function createMockDataSource(options: {
  state?: Partial<TenantLicenseState> | null;
  custody?: Partial<TerminalHardwareCustody> | null;
}): {
  dataSource: DataSource;
  savedStates: TenantLicenseState[];
  savedEvents: TenantLicenseEvent[];
  savedCustody: TerminalHardwareCustody[];
} {
  const savedStates: TenantLicenseState[] = [];
  const savedEvents: TenantLicenseEvent[] = [];
  const savedCustody: TerminalHardwareCustody[] = [];

  const manager = {
    query: jest.fn().mockResolvedValue(undefined),
    findOne: jest.fn(async (entityClass: unknown) => {
      if (entityClass === TenantLicenseState) {
        return options.state
          ? ({ ...options.state } as TenantLicenseState)
          : null;
      }
      if (entityClass === TerminalHardwareCustody) {
        return options.custody
          ? ({ ...options.custody } as TerminalHardwareCustody)
          : null;
      }
      return null;
    }),
    create: jest.fn((_entityClass: unknown, data: Record<string, unknown>) => ({
      ...data,
    })),
    save: jest.fn(async (entityClass: unknown, entity: unknown) => {
      if (entityClass === TenantLicenseState) {
        const s = entity as TenantLicenseState;
        savedStates.push(s);
        return s;
      }
      if (entityClass === TenantLicenseEvent) {
        const e = entity as TenantLicenseEvent;
        savedEvents.push(e);
        return e;
      }
      if (entityClass === TerminalHardwareCustody) {
        const c = entity as TerminalHardwareCustody;
        savedCustody.push(c);
        return c;
      }
      return entity;
    }),
  } as unknown as EntityManager;

  const dataSource = {
    transaction: jest.fn(
      async (callback: (mgr: EntityManager) => Promise<unknown>) =>
        callback(manager),
    ),
  } as unknown as DataSource;

  return { dataSource, savedStates, savedEvents, savedCustody };
}

function createService(dataSource: DataSource): {
  service: LicensingService;
  signingService: LicenseSigningService;
} {
  const { privateKey } = generateKeyPairSync('ed25519');
  const pem = privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString()
    .replace(/\n/g, '\\n');
  const config = getLicensingConfig({
    get: (k: string) =>
      ({
        LICENSE_SIGNING_PRIVATE_KEY_PEM: pem,
        LICENSE_SIGNING_KEY_ID: 'v1',
        LICENSE_DEFAULT_GRACE_DAYS: '15',
        LICENSE_WARNING_DAYS: '5',
      })[k],
  } as unknown as ConfigService);
  const signingService = new LicenseSigningService(config);
  return {
    service: new LicensingService(dataSource, signingService, config),
    signingService,
  };
}

describe('LicensingService (issue #1008)', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const terminalId = 'term-01';
  const now = new Date('2026-12-11T12:00:00.000Z');

  it('defaults unconfigured tenant/terminal to ACTIVE (15d grace) and BYOD', async () => {
    const { dataSource } = createMockDataSource({ state: null, custody: null });
    const { service, signingService } = createService(dataSource);

    const signed = await service.issueLease(tenantId, terminalId, now);
    expect(signingService.verifyLease(signed)).toBe(true);
    expect(signed.payload.licenseStatus).toBe('ACTIVE');
    expect(signed.payload.ownershipMode).toBe('BYOD');
    expect(signed.payload.leaseVersion).toBe(1);
    expect(signed.payload.warningDays).toBe(5);
    expect(signed.payload.issuedAt).toBe('2026-12-11T12:00:00.000Z');
    expect(signed.payload.graceUntil).toBe('2026-12-26T12:00:00.000Z');
  });

  it('computes GRACE (default 7d or explicit override) and SUSPENDED (graceUntil === issuedAt)', async () => {
    const graceDefault = createMockDataSource({
      state: {
        tenantId,
        licenseStatus: 'GRACE',
        graceDays: 15,
        graceOverrideUntil: null,
        leaseVersion: 3,
      },
      custody: { tenantId, terminalId, ownershipMode: 'LOANED' },
    });
    const { service: s1 } = createService(graceDefault.dataSource);
    const lease1 = await s1.issueLease(tenantId, terminalId, now);
    expect(lease1.payload.licenseStatus).toBe('GRACE');
    expect(lease1.payload.ownershipMode).toBe('LOANED');
    expect(lease1.payload.graceUntil).toBe('2026-12-18T12:00:00.000Z');

    const overrideDate = new Date('2026-12-20T00:00:00.000Z');
    const graceOverride = createMockDataSource({
      state: {
        tenantId,
        licenseStatus: 'GRACE',
        graceDays: 15,
        graceOverrideUntil: overrideDate,
        leaseVersion: 4,
      },
    });
    const { service: s2 } = createService(graceOverride.dataSource);
    const lease2 = await s2.issueLease(tenantId, terminalId, now);
    expect(lease2.payload.graceUntil).toBe('2026-12-20T00:00:00.000Z');

    const suspended = createMockDataSource({
      state: {
        tenantId,
        licenseStatus: 'SUSPENDED',
        graceDays: 15,
        leaseVersion: 5,
      },
      custody: { tenantId, terminalId, ownershipMode: 'FINANCED' },
    });
    const { service: s3 } = createService(suspended.dataSource);
    const lease3 = await s3.issueLease(tenantId, terminalId, now);
    expect(lease3.payload.licenseStatus).toBe('SUSPENDED');
    expect(lease3.payload.ownershipMode).toBe('FINANCED');
    expect(lease3.payload.graceUntil).toBe(lease3.payload.issuedAt);
  });

  it('increments leaseVersion and records append-only STATUS_CHANGED event', async () => {
    const { dataSource, savedStates, savedEvents } = createMockDataSource({
      state: {
        tenantId,
        licenseStatus: 'ACTIVE',
        graceDays: 15,
        leaseVersion: 2,
      },
    });
    const { service } = createService(dataSource);

    const updated = await service.setTenantLicenseStatus({
      tenantId,
      licenseStatus: 'SUSPENDED',
      actor: 'soporte@nhilos.com',
      reason: 'Mora de 2 facturas',
    });

    expect(updated.leaseVersion).toBe(3);
    expect(updated.licenseStatus).toBe('SUSPENDED');
    expect(updated.suspendedAt).toBeInstanceOf(Date);
    expect(savedStates).toHaveLength(1);
    expect(savedEvents).toHaveLength(1);
    expect(savedEvents[0].eventType).toBe('STATUS_CHANGED');
    expect(savedEvents[0].previousStatus).toBe('ACTIVE');
    expect(savedEvents[0].newStatus).toBe('SUSPENDED');
  });

  it('rejects missing reason/actor, invalid status/ownership, and negative financing balance', async () => {
    const { dataSource } = createMockDataSource({});
    const { service } = createService(dataSource);

    await expect(
      service.setTenantLicenseStatus({
        tenantId,
        licenseStatus: 'SUSPENDED',
        actor: 'soporte@nhilos.com',
        reason: '   ',
      }),
    ).rejects.toThrow(LicenseOperationRejectedError);

    await expect(
      service.setTenantLicenseStatus({
        tenantId,
        licenseStatus: 'BOGUS' as unknown as LicenseStatus,
        actor: 'soporte@nhilos.com',
        reason: 'test',
      }),
    ).rejects.toThrow(/Estado de licencia inválido/);

    await expect(
      service.upsertTerminalCustody({
        tenantId,
        terminalId,
        ownershipMode: 'STOLEN' as unknown as HardwareOwnershipMode,
        actor: 'ops@nhilos.com',
        reason: 'test',
      }),
    ).rejects.toThrow(/Modalidad de tenencia inválida/);

    await expect(
      service.upsertTerminalCustody({
        tenantId,
        terminalId,
        ownershipMode: 'FINANCED',
        actor: 'ops@nhilos.com',
        reason: 'test',
        financingBalanceNio: -10,
      }),
    ).rejects.toThrow(/negativo/);
  });
});
