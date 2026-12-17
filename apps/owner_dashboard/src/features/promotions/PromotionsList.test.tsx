import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { PromotionsList } from './PromotionsList';
import { PromotionType, type Promotion } from '@/types/promotions';
import {
  usePromotions,
  useTogglePromotion,
  useDeletePromotion,
  useCreatePromotion,
  useUpdatePromotion,
  useRenewPromotionWindow,
  usePromotionUsage,
} from '@/hooks/use-promotions';
import { useCatalogValues } from '@/features/catalog/use-catalog';
import {
  useProductById,
  useProductSearch,
} from '@/features/catalog/use-product-search';
import {
  useCustomerSearch,
  useCustomerById,
} from '@/features/customers/use-customer-search';
import { toast } from '@/hooks/use-toast';

vi.mock('@/hooks/use-promotions');
vi.mock('@/hooks/use-toast');
vi.mock('@/features/catalog/use-catalog');
vi.mock('@/features/customers/use-customer-search', () => ({
  useCustomerSearch: vi.fn(),
  useCustomerById: vi.fn(),
}));
// Stable search-params object per test: without a real Router the fallback
// builds a NEW URLSearchParams each render, which re-fires the prefill effect
// forever (setSearchParams is a no-op there).
const searchParamsHolder = vi.hoisted(() => ({
  params: new URLSearchParams(),
  setParams: vi.fn(),
}));
vi.mock('@/lib/safe-search-params', () => ({
  useSafeSearchParams: () => [searchParamsHolder.params, searchParamsHolder.setParams],
}));
// §17.6 display side: the list resolves a stored target_product_id through
// the same S3 hook the selector uses (useProductById), so it must be mocked
// here like every other query the component consumes.
vi.mock('@/features/catalog/use-product-search', () => ({
  useProductById: vi.fn(),
  useProductSearch: vi.fn(),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  useQueryClient: vi.fn(),
  QueryClient: vi.fn(),
  QueryClientProvider: ({ children }: { children: React.ReactNode }) => children,
}));

const mockPromotions: Promotion[] = [
  {
    id: 'promo-1',
    tenant_id: 'tenant-A',
    name: 'Happy Hour 2x1',
    type: PromotionType.BUY_X_GET_Y_FREE,
    target_product_id: 'prod-beer',
    target_category_id: null,
    buy_quantity: 1,
    get_quantity: 1,
    discount_value: 0,
    min_order_amount: 0,
    days_of_week: ['5', '6'],
    start_time: '18:00',
    end_time: '21:00',
    start_date: null,
    end_date: null,
    priority: 10,
    is_stackable: true,
    is_active: true,
    // Issue #1136: the cap/window fields the backend now exposes.
    used_count: 12,
    max_uses: null,
    max_uses_period: null,
    max_uses_window_started_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'promo-2',
    tenant_id: 'tenant-A',
    name: 'Descuento 15% Lunes',
    type: PromotionType.PERCENTAGE_DISCOUNT,
    target_product_id: null,
    target_category_id: 'cat-pizza',
    buy_quantity: 0,
    get_quantity: 0,
    discount_value: 15,
    min_order_amount: 100,
    days_of_week: ['1'],
    start_time: '12:00',
    end_time: '16:00',
    start_date: null,
    end_date: null,
    priority: 5,
    is_stackable: false,
    is_active: false,
    used_count: 12,
    max_uses: 50,
    max_uses_period: 'month' as const,
    max_uses_window_started_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const mockCatalogCategories = [
  {
    id: 'cat-pizza',
    tenant_id: 'tenant-A',
    catalog_type: 'SALES_PRODUCT_CATEGORY',
    code: 'PIZZA',
    name: 'Pizzas',
    is_active: true,
    sort_order: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'cat-drinks',
    tenant_id: 'tenant-A',
    catalog_type: 'SALES_PRODUCT_CATEGORY',
    code: 'DRINKS',
    name: 'Bebidas',
    is_active: false,
    sort_order: 2,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

describe('PromotionsList', () => {
  const mockTogglePromotion = { mutateAsync: vi.fn() };
  const mockDeletePromotion = { mutateAsync: vi.fn() };
  const mockCreatePromotion = { mutateAsync: vi.fn() };
  const mockUpdatePromotion = { mutateAsync: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    searchParamsHolder.params = new URLSearchParams();
    (usePromotions as any).mockReturnValue({
      data: mockPromotions,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    (useTogglePromotion as any).mockReturnValue(mockTogglePromotion);
    (useDeletePromotion as any).mockReturnValue(mockDeletePromotion);
    // Issue #1136 (S9/S10): the cap actions are part of every render now —
    // default to an idle renew mutation and a usage query that never loads
    // (no dialog open) so the pre-existing tests keep their baseline.
    (useRenewPromotionWindow as any).mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    });
    (usePromotionUsage as any).mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      isRefetching: false,
    });
    (useCreatePromotion as any).mockReturnValue(mockCreatePromotion);
    (useUpdatePromotion as any).mockReturnValue(mockUpdatePromotion);
    (useCatalogValues as any).mockReturnValue({ data: mockCatalogCategories });
    (useProductById as any).mockReturnValue({
      data: { id: 'prod-beer', name: 'Cerveza Victoria' },
    });
    (useProductSearch as any).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    (useCustomerSearch as any).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    (useCustomerById as any).mockReturnValue({
      data: { id: '11111111-1111-4111-8111-111111111111', name: 'Empresa Convenio' },
    });
    (toast as any).mockImplementation(vi.fn());
  });

  it('renders promotions table with data', () => {    render(<PromotionsList />);
    
    expect(screen.getByText('Promociones')).toBeInTheDocument();
    expect(screen.getByText('Happy Hour 2x1')).toBeInTheDocument();
    expect(screen.getByText('Descuento 15% Lunes')).toBeInTheDocument();
  });

  it('shows promotion type badges correctly', () => {
    render(<PromotionsList />);
    
    expect(screen.getByText('Compra X Llévate Y')).toBeInTheDocument();
    expect(screen.getByText('Descuento Porcentaje')).toBeInTheDocument();
  });

  it('shows active/inactive switch state', () => {
    render(<PromotionsList />);
    
    const switches = screen.getAllByRole('switch');
    expect(switches[0]).toBeChecked();
    expect(switches[1]).not.toBeChecked();
  });

  it('filters by search query', () => {
    render(<PromotionsList />);
    
    const searchInput = screen.getByPlaceholderText('Buscar por nombre o ID...');
    fireEvent.change(searchInput, { target: { value: 'Happy' } });
    
    expect(screen.getByText('Happy Hour 2x1')).toBeInTheDocument();
    expect(screen.queryByText('Descuento 15% Lunes')).not.toBeInTheDocument();
  });

  it.skip('filters by type', async () => {
    render(<PromotionsList />);
    
    const typeSelect = screen.getByRole('combobox', { name: /tipo/i });
    fireEvent.click(typeSelect);
    const options = screen.getAllByText('Compra X Llévate Y');
    expect(options.length).toBeGreaterThan(0);
    fireEvent.click(options[0]!);
    
    await waitFor(() => {
      expect(screen.getByText('Happy Hour 2x1')).toBeInTheDocument();
      expect(screen.queryByText('Descuento 15% Lunes')).not.toBeInTheDocument();
    });
  });

  it('filters by status', async () => {
    render(<PromotionsList />);
    
    const statusSelect = screen.getByRole('combobox', { name: /estado/i });
    fireEvent.click(statusSelect);
    fireEvent.click(screen.getByText('Activas'));
    
    await waitFor(() => {
      expect(screen.getByText('Happy Hour 2x1')).toBeInTheDocument();
      expect(screen.queryByText('Descuento 15% Lunes')).not.toBeInTheDocument();
    });
  });

  it.skip('opens edit form when edit button clicked', async () => {
    render(<PromotionsList />);
    
    const editButtons = screen.getAllByRole('button', { name: /editar promocion/i });
    expect(editButtons[0]).toBeInTheDocument();
    fireEvent.click(editButtons[0]!);
    
    await waitFor(() => {
      expect(screen.getByText('Editar Promoción')).toBeInTheDocument();
    });
  });

  it('toggles promotion status', async () => {
    render(<PromotionsList />);
    
    const switches = screen.getAllByRole('switch');
    expect(switches[1]).toBeInTheDocument();
    fireEvent.click(switches[1]!);
    
    await waitFor(() => {
      expect(mockTogglePromotion.mutateAsync).toHaveBeenCalledWith({
        id: 'promo-2',
        isActive: true,
      });
    });
  });

  it.skip('deletes promotion on confirmation', async () => {
    render(<PromotionsList />);
    
    const deleteButtons = screen.getAllByRole('button', { name: /eliminar promocion/i });
    expect(deleteButtons[0]).toBeInTheDocument();
    fireEvent.click(deleteButtons[0]!);
    
    // Mock window.confirm
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    
    await waitFor(() => {
      expect(mockDeletePromotion.mutateAsync).toHaveBeenCalledWith('promo-1');
    });
  });

  it('shows empty state when no promotions', () => {
    (usePromotions as any).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    
    render(<PromotionsList />);
    
    expect(screen.getByText('No se encontraron promociones')).toBeInTheDocument();
  });

  it('shows loading state', () => {
    (usePromotions as any).mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      refetch: vi.fn(),
    });
    
    render(<PromotionsList />);
    
    expect(screen.getByRole('status', { name: /cargando promociones/i })).toBeInTheDocument();
  });

  it('shows error state', () => {
    (usePromotions as any).mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('Failed to fetch'),
      refetch: vi.fn(),
    });
    
    render(<PromotionsList />);
    
    expect(screen.getByText(/error al cargar promociones/i)).toBeInTheDocument();
  });

  // §17.6 display side: a stored target_product_id is a foreign key the
  // operator cannot read. The list must show the product NAME resolved via
  // useProductById (the same hook the selector uses), never the raw stored
  // uuid, in both the table and the detail dialog; an id the query cannot
  // resolve falls back to the short-id display, like the category target.
  describe('target product display (§17.6)', () => {
    it('resolves a known product id to its name', () => {
      render(<PromotionsList />);
      expect(screen.getByText('Producto: Cerveza Victoria')).toBeInTheDocument();
      expect(screen.queryByText('Producto: prod-beer')).not.toBeInTheDocument();
    });

    it('falls back to a short id display for an id the query cannot resolve', () => {
      (useProductById as any).mockReturnValue({ data: undefined });
      render(<PromotionsList />);
      expect(screen.getByText('Producto: …rod-beer')).toBeInTheDocument();
      expect(screen.queryByText('Producto: prod-beer')).not.toBeInTheDocument();
    });

    it('resolves the product name in the detail dialog too', () => {
      render(<PromotionsList />);
      fireEvent.click(screen.getAllByRole('button', { name: 'Ver detalles' })[0]!);
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Producto: Cerveza Victoria')).toBeInTheDocument();
      expect(within(dialog).queryByText('prod-beer')).not.toBeInTheDocument();
    });
  });

  // T0.5'd: target_category_id is a uuid; the list must show the category
  // NAME from the synced catalog (including inactive rows), never a bare
  // uuid, and never "Global" for a non-null id.
  describe('target category display (T0.5\'d)', () => {
    it('reads the full category catalog including inactive rows', () => {
      render(<PromotionsList />);
      expect(useCatalogValues).toHaveBeenCalledWith('SALES_PRODUCT_CATEGORY', true);
    });

    it('resolves a known category id to its name', () => {
      render(<PromotionsList />);
      expect(screen.getByText('Categoría: Pizzas')).toBeInTheDocument();
      expect(screen.queryByText('Categoría: cat-pizza')).not.toBeInTheDocument();
    });

    it('falls back to a short id display for an id missing from the catalog', () => {
      (usePromotions as any).mockReturnValue({
        data: [
          {
            ...mockPromotions[1],
            id: 'promo-x',
            target_category_id: 'aaaaaaaa-bbbb-cccc-dddd-1234567890ab',
          },
        ],
        isLoading: false,
        error: null,
        refetch: vi.fn(),
      });
      render(<PromotionsList />);
      expect(screen.getByText('Categoría: …567890ab')).toBeInTheDocument();
      expect(screen.queryByText('Categoría: aaaaaaaa-bbbb-cccc-dddd-1234567890ab')).not.toBeInTheDocument();
      expect(screen.queryByText('Global')).not.toBeInTheDocument();
    });

    it('resolves the category name in the detail dialog too', () => {
      render(<PromotionsList />);
      fireEvent.click(screen.getAllByRole('button', { name: 'Ver detalles' })[1]!);
      expect(screen.getByText('Pizzas')).toBeInTheDocument();
      expect(screen.queryByText('cat-pizza')).not.toBeInTheDocument();
    });
  });

  // ---------------------------------------------------------------------
  // Issue #1136 (S9/S10, T6): consumo vs cupo, renovación auditable con
  // confirmación y reporte de canjes contra el endpoint real.
  // ---------------------------------------------------------------------
  describe('cupo de usos, renovación y reporte (issue #1136)', () => {
    const mockRenewPromotionWindow = { mutateAsync: vi.fn(), isPending: false };
    const usageReport = {
      promotion: {
        id: 'promo-2',
        name: 'Descuento 15% Lunes',
        max_uses: 50,
        max_uses_period: 'month' as const,
        max_uses_window_started_at: new Date().toISOString(),
        used_count: 12,
      },
      window: { period: 'month' as const, started_at: new Date().toISOString() },
      consumption: {
        current_window_redemptions: 12,
        max_uses: 50,
        remaining: 38,
        used_count: 12,
      },
      total_redemptions: 12,
      buckets: [{ period_start: '2026-12', count: 12 }],
      redemptions: [
        {
          invoice_id: 'inv-1',
          invoice_number: 'FACT-0000042',
          redeemed_at: new Date().toISOString(),
          source_device_id: 'POS-01',
          source_sequence: 7,
        },
      ],
    };

    beforeEach(() => {
      (useRenewPromotionWindow as any).mockReturnValue(mockRenewPromotionWindow);
      (usePromotionUsage as any).mockReturnValue({
        data: usageReport,
        isLoading: false,
        error: null,
        refetch: vi.fn(),
        isRefetching: false,
      });
      mockRenewPromotionWindow.mutateAsync.mockReset();
    });

    it('shows the consumption-vs-cap label per period mode', () => {
      render(<PromotionsList />);

      // promo-2: capped 50, monthly window, 12 used.
      expect(screen.getByText('12 / 50 este mes')).toBeInTheDocument();
      // promo-1: unlimited.
      expect(screen.getByText('12 / ∞')).toBeInTheDocument();
    });

    it('shows the accumulated label when the cap has no window', () => {
      (usePromotions as any).mockReturnValue({
        data: [
          { ...mockPromotions[1], max_uses_period: null, max_uses_window_started_at: null },
        ],
        isLoading: false,
        error: null,
        refetch: vi.fn(),
      });
      render(<PromotionsList />);

      expect(screen.getByText('12 / 50')).toBeInTheDocument();
      expect(screen.queryByText('12 / 50 este mes')).not.toBeInTheDocument();
    });

    it('offers the renew action only for capped promotions (coherent with the state)', () => {
      render(<PromotionsList />);

      expect(screen.getAllByRole('button', { name: 'Renovar cupo' })).toHaveLength(1);
    });

    it('renewing asks for explicit confirmation before hitting the backend', async () => {
      mockRenewPromotionWindow.mutateAsync.mockResolvedValue({});
      render(<PromotionsList />);

      fireEvent.click(screen.getByRole('button', { name: 'Renovar cupo' }));
      // Nothing has been sent yet: the confirm dialog is up.
      expect(mockRenewPromotionWindow.mutateAsync).not.toHaveBeenCalled();
      const dialog = screen.getByRole('dialog');
      expect(
        within(dialog).getByText(/Renovar cupo de usos/),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText(/registrada en la auditoría/),
      ).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /renovar cupo/i }));
      await waitFor(() => {
        expect(mockRenewPromotionWindow.mutateAsync).toHaveBeenCalledWith('promo-2');
      });
    });

    it('a failed renewal shows the error toast and keeps the dialog usable', async () => {
      mockRenewPromotionWindow.mutateAsync.mockRejectedValue(new Error('boom'));
      render(<PromotionsList />);

      fireEvent.click(screen.getByRole('button', { name: 'Renovar cupo' }));
      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: /renovar cupo/i }));

      await waitFor(() => {
        expect(mockRenewPromotionWindow.mutateAsync).toHaveBeenCalled();
      });
      await waitFor(() => {
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'Error al renovar el cupo' }),
        );
      });
    });

    it('the report dialog queries the usage endpoint and renders consumption, buckets and sales', async () => {
      render(<PromotionsList />);

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Ver reporte de canjes' })[1]!,
      );
      await waitFor(() => {
        expect(usePromotionUsage).toHaveBeenCalledWith(
          'promo-2',
          expect.objectContaining({ groupBy: 'month' }),
        );
      });

      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByTestId('usage-consumption')).toHaveTextContent('12 / 50 este mes');
      expect(within(dialog).getByTestId('usage-remaining')).toHaveTextContent('Quedan 38 canjes');
      expect(within(dialog).getByText('Total histórico de canjes: 12')).toBeInTheDocument();
      expect(within(dialog).getByText('2026-12')).toBeInTheDocument();
      expect(within(dialog).getByText('FACT-0000042')).toBeInTheDocument();
      expect(within(dialog).getByText('POS-01')).toBeInTheDocument();
    });

    it('the report dialog shows the empty state when nothing has been redeemed', async () => {
      (usePromotionUsage as any).mockReturnValue({
        data: {
          ...usageReport,
          total_redemptions: 0,
          consumption: { ...usageReport.consumption, current_window_redemptions: 0, remaining: 50, used_count: 0 },
          buckets: [],
          redemptions: [],
        },
        isLoading: false,
        error: null,
        refetch: vi.fn(),
        isRefetching: false,
      });
      render(<PromotionsList />);

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Ver reporte de canjes' })[0]!,
      );

      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByTestId('usage-buckets-empty')).toBeInTheDocument();
      expect(within(dialog).getByTestId('usage-redemptions-empty')).toBeInTheDocument();
    });

    it('the report dialog shows its error state with a retry action', async () => {
      (usePromotionUsage as any).mockReturnValue({
        data: undefined,
        isLoading: false,
        error: new Error('network down'),
        refetch: vi.fn(),
        isRefetching: false,
      });
      render(<PromotionsList />);

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Ver reporte de canjes' })[1]!,
      );

      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText(/Error al cargar el reporte: network down/)).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    });
  });

  describe('contextual convenio prefill (new=convenio)', () => {
    it('opens in CREATE mode prefilled and submits a create — never an update of a synthetic row', async () => {
      searchParamsHolder.params = new URLSearchParams(
        'new=convenio&customerId=11111111-1111-4111-8111-111111111111&customerName=Empresa%20Convenio',
      );
      render(<PromotionsList />);

      expect(
        screen.getByRole('heading', { name: 'Nueva Promoción' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Editar Promoción' }),
      ).not.toBeInTheDocument();

      const nameInput = document.querySelector('#name') as HTMLInputElement;
      await waitFor(() =>
        expect(nameInput?.value).toBe('Convenio Empresa Convenio'),
      );

      fireEvent.change(document.querySelector('#code')!, {
        target: { value: 'CONV-PREFILL-1' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
      await waitFor(() =>
        expect(mockCreatePromotion.mutateAsync).toHaveBeenCalledTimes(1),
      );
      expect(mockUpdatePromotion.mutateAsync).not.toHaveBeenCalled();
      const payload = mockCreatePromotion.mutateAsync.mock.calls[0]![0];
      expect(payload.type).toBe(PromotionType.CONVENIO);
      expect(payload.target_customer_id).toBe('11111111-1111-4111-8111-111111111111');
      expect(payload.restriction_type).toBe('customer');
      expect(payload.code).toBe('CONV-PREFILL-1');
    });
  });
});