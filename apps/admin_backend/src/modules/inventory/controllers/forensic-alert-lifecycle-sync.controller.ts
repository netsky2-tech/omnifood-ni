import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { GetDevicePrincipal } from '../../../core/decorators/device-principal.decorator';
import { RequireSyncScopes } from '../../identity/decorators/sync-scopes.decorator';
import { SyncTransportGuard } from '../../identity/guards/sync-transport.guard';
import type { DeviceSyncPrincipal } from '../../identity/security/device-sync-principal';
import {
  ForensicAlertLifecycleSyncBatchDto,
  type ForensicAlertLifecycleSyncBatchResponseDto,
} from '../dto/forensic-alert-lifecycle-sync.dto';
import { ForensicAlertLifecycleSyncService } from '../services/forensic-alert-lifecycle-sync.service';

/**
 * Device-authenticated forensic alert lifecycle ingestion endpoint (#492, T5).
 * Transport identity (`tenantId`, `deviceId`) comes exclusively from
 * `SyncTransportGuard`'s verified `DeviceSyncPrincipal`; human authority comes
 * from the operation-bound OHAC assertion verified inside the tenant-bound tx.
 */
@Controller('v1/sync/forensic-alerts')
@UseGuards(SyncTransportGuard)
@RequireSyncScopes('sync:push')
export class ForensicAlertLifecycleSyncController {
  constructor(
    private readonly lifecycleSyncService: ForensicAlertLifecycleSyncService,
  ) {}

  @Post('lifecycle')
  async ingestLifecycleEvents(
    @GetDevicePrincipal() principal: DeviceSyncPrincipal,
    @Body() dto: ForensicAlertLifecycleSyncBatchDto,
  ): Promise<ForensicAlertLifecycleSyncBatchResponseDto> {
    return this.lifecycleSyncService.ingestBatch(principal, dto.events);
  }
}
