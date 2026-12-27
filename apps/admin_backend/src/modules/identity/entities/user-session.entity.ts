import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { User } from './user.entity';

/**
 * Multi-session refresh-token store.
 *
 * Replaces the single-column refresh state on `users` so one user can keep
 * independent active sessions across browser tabs/windows, devices, or
 * POS + dashboard without a new login revoking an earlier session.
 *
 * Each row represents one refresh-token family (one login). Rotation replaces
 * `hashed_refresh_token` in place while keeping `family_id` stable; presenting
 * a stale token from the same family revokes only that session row.
 */
@Entity('user_sessions')
@Index('idx_user_sessions_tenant_user', ['tenant_id', 'user_id'])
@Index('idx_user_sessions_user_revoked', ['user_id', 'revoked_at'])
export class UserSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column({ type: 'uuid' })
  user_id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'uuid', unique: true })
  family_id: string;

  @Column({ type: 'varchar' })
  hashed_refresh_token: string;

  @Column({ type: 'timestamptz' })
  expires_at: Date;

  @Column({ type: 'timestamptz', nullable: true })
  revoked_at: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  last_used_at: Date | null;

  @Column({ type: 'varchar', length: 512, nullable: true })
  user_agent: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip_address: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
