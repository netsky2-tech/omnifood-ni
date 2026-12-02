import { DataSource } from 'typeorm';
import { TenantTopologyRevisionService } from './tenant-topology-revision.service';

describe('TenantTopologyRevisionService (unit)', () => {
  const topology = (deviceId: string) => ({
    operationMode: 'FOOD_PARK',
    channels: ['KDS_AND_PRINT'],
    devices: [
      {
        deviceId,
        roles: ['CASHIER', 'KITCHEN'],
        capabilities: ['KDS', 'PRINT'],
      },
    ],
  });

  it('rejects a blank tenant id (Unit 0b-3) before any runner or set_config SQL exists', async () => {
    const runner = {
      connect: jest.fn(),
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      rollbackTransaction: jest.fn(),
      release: jest.fn(),
      query: jest.fn(),
    };
    const dataSource = {
      createQueryRunner: jest.fn(() => runner),
    } as unknown as DataSource;
    const service = new TenantTopologyRevisionService(dataSource);

    for (const blankTenantId of ['', '   ']) {
      await expect(service.current(blankTenantId)).rejects.toThrow(
        'tenantId must not be blank',
      );
      await expect(
        service.create({
          tenantId: blankTenantId,
          baseRevision: 0,
          contractVersion: 1,
          topology: topology('device-a'),
          hash: 'hash-a',
        }),
      ).rejects.toThrow('tenantId must not be blank');

      // Absence of SQL, not just the rejection: a blank tenant id must never
      // reach set_config — not even a query runner may be borrowed for it.
      expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
      expect(runner.query).not.toHaveBeenCalled();
    }
  });

  it('binds the tenant context through the shared guard before reading revisions', async () => {
    const callOrder: string[] = [];
    const runner = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      query: jest.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('set_config')) {
          callOrder.push('set_config');
          return [];
        }
        if (sql.startsWith('SELECT tenant_id')) {
          callOrder.push('readCurrent');
          return [];
        }
        return [];
      }),
    };
    const dataSource = {
      createQueryRunner: jest.fn(() => runner),
    } as unknown as DataSource;
    const service = new TenantTopologyRevisionService(dataSource);

    await expect(service.current('tenant-a')).resolves.toEqual({
      provisioned: false,
      revision: 0,
    });

    expect(runner.query).toHaveBeenCalledWith(
      "SELECT set_config('app.tenant_id', $1, true)",
      ['tenant-a'],
    );
    expect(callOrder).toEqual(['set_config', 'readCurrent']);
    expect(runner.commitTransaction).toHaveBeenCalled();
    expect(runner.release).toHaveBeenCalled();
  });

  describe('ensureDeviceRegistered (#1007)', () => {
    it('returns no-op when tenant has no provisioned topology (QSR)', async () => {
      const manager = {
        query: jest.fn().mockResolvedValue([]),
      } as unknown as import('typeorm').EntityManager;
      const service = new TenantTopologyRevisionService({} as DataSource);

      const res = await service.ensureDeviceRegistered(
        manager,
        'tenant-qsr',
        'dev-1',
      );

      expect(res).toEqual({ registered: false, revision: 0 });
      expect(manager.query).toHaveBeenCalledTimes(2);
    });

    it('returns no-op when canonical device is already in topology.devices', async () => {
      const manager = {
        query: jest
          .fn()
          .mockResolvedValueOnce([]) // advisory lock
          .mockResolvedValueOnce([
            {
              tenantId: 'tenant-rest',
              contractVersion: 1,
              revision: 2,
              topology: topology('dev-1'),
              hash: 'hash-2',
            },
          ]),
      } as unknown as import('typeorm').EntityManager;
      const service = new TenantTopologyRevisionService({} as DataSource);

      const res = await service.ensureDeviceRegistered(
        manager,
        'tenant-rest',
        'dev-1',
      );

      expect(res).toEqual({ registered: false, revision: 2 });
      expect(manager.query).toHaveBeenCalledTimes(2);
    });

    it('appends canonical device and inserts immutable revision N+1 when missing', async () => {
      const manager = {
        query: jest
          .fn()
          .mockResolvedValueOnce([]) // advisory lock
          .mockResolvedValueOnce([
            {
              tenantId: 'tenant-rest',
              contractVersion: 1,
              revision: 1,
              topology: {
                operationMode: 'RESTAURANT',
                channels: ['KDS_AND_PRINT'],
                devices: [],
                areas: [{ code: 'SALON_PRINCIPAL', name: 'Salón', tables: [] }],
              },
              hash: 'hash-1',
            },
          ])
          .mockResolvedValueOnce([]), // insert
      } as unknown as import('typeorm').EntityManager;
      const service = new TenantTopologyRevisionService({} as DataSource);

      const res = await service.ensureDeviceRegistered(
        manager,
        'tenant-rest',
        'android-pos-01',
      );

      expect(res).toEqual({ registered: true, revision: 2 });
      expect(manager.query).toHaveBeenCalledTimes(3);
      const insertCall = (manager.query as jest.Mock).mock.calls[2];
      expect(insertCall[0]).toContain('INSERT INTO tenant_topology_revisions');
      expect(insertCall[1][0]).toBe('tenant-rest');
      expect(insertCall[1][2]).toBe(2);
      const insertedTopology = insertCall[1][3] as {
        devices: Array<{ deviceId: string; role: string }>;
      };
      expect(insertedTopology.devices).toHaveLength(1);
      expect(insertedTopology.devices[0].deviceId).toBe('android-pos-01');
      expect(insertedTopology.devices[0].role).toBe('POS');
      expect(typeof insertCall[1][4]).toBe('string');
      expect((insertCall[1][4] as string).length).toBe(64);
    });
  });
});
