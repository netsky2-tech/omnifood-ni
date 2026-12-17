import { z } from 'zod';
import { VoucherValueType } from '@/types/vouchers';

/**
 * Issue #924 (T7, S26, D1/D3): form schemas of the voucher engine. They
 * mirror the backend contract EXACTLY — only PERCENTAGE_DISCOUNT |
 * FIXED_DISCOUNT (D1), single_use only (D3), value > 0 (<= 100 for
 * percentages), min_purchase >= 0, and AT LEAST ONE validity policy
 * (valid_until OR validity_days > 0), the rule the backend service enforces
 * before any write. Spanish inline copy (D11).
 */

export const voucherTemplateFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'El nombre es requerido')
      .max(255, 'Máximo 255 caracteres'),
    value_type: z.enum(
      [VoucherValueType.PERCENTAGE_DISCOUNT, VoucherValueType.FIXED_DISCOUNT],
      { required_error: 'Seleccione el tipo de valor' },
    ),
    // '' (empty input) must fail as "required", not as an abort. The field
    // is OPTIONAL at the schema layer so an empty value NEVER aborts the
    // object parse (an invalid_type abort skips the superRefine below —
    // observed in tests); the required-ness lives in the superRefine.
    value: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? undefined : v),
      z.coerce
        .number()
        .positive('El valor debe ser mayor que 0')
        .optional(),
    ),
    // '' = sin mínimo → travels as a JSON null (the backend's clear contract).
    min_purchase: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? null : v),
      z.coerce
        .number({ message: 'La compra mínima debe ser un número' })
        .min(0, 'La compra mínima no puede ser negativa')
        .nullable(),
    ),
    // <input type="date"> delivers 'YYYY-MM-DD' text; '' means no bound.
    valid_until: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Seleccione una fecha válida')
      .optional()
      .or(z.literal('')),
    // '' = sin ventana relativa → travels as a JSON null.
    validity_days: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? null : v),
      z.coerce
        .number()
        .int('Los días de validez deben ser un número entero')
        .min(1, 'Los días de validez deben ser al menos 1')
        .nullable(),
    ),
    is_active: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    // Required-ness of the value (the schema layer keeps the field optional
    // so an empty input never aborts this refine — see the field comment).
    if (data.value === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'El valor es requerido',
        path: ['value'],
      });
    } else if (
      // A percentage is a share of the sale: 150% would be a money bug, never
      // a configuration. The bound applies ONLY to the percentage type — a
      // fixed discount is córdobas and 150 is a perfectly legal figure.
      data.value_type === VoucherValueType.PERCENTAGE_DISCOUNT &&
      data.value > 100
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'El porcentaje no puede ser mayor que 100',
        path: ['value'],
      });
    }
    // The backend service rejects a template without ANY expiry before any
    // write: an instrument that never dies is not a voucher. Mirror it here
    // so the operator sees the error inline, in Spanish, before the 400.
    // ONE superRefine on purpose: chained .refine() layers abort when an
    // earlier one fails, hiding the second error (observed in tests).
    const hasAbsolute = data.valid_until !== undefined && data.valid_until !== '';
    const hasRelative = data.validity_days !== null && data.validity_days !== undefined;
    if (!hasAbsolute && !hasRelative) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Defina al menos una vigencia: fecha de vencimiento o días de validez',
        path: ['validity_days'],
      });
    }
  });

export type VoucherTemplateFormData = z.infer<typeof voucherTemplateFormSchema>;
export type VoucherTemplateFormInput = z.input<typeof voucherTemplateFormSchema>;

/**
 * Parses a date-input string ('YYYY-MM-DD') as LOCAL end-of-day and returns
 * the ISO-8601 string the backend's @IsDateString column expects. A vale
 * "vence ese día", so the deadline is the last second of the picked date,
 * not its midnight. '' and anything else map to undefined (no bound).
 */
export function dateInputValueToIsoEndOfDay(value: string): string | undefined {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!dateOnly) return undefined;
  return new Date(
    Number(dateOnly[1]),
    Number(dateOnly[2]) - 1,
    Number(dateOnly[3]),
    23,
    59,
    59,
  ).toISOString();
}

/**
 * Inverse for the edit path: the stored timestamptz renders in the date
 * input as its LOCAL calendar date ('YYYY-MM-DD'). Non-parsable values
 * render as '' (an empty input), never as a fabricated date.
 */
export function isoToDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The create payload: keys present only when set (absent = not set). */
export function templateFormToCreateDto(data: VoucherTemplateFormData) {
  const validUntil = dateInputValueToIsoEndOfDay(data.valid_until ?? '');
  return {
    name: data.name,
    value_type: data.value_type,
    // The superRefine guarantees a set value before the form submits; the
    // assertion records that invariant for the typed create DTO.
    value: data.value as number,
    min_purchase: data.min_purchase ?? null,
    valid_until: validUntil ?? null,
    validity_days: data.validity_days ?? null,
  };
}

/**
 * The update payload: every cleared field travels as an EXPLICIT null (the
 * backend's clear contract on a partial patch — omitting the key would leave
 * the stored value untouched), so a template can never silently keep an
 * expired window or a stale minimum the operator cleared on screen.
 */
export function templateFormToUpdateDto(data: VoucherTemplateFormData) {
  const validUntil = dateInputValueToIsoEndOfDay(data.valid_until ?? '');
  return {
    name: data.name,
    value_type: data.value_type,
    value: data.value,
    min_purchase: data.min_purchase ?? null,
    valid_until: validUntil ?? null,
    validity_days: data.validity_days ?? null,
    is_active: data.is_active ?? true,
  };
}

/**
 * The batch issuance form: template, quantity (1..500, the backend's cap)
 * and the optional campaign prefix ([A-Z0-9]{1,8}, D2/D4 — the exact
 * @Matches contract of IssueVouchersDto, so lowercase input is a form error,
 * never a silent 400).
 */
export const issueFormSchema = z.object({
  template_id: z.string().min(1, 'Seleccione una plantilla activa'),
  quantity: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : v),
    z.coerce
      .number({ invalid_type_error: 'La cantidad es requerida' })
      .int('La cantidad debe ser un número entero')
      .min(1, 'La cantidad debe ser al menos 1')
      .max(500, 'La cantidad no puede exceder 500'),
  ),
  // '' = sin prefijo: the value normalizes to undefined so the DTO omits
  // the key entirely (the backend's @IsOptional), never an empty string.
  prefix: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : v),
    z.string().trim().regex(/^[A-Z0-9]{1,8}$/, 'El prefijo debe tener de 1 a 8 caracteres (mayúsculas y números)').optional(),
  ),
});

export type IssueFormData = z.infer<typeof issueFormSchema>;
export type IssueFormInput = z.input<typeof issueFormSchema>;

/**
 * Form → DTO: the empty prefix is OMITTED from the payload (the backend's
 * @IsOptional), never sent as an empty string.
 */
export function issueFormToDto(data: IssueFormData): {
  template_id: string;
  quantity: number;
  prefix?: string;
} {
  return {
    template_id: data.template_id,
    quantity: data.quantity,
    ...(data.prefix ? { prefix: data.prefix } : {}),
  };
}
