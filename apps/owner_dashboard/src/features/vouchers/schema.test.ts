import { describe, it, expect } from 'vitest';
import {
  voucherTemplateFormSchema,
  issueFormSchema,
  dateInputValueToIsoEndOfDay,
  templateFormToCreateDto,
  templateFormToUpdateDto,
} from './schema';

/**
 * Issue #924 (S26, D11, D1/D3): the voucher template form schema mirrors the
 * backend contract EXACTLY (apps/admin_backend/src/modules/vouchers/dto/
 * create-voucher-template.dto.ts): only PERCENTAGE_DISCOUNT | FIXED_DISCOUNT
 * (D1), value > 0 (and <= 100 for percentages), min_purchase >= 0, and AT
 * LEAST ONE validity policy (valid_until OR validity_days > 0) — the same
 * rule the backend service enforces before any write.
 */
describe('voucherTemplateFormSchema', () => {
  const validBase = {
    name: 'Cupón de evento',
    value_type: 'PERCENTAGE_DISCOUNT',
    value: 15,
    min_purchase: '',
    valid_until: '2027-03-01',
    validity_days: '',
    is_active: true,
  } as const;

  it('accepts a valid percentage template with an absolute expiry', () => {
    const parsed = voucherTemplateFormSchema.safeParse(validBase);
    expect(parsed.success).toBe(true);
  });

  it('accepts a valid fixed template with relative validity', () => {
    const parsed = voucherTemplateFormSchema.safeParse({
      ...validBase,
      value_type: 'FIXED_DISCOUNT',
      value: 50,
      valid_until: '',
      validity_days: '30',
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects an empty name with the Spanish error', () => {
    const parsed = voucherTemplateFormSchema.safeParse({
      ...validBase,
      name: '   ',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((i) => i.message);
      expect(messages).toContain('El nombre es requerido');
    }
  });

  it('rejects a value <= 0', () => {
    const parsed = voucherTemplateFormSchema.safeParse({ ...validBase, value: 0 });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((i) => i.message);
      expect(messages).toContain('El valor debe ser mayor que 0');
    }
  });

  it('rejects a percentage value over 100', () => {
    const parsed = voucherTemplateFormSchema.safeParse({ ...validBase, value: 150 });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((i) => i.message);
      expect(messages).toContain('El porcentaje no puede ser mayor que 100');
    }
  });

  it('allows a FIXED_DISCOUNT value over 100 (córdobas, not percent)', () => {
    const parsed = voucherTemplateFormSchema.safeParse({
      ...validBase,
      value_type: 'FIXED_DISCOUNT',
      value: 150,
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects a negative min_purchase', () => {
    const parsed = voucherTemplateFormSchema.safeParse({
      ...validBase,
      min_purchase: '-5',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((i) => i.message);
      expect(messages).toContain('La compra mínima no puede ser negativa');
    }
  });

  it('rejects a template with NO validity policy (both fields empty)', () => {
    const parsed = voucherTemplateFormSchema.safeParse({
      ...validBase,
      valid_until: '',
      validity_days: '',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((i) => i.message);
      expect(messages).toContain(
        'Defina al menos una vigencia: fecha de vencimiento o días de validez',
      );
    }
  });

  it('rejects validity_days < 1', () => {
    const parsed = voucherTemplateFormSchema.safeParse({
      ...validBase,
      validity_days: '0',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((i) => i.message);
      expect(messages).toContain('Los días de validez deben ser al menos 1');
    }
  });

  it('rejects a non-integer validity_days', () => {
    const parsed = voucherTemplateFormSchema.safeParse({
      ...validBase,
      validity_days: '2.5',
    });
    expect(parsed.success).toBe(false);
  });

  it('normalizes min_purchase "" to null', () => {
    const parsed = voucherTemplateFormSchema.safeParse(validBase);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.min_purchase).toBeNull();
    }
  });
});

describe('issueFormSchema', () => {
  const validBase = { template_id: 'a-uuid', quantity: '10', prefix: '' };

  it('accepts a valid issuance without prefix', () => {
    const parsed = issueFormSchema.safeParse(validBase);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.quantity).toBe(10);
      // '' normalizes to undefined: the DTO omits the key entirely.
      expect(parsed.data.prefix).toBeUndefined();
    }
  });

  it('accepts a valid issuance with an uppercase alnum prefix', () => {
    const parsed = issueFormSchema.safeParse({ ...validBase, prefix: 'EVT9' });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.prefix).toBe('EVT9');
    }
  });

  it('requires a template selection', () => {
    const parsed = issueFormSchema.safeParse({ ...validBase, template_id: '' });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((i) => i.message);
      expect(messages).toContain('Seleccione una plantilla activa');
    }
  });

  it('rejects quantity 0 and quantity over the 500 cap', () => {
    expect(issueFormSchema.safeParse({ ...validBase, quantity: '0' }).success).toBe(false);
    expect(issueFormSchema.safeParse({ ...validBase, quantity: '501' }).success).toBe(false);
  });

  it('rejects a lowercase prefix (backend DTO contract: [A-Z0-9]{1,8})', () => {
    const parsed = issueFormSchema.safeParse({ ...validBase, prefix: 'evento' });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((i) => i.message);
      expect(messages).toContain(
        'El prefijo debe tener de 1 a 8 caracteres (mayúsculas y números)',
      );
    }
  });

  it('rejects a prefix longer than 8 characters', () => {
    expect(
      issueFormSchema.safeParse({ ...validBase, prefix: 'ABCDEF012' }).success,
    ).toBe(false);
  });
});

describe('dateInputValueToIsoEndOfDay', () => {
  it('converts a YYYY-MM-DD input to a local end-of-day ISO string', () => {
    const iso = dateInputValueToIsoEndOfDay('2027-03-01');
    expect(iso).toBeDefined();
    const date = new Date(iso!);
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // 23:59 local time, whatever the host timezone is.
    expect(date.getHours()).toBe(23);
    expect(date.getMinutes()).toBe(59);
    expect(date.getFullYear()).toBe(2027);
    expect(date.getMonth()).toBe(2);
    expect(date.getDate()).toBe(1);
  });

  it('returns undefined for an empty or malformed input', () => {
    expect(dateInputValueToIsoEndOfDay('')).toBeUndefined();
    expect(dateInputValueToIsoEndOfDay('nope')).toBeUndefined();
  });
});

describe('templateFormToCreateDto', () => {
  it('builds the create DTO: min_purchase null when empty, valid_until ISO, validity_days null when empty', () => {
    const dto = templateFormToCreateDto({
      name: 'Cupón de evento',
      value_type: 'PERCENTAGE_DISCOUNT',
      value: 15,
      min_purchase: null,
      valid_until: '2027-03-01',
      validity_days: null,
    } as never);

    expect(dto.name).toBe('Cupón de evento');
    expect(dto.value_type).toBe('PERCENTAGE_DISCOUNT');
    expect(dto.value).toBe(15);
    expect(dto.min_purchase).toBeNull();
    expect(dto.valid_until).toBe(dateInputValueToIsoEndOfDay('2027-03-01'));
    expect(dto.validity_days).toBeNull();
  });

  it('keeps a set min_purchase and validity_days', () => {
    const dto = templateFormToCreateDto({
      name: 'Descuento fijo',
      value_type: 'FIXED_DISCOUNT',
      value: 50,
      min_purchase: 100,
      valid_until: null,
      validity_days: 30,
    } as never);
    expect(dto.min_purchase).toBe(100);
    expect(dto.validity_days).toBe(30);
    expect(dto.valid_until).toBeNull();
  });
});

describe('templateFormToUpdateDto', () => {
  it('always sends the cleared fields as explicit nulls (clear contract)', () => {
    const dto = templateFormToUpdateDto({
      name: 'Editado',
      value_type: 'FIXED_DISCOUNT',
      value: 25,
      min_purchase: null,
      valid_until: null,
      validity_days: null,
      is_active: false,
    } as never);
    expect(dto.min_purchase).toBeNull();
    expect(dto.valid_until).toBeNull();
    expect(dto.validity_days).toBeNull();
    expect(dto.is_active).toBe(false);
  });
});
