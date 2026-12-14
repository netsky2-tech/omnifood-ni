import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { runInTenantTransaction } from '../../core/database/tenant-transaction';
import {
  DEFAULT_LICENSE_GRACE_STATUS_DAYS,
  LICENSING_CONFIG,
  MAX_LICENSE_GRACE_DAYS,
  MIN_LICENSE_GRACE_DAYS,
  type LicensingConfig,
} from './config/licensing.config';
import { TenantLicenseEvent } from './entities/tenant-license-event.entity';
import { TenantLicenseState } from './entities/tenant-license-state.entity';
import { TerminalHardwareCustody } from './entities/terminal-hardware-custody.entity';
import { LicenseSigningService } from './license-signing.service';
import {
  isHardwareOwnershipMode,
  isLicenseStatus,
  LICENSE_LEASE_VERSION,
  type HardwareOwnershipMode,
  type LicenseLeasePayload,
  type LicenseStatus,
  type SignedLicenseLeaseDto,
} from './licensing.types';

const MS_PER_DAY = 86_400_000;

export class LicenseOperationRejectedError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'LicenseOperationRejectedError';
  }
}

export interface SetTenantLicenseStatusInput {
  readonly tenantId: string;
  readonly licenseStatus: LicenseStatus;
  readonly actor: string;
  readonly reason: string;
  readonly graceDays?: number;
  readonly graceOverrideUntil?: Date | null;
}

export interface UpsertTerminalCustodyInput {
  readonly tenantId: string;
  readonly terminalId: string;
  readonly ownershipMode: HardwareOwnershipMode;
  readonly actor: string;
  readonly reason: string;
  readonly serialNumber?: string | null;
  readonly hardwareModel?: string | null;
  readonly deliveredAt?: Date | null;
  readonly returnedAt?: Date | null;
  readonly financingBalanceNio?: number | null;
  readonly notes?: string | null;
}

export interface TenantLicenseStateSummary {
  readonly tenantId: string;
  readonly licenseStatus: LicenseStatus;
  readonly graceDays: number;
  readonly graceOverrideUntil: Date | null;
  readonly suspendedAt: Date | null;
  readonly leaseVersion: number;
  readonly reason: string | null;
  readonly updatedBy: string;
  readonly updatedAt: Date | null;
  readonly isConfigured: boolean;
}

@Injectable()
export class LicensingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly signingService: LicenseSigningService,
    @Inject(LICENSING_CONFIG)
    private readonly config: LicensingConfig,
  ) {}

  async issueLease(
    tenantId: string,
    terminalId: string,
    now: Date = new Date(),
  ): Promise<SignedLicenseLeaseDto> {
    const cleanTenantId = this.requireNonEmpty(tenantId, 'tenantId');
    const cleanTerminalId = this.requireNonEmpty(terminalId, 'terminalId');

    const {
      licenseStatus,
      graceDays,
      graceOverrideUntil,
      leaseVersion,
      ownershipMode,
    } = await runInTenantTransaction(
      this.dataSource,
      cleanTenantId,
      async (manager) => {
        const state = await manager.findOne(TenantLicenseState, {
          where: { tenantId: cleanTenantId },
        });
        const custody = await manager.findOne(TerminalHardwareCustody, {
          where: { tenantId: cleanTenantId, terminalId: cleanTerminalId },
        });

        return {
          licenseStatus: state?.licenseStatus ?? 'ACTIVE',
          graceDays: state?.graceDays ?? this.config.defaultGraceDays,
          graceOverrideUntil: state?.graceOverrideUntil ?? null,
          leaseVersion: state?.leaseVersion ?? 1,
          ownershipMode: custody?.ownershipMode ?? 'BYOD',
        };
      },
    );

    const graceUntil = this.computeGraceUntil(
      now,
      licenseStatus,
      graceDays,
      graceOverrideUntil,
    );

    const payload: LicenseLeasePayload = {
      version: LICENSE_LEASE_VERSION,
      keyId: this.signingService.getKeyId(),
      tenantId: cleanTenantId,
      terminalId: cleanTerminalId,
      licenseStatus,
      ownershipMode,
      issuedAt: now.toISOString(),
      graceUntil: graceUntil.toISOString(),
      warningDays: this.config.warningDays,
      leaseVersion,
      nonce: randomBytes(16).toString('hex'),
    };

    return this.signingService.signLease(payload);
  }

  async getTenantLicenseState(
    tenantId: string,
  ): Promise<TenantLicenseStateSummary> {
    const cleanTenantId = this.requireNonEmpty(tenantId, 'tenantId');

    return runInTenantTransaction(
      this.dataSource,
      cleanTenantId,
      async (manager) => {
        const state = await manager.findOne(TenantLicenseState, {
          where: { tenantId: cleanTenantId },
        });
        if (!state) {
          return {
            tenantId: cleanTenantId,
            licenseStatus: 'ACTIVE',
            graceDays: this.config.defaultGraceDays,
            graceOverrideUntil: null,
            suspendedAt: null,
            leaseVersion: 1,
            reason: null,
            updatedBy: 'system',
            updatedAt: null,
            isConfigured: false,
          };
        }
        return {
          tenantId: state.tenantId,
          licenseStatus: state.licenseStatus,
          graceDays: state.graceDays,
          graceOverrideUntil: state.graceOverrideUntil,
          suspendedAt: state.suspendedAt,
          leaseVersion: state.leaseVersion,
          reason: state.reason,
          updatedBy: state.updatedBy,
          updatedAt: state.updatedAt,
          isConfigured: true,
        };
      },
    );
  }

  async setTenantLicenseStatus(
    input: SetTenantLicenseStatusInput,
  ): Promise<TenantLicenseStateSummary> {
    const tenantId = this.requireNonEmpty(input.tenantId, 'tenantId');
    const actor = this.requireNonEmpty(input.actor, 'actor');
    const reason = this.requireNonEmpty(input.reason, 'reason');

    if (!isLicenseStatus(input.licenseStatus)) {
      throw new LicenseOperationRejectedError(
        'INVALID_LICENSE_STATUS',
        `Estado de licencia inválido: ${String(input.licenseStatus)}`,
      );
    }

    if (input.graceDays !== undefined) {
      if (
        !Number.isInteger(input.graceDays) ||
        input.graceDays < MIN_LICENSE_GRACE_DAYS ||
        input.graceDays > MAX_LICENSE_GRACE_DAYS
      ) {
        throw new LicenseOperationRejectedError(
          'INVALID_GRACE_DAYS',
          `Los días de gracia deben estar entre ${MIN_LICENSE_GRACE_DAYS} y ${MAX_LICENSE_GRACE_DAYS}.`,
        );
      }
    }

    const now = new Date();

    const saved = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const existing = await manager.findOne(TenantLicenseState, {
          where: { tenantId },
        });
        const previousStatus: LicenseStatus =
          existing?.licenseStatus ?? 'ACTIVE';
        const nextGraceDays =
          input.graceDays ??
          existing?.graceDays ??
          this.config.defaultGraceDays;
        const nextGraceOverride =
          input.graceOverrideUntil !== undefined
            ? input.graceOverrideUntil
            : input.licenseStatus === 'ACTIVE'
              ? null
              : (existing?.graceOverrideUntil ?? null);

        const nextSuspendedAt =
          input.licenseStatus === 'SUSPENDED'
            ? (existing?.suspendedAt ?? now)
            : input.licenseStatus === 'ACTIVE'
              ? null
              : (existing?.suspendedAt ?? null);

        const nextLeaseVersion = existing ? existing.leaseVersion + 1 : 2;

        const entity =
          existing ?? manager.create(TenantLicenseState, { tenantId });
        entity.licenseStatus = input.licenseStatus;
        entity.graceDays = nextGraceDays;
        entity.graceOverrideUntil = nextGraceOverride;
        entity.suspendedAt = nextSuspendedAt;
        entity.leaseVersion = nextLeaseVersion;
        entity.reason = reason;
        entity.updatedBy = actor;

        const persisted = await manager.save(TenantLicenseState, entity);

        const event = manager.create(TenantLicenseEvent, {
          tenantId,
          eventType: 'STATUS_CHANGED',
          previousStatus,
          newStatus: input.licenseStatus,
          terminalId: null,
          actor,
          reason,
          metadataJson: {
            graceDays: nextGraceDays,
            graceOverrideUntil: nextGraceOverride?.toISOString() ?? null,
            leaseVersion: nextLeaseVersion,
          },
        });
        await manager.save(TenantLicenseEvent, event);

        return persisted;
      },
    );

    return {
      tenantId: saved.tenantId,
      licenseStatus: saved.licenseStatus,
      graceDays: saved.graceDays,
      graceOverrideUntil: saved.graceOverrideUntil,
      suspendedAt: saved.suspendedAt,
      leaseVersion: saved.leaseVersion,
      reason: saved.reason,
      updatedBy: saved.updatedBy,
      updatedAt: saved.updatedAt,
      isConfigured: true,
    };
  }

  async upsertTerminalCustody(
    input: UpsertTerminalCustodyInput,
  ): Promise<TerminalHardwareCustody> {
    const tenantId = this.requireNonEmpty(input.tenantId, 'tenantId');
    const terminalId = this.requireNonEmpty(input.terminalId, 'terminalId');
    const actor = this.requireNonEmpty(input.actor, 'actor');
    const reason = this.requireNonEmpty(input.reason, 'reason');

    if (!isHardwareOwnershipMode(input.ownershipMode)) {
      throw new LicenseOperationRejectedError(
        'INVALID_OWNERSHIP_MODE',
        `Modalidad de tenencia inválida: ${String(input.ownershipMode)}`,
      );
    }

    if (
      input.financingBalanceNio !== undefined &&
      input.financingBalanceNio !== null &&
      (!Number.isFinite(input.financingBalanceNio) ||
        input.financingBalanceNio < 0)
    ) {
      throw new LicenseOperationRejectedError(
        'INVALID_FINANCING_BALANCE',
        'El saldo de financiamiento no puede ser negativo.',
      );
    }

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const existing = await manager.findOne(TerminalHardwareCustody, {
          where: { tenantId, terminalId },
        });

        const previousMode = existing?.ownershipMode ?? null;
        const entity =
          existing ??
          manager.create(TerminalHardwareCustody, { tenantId, terminalId });

        entity.ownershipMode = input.ownershipMode;
        if (input.serialNumber !== undefined) {
          entity.serialNumber = input.serialNumber?.trim() || null;
        }
        if (input.hardwareModel !== undefined) {
          entity.hardwareModel = input.hardwareModel?.trim() || null;
        }
        if (input.deliveredAt !== undefined) {
          entity.deliveredAt = input.deliveredAt;
        }
        if (input.returnedAt !== undefined) {
          entity.returnedAt = input.returnedAt;
        }
        if (input.financingBalanceNio !== undefined) {
          entity.financingBalanceNio =
            input.financingBalanceNio === null
              ? null
              : input.financingBalanceNio.toFixed(2);
        }
        if (input.notes !== undefined) {
          entity.notes = input.notes?.trim() || null;
        }
        entity.updatedBy = actor;

        const persisted = await manager.save(TerminalHardwareCustody, entity);

        const event = manager.create(TenantLicenseEvent, {
          tenantId,
          eventType: 'CUSTODY_UPDATED',
          previousStatus: null,
          newStatus: null,
          terminalId,
          actor,
          reason,
          metadataJson: {
            previousOwnershipMode: previousMode,
            ownershipMode: persisted.ownershipMode,
            serialNumber: persisted.serialNumber,
            hardwareModel: persisted.hardwareModel,
            financingBalanceNio: persisted.financingBalanceNio,
          },
        });
        await manager.save(TenantLicenseEvent, event);

        return persisted;
      },
    );
  }

  async listTerminalCustody(
    tenantId: string,
  ): Promise<TerminalHardwareCustody[]> {
    const cleanTenantId = this.requireNonEmpty(tenantId, 'tenantId');
    return runInTenantTransaction(
      this.dataSource,
      cleanTenantId,
      async (manager) =>
        manager.find(TerminalHardwareCustody, {
          where: { tenantId: cleanTenantId },
          order: { updatedAt: 'DESC' },
        }),
    );
  }

  async listLicenseEvents(
    tenantId: string,
    limit = 50,
  ): Promise<TenantLicenseEvent[]> {
    const cleanTenantId = this.requireNonEmpty(tenantId, 'tenantId');
    const boundedLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    return runInTenantTransaction(
      this.dataSource,
      cleanTenantId,
      async (manager) =>
        manager.find(TenantLicenseEvent, {
          where: { tenantId: cleanTenantId },
          order: { occurredAt: 'DESC' },
          take: boundedLimit,
        }),
    );
  }

  private computeGraceUntil(
    now: Date,
    status: LicenseStatus,
    graceDays: number,
    graceOverrideUntil: Date | null,
  ): Date {
    if (status === 'SUSPENDED') {
      return new Date(now.getTime());
    }
    if (status === 'GRACE') {
      if (graceOverrideUntil) {
        return graceOverrideUntil;
      }
      return new Date(
        now.getTime() + DEFAULT_LICENSE_GRACE_STATUS_DAYS * MS_PER_DAY,
      );
    }
    return new Date(now.getTime() + graceDays * MS_PER_DAY);
  }

  private requireNonEmpty(value: string, field: string): string {
    const trimmed = value?.trim();
    if (!trimmed) {
      throw new LicenseOperationRejectedError(
        'MISSING_REQUIRED_FIELD',
        `El campo ${field} es obligatorio.`,
      );
    }
    return trimmed;
  }
}
