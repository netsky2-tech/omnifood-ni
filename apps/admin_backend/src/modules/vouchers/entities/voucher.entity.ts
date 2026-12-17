import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { VoucherTemplate } from './voucher-template.entity';

/**
 * Issue #924 (S7, D5): the emitted instrument. The code is opaque and unique
 * PER TENANT (`UNIQUE (tenant_id, code)` — the same code may exist in two
 * tenants without colliding, and a voided code stays burned: uniqueness is
 * over every status, never a partial index).
 *
 * The status machine covers the full lifecycle INCLUDING the D5 two-step
 * redemption (T3): ACTIVE → RESERVED (TTL) → REDEEMED, with EXPIRED evaluated
 * lazily at validation (S17) and VOID as an explicit cancellation. Expiration
 * is RESOLVED AT ISSUANCE from the template policy (S8) and stored here —
 * validation never re-reads the template.
 *
 * Referential integrity (`uq_vouchers_tenant_id` self-composite and the
 * `fk_vouchers_template` edge to `voucher_templates (tenant_id, id)`) is
 * owned exclusively by the migration and is never re-derived by the ORM.
 */
export enum VoucherStatus {
  ACTIVE = 'ACTIVE',
  RESERVED = 'RESERVED',
  REDEEMED = 'REDEEMED',
  EXPIRED = 'EXPIRED',
  VOID = 'VOID',
}

/** T2 (S8): BATCH is the only issuance path in scope; MANUAL/RULE are later. */
export enum VoucherSource {
  BATCH = 'BATCH',
  MANUAL = 'MANUAL',
}

@Entity('vouchers')
@Index('idx_vouchers_tenant_batch', ['tenant_id', 'batch_id'])
@Index('idx_vouchers_tenant_status', ['tenant_id', 'status'])
@Index('uq_vouchers_tenant_code', ['tenant_id', 'code'], { unique: true })
@Index('uq_vouchers_tenant_id', ['tenant_id', 'id'], { unique: true })
export class Voucher {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @ManyToOne(() => Tenant)
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column({ type: 'uuid' })
  template_id: string;

  // Relation-only mapping: referential integrity is owned exclusively by the
  // migration's composite (tenant_id, template_id) foreign key and must never
  // be re-derived by the ORM.
  @ManyToOne(() => VoucherTemplate, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'template_id' })
  template?: VoucherTemplate;

  // Opaque code STORED NORMALIZED: uppercase, NO separators (D4). The
  // dash-grouped presentation form lives only in API responses.
  @Column({ type: 'varchar' })
  code: string;

  @Column({ type: 'varchar', length: 32, default: VoucherStatus.ACTIVE })
  status: VoucherStatus;

  // Resolved from the template's validity policy at issuance (S8). NULL only
  // when the template carries no expiry at all — the service rejects such
  // templates before any issuance, so this stays NULL-free in practice.
  @Column({ type: 'timestamptz', nullable: true })
  expires_at?: Date | null;

  @Column({ type: 'varchar', length: 32 })
  source: VoucherSource;

  // One batch id (uuid) shared by every voucher of one issue call.
  @Column({ type: 'uuid', nullable: true })
  batch_id?: string | null;

  @Column({ type: 'timestamptz', name: 'issued_at' })
  issued_at: Date;

  // D5 reservation (T3): ACTIVE → RESERVED with a TTL evaluated lazily.
  @Column({ type: 'timestamptz', nullable: true })
  reserved_at?: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  reserved_until?: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  redeemed_at?: Date | null;

  @Column({ type: 'uuid', nullable: true })
  redeemed_invoice_id?: string | null;

  // Unbounded on purpose: mirrors the ledger's terminal_id column.
  @Column({ type: 'varchar', nullable: true })
  redeemed_terminal_id?: string | null;
}
