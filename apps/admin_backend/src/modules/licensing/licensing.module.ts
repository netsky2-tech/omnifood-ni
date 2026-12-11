import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceSyncModule } from '../identity/device-sync.module';
import { LicensingConfigModule } from './config/licensing.config';
import { TenantLicenseEvent } from './entities/tenant-license-event.entity';
import { TenantLicenseState } from './entities/tenant-license-state.entity';
import { TerminalHardwareCustody } from './entities/terminal-hardware-custody.entity';
import { LicenseSigningService } from './license-signing.service';
import { LicensingDeviceController } from './licensing-device.controller';
import { LicensingService } from './licensing.service';

@Module({
  imports: [
    LicensingConfigModule,
    DeviceSyncModule,
    TypeOrmModule.forFeature([
      TenantLicenseState,
      TenantLicenseEvent,
      TerminalHardwareCustody,
    ]),
  ],
  controllers: [LicensingDeviceController],
  providers: [LicenseSigningService, LicensingService],
  exports: [LicenseSigningService, LicensingService],
})
export class LicensingModule {}
