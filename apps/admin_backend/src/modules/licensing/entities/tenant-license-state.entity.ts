import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { LicenseStatus } from '../licensing.types';

@Entity({ name: 'tenant_license_state' })
export class TenantLicenseState {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({
    name: 'license_status',
    type: 'varchar',
    length: 16,
    default: 'ACTIVE',
  })
  licenseStatus!: LicenseStatus;

  @Column({ name: 'grace_days', type: 'integer', default: 15 })
  graceDays!: number;

  @Column({ name: 'grace_override_until', type: 'timestamptz', nullable: true })
  graceOverrideUntil!: Date | null;

  @Column({ name: 'suspended_at', type: 'timestamptz', nullable: true })
  suspendedAt!: Date | null;

  @Column({ name: 'lease_version', type: 'integer', default: 1 })
  leaseVersion!: number;

  @Column({ type: 'text', nullable: true })
  reason!: string | null;

  @Column({
    name: 'updated_by',
    type: 'varchar',
    length: 160,
    default: 'system',
  })
  updatedBy!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
