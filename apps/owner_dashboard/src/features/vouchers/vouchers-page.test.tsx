import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { type VoucherTemplate } from '@/types/vouchers';
import { VouchersPage } from './vouchers-page';
import {
  useVoucherTemplates,
  useIssueVouchers,
  useVoucherBatches,
  useVouchers,
  useVoidVoucher,
  useVoucherTransactions,
  useCreateVoucherTemplate,
  useUpdateVoucherTemplate,
  useDeactivateVoucherTemplate,
} from '@/hooks/use-vouchers';
import { useRbac } from '@/lib/rbac';

vi.mock('@/hooks/use-vouchers');
vi.mock('@/hooks/use-toast');
vi.mock('@/lib/rbac');

const activeTemplate: VoucherTemplate = {
  id: 'tpl-1',
  tenant_id: 'tenant-A',
  name: 'Cupón de evento',
  value_type: 'PERCENTAGE_DISCOUNT',
  value: 15,
  min_purchase: null,
  product_scope: null,
  category_scope: null,
  valid_from: null,
  valid_until: '2027-03-01T05:59:59.000Z',
  validity_days: null,
  usage_policy: 'single_use',
  is_active: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

describe('VouchersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useRbac as any).mockReturnValue({
      role: 'OWNER',
      canPerformAction: () => true,
      canAccessRoute: () => true,
      hasRole: () => true,
    });
    (useVoucherTemplates as any).mockReturnValue({
      data: [activeTemplate],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    (useCreateVoucherTemplate as any).mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    });
    (useUpdateVoucherTemplate as any).mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    });
    (useDeactivateVoucherTemplate as any).mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    });
    (useIssueVouchers as any).mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    });
    (useVoucherBatches as any).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    (useVouchers as any).mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    (useVoidVoucher as any).mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    });
    (useVoucherTransactions as any).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    });
  });

  it('renders the three sections as tabs and opens Plantillas by default', () => {
    render(<VouchersPage />);

    expect(screen.getByRole('heading', { name: 'Vales' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Plantillas' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Nueva plantilla' })).toBeInTheDocument();
  });

  it('switches to the batch issuance tab', () => {
    render(<VouchersPage />);

    fireEvent.click(screen.getByRole('tab', { name: 'Emitir lote' }));
    expect(screen.getByText('Emitir lote de vales')).toBeInTheDocument();
  });

  it('switches to the batches/redemptions tab', () => {
    render(<VouchersPage />);

    fireEvent.click(screen.getByRole('tab', { name: 'Lotes y canjes' }));
    expect(
      screen.getByText('Todavía no se han emitido vales'),
    ).toBeInTheDocument();
  });

  it('hides the write actions from a role without vouchers.write', () => {
    (useRbac as any).mockReturnValue({
      role: 'CASHIER',
      canPerformAction: () => false,
      canAccessRoute: () => true,
      hasRole: () => false,
    });
    render(<VouchersPage />);

    expect(
      screen.queryByRole('button', { name: 'Nueva plantilla' }),
    ).not.toBeInTheDocument();
  });
});
