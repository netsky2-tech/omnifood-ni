import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Tenant } from '../../tenant/entities/tenant.entity';

/**
 * Issue #1136 (S4): a single promotion redemption consumed by one invoice.
 *
 * Source of truth for promotion usage; `promotions.used_count` remains the
 * POS materialized mirror. The table is an append-only ledger (RLS policies
 * only allow SELECT/INSERT, `promotion_redemptions|direct:SI` in
 * scripts/schema-rls-coverage-manifest.txt), so this entity has no
 * update/delete path.
 *
 * Referential integrity (composite tenant-scoped FKs to promotions and
 * invoices, both UNIQUE constraints) is owned exclusively by migration
 * 1811800000000-CreatePromotionRedemptions and is never re-derived by the ORM.
 */
@Entity('promotion_redemptions')
@Index('idx_promotion_redemptions_tenant_promotion_created', [
  'tenant_id',
  'promotion_id',
  'created_at',
])
@Index(
  'uq_promotion_redemptions_tenant_invoice_promotion',
  ['tenant_id', 'invoice_id', 'promotion_id'],
  { unique: true },
)
@Index(
  'uq_promotion_redemptions_tenant_idempotency_promotion',
  ['tenant_id', 'idempotency_key', 'promotion_id'],
  { unique: true },
)
export class PromotionRedemption {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @ManyToOne(() => Tenant)
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column({ type: 'uuid' })
  promotion_id: string;

  @Column({ type: 'uuid' })
  invoice_id: string;

  // Unbounded on purpose: mirrors the sync receipt column (see the
  // migration's note) so a long device id never aborts the apply
  // transaction.
  @Column({ type: 'varchar', nullable: true })
  source_device_id?: string | null;

  @Column({ type: 'bigint', nullable: true })
  source_sequence?: number | null;

  // Unbounded on purpose: mirrors the sync receipt column (see the
  // migration's note).
  @Column({ type: 'varchar' })
  idempotency_key: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  created_at: Date;
}
