import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Tenant } from '../../tenant/entities/tenant.entity';

/**
 * Scheduled temporary VAT exoneration campaign (MHCP–INTUR–DGI, #1042).
 *
 * Rows are tenant-scoped with FORCED PostgreSQL RLS and soft-deleted via
 * `isActive = false` (never hard-deleted).
 */
@Entity('vat_exoneration_campaigns')
@Index('idx_vat_exoneration_campaigns_tenant_active_window', [
  'tenantId',
  'isActive',
  'startsAt',
  'endsAt',
])
export class VatExonerationCampaign {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id' })
  tenant?: Tenant;

  @Column({ name: 'acuerdo_ministerial', type: 'varchar', length: 200 })
  acuerdoMinisterial!: string;

  @Column({ name: 'starts_at', type: 'timestamptz' })
  startsAt!: Date;

  @Column({ name: 'ends_at', type: 'timestamptz' })
  endsAt!: Date;

  @Column({
    name: 'vet_enrollment_confirmed',
    type: 'boolean',
    default: false,
  })
  vetEnrollmentConfirmed!: boolean;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'created_by_user_id', type: 'uuid' })
  createdByUserId!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
