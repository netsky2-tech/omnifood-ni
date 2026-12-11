import {
  Controller,
  Get,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { RequireSyncScopes } from '../identity/decorators/sync-scopes.decorator';
import {
  SyncTransportGuard,
  type RequestWithDevicePrincipal,
} from '../identity/guards/sync-transport.guard';
import { LicensingService } from './licensing.service';
import type { SignedLicenseLeaseDto } from './licensing.types';

/**
 * Issue #1008 — Device-transport signed offline license lease endpoint.
 *
 * `GET /api/v1/sync/inbound/license-lease` returns an Ed25519-signed lease
 * bound to the authenticated terminal (`tenantId`, `deviceId`) over
 * `SyncTransportGuard` (`sync:pull`), without requiring a human session.
 */
@Controller('v1/sync/inbound/license-lease')
@UseGuards(SyncTransportGuard)
@RequireSyncScopes('sync:pull')
export class LicensingDeviceController {
  constructor(private readonly licensingService: LicensingService) {}

  @Get()
  async getSignedLicenseLease(
    @Req() request: RequestWithDevicePrincipal,
  ): Promise<SignedLicenseLeaseDto> {
    const principal = request.devicePrincipal;
    if (!principal?.tenantId?.trim() || !principal?.deviceId?.trim()) {
      throw new UnauthorizedException(
        'Device principal with tenantId and deviceId is required',
      );
    }
    return this.licensingService.issueLease(
      principal.tenantId.trim(),
      principal.deviceId.trim(),
    );
  }
}
