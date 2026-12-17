import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useQuery } from '@tanstack/react-query';
import { PromotionForm } from './PromotionForm';
import {
  promotionFormSchema,
  maxUsesPeriodFormValueToDto,
  maxUsesPeriodDtoToFormValue,
} from './schema';
import { PromotionType, type Promotion } from '@/types/promotions';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useCreatePromotion, useUpdatePromotion } from '@/hooks/use-promotions';
import { useCatalogValues } from '@/features/catalog/use-catalog';
import {
  useProductSearch,
  useProductById,
} from '@/features/catalog/use-product-search';
import {
  useCustomerSearch,
  useCustomerById,
} from '@/features/customers/use-customer-search';
import { toast } from '@/hooks/use-toast';

vi.mock('@/hooks/use-promotions');
vi.mock('@/hooks/use-toast');
vi.mock('@/features/catalog/use-catalog');
vi.mock('@/features/catalog/use-product-search');
// The convenio customer target is a governed selector backed by this hook.
// It must be mocked like the product one: the suite stubs @tanstack/react-query
// with `useQuery: vi.fn()` (returns undefined), so an unmocked hook that
// destructures the query result crashes the render.
vi.mock('@/features/customers/use-customer-search');
vi.mock('@tanstack/react-query', () => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  useQueryClient: vi.fn(),
  QueryClient: vi.fn(),
  QueryClientProvider: ({ children }: { children: React.ReactNode }) => children,
}));

const mockPromotion: Promotion = {
  id: 'promo-1',
  tenant_id: 'tenant-A',
  name: 'Test Promotion',
  type: PromotionType.BUY_X_GET_Y_FREE,
  // §17.6 (S4): the stored target is a product uuid picked from the
  // selector — a fixture with a bare 'prod-1' would fail the schema's
  // uuid-or-empty refine on submit, as any real free-text value now does.
  target_product_id: '33333333-3333-4333-8333-333333333333',
  target_category_id: null,
  buy_quantity: 2,
  get_quantity: 1,
  discount_value: 0,
  min_order_amount: 0,
  days_of_week: ['1', '2', '3'],
  start_time: '09:00',
  end_time: '18:00',
  start_date: Date.now(),
  end_date: Date.now() + 86400000,
  priority: 10,
  is_stackable: true,
  is_active: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const mockCatalogCategories = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    tenant_id: 'tenant-A',
    catalog_type: 'SALES_PRODUCT_CATEGORY',
    code: 'BEBIDAS',
    name: 'Bebidas',
    is_active: true,
    sort_order: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    tenant_id: 'tenant-A',
    catalog_type: 'SALES_PRODUCT_CATEGORY',
    code: 'POSTRES',
    name: 'Postres',
    is_active: false,
    sort_order: 2,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const renderForm = (
  initialData?: Promotion | null,
  prefill?: Partial<Promotion> | null,
) => {
  return render(
    <Dialog open={true}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Test Form</DialogTitle>
        </DialogHeader>
        <PromotionForm
          initialData={initialData}
          prefill={prefill}
          onSuccess={vi.fn()}
          onCancel={vi.fn()}
        />
      </DialogContent>
    </Dialog>
  );
};

describe('promotionFormSchema target_category_id (T0.5\'d)', () => {
  const validUuid = '11111111-1111-4111-8111-111111111111';

  it('accepts an empty string (nothing selected / global)', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Promo',
      type: 'comboPackage',
      target_category_id: '',
    });
    expect(result.success).toBe(true);
  });

  it('accepts a valid category uuid', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Promo',
      type: 'comboPackage',
      target_category_id: validUuid,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.target_category_id).toBe(validUuid);
    }
  });

  it('rejects free text with a Spanish message', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Promo',
      type: 'comboPackage',
      target_category_id: 'Bebidas',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fieldError = result.error.issues.find(
        (issue) => issue.path[0] === 'target_category_id',
      );
      expect(fieldError).toBeDefined();
      expect(fieldError!.message).toMatch(/categor/i);
    }
  });

  it('keeps rejecting a malformed uuid-like string', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Promo',
      type: 'comboPackage',
      target_category_id: '11111111-1111-4111-8111-not-a-uuid',
    });
    expect(result.success).toBe(false);
  });
});

describe('promotionFormSchema CONVENIO scope', () => {
  const customerUuid = '88888888-8888-4888-8888-888888888888';

  it('accepts a convenio with a customer and a discount value', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Convenio ACME',
      type: 'convenio',
      target_customer_id: customerUuid,
      restriction_type: 'customer',
      discount_value: 15,
    });
    expect(result.success).toBe(true);
  });

  it('rejects a convenio without a customer (it would never match a sale)', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Convenio ACME',
      type: 'convenio',
      target_customer_id: '',
      restriction_type: 'customer',
      discount_value: 15,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a convenio with a zero discount (the POS engine skips those)', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Convenio ACME',
      type: 'convenio',
      target_customer_id: customerUuid,
      restriction_type: 'customer',
      discount_value: 0,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a customer-restricted promotion without a customer', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Promo',
      type: 'percentageDiscount',
      target_customer_id: '',
      restriction_type: 'customer',
      discount_value: 15,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a free-text customer target (only a uuid or nothing)', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Convenio ACME',
      type: 'convenio',
      target_customer_id: 'Distribuidora Las Mercedes',
      restriction_type: 'customer',
      discount_value: 15,
    });
    expect(result.success).toBe(false);
  });
});

describe('promotionFormSchema BEARER scope (issue #946)', () => {
  it('accepts a bearer promotion with a code and no customer', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Campana VERANO25',
      type: 'percentageDiscount',
      code: 'VERANO25',
      restriction_type: 'bearer',
      discount_value: 20,
    });
    expect(result.success).toBe(true);
  });

  it('rejects a bearer promotion without a code (nothing to present at the till)', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Campana sin codigo',
      type: 'percentageDiscount',
      code: '',
      restriction_type: 'bearer',
      discount_value: 20,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a bearer promotion that also pins a customer', () => {
    const result = promotionFormSchema.safeParse({
      name: 'Campana contradictoria',
      type: 'percentageDiscount',
      code: 'VERANO25',
      restriction_type: 'bearer',
      target_customer_id: '88888888-8888-4888-8888-888888888888',
      discount_value: 20,
    });
    expect(result.success).toBe(false);
  });
});

describe('promotionFormSchema max_uses (issue #947)', () => {
  // The cap of uses: nullable (null = ilimitado), integer >= 1. The numeric
  // input registers with valueAsNumber (same contract as priority /
  // min_order_amount), so an EMPTY input arrives as NaN — it must normalize
  // to null (unlimited), never to 0 or NaN.
  const base = { name: 'Promo', type: 'percentageDiscount', discount_value: 20 };

  it('normalizes an empty input to null (unlimited), never to 0 or NaN', () => {
    for (const empty of ['', NaN, undefined, null]) {
      const result = promotionFormSchema.safeParse({ ...base, max_uses: empty });
      expect(result.success, `empty=${String(empty)}`).toBe(true);
      if (result.success) {
        expect(result.data.max_uses).toBe(null);
      }
    }
  });

  it('accepts a positive integer cap and keeps its value', () => {
    const result = promotionFormSchema.safeParse({ ...base, max_uses: 50 });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.max_uses).toBe(50);
    }
  });

  it('rejects 0 with a Spanish message (a cap that allows no use is a mistake)', () => {
    const result = promotionFormSchema.safeParse({ ...base, max_uses: 0 });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fieldError = result.error.issues.find((issue) => issue.path[0] === 'max_uses');
      expect(fieldError).toBeDefined();
      expect(fieldError!.message).toMatch(/máximo de usos/i);
    }
  });

  it('rejects a negative cap with the same Spanish message', () => {
    const result = promotionFormSchema.safeParse({ ...base, max_uses: -3 });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fieldError = result.error.issues.find((issue) => issue.path[0] === 'max_uses');
      expect(fieldError).toBeDefined();
      expect(fieldError!.message).toMatch(/máximo de usos/i);
    }
  });

  it('rejects a non-integer cap (fractional uses do not exist)', () => {
    const result = promotionFormSchema.safeParse({ ...base, max_uses: 2.5 });
    expect(result.success).toBe(false);
  });
});

describe('PromotionForm', () => {
  const mockCreatePromotion = { mutateAsync: vi.fn() };
  const mockUpdatePromotion = { mutateAsync: vi.fn() };

  // §17.6 selector fixtures: a flexible search hit that is neither the
  // exact id nor the exact name of anything (case + accent + partial).
  const searchResultProducts = [
    {
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Café de Olla',
    },
    {
      id: '55555555-5555-4555-8555-555555555555',
      name: 'CAPUCHINO',
    },
  ];

  // §17.6 selector fixtures for the CONVENIO customer target: a flexible
  // hit that is neither the exact id nor the exact name of anything.
  const searchResultCustomers = [
    {
      id: '66666666-6666-4666-8666-666666666666',
      name: 'Distribuidora Las Mercedes',
    },
    {
      id: '77777777-7777-4777-8777-777777777777',
      name: 'EMPRESA DEL NORTE',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    (useCreatePromotion as any).mockReturnValue(mockCreatePromotion);
    (useUpdatePromotion as any).mockReturnValue(mockUpdatePromotion);
    (useCatalogValues as any).mockReturnValue({ data: mockCatalogCategories });
    (useProductSearch as any).mockReturnValue({
      data: {
        data: searchResultProducts,
        total: searchResultProducts.length,
        page: 1,
        pageSize: 50,
        totalPages: 1,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    (useProductById as any).mockReturnValue({ data: undefined });
    // The convenio customer selector: same governed-selector contract as the
    // product one (flexible hit, never an exact id or an exact name).
    (useCustomerSearch as any).mockReturnValue({
      data: {
        data: searchResultCustomers,
        total: searchResultCustomers.length,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    (useCustomerById as any).mockReturnValue({ data: undefined });
    (toast as any).mockImplementation(vi.fn());
  });

  it('renders form with default values when no initialData', () => {
    renderForm(null);
    
    expect(screen.getByLabelText('Nombre *')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /tipo de promoci/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Cantidad a Comprar *')).toBeInTheDocument();
    expect(screen.getByLabelText('Cantidad a Llevar *')).toBeInTheDocument();
  });

  it('shows buy/get fields for BUY_X_GET_Y_FREE type', () => {
    renderForm(null);
    
    expect(screen.getByLabelText('Cantidad a Comprar *')).toBeInTheDocument();
    expect(screen.getByLabelText('Cantidad a Llevar *')).toBeInTheDocument();
    expect(screen.queryByLabelText('Porcentaje de Descuento *')).not.toBeInTheDocument();
  });

  it('shows discount fields for PERCENTAGE_DISCOUNT type', async () => {
    renderForm(null);

    
    const selectTrigger = screen.getByRole('combobox', { name: /tipo de promoci/i });
    fireEvent.click(selectTrigger);
    
    const percentageOptions = screen.getAllByText('Descuento Porcentaje');
    // The second one is in the dropdown (first is in the table badge)
    expect(percentageOptions.length).toBeGreaterThan(1);
    fireEvent.click(percentageOptions[1]!);
    
    await waitFor(() => {
      expect(screen.getByLabelText('Porcentaje de Descuento *')).toBeInTheDocument();
    });
    
    expect(screen.queryByLabelText('Cantidad a Comprar *')).not.toBeInTheDocument();
  });

  it('shows the PERCENTAGE discount and the scope picker for CONVENIO type', async () => {
    renderForm(null);

    const selectTrigger = screen.getByRole('combobox', { name: /tipo de promoci/i });
    fireEvent.click(selectTrigger);

    const convenioOptions = screen.getAllByText('Convenio con Cliente');
    // The second one is in the dropdown (first is in the table badge)
    expect(convenioOptions.length).toBeGreaterThan(1);
    fireEvent.click(convenioOptions[1]!);

    // A convenio is applied by the POS engine as a PERCENT, so the value must
    // be editable — a convenio created without it would never discount.
    await waitFor(() => {
      expect(screen.getByLabelText('Porcentaje de Descuento *')).toBeInTheDocument();
    });

    // The scope picker and the agreement code are part of the convenio scope.
    expect(screen.getByLabelText('Código del Convenio (opcional)')).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Alcance del Descuento' }),
    ).toBeInTheDocument();
  });

  it('shows the BEARER scope and hides the customer selector when editing', async () => {
    renderForm({
      ...mockPromotion,
      type: PromotionType.PERCENTAGE_DISCOUNT,
      restriction_type: 'bearer',
      code: 'VERANO25',
      discount_value: 20,
      target_customer_id: null,
    });

    const scopeTrigger = screen.getByRole('combobox', {
      name: 'Alcance del Descuento',
    });
    await waitFor(() => {
      expect(scopeTrigger).toHaveTextContent('Código portador');
    });
    // A bearer code has no customer to select: the governed customer
    // selector must not render at all.
    expect(
      screen.queryByLabelText(/Cliente \/ Empresa del Convenio/),
    ).not.toBeInTheDocument();
  });

  it('locks the convenio fields with the upgrade copy when promotions.convenio is missing (ENT-05b)', async () => {
    // The suite stubs @tanstack/react-query; feed the entitlements hook a
    // settled snapshot that includes promotions but NOT promotions.convenio.
    (useQuery as ReturnType<typeof vi.fn>).mockReturnValue({
      data: {
        version: 1,
        planCode: 'OPERACION',
        status: 'active',
        supportTier: 'standard',
        capabilities: ['core.sales', 'promotions'],
        limits: {},
        addOns: [],
        issuedAt: '2026-11-17T00:00:00Z',
        expiresAt: '2026-11-18T00:00:00Z',
      },
      isPending: false,
    });
    renderForm(null);

    const selectTrigger = screen.getByRole('combobox', { name: /tipo de promoci/i });
    fireEvent.click(selectTrigger);

    const convenioOptions = screen.getAllByText('Convenio con Cliente');
    fireEvent.click(convenioOptions[convenioOptions.length - 1]!);

    // The exact contractual upgrade copy names the missing key...
    await waitFor(() => {
      expect(
        screen.getByText(
          'La función requiere el plan o el complemento que incluye "promotions.convenio". Actualice su plan para usarla.',
        ),
      ).toBeInTheDocument();
    });
    // ...and the convenio discount fields are replaced, not erroring.
    expect(screen.queryByLabelText('Porcentaje de Descuento *')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear' })).toBeDisabled();
  });

  it('shows discount fields for FIXED_DISCOUNT type', async () => {    renderForm(null);
    
    const selectTrigger = screen.getByRole('combobox', { name: /tipo de promoci/i });
    fireEvent.click(selectTrigger);
    
    const fixedOptions = screen.getAllByText('Descuento Fijo');
    // The second one is in the dropdown (first is in the table badge)
    expect(fixedOptions.length).toBeGreaterThan(1);
    fireEvent.click(fixedOptions[1]!);
    
    await waitFor(() => {
      expect(screen.getByLabelText('Descuento Fijo *')).toBeInTheDocument();
    });
  });

  it('pre-fills form with initialData when editing', () => {
    renderForm(mockPromotion);
    
    expect(screen.getByLabelText('Nombre *')).toHaveValue('Test Promotion');
    expect(screen.getByLabelText('Cantidad a Comprar *')).toHaveValue(2);
    expect(screen.getByLabelText('Cantidad a Llevar *')).toHaveValue(1);
    expect(screen.getByLabelText('Prioridad')).toHaveValue(10);
  });

  // REGRESSION (device-reported): editing a promotion showed the type
  // picker on its placeholder ("Seleccione tipo") instead of the saved
  // type, and NO type-dependent field rendered at all.
  //
  // Root cause: Radix's Select fires onValueChange('') on its own when
  // its hidden native <select> has no <option> to match (the dropdown is
  // closed, so the items are unmounted). That '' was written straight
  // into the form, wiping the type that form.reset() had just restored.
  // The pre-existing 'pre-fills form with initialData' test never
  // asserted the select, which is why it passed with the defect present.
  it('pre-fills the TYPE picker with the saved type when editing', async () => {
    renderForm({ ...mockPromotion, type: PromotionType.PERCENTAGE_DISCOUNT });

    const selectTrigger = screen.getByRole('combobox', { name: /tipo de promoci/i });

    // The saved type must be VISIBLE, not the placeholder.
    await waitFor(() => {
      expect(selectTrigger).not.toHaveTextContent('Seleccione tipo');
    });
    expect(selectTrigger).toHaveTextContent('Descuento Porcentaje');

    // And the type-dependent fields must render for that saved type.
    await waitFor(() => {
      expect(screen.getByLabelText('Porcentaje de Descuento *')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Cantidad a Comprar *')).not.toBeInTheDocument();
  });

  it('keeps the type picker on the saved type after the async reset settles', async () => {
    // The defect was a RACE: the reset restored the type and Radix's
    // '' came a beat later. Asserting only the first paint would miss it.
    renderForm({ ...mockPromotion, type: PromotionType.FIXED_DISCOUNT });

    const selectTrigger = screen.getByRole('combobox', { name: /tipo de promoci/i });
    await waitFor(() => {
      expect(screen.getByLabelText('Descuento Fijo *')).toBeInTheDocument();
    });

    // Let the late '' land, then re-assert.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(selectTrigger).toHaveTextContent('Descuento Fijo');
    expect(screen.getByLabelText('Descuento Fijo *')).toBeInTheDocument();
  });

  it('toggles days of week correctly', () => {
    renderForm(null);
    
    const mondayButton = screen.getByText('Lunes');
    fireEvent.click(mondayButton);
    
    expect(mondayButton).toHaveClass('bg-primary');
    
    fireEvent.click(mondayButton);
    expect(mondayButton).not.toHaveClass('bg-primary');
  });

  it('shows validation error for empty name', async () => {
    renderForm(null);
    
    const submitButton = screen.getByRole('button', { name: /crear/i });
    fireEvent.click(submitButton);
    
    await waitFor(() => {
      expect(screen.getByText('El nombre es requerido')).toBeInTheDocument();
    });
  });

  it('pins noValidate on the form and keeps zod/RHF as the only submit guard', async () => {
    renderForm(null);

    // (a) — the form element carries noValidate, so the browser's native
    // constraint validation can never replace the Spanish inline errors.
    // (DialogContent portals the form, so look it up in the document.)
    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    expect(form).toHaveAttribute('noValidate');

    // (b) — the schema rejects an empty name: no mutation call, Spanish
    // inline error from the design system.
    fireEvent.click(screen.getByRole('button', { name: /crear/i }));

    await waitFor(() => {
      expect(screen.getByText('El nombre es requerido')).toBeInTheDocument();
    });
    expect(mockCreatePromotion.mutateAsync).not.toHaveBeenCalled();
  });

  it.skip('shows validation error for discount type without discount value', async () => {
    renderForm(null);
    
    const selectTrigger = screen.getByRole('combobox', { name: /tipo de promoci/i });
    fireEvent.click(selectTrigger);
    fireEvent.click(screen.getByRole('option', { name: /descuento porcentaje/i }));
    
    // Fill in name to pass that validation
    const nameInput = screen.getByLabelText('Nombre *');
    fireEvent.change(nameInput, { target: { value: 'Test Promo' } });
    
    const submitButton = screen.getByRole('button', { name: /crear/i });
    fireEvent.click(submitButton);
    
    await waitFor(() => {
      expect(screen.getByText(/complete los campos requeridos para el tipo de promoción seleccionado/i)).toBeInTheDocument();
    });
  });

  describe('promotion form dates and create contract (promo-fix)', () => {
  // What <input type="date"> actually yields: a plain 'YYYY-MM-DD' string,
  // or '' when cleared. The schema must validate THAT, never a number.
  const dateBase = {
    name: 'Promo',
    type: 'comboPackage',
  };

  it('schema: accepts a date exactly as the date input delivers it', () => {
    const result = promotionFormSchema.safeParse({
      ...dateBase,
      start_date: '2025-01-15',
      end_date: '2025-02-20',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.start_date).toBe('2025-01-15');
      expect(result.data.end_date).toBe('2025-02-20');
    }
  });

  it('schema: treats a cleared date input as empty, not as a valid-looking value', () => {
    const result = promotionFormSchema.safeParse({
      ...dateBase,
      start_date: '',
      end_date: '',
    });
    expect(result.success).toBe(true);
  });

  it('schema: rejects a non-date string with actionable Spanish copy', () => {
    const result = promotionFormSchema.safeParse({
      ...dateBase,
      start_date: '1730000000000',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fieldError = result.error.issues.find((issue) => issue.path[0] === 'start_date');
      expect(fieldError).toBeDefined();
      expect(fieldError!.message).toMatch(/fecha/i);
    }
  });

  it('date helpers: local YYYY-MM-DD round-trips through epoch ms (backend IsInt format)', async () => {
    const { dateInputValueToEpochMs, epochMsToDateInputValue } = await import('./schema');
    // Built from LOCAL clock parts so the pin is timezone-independent.
    const localMidnightMs = new Date(2025, 0, 15).getTime();
    expect(dateInputValueToEpochMs('2025-01-15')).toBe(localMidnightMs);
    expect(epochMsToDateInputValue(localMidnightMs)).toBe('2025-01-15');
  });

  it('date helpers: empty/absent dates map to empty, never to 0', async () => {
    const { dateInputValueToEpochMs, epochMsToDateInputValue } = await import('./schema');
    expect(dateInputValueToEpochMs('')).toBeUndefined();
    expect(epochMsToDateInputValue(null)).toBe('');
    expect(epochMsToDateInputValue(undefined)).toBe('');
  });

  it('editing a promotion renders dates as YYYY-MM-DD in date inputs', () => {
    const localStart = new Date(2025, 0, 15).getTime();
    const localEnd = new Date(2025, 1, 20).getTime();
    renderForm({ ...mockPromotion, start_date: localStart, end_date: localEnd });
    expect(screen.getByLabelText('Fecha Inicio')).toHaveValue('2025-01-15');
    expect(screen.getByLabelText('Fecha Fin')).toHaveValue('2025-02-20');
  });

  // THE pin that would have caught the outage: the create payload's key set
  // is exactly what CreatePromotionDto whitelists (create-promotion.dto.ts).
  // 'is_active' is not in that whitelist, so a form that leaks it into the
  // create payload fails this test and the backend rejects the whole request
  // (forbidNonWhitelisted).
  it('create payload key set matches the create endpoint whitelist exactly', async () => {
    renderForm(null);
    fireEvent.change(screen.getByLabelText('Nombre *'), { target: { value: 'Promo Test' } });
    fireEvent.change(screen.getByLabelText('Fecha Inicio'), { target: { value: '2025-01-15' } });
    fireEvent.change(screen.getByLabelText('Fecha Fin'), { target: { value: '2025-02-20' } });
    fireEvent.click(screen.getByRole('button', { name: /crear/i }));
    await waitFor(() => {
      expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
    });
    const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
    const whitelist = [
      'name',
      'type',
      // target_product_id is omitted when no product is selected ('' → omit),
      // same contract as target_category_id. When a product IS selected its
      // uuid is included; that case is covered by the product-selector tests.
      'buy_quantity',
      'get_quantity',
      'discount_value',
      'min_order_amount',
      'days_of_week',
      'start_time',
      'end_time',
      'start_date',
      'end_date',
      'priority',
      'is_stackable',
      // Issue #947: the cap of uses travels on every create (null =
      // ilimitado) — the field is nullable in CreatePromotionDto.
      'max_uses',
      // Issue #1136 (S8): the cap window travels on every create too
      // (null = acumulado) — nullable in CreatePromotionDto.
      'max_uses_period',
      // The convenio scope. 'restriction_type' is always sent (the form's
      // default is 'global'); 'code' and 'target_customer_id' are omitted
      // when empty, exactly like target_product_id / target_category_id.
      'restriction_type',
    ].sort();
    expect(Object.keys(payload).sort()).toEqual(whitelist);
  });

  it('create payload leaves dates in the backend format (epoch ms numbers)', async () => {
    renderForm(null);
    fireEvent.change(screen.getByLabelText('Nombre *'), { target: { value: 'Promo Test' } });
    fireEvent.change(screen.getByLabelText('Fecha Inicio'), { target: { value: '2025-01-15' } });
    fireEvent.click(screen.getByRole('button', { name: /crear/i }));
    await waitFor(() => {
      expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
    });
    const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
    expect(payload.start_date).toBe(new Date(2025, 0, 15).getTime());
    expect(payload).not.toHaveProperty('end_date');
  });

  // R3-001 pin: in EDIT mode a cleared date must travel as an explicit
  // null on the update payload — the update is a partial patch, so an
  // omitted key would leave the stored date untouched and the operator's
  // clear would silently fail while the field's copy says empty is
  // allowed. (CREATE keeps omitting the key; see the create pins above.)
  it('update payload carries a cleared date as an explicit null, not an omitted key', async () => {
    const localStart = new Date(2025, 0, 15).getTime();
    const localEnd = new Date(2025, 1, 20).getTime();
    renderForm({ ...mockPromotion, start_date: localStart, end_date: localEnd });
    fireEvent.change(screen.getByLabelText('Fecha Inicio'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /actualizar/i }));
    await waitFor(() => {
      expect(mockUpdatePromotion.mutateAsync).toHaveBeenCalled();
    });
    const dto = mockUpdatePromotion.mutateAsync.mock.calls[0]![0].dto;
    expect(dto).toHaveProperty('start_date', null);
    // An untouched date keeps travelling as an epoch-ms number.
    expect(dto.end_date).toBe(localEnd);
  });

  // AP-10: a rejected create must surface the surface's own Spanish copy,
  // never the backend's raw property name.
  it('a rejected create shows Spanish copy, never a raw backend property name', async () => {
    mockCreatePromotion.mutateAsync.mockRejectedValueOnce({
      status: 400,
      responseBody: { message: ['property is_active should not exist'] },
      message: 'property is_active should not exist',
    });
    renderForm(null);
    fireEvent.change(screen.getByLabelText('Nombre *'), { target: { value: 'Promo Test' } });
    fireEvent.click(screen.getByRole('button', { name: /crear/i }));
    await waitFor(() => {
      expect(toast).toHaveBeenCalled();
    });
    const toastCall = (toast as any).mock.calls[0]![0];
    expect(toastCall.title).toBe('Error al guardar promoción');
    expect(toastCall.description).toMatch(/solicitud inv/i);
    expect(toastCall.description).not.toMatch(/is_active/);
  });
});

// T0.5'd: the category target is a picker over the synced catalog, not
  // free text, and the submit contract differs by mode: create omits ''
  // (global), update maps '' to an explicit null (clear to global).
  describe("target category picker (T0.5'd)", () => {
    const catBebidas = '11111111-1111-4111-8111-111111111111';
    const catPostres = '22222222-2222-4222-8222-222222222222';

    // A real submission needs only a name: the date inputs are optional and
    // a cleared date is valid ('' = no date bound), so nothing else must be
    // filled to reach the mutation.
    const fillRequiredFields = () => {
      fireEvent.change(screen.getByLabelText('Nombre *'), {
        target: { value: 'Promo Test' },
      });
    };

    it('reads the full category catalog including inactive rows', () => {
      renderForm(null);
      expect(useCatalogValues).toHaveBeenCalledWith('SALES_PRODUCT_CATEGORY', true);
    });

    it('renders a Global option plus every catalog category, with a suffix on inactive ones', () => {
      renderForm(null);
      expect(screen.getByRole('option', { name: 'Global (sin categoría)' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Bebidas' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Postres (inactiva)' })).toBeInTheDocument();
    });

    it('keeps an inactive stored target selectable when editing (no silent drop)', async () => {
      renderForm({ ...mockPromotion, target_category_id: catPostres });
      await waitFor(() => {
        const select = screen.getByLabelText('Categoría Objetivo (opcional)') as HTMLSelectElement;
        expect(select.value).toBe(catPostres);
      });
      expect(screen.getByRole('option', { name: 'Postres (inactiva)' })).toBeInTheDocument();
    });

    it('omits target_category_id on create when Global is selected', async () => {
      renderForm(null);
      fillRequiredFields();
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));
      await waitFor(() => {
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      expect(payload).not.toHaveProperty('target_category_id');
    });

    it('sends the selected uuid unchanged on create', async () => {
      renderForm(null);
      fillRequiredFields();
      fireEvent.change(screen.getByLabelText('Categoría Objetivo (opcional)'), {
        target: { value: catBebidas },
      });
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));
      await waitFor(() => {
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      expect(payload.target_category_id).toBe(catBebidas);
    });

    it('maps an empty selection to an explicit null on update (clear to global)', async () => {
      renderForm({ ...mockPromotion, target_category_id: catBebidas });
      fireEvent.change(screen.getByLabelText('Categoría Objetivo (opcional)'), {
        target: { value: '' },
      });
      fireEvent.click(screen.getByRole('button', { name: /actualizar/i }));
      await waitFor(() => {
        expect(mockUpdatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const dto = mockUpdatePromotion.mutateAsync.mock.calls[0]![0].dto;
      expect(dto.target_category_id).toBeNull();
    });

    it('sends an untouched selected id unchanged on update', async () => {
      renderForm({ ...mockPromotion, target_category_id: catBebidas });
      fireEvent.click(screen.getByRole('button', { name: /actualizar/i }));
      await waitFor(() => {
        expect(mockUpdatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const dto = mockUpdatePromotion.mutateAsync.mock.calls[0]![0].dto;
      expect(dto.target_category_id).toBe(catBebidas);
    });
  });

  // §17.6 slice S4: the product target is a governed selector with flexible
  // textual search, never a free-text identifier input.
  describe('target product selector (§17.6, no-uuid-inputs S4)', () => {
    const cafeDeOllaId = '44444444-4444-4444-8444-444444444444';

    const fillName = () => {
      fireEvent.change(screen.getByLabelText('Nombre *'), {
        target: { value: 'Promo Test' },
      });
    };

    it('no longer renders a free-text identifier input for the product target', () => {
      renderForm(null);
      // The old violation's exact shape: an Input registered as
      // target_product_id with "ID del producto" copy. Neither may exist.
      expect(document.querySelector('#target_product_id')).toBeNull();
      expect(
        screen.queryByPlaceholderText('ID del producto'),
      ).toBeNull();
      expect(
        screen.queryByLabelText('ID de producto'),
      ).toBeNull();
      // The replacement exists: a search affordance, not an id field.
      expect(
        screen.getByRole('combobox', {
          name: 'Producto Objetivo (opcional)',
        }),
      ).toBeInTheDocument();
    });

    it('the operator\u2019s search text goes to the query hook verbatim (flexible search lives in the hook, not the form)', () => {
      renderForm(null);
      fireEvent.change(
        screen.getByRole('combobox', {
          name: 'Producto Objetivo (opcional)',
        }),
        { target: { value: '  café  ' } },
      );
      expect(useProductSearch).toHaveBeenCalledWith('  café  ');
    });

    it('renders a case/accent/partial match (never an exact id or exact name) and selecting it sends the ID in the create payload', async () => {
      renderForm(null);
      fillName();
      // 'café' matched «Café de Olla» — not an exact name, not an id.
      fireEvent.click(
        screen.getByRole('option', { name: /Café de Olla/ }),
      );
      // The operator sees the human label of the selection...
      expect(screen.getByText(/Seleccionado:/)).toHaveTextContent(
        'Seleccionado: Café de Olla',
      );
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));
      await waitFor(() => {
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      // ...while the payload carries the ID, exactly as before S4.
      expect(payload.target_product_id).toBe(cafeDeOllaId);
    });

    it('edit mode shows the stored product\u2019s human label (via useProductById) and the stored id travels unchanged', async () => {
      (useProductById as any).mockReturnValue({
        data: { id: mockPromotion.target_product_id, name: 'Café de Olla' },
      });
      renderForm(mockPromotion);
      await waitFor(() => {
        expect(screen.getByText(/Seleccionado:/)).toHaveTextContent(
          'Seleccionado: Café de Olla',
        );
      });
      fireEvent.click(screen.getByRole('button', { name: /actualizar/i }));
      await waitFor(() => {
        expect(mockUpdatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const dto = mockUpdatePromotion.mutateAsync.mock.calls[0]![0].dto;
      expect(dto.target_product_id).toBe(mockPromotion.target_product_id);
    });

    it('clearing the selection with Quitar submits without a product target', async () => {
      renderForm(mockPromotion);
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Quitar/ })).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /Quitar/ }));
      fireEvent.change(screen.getByLabelText('Nombre *'), {
        target: { value: 'Promo Test' },
      });
      fireEvent.click(screen.getByRole('button', { name: /actualizar/i }));
      await waitFor(() => {
        expect(mockUpdatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const dto = mockUpdatePromotion.mutateAsync.mock.calls[0]![0].dto;
      // Bug fix: clearing the product selection sends undefined (key omitted),
      // not '' — same contract as target_category_id cleared to global.
      // Sending '' would store a blank string in PostgreSQL and break the POS
      // engine's isGlobal check ('' != null).
      expect(dto.target_product_id).toBeUndefined();
    });

    it('the schema rejects free text for target_product_id, like the category field does', () => {
      const result = promotionFormSchema.safeParse({
        name: 'Promo',
        type: 'comboPackage',
        target_product_id: 'Café de Olla',
      });
      expect(result.success).toBe(false);
    });
  });

  // Issue #947: the cap of uses (max_uses) — nullable (vacío = ilimitado),
  // integer >= 1, travelling on the typed create/update payloads.
  describe('max_uses field (issue #947)', () => {
    const fillName = () => {
      fireEvent.change(screen.getByLabelText('Nombre *'), {
        target: { value: 'Promo Test' },
      });
    };

    it('renders the numeric field with the vacío = ilimitado help text', () => {
      renderForm(null);

      expect(screen.getByLabelText('Máximo de Usos (opcional)')).toBeInTheDocument();
      expect(
        screen.getByText(/Vacío = ilimitado/),
      ).toBeInTheDocument();
    });

    it('submitting 50 sends max_uses: 50 through the typed create payload', async () => {
      renderForm(null);
      fillName();
      fireEvent.change(screen.getByLabelText('Máximo de Usos (opcional)'), {
        target: { value: '50' },
      });
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));
      await waitFor(() => {
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      expect(payload.max_uses).toBe(50);
    });

    it('leaving it empty sends max_uses: null (unlimited), never 0 or NaN', async () => {
      renderForm(null);
      fillName();
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));
      await waitFor(() => {
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      expect(payload.max_uses).toBe(null);
    });

    it('0 and a negative cap show the validation error and never call the API', async () => {
      renderForm(null);
      fillName();
      const input = screen.getByLabelText('Máximo de Usos (opcional)');

      fireEvent.change(input, { target: { value: '0' } });
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));
      await waitFor(() => {
        expect(
          screen.getByText('El máximo de usos debe ser al menos 1'),
        ).toBeInTheDocument();
      });
      expect(mockCreatePromotion.mutateAsync).not.toHaveBeenCalled();

      fireEvent.change(input, { target: { value: '-5' } });
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));
      await waitFor(() => {
        expect(
          screen.getByText('El máximo de usos debe ser al menos 1'),
        ).toBeInTheDocument();
      });
      expect(mockCreatePromotion.mutateAsync).not.toHaveBeenCalled();
    });

    it('editing an existing promotion shows the consumption hint (used_count de max_uses)', () => {
      renderForm({
        ...mockPromotion,
        used_count: 12,
        max_uses: 50,
      });

      expect(
        screen.getByText('Usos registrados: 12 de 50'),
      ).toBeInTheDocument();
    });

    it('editing an existing promotion without a cap shows its use count with the sin-tope note', () => {
      renderForm({
        ...mockPromotion,
        used_count: 7,
        max_uses: null,
      });

      expect(
        screen.getByText('Usos registrados: 7 (sin tope)'),
      ).toBeInTheDocument();
    });

    it('the consumption hint does not render when there is no consumption data', () => {
      renderForm({ ...mockPromotion, used_count: undefined, max_uses: 50 });

      expect(screen.queryByText(/Usos registrados/)).not.toBeInTheDocument();
    });
  });
});
// ---------------------------------------------------------------------------
// Issue #1136 (S8): the usage-cap window — max_uses_period. The form carries
// the UI value ('none' = acumulado); the wire receives 'day'/'month' or a
// real JSON null, and ANY other value is rejected by the strict zod enum
// before it can leave the form (the backend's @IsIn would 400 it).
// ---------------------------------------------------------------------------
describe('max_uses_period — ventana del cupo (issue #1136, S8)', () => {
  const base = { name: 'Promo', type: 'percentageDiscount', discount_value: 20 };

  describe('schema (zod estricto)', () => {
    it('absent defaults to none (acumulado, sin período)', () => {
      const result = promotionFormSchema.safeParse(base);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.max_uses_period).toBe('none');
      }
    });

    it('accepts the three form values', () => {
      for (const value of ['none', 'day', 'month'] as const) {
        const result = promotionFormSchema.safeParse({ ...base, max_uses_period: value });
        expect(result.success, `value=${value}`).toBe(true);
        if (result.success) {
          expect(result.data.max_uses_period).toBe(value);
        }
      }
    });

    it('rejects any value outside day/month/none with a Spanish message', () => {
      for (const invalid of ['weekly', 'YEAR', '', ' mes ', null]) {
        const result = promotionFormSchema.safeParse({ ...base, max_uses_period: invalid });
        expect(result.success, `invalid=${String(invalid)}`).toBe(false);
        if (!result.success) {
          const fieldError = result.error.issues.find(
            (issue) => issue.path[0] === 'max_uses_period',
          );
          expect(fieldError).toBeDefined();
          expect(fieldError!.message).toMatch(/ventana de cupo/i);
        }
      }
    });

    it('maxUsesPeriodFormValueToDto: none -> null (acumulado, D3), day/month unchanged', () => {
      expect(maxUsesPeriodFormValueToDto('none')).toBe(null);
      expect(maxUsesPeriodFormValueToDto('day')).toBe('day');
      expect(maxUsesPeriodFormValueToDto('month')).toBe('month');
    });

    it('maxUsesPeriodDtoToFormValue: null/undefined/unknown -> none', () => {
      expect(maxUsesPeriodDtoToFormValue(null)).toBe('none');
      expect(maxUsesPeriodDtoToFormValue(undefined)).toBe('none');
      expect(maxUsesPeriodDtoToFormValue('weekly')).toBe('none');
      expect(maxUsesPeriodDtoToFormValue('day')).toBe('day');
      expect(maxUsesPeriodDtoToFormValue('month')).toBe('month');
    });
  });

  describe('campo de la ventana en el formulario', () => {
    const mockCreatePromotion = { mutateAsync: vi.fn() };
    const mockUpdatePromotion = { mutateAsync: vi.fn() };

    const fillName = () => {
      fireEvent.change(screen.getByLabelText('Nombre *'), {
        target: { value: 'Promo Ventana' },
      });
    };

    beforeEach(() => {
      vi.clearAllMocks();
      (useCreatePromotion as any).mockReturnValue(mockCreatePromotion);
      (useUpdatePromotion as any).mockReturnValue(mockUpdatePromotion);
      (useCatalogValues as any).mockReturnValue({ data: mockCatalogCategories });
      (useProductSearch as any).mockReturnValue({ data: { data: [], total: 0 } });
      (useProductById as any).mockReturnValue({ data: undefined });
      (useCustomerSearch as any).mockReturnValue({ data: { data: [], total: 0 } });
      (useCustomerById as any).mockReturnValue({ data: undefined });
      (toast as any).mockImplementation(vi.fn());
      (useQuery as any).mockReturnValue(undefined);
    });

    it('renders the window select with its visible help line (acumulado por defecto)', () => {
      renderForm(null);

      expect(screen.getByRole('combobox', { name: 'Ventana del Cupo' })).toBeInTheDocument();
      expect(screen.getByText(/El tope cuenta TODOS los usos históricos/)).toBeInTheDocument();
    });

    it('the help line follows the selected window (Por mes)', async () => {
      renderForm(null);

      fireEvent.click(screen.getByRole('combobox', { name: 'Ventana del Cupo' }));
      fireEvent.click(screen.getByRole('option', { name: 'Por mes' }));

      await waitFor(() => {
        expect(screen.getByText(/El tope cuenta los usos del mes en curso/)).toBeInTheDocument();
      });
    });

    it('creating with Por mes submits max_uses_period: "month" and the cap', async () => {
      renderForm(null);
      fillName();

      fireEvent.change(screen.getByLabelText('Máximo de Usos (opcional)'), {
        target: { value: '50' },
      });
      fireEvent.click(screen.getByRole('combobox', { name: 'Ventana del Cupo' }));
      fireEvent.click(screen.getByRole('option', { name: 'Por mes' }));
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));

      await waitFor(() => {
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      expect(payload.max_uses).toBe(50);
      expect(payload.max_uses_period).toBe('month');
    });

    it('creating with Por día submits max_uses_period: "day"', async () => {
      renderForm(null);
      fillName();

      fireEvent.click(screen.getByRole('combobox', { name: 'Ventana del Cupo' }));
      fireEvent.click(screen.getByRole('option', { name: 'Por día' }));
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));

      await waitFor(() => {
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      expect(payload.max_uses_period).toBe('day');
    });

    it('leaving the default submits max_uses_period: null (acumulado, D3)', async () => {
      renderForm(null);
      fillName();
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));

      await waitFor(() => {
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalled();
      });
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      expect(payload.max_uses_period).toBe(null);
    });

    it('editing a persisted promotion with a monthly window shows Por mes selected', () => {
      renderForm({
        ...mockPromotion,
        max_uses: 50,
        max_uses_period: 'month',
        max_uses_window_started_at: new Date().toISOString(),
      });

      const trigger = screen.getByRole('combobox', { name: 'Ventana del Cupo' });
      expect(trigger).toHaveTextContent('Por mes');
      expect(screen.getByText(/El tope cuenta los usos del mes en curso/)).toBeInTheDocument();
    });

    it('editing a persisted promotion without a window shows Acumulado (sin período)', () => {
      renderForm({ ...mockPromotion, max_uses_period: null });

      const trigger = screen.getByRole('combobox', { name: 'Ventana del Cupo' });
      expect(trigger).toHaveTextContent('Acumulado (sin período)');
    });

    it('an unexpected wire value reads as acumulado, never enters the form', () => {
      renderForm({ ...mockPromotion, max_uses_period: 'weekly' as any });

      const trigger = screen.getByRole('combobox', { name: 'Ventana del Cupo' });
      expect(trigger).toHaveTextContent('Acumulado (sin período)');
    });
  });

  describe('prefill contract (#952)', () => {
    const mockCreatePromotion = { mutateAsync: vi.fn() };
    const mockUpdatePromotion = { mutateAsync: vi.fn() };

    beforeEach(() => {
      vi.clearAllMocks();
      (useCreatePromotion as any).mockReturnValue(mockCreatePromotion);
      (useUpdatePromotion as any).mockReturnValue(mockUpdatePromotion);
      (useCatalogValues as any).mockReturnValue({ data: mockCatalogCategories });
      (useProductSearch as any).mockReturnValue({ data: { data: [], total: 0 } });
      (useProductById as any).mockReturnValue({ data: undefined });
      (useCustomerSearch as any).mockReturnValue({ data: { data: [], total: 0 } });
      (useCustomerById as any).mockReturnValue({
        data: { id: '11111111-1111-4111-8111-111111111111', name: 'Empresa Convenio' },
      });
      (toast as any).mockImplementation(vi.fn());
      (useQuery as any).mockReturnValue(undefined);
    });

    it('prefill only opens CREATE mode and submits create with prefill fields', async () => {
      renderForm(null, {
        type: PromotionType.CONVENIO,
        target_customer_id: '11111111-1111-4111-8111-111111111111',
        restriction_type: 'customer',
        name: 'Convenio Empresa Probe',
        priority: 10,
        is_stackable: true,
        discount_value: 12,
        is_active: true,
      });

      expect(screen.getByRole('button', { name: /crear/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /actualizar/i })).not.toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByLabelText('Nombre *')).toHaveValue('Convenio Empresa Probe'),
      );
      await waitFor(() =>
        expect(document.querySelector('#discount_value')).toHaveValue(12),
      );
      fireEvent.change(document.querySelector('#code')!, {
        target: { value: 'PROBE-952' },
      });
      fireEvent.click(screen.getByRole('button', { name: /crear/i }));

      await waitFor(() =>
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalledTimes(1),
      );
      expect(mockUpdatePromotion.mutateAsync).not.toHaveBeenCalled();
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      expect(payload).toMatchObject({
        type: PromotionType.CONVENIO,
        name: 'Convenio Empresa Probe',
        discount_value: 12,
        priority: 10,
        target_customer_id: '11111111-1111-4111-8111-111111111111',
        restriction_type: 'customer',
        code: 'PROBE-952',
      });
    });

    it('initialData takes precedence over prefill and stays in EDIT mode', async () => {
      renderForm(mockPromotion, {
        type: PromotionType.CONVENIO,
        target_customer_id: '11111111-1111-4111-8111-111111111111',
        restriction_type: 'customer',
        name: 'Prefill Must Not Win',
        discount_value: 99,
        is_active: true,
      });

      await waitFor(() =>
        expect(screen.getByLabelText('Nombre *')).toHaveValue('Test Promotion'),
      );
      expect(screen.getByRole('button', { name: /actualizar/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /crear/i })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /actualizar/i }));

      await waitFor(() =>
        expect(mockUpdatePromotion.mutateAsync).toHaveBeenCalledTimes(1),
      );
      expect(mockCreatePromotion.mutateAsync).not.toHaveBeenCalled();
      const call = mockUpdatePromotion.mutateAsync.mock.calls[0]![0];
      expect(call.id).toBe('promo-1');
      expect(call.dto).toMatchObject({
        name: 'Test Promotion',
        type: PromotionType.BUY_X_GET_Y_FREE,
      });
    });
  });
});
