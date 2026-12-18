import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * Append-only forensic alert lifecycle event ledger (issue #492, T4/S5/S6).
 * Protected by ENABLE + FORCE RLS with SELECT + INSERT policies only.
 */
@Entity('forensic_alert_lifecycle_events')
export class ForensicAlertLifecycleEvent {
  @PrimaryColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @Column({ type: 'uuid' })
  alert_id: string;

  @Column({ type: 'uuid' })
  idempotency_key: string;

  @Column({ type: 'uuid' })
  assertion_id: string;

  @Column({ type: 'varchar' })
  terminal_id: string;

  @Column({ type: 'uuid' })
  device_credential_id: string;

  @Column({ type: 'varchar' })
  device_credential_version: string;

  @Column({ type: 'varchar' })
  epoch_sequence: string;

  @Column({ type: 'varchar' })
  epoch_digest: string;

  @Column({ type: 'uuid' })
  operator_user_id: string;

  @Column({ type: 'uuid' })
  authorizer_user_id: string;

  @Column({ type: 'varchar', length: 32 })
  authorizer_role: string;

  @Column({ type: 'jsonb' })
  permissions_used: string[];

  @Column({ type: 'varchar', length: 64 })
  trust_level: string;

  @Column({ type: 'varchar', length: 64 })
  operation_schema: string;

  @Column({ type: 'varchar' })
  operation_digest: string;

  @Column({ type: 'varchar', length: 32 })
  requested_transition: string;

  @Column({ type: 'varchar', length: 500 })
  normalized_note: string;

  @Column({ type: 'timestamptz' })
  pos_acted_at: Date;

  @Column({ type: 'bigint' })
  local_monotonic_seq: string;

  @Column({ type: 'varchar' })
  source_alert_version: string;

  @Column({ type: 'uuid' })
  local_audit_id: string;

  @Column({ type: 'varchar', length: 32 })
  receipt_outcome: string;

  @Column({ type: 'varchar', length: 32 })
  projected_status_after: string;

  @Column({ type: 'bigint', insert: false, update: false })
  acceptance_seq: string;

  @CreateDateColumn({ type: 'timestamptz' })
  accepted_at: Date;
}
