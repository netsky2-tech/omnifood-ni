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

export type PromotionCodeValidationOutcome = 'valid' | 'rejected';

/**
 * Issue #948 (D8): append-only audit row for an online promotion/convenio
 * code validation attempt (`POST /promotions/validate`).
 *
 * RLS is ENABLED + FORCED with SELECT/INSERT only (`direct:SI` in
 * `scripts/schema-rls-coverage-manifest.txt`).
 */
@Entity('promotion_code_validations')
@Index('idx_promotion_code_validations_tenant_created', [
  'tenant_id',
  'created_at',
])
@Index('idx_promotion_code_validations_tenant_code_created', [
  'tenant_id',
  'code',
  'created_at',
])
export class PromotionCodeValidation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @ManyToOne(() => Tenant)
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column({ type: 'varchar', length: 128 })
  code: string;

  @Column({ type: 'uuid', nullable: true })
  customer_id?: string | null;

  @Column({ type: 'varchar', length: 16 })
  outcome: PromotionCodeValidationOutcome;

  @Column({ type: 'varchar', length: 64, nullable: true })
  reason_code?: string | null;

  @Column({ type: 'uuid' })
  actor_user_id: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  created_at: Date;
}
