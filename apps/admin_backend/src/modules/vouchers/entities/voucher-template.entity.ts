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
 * Issue #924 (S6, D1): the MVP value types of a voucher template. The DB
 * CHECK (1812200000000-CreateVouchers) admits ONLY these two — FREE_ITEM is
 * phase 2 (D12) and is rejected here at the DTO/service layer as well.
 */
export enum VoucherValueType {
  PERCENTAGE_DISCOUNT = 'PERCENTAGE_DISCOUNT',
  FIXED_DISCOUNT = 'FIXED_DISCOUNT',
}

/**
 * Issue #924 (D3): MVP usage policy is single_use only — no balance/multi_use
 * (S18: gift cards out of scope). The DB CHECK admits ONLY 'single_use'.
 */
export enum VoucherUsagePolicy {
  SINGLE_USE = 'single_use',
}

/**
 * Issue #924 (S6, T1 schema 1812200000000-CreateVouchers): the
 * business-configurable template. The engine never discounts from the
 * template directly — it only RESOLVES the instrument at issuance — so this
 * entity is pure configuration: value + constraints + validity policy +
 * usage policy.
 *
 * Validity is the migration's join-free shape: an absolute window
 * (`valid_from` / `valid_until`) and/or N days from issuance
 * (`validity_days`). At least ONE relative or absolute expiry MUST be set —
 * the service enforces it (a template without any expiry would mint
 * instruments that never die). `expires_at` on the emitted voucher is
 * resolved from this policy at issuance, never lazily from the template.
 *
 * Referential integrity (`uq_voucher_templates_tenant_id`, the composite
 * tenant-scoped UNIQUE the `vouchers` FK points at) is owned exclusively by
 * the migration and is never re-derived by the ORM.
 */
@Entity('voucher_templates')
@Index('idx_voucher_templates_tenant_active', ['tenant_id', 'is_active'])
@Index('uq_voucher_templates_tenant_id', ['tenant_id', 'id'], {
  unique: true,
})
export class VoucherTemplate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @ManyToOne(() => Tenant)
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  // Nombre operativo que el negocio reconoce (ej. "Cupón de evento").
  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'varchar', length: 32 })
  value_type: VoucherValueType;

  // PERCENTAGE_DISCOUNT: 0 < value <= 100; FIXED_DISCOUNT: value > 0 (en
  // córdobas). The DB CHECK guarantees value > 0; the upper bound for
  // percentages is enforced in the service (a 150% voucher is a money bug,
  // not a row).
  @Column({
    type: 'numeric',
    transformer: {
      to: (value: number) => value,
      from: (value: string | number) =>
        typeof value === 'string' ? parseFloat(value) : value,
    },
  })
  value: number;

  // Compra mínima para canjear (>= 0). NULL = sin mínimo.
  @Column({
    type: 'numeric',
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | number | null) =>
        value === null || value === undefined
          ? null
          : typeof value === 'string'
            ? parseFloat(value)
            : value,
    },
  })
  min_purchase?: number | null;

  // Scope de productos/categorías como jsonb nullable (sin tablas de join;
  // ver la nota de la migración). NULL = aplica a todo.
  @Column({ type: 'jsonb', nullable: true })
  product_scope?: string[] | null;

  @Column({ type: 'jsonb', nullable: true })
  category_scope?: string[] | null;

  // Ventana absoluta (opcional). valid_until participa en la resolución de
  // expires_at al emitir (S8).
  @Column({ type: 'timestamptz', nullable: true })
  valid_from?: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  valid_until?: Date | null;

  // Vigencia relativa en días desde la emisión (> 0). NULL = sin ventana
  // relativa. Con ambas definidas, expires_at = la MÁS TEMPRANA de las dos.
  @Column({ type: 'int', nullable: true })
  validity_days?: number | null;

  @Column({
    type: 'varchar',
    length: 32,
    default: VoucherUsagePolicy.SINGLE_USE,
  })
  usage_policy: VoucherUsagePolicy;

  @Column({ name: 'is_active', default: true })
  is_active: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updated_at: Date;
}
