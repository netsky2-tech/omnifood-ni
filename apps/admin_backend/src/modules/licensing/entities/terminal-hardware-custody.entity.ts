import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { HardwareOwnershipMode } from '../licensing.types';

@Entity({ name: 'terminal_hardware_custody' })
export class TerminalHardwareCustody {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'terminal_id', type: 'varchar', length: 128 })
  terminalId!: string;

  @Column({
    name: 'ownership_mode',
    type: 'varchar',
    length: 16,
    default: 'BYOD',
  })
  ownershipMode!: HardwareOwnershipMode;

  @Column({
    name: 'serial_number',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  serialNumber!: string | null;

  @Column({
    name: 'hardware_model',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  hardwareModel!: string | null;

  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt!: Date | null;

  @Column({ name: 'returned_at', type: 'timestamptz', nullable: true })
  returnedAt!: Date | null;

  @Column({
    name: 'financing_balance_nio',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  financingBalanceNio!: string | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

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
