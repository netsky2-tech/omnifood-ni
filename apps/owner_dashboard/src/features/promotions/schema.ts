import { z } from 'zod';
import { PromotionType } from '@/types/promotions';

// Same shape the backend guard enforces (T0.5'a/T0.5'd): a category target
// must be a uuid or an explicit empty selection ("Global"). Free text is
// rejected here so the form can never submit a blank-string target.
const CATEGORY_UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

// ---------------------------------------------------------------------------
// Issue #1136 (S8): the usage-cap window, exactly the three values the
// backend DTO accepts. The form-level representation includes 'none' (the
// accumulated cap, JSON null on the wire) because a Radix Select item value
// cannot be null.
// ---------------------------------------------------------------------------
export const MAX_USES_PERIOD_FORM_VALUES = ['none', 'day', 'month'] as const;

export type MaxUsesPeriodFormValue = (typeof MAX_USES_PERIOD_FORM_VALUES)[number];

/** The UI label of each window option (backoffice Spanish, S9). */
export const MAX_USES_PERIOD_LABELS: Record<MaxUsesPeriodFormValue, string> = {
  none: 'Acumulado (sin período)',
  day: 'Por día',
  month: 'Por mes',
};

/** The visible help line explaining what each window means. */
export const MAX_USES_PERIOD_HELP: Record<MaxUsesPeriodFormValue, string> = {
  none:
    'El tope cuenta TODOS los usos históricos de la promoción; al llegar al máximo hay que renovarlo desde la lista.',
  day: 'El tope cuenta los usos del día en curso (hora de Nicaragua); al cambiar el día vuelve a 0 y se puede renovar desde la lista.',
  month:
    'El tope cuenta los usos del mes en curso (hora de Nicaragua); al cambiar el mes vuelve a 0 y se puede renovar desde la lista.',
};

/**
 * Form value → DTO value: 'none' travels as a real JSON null (the
 * accumulated cap of #947, D3); 'day'/'month' travel unchanged. This is the
 * ONLY place the mapping lives, so the form can never emit a value outside
 * the backend's @IsIn(['day','month']) | null contract.
 */
export function maxUsesPeriodFormValueToDto(
  value: MaxUsesPeriodFormValue,
): 'day' | 'month' | null {
  return value === 'none' ? null : value;
}

/**
 * Entity → form value: 'day'/'month' map to themselves; EVERYTHING else
 * (null, undefined, or any unexpected wire value) maps to 'none' so an
 * invalid period can never enter the form state either.
 */
export function maxUsesPeriodDtoToFormValue(
  value: string | null | undefined,
): MaxUsesPeriodFormValue {
  return value === 'day' || value === 'month' ? value : 'none';
}

export const promotionFormSchema = z.object({
  name: z.string().min(1, 'El nombre es requerido').max(100, 'Máximo 100 caracteres'),
  type: z.nativeEnum(PromotionType, { required_error: 'Seleccione un tipo de promoción' }),
  // §17.6 (slice S4): the product target comes from the governed selector,
  // so the only values this field can carry are '' (nothing selected) or the
  // uuid of a product row the operator picked by its human label. Free text
  // is rejected here exactly like target_category_id below.
  target_product_id: z
    .string()
    .refine((value) => value === '' || CATEGORY_UUID_PATTERN.test(value), {
      message: 'Seleccione un producto válido',
    })
    .optional(),
  // T0.5'd: '' = nothing selected (global); anything else must be a uuid
  // chosen from the synced category picker.
  target_category_id: z
    .string()
    .refine((value) => value === '' || CATEGORY_UUID_PATTERN.test(value), {
      message: 'Seleccione una categoría de producto válida',
    })
    .optional(),
  // §17.6: the customer target comes from a governed selector, never a
  // free-text UUID input. '' means nothing selected (global).
  target_customer_id: z
    .string()
    .refine((value) => value === '' || CATEGORY_UUID_PATTERN.test(value), {
      message: 'Seleccione un cliente válido',
    })
    .optional(),
  // Código corto de referencia interna del convenio (ej. "CONV-A"). Único
  // por tenant. Opcional: si se envía, no debe quedar vacío.
  code: z.string().trim().min(1, 'El código no puede quedar vacío').optional().or(z.literal('')),
  // 'global' (aplica a cualquier cliente), 'customer' (solo al
  // target_customer_id) o 'bearer' (issue #946: el código es el portador y
  // se canjea en caja sin cliente vinculado). Default 'global'.
  restriction_type: z.enum(['global', 'customer', 'bearer']).optional().nullable(),
  buy_quantity: z.coerce.number().int().min(0).optional(),
  get_quantity: z.coerce.number().int().min(0).optional(),
  discount_value: z.coerce.number().min(0).optional(),
  min_order_amount: z.coerce.number().min(0).optional(),
  // Issue #947: cap of uses (max_uses). Nullable — null = ilimitado. The
  // numeric input registers with valueAsNumber (same contract as priority /
  // min_order_amount), so an EMPTY input arrives as NaN: it must normalize
  // to null, never to 0 or NaN. 0 and negatives are rejected (a cap that
  // allows no use is a mistake, not a configuration).
  max_uses: z.preprocess(
    (value) => {
      if (value === undefined || value === null || value === '') return null;
      if (typeof value === 'number' && Number.isNaN(value)) return null;
      return value;
    },
    z.coerce
      .number()
      .int('El máximo de usos debe ser un número entero')
      .min(1, 'El máximo de usos debe ser al menos 1')
      .nullable(),
  ),
  // Issue #1136 (S8): ventana del cupo. The form carries the UI value
  // ('none' = acumulado, sin período) because Radix Select cannot render a
  // JSON null; the DTO conversion lives in maxUsesPeriodFormValueToDto so
  // the wire always receives 'day'/'month' or a real null. STRICT on
  // purpose: the enum has exactly these three members, so any other value
  // (whitespace, 'weekly', a forged select option) is rejected by zod and
  // can never leave the form — matching the backend @IsIn(['day','month'])
  // 400 contract one layer earlier. Absent (legacy payloads, schema-level
  // safeParse callers) defaults to the accumulated cap.
  max_uses_period: z
    .enum(MAX_USES_PERIOD_FORM_VALUES, {
      errorMap: () => ({
        message: 'Seleccione una ventana de cupo válida (acumulado, día o mes)',
      }),
    })
    .default('none'),
  days_of_week: z.array(z.string()).optional(),
  start_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Formato HH:MM').optional().or(z.literal('')),
  end_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Formato HH:MM').optional().or(z.literal('')),
  // Promo-fix: what <input type="date"> yields is a plain 'YYYY-MM-DD'
  // string (or '' when cleared) — the schema validates THAT, never a number.
  // The numeric epoch-ms format the backend's bigint columns and DTOs
  // (IsInt) expect is produced at submit time by dateInputValueToEpochMs,
  // so the payload still leaves in the backend's format.
  start_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Seleccione una fecha válida')
    .optional()
    .or(z.literal('')),
  end_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Seleccione una fecha válida')
    .optional()
    .or(z.literal('')),
  priority: z.coerce.number().int().min(0).optional(),
  is_stackable: z.boolean().optional(),
  is_active: z.boolean().optional(),
  }).refine(
  // The customer scope is checked FIRST and INDEPENDENTLY of the type
  // branches below: a customer-restricted promotion of ANY type needs its
  // customer. Folding this into the type branches would let a
  // percentageDiscount with restriction_type='customer' and no customer pass
  // the form and be rejected later by the backend.
  (data) => {
    const isBearer = data.restriction_type === 'bearer';
    const needsCustomer =
      !isBearer &&
      (data.type === PromotionType.CONVENIO || data.restriction_type === 'customer');
    if (!needsCustomer) return true;
    return Boolean(data.target_customer_id && data.target_customer_id !== '');
  },
  {
    message: 'Seleccione el cliente o empresa del convenio',
    path: ['target_customer_id'],
  }
).refine(
  // Issue #946: el alcance bearer necesita el código (es lo único que el
  // cliente presenta en caja) y no puede fijar un cliente: una promoción
  // "cualquiera con el código" y "solo este cliente" no define regla usable.
  (data) => {
    if (data.restriction_type !== 'bearer') return true;
    return !data.target_customer_id;
  },
  {
    message: 'Una promoción de código portador no puede tener un cliente asignado',
    path: ['target_customer_id'],
  }
).refine(
  (data) => {
    if (data.restriction_type !== 'bearer') return true;
    return Boolean(data.code && data.code.trim() !== '');
  },
  {
    message: 'El código es requerido para una promoción de código portador',
    path: ['code'],
  }
).refine(
  (data) => {
    if (data.type === PromotionType.BUY_X_GET_Y_FREE) {
      return Boolean(data.buy_quantity && data.buy_quantity > 0 && data.get_quantity && data.get_quantity > 0);
    }
    if (data.type === PromotionType.PERCENTAGE_DISCOUNT || data.type === PromotionType.FIXED_DISCOUNT) {
      return Boolean(data.discount_value && data.discount_value > 0);
    }
    if (data.type === PromotionType.CONVENIO) {
      // A convenio needs a discount value: the POS engine applies a convenio
      // as a percentage and SKIPS it when the value is 0, so a convenio
      // without a value would be created active and silently never discount.
      return Boolean(data.discount_value && data.discount_value > 0);
    }
    return true;
  },
  {
    message: 'Complete los campos requeridos para el tipo de promoción seleccionado',
    path: ['discount_value'],
  }
);

export type PromotionFormData = z.infer<typeof promotionFormSchema>;

/**
 * The form-level INPUT type (what the raw inputs deliver before the schema
 * normalizes it). Issue #947's max_uses preprocesses NaN/'' into null, so —
 * like the fiscal setup form — the RHF generic pair is (input, output).
 */
export type PromotionFormInput = z.input<typeof promotionFormSchema>;

/**
 * Parses a date-input string as LOCAL midnight so the epoch-ms we send the
 * backend round-trips through epochMsToDateInputValue without drifting with
 * the UTC offset (same local-midnight rule as the fiscal setup's
 * parseAsLocalMidnight in features/settings/types.ts). Accepts only the
 * YYYY-MM-DD a <input type="date"> delivers; '' and anything else map to
 * undefined so a cleared date is omitted from the payload, never sent as 0.
 */
export function dateInputValueToEpochMs(value: string): number | undefined {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!dateOnly) return undefined;
  return new Date(
    Number(dateOnly[1]),
    Number(dateOnly[2]) - 1,
    Number(dateOnly[3]),
  ).getTime();
}

/**
 * Inverse for the edit path: the Promotion entity stores epoch-ms numbers,
 * the date input needs YYYY-MM-DD. Non-finite/absent values render as ''
 * (an empty input), never as a fabricated date.
 */
export function epochMsToDateInputValue(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}