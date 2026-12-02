import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { DataSource, type EntityManager, type QueryRunner } from 'typeorm';
import { bindTenantContext } from '../../../core/database/tenant-transaction';
import { TopologyRevisionConflictError } from '../domain/topology-revision-conflict.error';

export interface CreateTenantTopologyRevision {
  tenantId: string;
  baseRevision: number;
  contractVersion: number;
  topology: Record<string, unknown>;
  hash: string;
}

export interface TenantTopologyRevisionState {
  provisioned: boolean;
  revision: number;
  tenantId?: string;
  contractVersion?: number;
  topology?: Record<string, unknown>;
  hash?: string;
}

interface TopologyRevisionRow {
  tenantId: string;
  contractVersion: number;
  revision: number;
  topology: Record<string, unknown>;
  hash: string;
}

@Injectable()
export class TenantTopologyRevisionService {
  constructor(private readonly dataSource: DataSource) {}

  async current(tenantId: string): Promise<TenantTopologyRevisionState> {
    this.assertTenantId(tenantId);
    return this.inTransaction(tenantId, async (runner) => {
      const current = await this.readCurrent(runner, tenantId);
      return current
        ? { provisioned: true, ...current }
        : { provisioned: false, revision: 0 };
    });
  }

  async create(
    input: CreateTenantTopologyRevision,
  ): Promise<TenantTopologyRevisionState> {
    this.assertTenantId(input.tenantId);
    return this.inTransaction(input.tenantId, async (runner) => {
      await runner.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        input.tenantId,
      ]);
      const current = await this.readCurrent(runner, input.tenantId);
      const currentRevision = current?.revision ?? 0;
      if (input.baseRevision !== currentRevision)
        throw new TopologyRevisionConflictError(
          input.baseRevision,
          currentRevision,
        );
      const revision = currentRevision + 1;
      await runner.query(
        'INSERT INTO tenant_topology_revisions (tenant_id, contract_version, revision, topology, hash) VALUES ($1, $2, $3, $4, $5)',
        [
          input.tenantId,
          input.contractVersion,
          revision,
          input.topology,
          input.hash,
        ],
      );
      return {
        provisioned: true,
        tenantId: input.tenantId,
        contractVersion: input.contractVersion,
        revision,
        topology: input.topology,
        hash: input.hash,
      };
    });
  }

  /**
   * Ensures `deviceId` is present in `topology.devices` when the tenant
   * already has a provisioned topology (e.g. RESTAURANT / HYBRID modes).
   * Must be called inside a tenant-bound transaction (`bindTenantContext`).
   */
  async ensureDeviceRegistered(
    manager: EntityManager,
    tenantId: string,
    deviceId: string,
  ): Promise<{ registered: boolean; revision: number }> {
    const trimmedTenantId = tenantId?.trim();
    const trimmedDeviceId = deviceId?.trim();
    if (!trimmedTenantId || !trimmedDeviceId) {
      return { registered: false, revision: 0 };
    }

    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      trimmedTenantId,
    ]);

    const rawRows: unknown = await manager.query(
      'SELECT tenant_id AS "tenantId", contract_version AS "contractVersion", revision, topology, hash FROM tenant_topology_revisions WHERE tenant_id = $1 ORDER BY revision DESC LIMIT 1',
      [trimmedTenantId],
    );
    const rows = Array.isArray(rawRows)
      ? (rawRows as TopologyRevisionRow[])
      : [];

    const current = rows[0];
    if (!current || !current.topology) {
      return { registered: false, revision: 0 };
    }

    const rawDevices: unknown = current.topology.devices;
    const alreadyRegistered =
      Array.isArray(rawDevices) &&
      rawDevices.some((entry: unknown) => {
        if (
          typeof entry === 'object' &&
          entry !== null &&
          'deviceId' in entry
        ) {
          const dev = entry as { deviceId?: unknown };
          return (
            typeof dev.deviceId === 'string' &&
            dev.deviceId.trim() === trimmedDeviceId
          );
        }
        return false;
      });

    if (alreadyRegistered) {
      return { registered: false, revision: current.revision };
    }

    const existingDevices: unknown[] = Array.isArray(rawDevices)
      ? (rawDevices as unknown[])
      : [];
    const nextDevices: unknown[] = [
      ...existingDevices,
      {
        deviceId: trimmedDeviceId,
        role: 'POS',
        registeredAt: new Date().toISOString(),
      },
    ];
    const nextTopology: Record<string, unknown> = {
      ...current.topology,
      devices: nextDevices,
    };
    const nextHash = createHash('sha256')
      .update(JSON.stringify(nextTopology))
      .digest('hex');
    const nextRevision = current.revision + 1;

    await manager.query(
      'INSERT INTO tenant_topology_revisions (tenant_id, contract_version, revision, topology, hash) VALUES ($1, $2, $3, $4, $5)',
      [
        trimmedTenantId,
        current.contractVersion,
        nextRevision,
        nextTopology,
        nextHash,
      ],
    );

    return { registered: true, revision: nextRevision };
  }

  private assertTenantId(tenantId: string): void {
    if (!tenantId.trim()) throw new Error('tenantId must not be blank');
  }

  private async readCurrent(
    runner: QueryRunner,
    tenantId: string,
  ): Promise<TopologyRevisionRow | undefined> {
    const rows = (await runner.query(
      'SELECT tenant_id AS "tenantId", contract_version AS "contractVersion", revision, topology, hash FROM tenant_topology_revisions WHERE tenant_id = $1 ORDER BY revision DESC LIMIT 1',
      [tenantId],
    )) as TopologyRevisionRow[];
    return rows[0];
  }

  private async inTransaction<T>(
    tenantId: string,
    action: (runner: QueryRunner) => Promise<T>,
  ): Promise<T> {
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      await runner.startTransaction();
      await bindTenantContext(runner, tenantId);
      const result = await action(runner);
      await runner.commitTransaction();
      return result;
    } catch (error) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }
}
