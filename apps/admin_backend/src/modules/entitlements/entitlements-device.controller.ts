/**
 * ENT-02 / Issue #1079 — device-transport read of the tenant entitlements snapshot.
 *
 * `GET /api/v1/sync/inbound/entitlements` (global prefix `api` is set in
 * `main.ts`) serves the exact same effective capability snapshot as
 * `GET /api/tenant/entitlements`, but over `SyncTransportGuard` (`sync:pull`)
 * so an activated POS terminal never depends on an active human session (nor
 * triggers human refresh-token rotation collisions with `owner_dashboard`).
 *
 * `EntitlementsService.snapshot(tenantId)` runs inside its own tenant-bound
 * transaction (`inTenantTransaction` + `bindTenantContext`), so `TenantInterceptor`
 * is not needed here.
 */
import {
  Controller,
  Get,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { GetTenantId } from '../../core/decorators/tenant.decorator';
import { RequireSyncScopes } from '../identity/decorators/sync-scopes.decorator';
import { SyncTransportGuard } from '../identity/guards/sync-transport.guard';
import type { EntitlementSnapshotDto } from './dto/entitlement-snapshot.dto';
import { EntitlementsService } from './entitlements.service';

@Controller('v1/sync/inbound/entitlements')
@UseGuards(SyncTransportGuard)
@RequireSyncScopes('sync:pull')
export class EntitlementsDeviceController {
  constructor(private readonly entitlementsService: EntitlementsService) {}

  @Get()
  async getEntitlements(
    @GetTenantId() tenantId?: string,
  ): Promise<EntitlementSnapshotDto> {
    if (!tenantId?.trim()) {
      throw new UnauthorizedException('Tenant context is required');
    }
    return this.entitlementsService.snapshot(tenantId.trim());
  }
}
