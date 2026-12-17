import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { Voucher } from './voucher.entity';

/**
 * Issue #924 (S9/S15, T1 schema 1812200000000-CreateVouchers): the
 * append-only ledger of the voucher engine — ONE row per lifecycle
 * transition (ISSUED | RESERVED | REDEEMED | EXPIRED | VOID), always with
 * its actor (type/id) and timestamps. Same spirit as the loyalty ledger:
 * total traceability, reconciliable.
 *
 * The table is append-only by RLS (policies only allow SELECT/INSERT,
 * `voucher_transactions|direct:SI` in
 * apps/admin_backend/scripts/schema-rls-coverage-manifest.txt), so this
 * entity has NO update/delete path — rows are written once and never
 * mutated or removed.
 *
 * Referential integrity (`fk_voucher_transactions_voucher` to
 * `vouchers (tenant_id, id)`) is owned exclusively by the migration and is
 * never re-derived by the ORM.
 */
export enum VoucherTransactionType {
  ISSUED = 'ISSUED',
  RESERVED = 'RESERVED',
  REDEEMED = 'REDEEMED',
  EXPIRED = 'EXPIRED',
  VOID = 'VOID',
}

/** Who performed the transition. T2 issuances attribute the USER principal. */
export enum VoucherActorType {
  USER = 'USER',
  SYSTEM = 'SYSTEM',
}

@Entity('voucher_transactions')
@Index('idx_voucher_transactions_tenant_voucher_created', [
  'tenant_id',
  'voucher_id',
  'created_at',
])
export class VoucherTransaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @ManyToOne(() => Tenant)
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column({ type: 'uuid' })
  voucher_id: string;

  // Relation-only mapping: referential integrity is owned exclusively by the
  // migration's composite (tenant_id, voucher_id) foreign key and must never
  // be re-derived by the ORM.
  @ManyToOne(() => Voucher, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'voucher_id' })
  voucher?: Voucher;

  @Column({ type: 'varchar', length: 32 })
  type: VoucherTransactionType;

  @Column({ type: 'varchar', length: 32 })
  actor_type: VoucherActorType;

  // The authenticated principal's id (JWT `sub`). NULL only for SYSTEM rows.
  @Column({ type: 'varchar', nullable: true })
  actor_id?: string | null;

  // Unbounded on purpose: the terminal that performed the transition when
  // one is provided (S9: actor = terminal/usuario).
  @Column({ type: 'varchar', nullable: true })
  terminal_id?: string | null;

  @Column({ type: 'uuid', nullable: true })
  invoice_id?: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata?: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  created_at: Date;
}
