import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConvenioReportTable } from '@/features/customers/convenio-report-table';
import {
  fetchConvenioReport,
  useConvenioReport,
  type ConvenioReport,
  type ConvenioReportRow,
} from '@/features/customers/corporate-metrics-api';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), getBlob: vi.fn() },
}));

vi.mock('@/lib/tenant', () => ({
  useTenantId: () => 'tenant-test-1',
}));

function row(overrides: Partial<ConvenioReportRow> & { id: string }): ConvenioReportRow {
  const { id, ...rest } = overrides;
  return {
    promotionId: id,
    promotionCode: `CONV-${id}`,
    promotionName: `Convenio ${id}`,
    customerId: `cust-${id}`,
    customerName: `Empresa ${id}`,
    totalDiscountNio: 0,
    usageCount: 0,
    itemCount: 0,
    ...rest,
  };
}

function reportWith(rows: ConvenioReportRow[]): ConvenioReport {
  return {
    startDate: '2026-08-01',
    endDate: '2026-08-31',
    generatedAt: '2026-08-31T23:59:59Z',
    rows,
  };
}

function renderTable(props?: Partial<Parameters<typeof ConvenioReportTable>[0]>) {
  return render(
    <ConvenioReportTable
      report={undefined}
      isLoading={false}
      error={null}
      onRetry={() => undefined}
      {...props}
    />,
  );
}

describe('ConvenioReportTable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sorts by monto acumulado descending by default and toggles to ascending', () => {
    renderTable({
      report: reportWith([
        row({ id: 'a', totalDiscountNio: 100 }),
        row({ id: 'b', totalDiscountNio: 500 }),
        row({ id: 'c', totalDiscountNio: 250 }),
      ]),
    });

    // Default: monto desc (500 → 250 → 100), independent of payload order.
    const montos = screen
      .getAllByText(/C\$/)
      .map((el) => el.textContent)
      .join('|');
    expect(montos).toContain('500');
    const cells = screen.getAllByRole('row').slice(1);
    const amounts = cells.map((r) => r.textContent ?? '');
    expect(amounts[0]).toContain('C$500.00');
    expect(amounts[1]).toContain('C$250.00');
    expect(amounts[2]).toContain('C$100.00');

    const montoHeader = screen
      .getByRole('button', { name: /monto acumulado/i })
      .closest('th');
    expect(montoHeader).toHaveAttribute('aria-sort', 'descending');

    // Toggle → ascending.
    fireEvent.click(screen.getByRole('button', { name: /monto acumulado/i }));
    const asc = screen.getAllByRole('row').slice(1);
    expect(asc[0]?.textContent).toContain('C$100.00');
    expect(asc[2]?.textContent).toContain('C$500.00');
    expect(montoHeader).toHaveAttribute('aria-sort', 'ascending');
  });

  it('sorts by usos and keeps aria-sort on the active column only', () => {
    renderTable({
      report: reportWith([
        row({ id: 'a', totalDiscountNio: 100, usageCount: 1 }),
        row({ id: 'b', totalDiscountNio: 500, usageCount: 9 }),
        row({ id: 'c', totalDiscountNio: 250, usageCount: 4 }),
      ]),
    });

    const usosHeader = screen
      .getByRole('button', { name: /usos/i })
      .closest('th');
    expect(usosHeader).toHaveAttribute('aria-sort', 'none');

    fireEvent.click(screen.getByRole('button', { name: /usos/i }));
    expect(usosHeader).toHaveAttribute('aria-sort', 'descending');

    const rows = screen.getAllByRole('row').slice(1);
    // 9 usos first even though its monto would not lead the default sort.
    expect(rows[0]?.textContent).toContain('Convenio b');
    expect(rows[2]?.textContent).toContain('Convenio a');

    // The inactive column reports 'none' while usos is active.
    const montoHeader = screen
      .getByRole('button', { name: /monto acumulado/i })
      .closest('th');
    expect(montoHeader).toHaveAttribute('aria-sort', 'none');

    fireEvent.click(screen.getByRole('button', { name: /usos/i }));
    expect(usosHeader).toHaveAttribute('aria-sort', 'ascending');
    const asc = screen.getAllByRole('row').slice(1);
    expect(asc[0]?.textContent).toContain('Convenio a');
  });

  it('renders the convenio/company fallbacks and the fixed column set', () => {
    renderTable({
      report: reportWith([
        row({
          id: 'x',
          promotionName: null,
          promotionCode: null,
          customerName: null,
          totalDiscountNio: 42.5,
          usageCount: 1,
        }),
      ]),
    });

    expect(screen.getByText('Consumo por convenio')).toBeInTheDocument();
    expect(screen.getByText(/sin convenio identificado/i)).toBeInTheDocument();
    // Both fallback cells (Código and Empresa) render the em dash.
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.getByText('C$42.50')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Convenio' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Código' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Empresa' })).toBeInTheDocument();
  });

  it('shows the empty state when the report has no rows', () => {
    renderTable({ report: reportWith([]) });

    expect(
      screen.getByText(/sin consumo bajo convenio en este período/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the loading state while the query runs', () => {
    renderTable({ isLoading: true });

    expect(screen.getByText(/cargando consumo por convenio/i)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the error alert and retries through onRetry', () => {
    const onRetry = vi.fn();
    renderTable({ error: new Error('boom'), onRetry });

    expect(
      screen.getByText(/no se pudo consultar el consumo por convenio/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /reintentar/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('fetchConvenioReport (backend contract)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requests GET /sales/reports/convenios with the period query params', async () => {
    const { api } = await import('@/lib/api');
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValue({ rows: [] });

    await fetchConvenioReport('2026-08-01', '2026-08-31');

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith(
      '/sales/reports/convenios?startDate=2026-08-01&endDate=2026-08-31',
    );
  });

  it('omits the query string when no period is given', async () => {
    const { api } = await import('@/lib/api');
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValue({ rows: [] });

    await fetchConvenioReport();

    expect(api.get).toHaveBeenCalledWith('/sales/reports/convenios');
  });

  it('useConvenioReport uses the tenant-scoped key and staleTime 2min', async () => {
    const { api } = await import('@/lib/api');
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      generatedAt: 'now',
      rows: [],
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    function Probe() {
      useConvenioReport('2026-08-01', '2026-08-31');
      return null;
    }

    render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(api.get).toHaveBeenCalled());

    const query = client.getQueryCache().getAll()[0];
    if (!query) throw new Error('expected the convenio-report query to exist');
    expect(query.queryKey).toEqual([
      'customers',
      'tenant-test-1',
      'convenio-report',
      '2026-08-01',
      '2026-08-31',
    ]);
    expect((query.options as { staleTime?: number }).staleTime).toBe(
      2 * 60 * 1000,
    );
  });
});
