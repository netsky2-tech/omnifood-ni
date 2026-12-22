import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { Warehouse } from './warehouse.entity';
import { Insumo } from './insumo.entity';

@Entity('warehouse_insumo_balances')
@Unique('uq_warehouse_insumo_balances_tenant_wh_insumo', [
  'tenant_id',
  'warehouse_id',
  'insumo_id',
])
export class WarehouseInsumoBalance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @ManyToOne(() => Tenant)
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column({ type: 'uuid' })
  warehouse_id: string;

  @ManyToOne(() => Warehouse)
  @JoinColumn({ name: 'warehouse_id' })
  warehouse: Warehouse;

  @Column({ type: 'uuid' })
  insumo_id: string;

  @ManyToOne(() => Insumo)
  @JoinColumn({ name: 'insumo_id' })
  insumo: Insumo;

  @Column('decimal', { precision: 14, scale: 4, default: 0 })
  stock: number;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
