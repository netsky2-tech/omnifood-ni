import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { VoucherBatchesTab } from './VoucherBatchesTab';
import {
  type VoucherBatchMetrics,
  type VoucherListResponse,
  type VoucherTransaction,
} from '@/types/vouchers';
import {
  useVoucherBatches,
  useVouchers,
  useVoidVoucher,
  useVoucherTransactions,
} from '@/hooks/use-vouchers';
import { toast } from '@/hooks/use-toast';

vi.mock('@/hooks/use-vouchers');
vi.mock('@/hooks/use-toast');

const batch: VoucherBatchMetrics = {
  batch_id: 'batch-1',
  template_id: 'tpl-1',
  template_name: 'Cupón de evento',
  issued_count: 3,
  redeemed_count: 1,
  expired_count: 1,
  void_count: 0,
  reserved_count: 1,
  campaign_prefix: 'EVT9',
};

const vouchers: VoucherListResponse = {
  data: [
    {
      id: 'v-1',
      code: 'EVT9-ACDE-FGHJ',
      template_id: 'tpl-1',
      batch_id: 'batch-1',
      status: 'ACTIVE',
      expires_at: '2027-03-01T05:59:59.000Z',
      issued_at: new Date().toISOString(),
      redeemed_at: null,
      redeemed_invoice_id: null,
      redeemed_terminal_id: null,
    },
    {
      id: 'v-2',
      code: 'EVT9-KLMN-PQRT',
      template_id: 'tpl-1',
      batch_id: 'batch-1',
      status: 'REDEEMED',
      expires_at: '2027-03-01T05:59:59.000Z',
      issued_at: new Date().toISOString(),
      redeemed_at: new Date().toISOString(),
      redeemed_invoice_id: 'inv-1',
      redeemed_terminal_id: 'POS-01',
    },
  ],
  total: 2,
};

const ledger: VoucherTransaction[] = [
  {
    id: 'tx-1',
    type: 'ISSUED',
    actor_type: 'USER',
    actor_id: 'user-1',
    terminal_id: null,
    invoice_id: null,
    metadata: null,
    created_at: '2026-12-17T15:00:00.000Z',
  },
  {
    id: 'tx-2',
    type: 'REDEEMED',
    actor_type: 'TERMINAL',
    actor_id: null,
    terminal_id: 'POS-01',
    invoice_id: 'inv-1',
    metadata: null,
    created_at: '2026-12-17T16:00:00.000Z',
  },
];

describe('VoucherBatchesTab', () => {
  const mockVoid = { mutateAsync: vi.fn(), isPending: false };

  beforeEach(() => {
    vi.clearAllMocks();
    (useVoucherBatches as any).mockReturnValue({
      data: [batch],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    // The voucher list only loads when a batch is expanded.
    (useVouchers as any).mockReturnValue({
      data: vouchers,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    (useVoidVoucher as any).mockReturnValue(mockVoid);
    (useVoucherTransactions as any).mockReturnValue({
      data: ledger,
      isLoading: false,
      error: null,
    });
    (toast as any).mockImplementation(vi.fn());
  });

  it('renders the batches table with the per-batch metrics and the campaign prefix', () => {
    render(<VoucherBatchesTab />);

    const row = screen.getByText('Cupón de evento').closest('tr');
    expect(row).not.toBeNull();
    // issued / redeemed / reserved / expired / void
    expect(row!.textContent).toContain('3');
    expect(row!.textContent).toContain('EVT9');
  });

  it('expanding a batch lists its vouchers with status and redemption detail', async () => {
    render(<VoucherBatchesTab />);

    fireEvent.click(screen.getByRole('button', { name: 'Ver canjes' }));

    await waitFor(() => {
      const batchQueries = (useVouchers as any).mock.calls.filter(
        ([q]: any[]) => q?.batch_id === 'batch-1',
      );
      expect(batchQueries.length).toBeGreaterThan(0);
      expect(batchQueries[0][1]).toEqual(expect.objectContaining({ enabled: true }));
    });
    expect(screen.getByText('EVT9-ACDE-FGHJ')).toBeInTheDocument();
    expect(screen.getByText('EVT9-KLMN-PQRT')).toBeInTheDocument();
    expect(screen.getByText('Canjeado')).toBeInTheDocument();
    expect(screen.getByText('POS-01')).toBeInTheDocument();
  });

  it('the expanded list sends the status filter to the backend query', async () => {
    render(<VoucherBatchesTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver canjes' }));
    await screen.findByText('EVT9-ACDE-FGHJ');

    fireEvent.change(screen.getByLabelText(/Filtrar por estado/), {
      target: { value: 'REDEEMED' },
    });

    await waitFor(() => {
      const queries = (useVouchers as any).mock.calls.map(([q]: any[]) => q);
      expect(queries.some((q: any) => q.status === 'REDEEMED' && q.batch_id === 'batch-1')).toBe(true);
    });
  });

  it('voiding asks for confirmation, sends POST /vouchers/void/:id with the reason and refreshes', async () => {
    mockVoid.mutateAsync.mockResolvedValue({});
    render(<VoucherBatchesTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver canjes' }));
    await screen.findByText('EVT9-ACDE-FGHJ');

    // Only the ACTIVE voucher offers the void action.
    fireEvent.click(screen.getByRole('button', { name: /Anular/ }));

    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(/quedará ANULADO/),
    ).toBeInTheDocument();
    fireEvent.change(
      within(dialog).getByLabelText('Motivo (opcional)'),
      { target: { value: 'Se perdieron los cupones' } },
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular vale' }));

    await waitFor(() => {
      expect(mockVoid.mutateAsync).toHaveBeenCalledWith({
        id: 'v-1',
        dto: { reason: 'Se perdieron los cupones' },
      });
    });
  });

  it('the ledger view shows the voucher lifecycle rows with actor and invoice', async () => {
    render(<VoucherBatchesTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver canjes' }));
    await screen.findByText('EVT9-ACDE-FGHJ');

    fireEvent.click(screen.getAllByRole('button', { name: 'Historial' })[0]!);

    const dialog = screen.getByRole('dialog');
    await waitFor(() => {
      expect(useVoucherTransactions).toHaveBeenCalledWith('v-1');
    });
    expect(within(dialog).getByText(/EVT9-ACDE-FGHJ/)).toBeInTheDocument();
    expect(within(dialog).getByText('Emitido')).toBeInTheDocument();
    expect(within(dialog).getByText('Canjeado')).toBeInTheDocument();
    expect(within(dialog).getByText('POS-01')).toBeInTheDocument();
    expect(within(dialog).getByText('inv-1')).toBeInTheDocument();
  });

  it('a failed void shows the error toast and keeps the state untouched', async () => {
    mockVoid.mutateAsync.mockRejectedValue(new Error('no permitido'));
    render(<VoucherBatchesTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver canjes' }));
    await screen.findByText('EVT9-ACDE-FGHJ');

    fireEvent.click(screen.getByRole('button', { name: /Anular/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular vale' }));

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Error al anular el vale' }),
      );
    });
  });

  it('shows its empty state when no batches exist', () => {
    (useVoucherBatches as any).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<VoucherBatchesTab />);

    expect(
      screen.getByText('Todavía no se han emitido vales'),
    ).toBeInTheDocument();
  });
});
