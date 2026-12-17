import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { CorporateMetricsTab } from '@/features/customers/corporate-metrics-tab';
import * as metricsApiModule from '@/features/customers/corporate-metrics-api';

vi.mock('@/features/customers/corporate-metrics-api');

function TestWrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('CorporateMetricsTab (Backoffice Standard)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The tab now owns a second query (consumo por convenio, #949); every
    // existing test keeps its corporate-metrics scenario and leaves the
    // convenio card idle.
    vi.spyOn(metricsApiModule, 'useConvenioReport').mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);
  });

  it('renders loading state properly', () => {
    vi.spyOn(metricsApiModule, 'useCorporateMetrics').mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      refetch: vi.fn(),
    } as any);

    render(
      <TestWrapper>
        <CorporateMetricsTab />
      </TestWrapper>,
    );

    expect(
      screen.getByText(/cargando métricas de convenios y empresas/i),
    ).toBeInTheDocument();
  });

  it('renders KPI cards and corporate ranking table with accurate data and badges', () => {
    const mockReport: metricsApiModule.CorporateMetricsReport = {
      startDate: '2026-08-01',
      endDate: '2026-08-31',
      generatedAt: '2026-08-31T23:59:59Z',
      kpis: {
        totalCorporateGrossSalesNio: 15000,
        totalCorporateDiscountNio: 1500,
        totalCorporateNetSalesNio: 13500,
        totalCorporateTickets: 30,
        overallAverageTicketNio: 450,
        overallEffectiveDiscountRate: 10,
        activeCompaniesCount: 1,
      },
      companies: [
        {
          customerId: 'cust-bac',
          customerName: 'Banco Atlántico S.A.',
          customerTaxId: 'J0310000001234',
          customerType: 'EMPRESA',
          convenioCode: 'CONV-BAC',
          convenioName: 'Convenio Empleados BAC',
          ticketCount: 30,
          grossSalesNio: 15000,
          discountNio: 1500,
          netSalesNio: 13500,
          effectiveDiscountRate: 10,
          averageTicketNio: 450,
          topProducts: [
            {
              productId: 'p-1',
              productName: 'Combo Almuerzo Ejecutivo',
              quantity: 20,
              netSalesNio: 9000,
              discountNio: 1000,
            },
          ],
          timePattern: {
            daysOfWeek: [
              { dayOfWeek: 1, dayName: 'Lunes', ticketCount: 10, netSalesNio: 4500 },
              { dayOfWeek: 5, dayName: 'Viernes', ticketCount: 20, netSalesNio: 9000 },
            ],
            peakHours: [
              { hour: 12, formattedHour: '12:00 PM', ticketCount: 18, netSalesNio: 8000 },
            ],
          },
        },
      ],
      overallTopProducts: [
        {
          productId: 'p-1',
          productName: 'Combo Almuerzo Ejecutivo',
          quantity: 20,
          netSalesNio: 9000,
          discountNio: 1000,
        },
      ],
      overallDayDistribution: [
        { dayOfWeek: 1, dayName: 'Lunes', ticketCount: 10, netSalesNio: 4500 },
        { dayOfWeek: 5, dayName: 'Viernes', ticketCount: 20, netSalesNio: 9000 },
      ],
      overallPeakHours: [
        { hour: 12, formattedHour: '12:00 PM', ticketCount: 18, netSalesNio: 8000 },
      ],
    };

    vi.spyOn(metricsApiModule, 'useCorporateMetrics').mockReturnValue({
      data: mockReport,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);

    render(
      <TestWrapper>
        <CorporateMetricsTab />
      </TestWrapper>,
    );

    // Verify 4 KPIs
    expect(screen.getByText('Facturación Neta')).toBeInTheDocument();
    expect(screen.getByText('Descuentos Otorgados')).toBeInTheDocument();
    expect(screen.getAllByText('Tickets').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Ticket Promedio')).toBeInTheDocument();
    expect(screen.getAllByText('30').length).toBeGreaterThanOrEqual(2);

    // Verify table row and convenio description
    expect(screen.getByText('Banco Atlántico S.A.')).toBeInTheDocument();
    expect(screen.getByText(/RUC: J0310000001234/)).toBeInTheDocument();
    expect(screen.getByText('Convenio Empleados BAC')).toBeInTheDocument();
    expect(screen.getByText('10%')).toBeInTheDocument();

    // Verify widgets of Phase 2
    expect(screen.getByText('Productos Más Consumidos en Convenios')).toBeInTheDocument();
    expect(screen.getByText('Afluencia Semanal y Horarios Pico')).toBeInTheDocument();
    expect(screen.getByText('Combo Almuerzo Ejecutivo')).toBeInTheDocument();
    expect(screen.getByText('12:00 PM')).toBeInTheDocument();

    // Verify Excel and PDF export buttons (Phase 3)
    expect(screen.getByRole('button', { name: /exportar a excel/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /exportar a pdf/i })).toBeInTheDocument();

    // Verify row expansion
    const companyRow = screen.getByText('Banco Atlántico S.A.');
    fireEvent.click(companyRow);
    expect(screen.getByText(/Detalle de Consumo — Banco Atlántico S.A./)).toBeInTheDocument();
    expect(screen.getByText('Platos y Productos Preferidos')).toBeInTheDocument();
    expect(screen.getByText('Horarios y Días Habituales de Visita')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /exportar excel de banco atlántico s\.a\./i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /exportar pdf de banco atlántico s\.a\./i })).toBeInTheDocument();
  });

  it('renders convenio name directly when convenioCode is null or empty', () => {
    const mockReport: metricsApiModule.CorporateMetricsReport = {
      startDate: '2026-08-01',
      endDate: '2026-08-31',
      generatedAt: '2026-08-31T23:59:59Z',
      kpis: {
        totalCorporateGrossSalesNio: 5000,
        totalCorporateDiscountNio: 500,
        totalCorporateNetSalesNio: 4500,
        totalCorporateTickets: 10,
        overallAverageTicketNio: 450,
        overallEffectiveDiscountRate: 10,
        activeCompaniesCount: 1,
      },
      companies: [
        {
          customerId: 'cust-claro',
          customerName: 'Claro Nicaragua S.A.',
          customerTaxId: 'J0310000005555',
          customerType: 'EMPRESA',
          convenioCode: null, // Sin código manual ingresado
          convenioName: 'Convenio Corporativo Claro',
          ticketCount: 10,
          grossSalesNio: 5000,
          discountNio: 500,
          netSalesNio: 4500,
          effectiveDiscountRate: 10,
          averageTicketNio: 450,
        },
      ],
    };

    vi.spyOn(metricsApiModule, 'useCorporateMetrics').mockReturnValue({
      data: mockReport,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);

    render(
      <TestWrapper>
        <CorporateMetricsTab />
      </TestWrapper>,
    );

    expect(screen.getByText('Claro Nicaragua S.A.')).toBeInTheDocument();
    expect(screen.getByText('Convenio Corporativo Claro')).toBeInTheDocument();
    expect(screen.queryByText(/sin convenio formal/i)).not.toBeInTheDocument();
  });

  it('renders actionable empty state when no corporate records are found in period', () => {
    const emptyReport: metricsApiModule.CorporateMetricsReport = {
      startDate: '2026-08-01',
      endDate: '2026-08-31',
      generatedAt: '2026-08-31T23:59:59Z',
      kpis: {
        totalCorporateGrossSalesNio: 0,
        totalCorporateDiscountNio: 0,
        totalCorporateNetSalesNio: 0,
        totalCorporateTickets: 0,
        overallAverageTicketNio: 0,
        overallEffectiveDiscountRate: 0,
        activeCompaniesCount: 0,
      },
      companies: [],
    };

    vi.spyOn(metricsApiModule, 'useCorporateMetrics').mockReturnValue({
      data: emptyReport,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);

    render(
      <TestWrapper>
        <CorporateMetricsTab />
      </TestWrapper>,
    );

    expect(
      screen.getByText(/sin ventas corporativas en este período/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ver mes actual/i })).toBeInTheDocument();
  });

  it('renders semantic error alert with retry button when query fails', () => {
    const mockRefetch = vi.fn();
    vi.spyOn(metricsApiModule, 'useCorporateMetrics').mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('Network timeout'),
      refetch: mockRefetch,
    } as any);

    render(
      <TestWrapper>
        <CorporateMetricsTab />
      </TestWrapper>,
    );

    expect(
      screen.getByText(/no se pudieron consultar las métricas corporativas/i),
    ).toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: /reintentar/i });
    expect(retryBtn).toBeInTheDocument();
    retryBtn.click();
    expect(mockRefetch).toHaveBeenCalled();
  });

  it('renders the consumo por convenio table fed by its own query', () => {
    const convenioRows = [
      {
        promotionId: 'promo-1',
        promotionCode: 'CONV-949',
        promotionName: 'Convenio Banco 949',
        customerId: 'cust-1',
        customerName: 'Banco 949 S.A.',
        totalDiscountNio: 320.5,
        usageCount: 2,
        itemCount: 5,
      },
    ];
    vi.spyOn(metricsApiModule, 'useConvenioReport').mockReturnValue({
      data: {
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        generatedAt: '2026-08-31T23:59:59Z',
        rows: convenioRows,
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);
    vi.spyOn(metricsApiModule, 'useCorporateMetrics').mockReturnValue({
      data: {
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        generatedAt: '2026-08-31T23:59:59Z',
        kpis: {
          totalCorporateGrossSalesNio: 0,
          totalCorporateDiscountNio: 0,
          totalCorporateNetSalesNio: 0,
          totalCorporateTickets: 0,
          overallAverageTicketNio: 0,
          overallEffectiveDiscountRate: 0,
          activeCompaniesCount: 0,
        },
        companies: [],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);

    render(
      <TestWrapper>
        <CorporateMetricsTab />
      </TestWrapper>,
    );

    expect(screen.getByText('Consumo por convenio')).toBeInTheDocument();
    expect(screen.getByText('Convenio Banco 949')).toBeInTheDocument();
    expect(screen.getByText('CONV-949')).toBeInTheDocument();
    expect(screen.getByText('Banco 949 S.A.')).toBeInTheDocument();
    expect(screen.getByText('C$320.50')).toBeInTheDocument();
  });

  it('keeps the company ranking in server order by default and sorts the accumulated amount columns with aria-sort', () => {
    const companies = [
      {
        customerId: 'cust-a',
        customerName: 'Empresa Alfa',
        customerTaxId: null,
        customerType: 'EMPRESA',
        convenioCode: null,
        convenioName: null,
        ticketCount: 3,
        grossSalesNio: 300,
        discountNio: 30,
        netSalesNio: 270,
        effectiveDiscountRate: 10,
        averageTicketNio: 90,
      },
      {
        customerId: 'cust-b',
        customerName: 'Empresa Bravo',
        customerTaxId: null,
        customerType: 'EMPRESA',
        convenioCode: null,
        convenioName: null,
        ticketCount: 5,
        grossSalesNio: 900,
        discountNio: 90,
        netSalesNio: 810,
        effectiveDiscountRate: 10,
        averageTicketNio: 162,
      },
      {
        customerId: 'cust-c',
        customerName: 'Empresa Charlie',
        customerTaxId: null,
        customerType: 'EMPRESA',
        convenioCode: null,
        convenioName: null,
        ticketCount: 1,
        grossSalesNio: 100,
        discountNio: 10,
        netSalesNio: 90,
        effectiveDiscountRate: 10,
        averageTicketNio: 90,
      },
    ] as metricsApiModule.CorporateCustomerSummary[];
    vi.spyOn(metricsApiModule, 'useCorporateMetrics').mockReturnValue({
      data: {
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        generatedAt: '2026-08-31T23:59:59Z',
        kpis: {
          totalCorporateGrossSalesNio: 1300,
          totalCorporateDiscountNio: 130,
          totalCorporateNetSalesNio: 1170,
          totalCorporateTickets: 9,
          overallAverageTicketNio: 130,
          overallEffectiveDiscountRate: 10,
          activeCompaniesCount: 3,
        },
        companies,
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);

    render(
      <TestWrapper>
        <CorporateMetricsTab />
      </TestWrapper>,
    );

    // Default order preserved: the backend order (Alfa, Bravo, Charlie).
    const companyCells = () =>
      screen
        .getAllByRole('row')
        .map((r) => r.textContent ?? '')
        .filter((t) => t.includes('Empresa '));
    expect(companyCells()[0]).toContain('Empresa Alfa');
    expect(companyCells()[2]).toContain('Empresa Charlie');

    const netHeader = screen
      .getByRole('button', { name: /venta neta/i })
      .closest('th');
    const grossHeader = screen
      .getByRole('button', { name: /venta bruta/i })
      .closest('th');
    expect(netHeader).toHaveAttribute('aria-sort', 'none');
    expect(grossHeader).toHaveAttribute('aria-sort', 'none');

    fireEvent.click(screen.getByRole('button', { name: /venta neta/i }));
    expect(netHeader).toHaveAttribute('aria-sort', 'descending');
    expect(companyCells()[0]).toContain('Empresa Bravo');
    expect(companyCells()[2]).toContain('Empresa Charlie');

    fireEvent.click(screen.getByRole('button', { name: /venta neta/i }));
    expect(netHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(companyCells()[0]).toContain('Empresa Charlie');

    fireEvent.click(screen.getByRole('button', { name: /descuentos/i }));
    expect(netHeader).toHaveAttribute('aria-sort', 'none');
    expect(companyCells()[0]).toContain('Empresa Bravo');
  });

  it('acknowledges the export start and blocks a second download while it runs', async () => {
    vi.spyOn(metricsApiModule, 'useCorporateMetrics').mockReturnValue({
      data: {
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        generatedAt: '2026-08-31T23:59:59Z',
        kpis: {
          totalCorporateGrossSalesNio: 100,
          totalCorporateDiscountNio: 10,
          totalCorporateNetSalesNio: 90,
          totalCorporateTickets: 1,
          overallAverageTicketNio: 90,
          overallEffectiveDiscountRate: 10,
          activeCompaniesCount: 1,
        },
        companies: [
          {
            customerId: 'cust-1',
            customerName: 'Empresa Uno',
            customerTaxId: 'J0310000001234',
            customerType: 'EMPRESA',
            convenioCode: 'CONV-1',
            convenioName: 'Convenio Uno',
            ticketCount: 1,
            grossSalesNio: 100,
            discountNio: 10,
            netSalesNio: 90,
            effectiveDiscountRate: 10,
            averageTicketNio: 90,
            topProducts: [],
          },
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);

    let finishDownload: () => void = () => undefined;
    const downloadSpy = vi
      .spyOn(metricsApiModule, 'downloadCorporateMetricsFile')
      .mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finishDownload = resolve;
          }),
      );

    render(
      <TestWrapper>
        <CorporateMetricsTab />
      </TestWrapper>,
    );

    const excelButton = screen.getByRole('button', {
      name: /exportar a excel/i,
    });
    fireEvent.click(excelButton);

    await waitFor(() => expect(downloadSpy).toHaveBeenCalledTimes(1));
    expect(
      screen.getByRole('button', { name: /exportar a excel/i }),
    ).toBeDisabled();
    // The pending state is shared: no second export can start in parallel.
    expect(
      screen.getByRole('button', { name: /exportar a pdf/i }),
    ).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /exportar a pdf/i }));
    expect(downloadSpy).toHaveBeenCalledTimes(1);

    finishDownload();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /exportar a pdf/i }),
      ).not.toBeDisabled(),
    );
  });
});
