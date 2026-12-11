import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { LicenseEventType, LicenseStatus } from '../licensing.types';

@Entity({ name: 'tenant_license_events' })
export class TenantLicenseEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'event_type', type: 'varchar', length: 32 })
  eventType!: LicenseEventType;

  @Column({
    name: 'previous_status',
    type: 'varchar',
    length: 16,
    nullable: true,
  })
  previousStatus!: LicenseStatus | null;

  @Column({ name: 'new_status', type: 'varchar', length: 16, nullable: true })
  newStatus!: LicenseStatus | null;

  @Column({
    name: 'terminal_id',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  terminalId!: string | null;

  @Column({ type: 'varchar', length: 160 })
  actor!: string;

  @Column({ type: 'text' })
  reason!: string;

  @Column({
    name: 'metadata_json',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
  })
  metadataJson!: Record<string, unknown>;

  @CreateDateColumn({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt!: Date;
}
