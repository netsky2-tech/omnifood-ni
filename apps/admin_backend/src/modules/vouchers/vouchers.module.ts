import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { VoucherTemplate } from './entities/voucher-template.entity';
import { Voucher } from './entities/voucher.entity';
import { VoucherTransaction } from './entities/voucher-transaction.entity';
import { VouchersService } from './services/vouchers.service';
import { VouchersController } from './controllers/vouchers.controller';
import { IdentityModule } from '../identity/identity.module';
import { EntitlementsModule } from '../entitlements/entitlements.module';

@Module({
  // Issue #924 (T2, D7): EntitlementsModule provides EntitlementsService for
  // the CapabilitiesGuard on VouchersController (the SAME `promotions`
  // capability — no new entitlement axis in MVP).
  imports: [
    TypeOrmModule.forFeature([VoucherTemplate, Voucher, VoucherTransaction]),
    IdentityModule,
    EntitlementsModule,
  ],
  controllers: [VouchersController],
  providers: [VouchersService],
  exports: [VouchersService, TypeOrmModule],
})
export class VouchersModule {}
