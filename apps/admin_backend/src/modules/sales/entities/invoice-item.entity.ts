import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { Invoice } from './invoice.entity';
import { InvoiceItemModifier } from './invoice-item-modifier.entity';
import { DiscountOriginBreakdown } from './discount-origin.enum';

export interface InventorySnapshotBinding {
  bindingOrdinal: number;
  insumoId: string;
  recipeComponentId?: string | null;
  quantityPerSaleUnit: number;
  saleCorrelationId: string;
}

export interface InvoiceItemInventorySnapshot {
  classification: string;
  disposition: string;
  catalogRevision: string;
  reasonCode?: string | null;
  mappingVersionId?: string | null;
  recipeVersionId?: string | null;
  acceptedAt?: string;
  bindings?: InventorySnapshotBinding[];
  [key: string]: unknown;
}

@Entity('invoice_items')
@Index(['tenant_id'])
export class InvoiceItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /// Tenant isolation column. The POS sync payload controls the `id`
  /// (client UUID), so without a `tenant_id` an id collision across
  /// tenants would let one tenant's item row be overwritten by another
  /// through `upsert(... ['id'])`. Persisting and indexing `tenant_id`
  /// plus an ownership check before upsert prevents cross-tenant
  /// overwrite. Mirrors the tenant_id already on `invoices`.
  @Column({ name: 'tenant_id', type: 'uuid' })
  tenant_id: string;

  @Column({ name: 'invoice_id' })
  invoiceId: string;

  @ManyToOne(() => Invoice, (invoice) => invoice.items)
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice;

  @Column({ name: 'product_id', type: 'uuid' })
  productId: string;

  @Column({ name: 'product_name' })
  productName: string;

  @Column('decimal', { precision: 12, scale: 4 })
  quantity: number;

  @Column('decimal', { precision: 12, scale: 2, name: 'unit_price' })
  unitPrice: number;

  @Column('decimal', { precision: 12, scale: 4, name: 'original_tax_rate' })
  originalTaxRate: number;

  @Column('decimal', { precision: 12, scale: 4, name: 'applied_tax_rate' })
  appliedTaxRate: number;

  @Column('decimal', { precision: 12, scale: 2, name: 'tax_amount' })
  taxAmount: number;

  @Column('decimal', { precision: 12, scale: 2 })
  total: number;

  @Column('decimal', { precision: 12, scale: 2, default: 0 })
  discount: number;

  /// WHY and HOW MUCH this line's discount exists (D-A2, amounts breakdown):
  /// e.g. {"manual": 5, "promotion": 10}. One line can be discounted by
  /// MORE THAN ONE origin at once (a promotion on the item plus a manual
  /// discount on the order), so the single categorical column this replaced
  /// (1809620000000) could not express provenance; only origins with a
  /// NON-ZERO amount are present. Nullable: legacy rows and undiscounted
  /// lines carry no breakdown and none is ever fabricated (no backfill).
  /// The PostgreSQL type is jsonb guarded by
  /// chk_invoice_items_discount_origin_breakdown (keys ⊆ DiscountOrigin,
  /// values positive numbers), added by
  /// 1809630000000-ReplaceDiscountOriginWithBreakdown.
  @Column({
    name: 'discount_origin',
    type: 'jsonb',
    nullable: true,
  })
  discountOrigin?: DiscountOriginBreakdown | null;

  /// WHICH promotion produced this line's positive `promotion` discount
  /// portion (issue #949, S5/D5). Nullable: legacy rows and lines without
  /// a promotion-originated discount carry no attribution and none is ever
  /// fabricated (no backfill — same rule as `discount_origin`). The FK is
  /// COMPOSITE (tenant_id, promotion_id) -> promotions(tenant_id, id),
  /// added by 1812100000000-AddPromotionIdToInvoiceItems, so a line can
  /// never point at another tenant's promotion. NULL is never enforced
  /// (MATCH SIMPLE), so legacy rows stay untouched.
  @Column({ name: 'promotion_id', type: 'uuid', nullable: true })
  promotionId?: string | null;

  @Column({ name: 'variant_id', nullable: true })
  variantId: string;

  @Column({ nullable: true })
  notes: string;

  /// Historical recipe version bound at sale time (PRD UC-05). Nullable
  /// because legacy rows and non-prepared products do not carry a binding.
  /// When present, the backend prefers this over the mutable active recipe
  /// for BOM explosion and historical recosting.
  @Column({ name: 'recipe_version_id', nullable: true })
  recipeVersionId: string;

  @Column({ name: 'origin_invoice_item_id', nullable: true })
  @Index()
  originInvoiceItemId: string;

  @Column({
    name: 'inventory_snapshot_version',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  inventorySnapshotVersion?: string | null;

  @Column({ name: 'inventory_snapshot', type: 'jsonb', nullable: true })
  inventorySnapshot?: InvoiceItemInventorySnapshot | null;

  @OneToMany(() => InvoiceItemModifier, (modifier) => modifier.item, {
    cascade: true,
  })
  modifiers: InvoiceItemModifier[];
}
