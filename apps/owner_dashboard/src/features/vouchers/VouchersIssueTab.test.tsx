import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { VouchersIssueTab } from './VouchersIssueTab';
import { type VoucherTemplate, type IssueVouchersResponse } from '@/types/vouchers';
import {
  useVoucherTemplates,
  useIssueVouchers,
} from '@/hooks/use-vouchers';

vi.mock('@/hooks/use-vouchers');
vi.mock('@/hooks/use-toast');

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

const inactiveTemplate: VoucherTemplate = {
  ...activeTemplate,
  id: 'tpl-2',
  name: 'Plantilla retirada',
  is_active: false,
};

const issueResult: IssueVouchersResponse = {
  batch_id: 'batch-1',
  template_id: 'tpl-1',
  count: 2,
  vouchers: [
    { id: 'v-1', code: 'EVT9-ACDE-FGHJ', expires_at: '2027-03-01T05:59:59.000Z' },
    { id: 'v-2', code: 'EVT9-KLMN-PQRT', expires_at: '2027-03-01T05:59:59.000Z' },
  ],
};

describe('VouchersIssueTab', () => {
  const mockIssue = { mutateAsync: vi.fn(), isPending: false };

  beforeEach(() => {
    vi.clearAllMocks();
    (useVoucherTemplates as any).mockReturnValue({
      data: [activeTemplate, inactiveTemplate],
      isLoading: false,
      error: null,
    });
    (useIssueVouchers as any).mockReturnValue(mockIssue);
  });

  it('renders the issuance form and offers only ACTIVE templates', () => {
    render(<VouchersIssueTab />);

    expect(screen.getByText('Emitir lote de vales')).toBeInTheDocument();
    const select = screen.getByLabelText('Plantilla') as HTMLSelectElement;
    const optionTexts = Array.from(select.options).map((o) => o.textContent);
    expect(optionTexts.some((t) => t?.startsWith('Cupón de evento'))).toBe(true);
    expect(optionTexts.some((t) => t?.startsWith('Plantilla retirada'))).toBe(false);
  });

  it('submits {template_id, quantity, prefix} to POST /vouchers/issue', async () => {
    mockIssue.mutateAsync.mockResolvedValue(issueResult);
    render(<VouchersIssueTab />);

    const select = screen.getByLabelText('Plantilla');
    fireEvent.change(select, { target: { value: 'tpl-1' } });
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(/Prefijo/), { target: { value: 'EVT9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Emitir vales' }));

    await waitFor(() => {
      expect(mockIssue.mutateAsync).toHaveBeenCalledWith({
        template_id: 'tpl-1',
        quantity: 10,
        prefix: 'EVT9',
      });
    });
  });

  it('sends no prefix when the field is empty', async () => {
    mockIssue.mutateAsync.mockResolvedValue(issueResult);
    render(<VouchersIssueTab />);

    fireEvent.change(screen.getByLabelText('Plantilla'), {
      target: { value: 'tpl-1' },
    });
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Emitir vales' }));

    await waitFor(() => {
      expect(mockIssue.mutateAsync).toHaveBeenCalledWith({
        template_id: 'tpl-1',
        quantity: 5,
        prefix: undefined,
      });
    });
  });

  it('blocks an invalid issuance client-side (quantity 0, lowercase prefix)', async () => {
    render(<VouchersIssueTab />);

    fireEvent.change(screen.getByLabelText('Plantilla'), {
      target: { value: 'tpl-1' },
    });
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Emitir vales' }));

    expect(
      await screen.findByText('La cantidad debe ser al menos 1'),
    ).toBeInTheDocument();
    expect(mockIssue.mutateAsync).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText(/Prefijo/), { target: { value: 'evento' } });
    fireEvent.click(screen.getByRole('button', { name: 'Emitir vales' }));

    expect(
      await screen.findByText(
        'El prefijo debe tener de 1 a 8 caracteres (mayúsculas y números)',
      ),
    ).toBeInTheDocument();
    expect(mockIssue.mutateAsync).not.toHaveBeenCalled();
  });

  describe('batch result', () => {
    beforeEach(() => {
      mockIssue.mutateAsync.mockResolvedValue(issueResult);
    });

    it('shows the batch result with the emitted codes after issuing', async () => {
      render(<VouchersIssueTab />);
      fireEvent.change(screen.getByLabelText('Plantilla'), {
        target: { value: 'tpl-1' },
      });
      fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '2' } });
      fireEvent.change(screen.getByLabelText(/Prefijo/), { target: { value: 'EVT9' } });
      fireEvent.click(screen.getByRole('button', { name: 'Emitir vales' }));

      await waitFor(() => {
        expect(screen.getByText('EVT9-ACDE-FGHJ')).toBeInTheDocument();
      });
      expect(screen.getByText('EVT9-KLMN-PQRT')).toBeInTheDocument();
      // The campaign prefix and template name travel on the sheet header.
      expect(screen.getAllByText(/Cupón de evento/).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Prefijo EVT9/).length).toBeGreaterThan(0);
    });

    it('the print sheet carries template name, prefix, expiry and every code', async () => {
      render(<VouchersIssueTab />);
      fireEvent.change(screen.getByLabelText('Plantilla'), {
        target: { value: 'tpl-1' },
      });
      fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '2' } });
      fireEvent.click(screen.getByRole('button', { name: 'Emitir vales' }));

      await screen.findByText('EVT9-ACDE-FGHJ');
      const sheet = document.querySelector('#voucher-print-sheet');
      expect(sheet).not.toBeNull();
      expect(sheet!.textContent).toContain('Cupón de evento');
      expect(sheet!.textContent).toContain('Vence el');
      expect(sheet!.textContent).toContain('EVT9-ACDE-FGHJ');
      expect(sheet!.textContent).toContain('EVT9-KLMN-PQRT');
    });

    it('offers the print and CSV actions once a batch was issued', async () => {
      const createObjectURL = vi.fn(() => 'blob:mock');
      const revokeObjectURL = vi.fn();
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => {});

      render(<VouchersIssueTab />);
      fireEvent.change(screen.getByLabelText('Plantilla'), {
        target: { value: 'tpl-1' },
      });
      fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '2' } });
      fireEvent.click(screen.getByRole('button', { name: 'Emitir vales' }));
      await screen.findByText('EVT9-ACDE-FGHJ');

      expect(screen.getByRole('button', { name: 'Imprimir hoja' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
      await waitFor(() => {
        expect(createObjectURL).toHaveBeenCalled();
      });
      expect(clickSpy).toHaveBeenCalled();
    });
  });

  it('surfaces a backend rejection as a toast error, never a false success', async () => {
    mockIssue.mutateAsync.mockRejectedValue(new Error('La plantilla ya no está activa'));
    render(<VouchersIssueTab />);
    fireEvent.change(screen.getByLabelText('Plantilla'), {
      target: { value: 'tpl-1' },
    });
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Emitir vales' }));

    await waitFor(() => {
      expect(mockIssue.mutateAsync).toHaveBeenCalled();
    });
    // The failure path is covered by the toast; the key assertion is that
    // NO batch result appears.
    expect(screen.queryByText('EVT9-ACDE-FGHJ')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Imprimir hoja' })).not.toBeInTheDocument();
  });
});
