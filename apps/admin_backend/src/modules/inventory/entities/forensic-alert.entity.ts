import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * Maps the `forensic_alerts` table created by
 * 1766000000000-BohInventoryLedgerFoundation. The table carries a uuid
 * `tenant_id` since unit C.3's rebind (1809130000000); the schema build
 * harness's entity assertion requires an entity declaring that column uuid.
 * `forensic-alert.service.ts` writes this table with raw SQL and injects no
 * repository for it, so no `forFeature` registration exists or is needed.
 * The existing `idx_forensic_alerts_tenant_created_at` index is declared in
 * the schema and is deliberately not re-declared here.
 */
@Entity('forensic_alerts')
export class ForensicAlert {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @Column()
  alert_type: string;

  @Column()
  severity: string;

  @Column({ nullable: true })
  actor_role: string | null;

  @Column()
  message: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolved_at: Date | null;

  @Column({ type: 'varchar', length: 32, default: 'active' })
  lifecycle_status: string;

  @Column({ type: 'timestamptz', nullable: true })
  acknowledged_at: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  acknowledged_note: string | null;

  @Column({ type: 'uuid', nullable: true })
  acknowledged_by_actor_id: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  resolved_note: string | null;

  @Column({ type: 'uuid', nullable: true })
  resolved_by_actor_id: string | null;

  @Column({ type: 'uuid', nullable: true })
  last_lifecycle_event_id: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  last_lifecycle_acted_at: Date | null;

  /**
   * Durable, tenant-universal assignment sequence (issue #489, D1): fed by
   * `forensic_alerts_change_seq` through the BEFORE INSERT OR UPDATE
   * trigger `forensic_alerts_assign_change_seq` (migration 1812000000000),
   * which always OVERWRITES the value on every insert and update. A
   * backfilled alert inserted later with an older `created_at`, and a
   * `resolved_at` resolution, therefore both receive a strictly greater
   * value and can never fall behind the inbound alert cursor. TypeORM maps
   * bigint to string.
   */
  @Column({ type: 'bigint' })
  change_seq: string;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
