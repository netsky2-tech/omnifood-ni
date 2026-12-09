import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { SYNC_SCOPES_KEY } from '../identity/decorators/sync-scopes.decorator';
import { AuthGuard } from '../identity/guards/auth.guard';
import { SyncTransportGuard } from '../identity/guards/sync-transport.guard';
import type { EntitlementSnapshotDto } from './dto/entitlement-snapshot.dto';
import { EntitlementsDeviceController } from './entitlements-device.controller';
import { EntitlementsService } from './entitlements.service';

describe('EntitlementsDeviceController (issue #1079)', () => {
  let controller: EntitlementsDeviceController;
  let entitlementsService: { snapshot: jest.Mock };

  const TENANT_ID = '11111111-1111-1111-1111-111111111111';

  beforeEach(async () => {
    entitlementsService = {
      snapshot: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [EntitlementsDeviceController],
      providers: [
        { provide: EntitlementsService, useValue: entitlementsService },
      ],
    })
      .overrideGuard(SyncTransportGuard)
      .useValue({ canActivate: jest.fn().mockReturnValue(true) })
      .compile();

    controller = moduleRef.get(EntitlementsDeviceController);
  });

  it('delegates trimmed tenantId to EntitlementsService.snapshot', async () => {
    const expected: EntitlementSnapshotDto = {
      version: 1,
      planCode: 'OPERACION',
      status: 'active',
      supportTier: 'standard',
      capabilities: ['core.sales', 'inventory.retail'],
      limits: { 'limits.terminals': 1 },
      addOns: [],
      issuedAt: '2026-12-09T00:00:00.000Z',
      expiresAt: '2026-12-10T00:00:00.000Z',
    };
    entitlementsService.snapshot.mockResolvedValueOnce(expected);

    const result = await controller.getEntitlements(`  ${TENANT_ID}  `);

    expect(entitlementsService.snapshot).toHaveBeenCalledTimes(1);
    expect(entitlementsService.snapshot).toHaveBeenCalledWith(TENANT_ID);
    expect(result).toEqual(expected);
  });

  it('fails closed with UnauthorizedException when tenantId is missing or blank', async () => {
    await expect(controller.getEntitlements(undefined)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.getEntitlements('   ')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(entitlementsService.snapshot).not.toHaveBeenCalled();
  });

  it('declares SyncTransportGuard + sync:pull scope and never AuthGuard', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      EntitlementsDeviceController,
    ) as unknown[];
    expect(guards).toContain(SyncTransportGuard);
    expect(guards).not.toContain(AuthGuard);

    const scopes = Reflect.getMetadata(
      SYNC_SCOPES_KEY,
      EntitlementsDeviceController,
    ) as unknown[];
    expect(scopes).toEqual(['sync:pull']);
  });
});
