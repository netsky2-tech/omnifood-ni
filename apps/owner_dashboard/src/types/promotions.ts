export const PromotionType = {
  BUY_X_GET_Y_FREE: 'buyXGetYFree',
  PERCENTAGE_DISCOUNT: 'percentageDiscount',
  FIXED_DISCOUNT: 'fixedDiscount',
  COMBO_PACKAGE: 'comboPackage',
  CONVENIO: 'convenio',
} as const;

export type PromotionType = typeof PromotionType[keyof typeof PromotionType];

export interface Promotion {
  id: string;
  tenant_id: string;
  name: string;
  type: PromotionType;
  target_product_id?: string | null;
  target_category_id?: string | null;
  target_customer_id?: string | null;
  code?: string | null;
  restriction_type?: 'global' | 'customer' | 'bearer' | null;
  used_count?: number;
  // Issue #947: cap of uses per promotion. null = ilimitado (the column is
  // nullable and absent means the same on the wire).
  max_uses?: number | null;
  buy_quantity: number;
  get_quantity: number;
  discount_value: number;
  min_order_amount: number;
  days_of_week?: string[] | null;
  start_time?: string | null;
  end_time?: string | null;
  start_date?: number | null;
  end_date?: number | null;
  priority: number;
  is_stackable: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreatePromotionDto {
  name: string;
  type: PromotionType;
  target_product_id?: string;
  // T0.5'd: mirrors the backend contract — a uuid, or an explicit null for
  // "no category target" (global). '' is never sent: the form omits the
  // key on create and the backend rejects empty strings.
  target_category_id?: string | null;
  // §17.6: the customer target comes from a governed selector, never a
  // free-text UUID input. '' means nothing selected.
  target_customer_id?: string | null;
  // Código corto de referencia interna del convenio (ej. "CONV-A"). Único
  // por tenant. Opcional: si no se envía, la promoción no tiene código.
  code?: string | null;
  // 'global' (aplica a cualquier cliente) o 'customer' (solo al
  // target_customer_id). Default 'global'.
  restriction_type?: 'global' | 'customer' | 'bearer' | null;
  // Issue #947: cap of uses per promotion (null = ilimitado). Mirrors the
  // backend DTO (@IsOptional @IsInt @Min(1)); the backend column is nullable.
  max_uses?: number | null;
  buy_quantity?: number;
  get_quantity?: number;
  discount_value?: number;
  min_order_amount?: number;
  days_of_week?: string[];
  start_time?: string;
  end_time?: string;
  start_date?: number;
  end_date?: number;
  priority?: number;
  is_stackable?: boolean;
}

export interface UpdatePromotionDto {
  name?: string;
  type?: PromotionType;
  target_product_id?: string;
  // T0.5'd: mirrors the backend contract — a uuid, or an explicit null
  // meaning "clear to global". '' is never sent on update.
  target_category_id?: string | null;
  // §17.6: the customer target comes from a governed selector.
  target_customer_id?: string | null;
  code?: string | null;
  restriction_type?: 'global' | 'customer' | 'bearer' | null;
  // Issue #947: cap of uses. An explicit null on a partial patch clears the
  // cap (unlimited), same "clear" contract as start_date/end_date.
  max_uses?: number | null;
  buy_quantity?: number;
  get_quantity?: number;
  discount_value?: number;
  min_order_amount?: number;
  days_of_week?: string[];
  start_time?: string;
  end_time?: string;
  // R3-001/S6: mirrors the backend contract — an explicit null on a partial
  // patch means "clear the date" (the service's Object.assign clears the
  // column). Create stays number-only: there, omitting the key is what
  // "no date bound" means, so the two DTOs keep distinct date shapes.
  start_date?: number | null;
  end_date?: number | null;
  priority?: number;
  is_stackable?: boolean;
  is_active?: boolean;
}

export const PROMOTION_TYPE_LABELS = {
  [PromotionType.BUY_X_GET_Y_FREE]: 'Compra X Llévate Y',
  [PromotionType.PERCENTAGE_DISCOUNT]: 'Descuento Porcentaje',
  [PromotionType.FIXED_DISCOUNT]: 'Descuento Fijo',
  [PromotionType.COMBO_PACKAGE]: 'Combo',
  [PromotionType.CONVENIO]: 'Convenio con Cliente',
} as const;