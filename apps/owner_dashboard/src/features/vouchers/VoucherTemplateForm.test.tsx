import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { VoucherTemplateForm } from './VoucherTemplateForm';
import { type VoucherTemplate } from '@/types/vouchers';
import {
  useCreateVoucherTemplate,
  useUpdateVoucherTemplate,
} from '@/hooks/use-vouchers';
import { toast } from '@/hooks/use-toast';

vi.mock('@/hooks/use-vouchers');
vi.mock('@/hooks/use-toast');

const mockCreate = { mutateAsync: vi.fn(), isPending: false };
const mockUpdate = { mutateAsync: vi.fn(), isPending: false };

const existingTemplate: VoucherTemplate = {
  id: 'tpl-1',
  tenant_id: 'tenant-A',
  name: 'Cupón de evento',
  value_type: 'PERCENTAGE_DISCOUNT',
  value: 15,
  min_purchase: 100,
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

function fillForm(overrides: Record<string, string> = {}) {
  const values: Record<string, string> = {
    '#name': 'Cupón de evento',
    '#value': '15',
    '#min_purchase': '',
    '#valid_until': '2027-03-01',
    '#validity_days': '',
    ...overrides,
  };
  for (const [selector, value] of Object.entries(values)) {
    const el = document.querySelector(selector) as HTMLInputElement | null;
    if (el) fireEvent.change(el, { target: { value } });
  }
}

describe('VoucherTemplateForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useCreateVoucherTemplate as any).mockReturnValue(mockCreate);
    (useUpdateVoucherTemplate as any).mockReturnValue(mockUpdate);
    (toast as any).mockImplementation(vi.fn());
  });

  it('create mode: a valid template hits the create endpoint with the backend DTO shape', async () => {
    mockCreate.mutateAsync.mockResolvedValue({});
    render(<VoucherTemplateForm onSuccess={vi.fn()} onCancel={vi.fn()} />);

    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));

    await waitFor(() => {
      expect(mockCreate.mutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockUpdate.mutateAsync).not.toHaveBeenCalled();
    const dto = mockCreate.mutateAsync.mock.calls[0]![0];
    expect(dto.name).toBe('Cupón de evento');
    expect(dto.value_type).toBe('PERCENTAGE_DISCOUNT');
    expect(dto.value).toBe(15);
    expect(dto.min_purchase).toBeNull();
    expect(dto.validity_days).toBeNull();
    // ISO 8601 end-of-day of the picked date (IsDateString on the backend).
    expect(typeof dto.valid_until).toBe('string');
    expect(dto.valid_until).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('create mode: shows the Spanish validation errors and never calls the backend', async () => {
    render(<VoucherTemplateForm onSuccess={vi.fn()} onCancel={vi.fn()} />);

    // No name, no value, no validity policy at all.
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));

    expect(await screen.findByText('El nombre es requerido')).toBeInTheDocument();
    expect(screen.getByText('El valor es requerido')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Defina al menos una vigencia: fecha de vencimiento o días de validez',
      ),
    ).toBeInTheDocument();
    expect(mockCreate.mutateAsync).not.toHaveBeenCalled();
  });

  it('create mode: a percentage over 100 is rejected with a clear error', async () => {
    render(<VoucherTemplateForm onSuccess={vi.fn()} onCancel={vi.fn()} />);

    fillForm({ '#value': '150' });
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));

    expect(
      await screen.findByText('El porcentaje no puede ser mayor que 100'),
    ).toBeInTheDocument();
    expect(mockCreate.mutateAsync).not.toHaveBeenCalled();
  });

  it('create mode: a fixed discount over 100 is ALLOWED (córdobas, not percent)', async () => {
    mockCreate.mutateAsync.mockResolvedValue({});
    render(<VoucherTemplateForm onSuccess={vi.fn()} onCancel={vi.fn()} />);

    // Switch the type picker to FIXED_DISCOUNT, then value 150 is valid.
    fireEvent.click(screen.getByRole('combobox', { name: 'Tipo de valor' }));
    fireEvent.click(screen.getByRole('option', { name: 'Descuento fijo' }));
    fillForm({ '#value': '150' });
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));

    await waitFor(() => {
      expect(mockCreate.mutateAsync).toHaveBeenCalledTimes(1);
    });
  });

  it('edit mode: preloads the stored template and PATCHes with the explicit-null clear contract', async () => {
    mockUpdate.mutateAsync.mockResolvedValue({});
    render(
      <VoucherTemplateForm
        initialData={existingTemplate}
        onSuccess={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect((document.querySelector('#name') as HTMLInputElement).value).toBe(
      'Cupón de evento',
    );
    expect((document.querySelector('#value') as HTMLInputElement).value).toBe('15');
    expect(
      (document.querySelector('#min_purchase') as HTMLInputElement).value,
    ).toBe('100');

    // Clear min_purchase: the update must send an explicit null (clear).
    fillForm({ '#name': 'Cupón de evento editado', '#min_purchase': '' });
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => {
      expect(mockUpdate.mutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockCreate.mutateAsync).not.toHaveBeenCalled();
    const { id, dto } = mockUpdate.mutateAsync.mock.calls[0]![0];
    expect(id).toBe('tpl-1');
    expect(dto.name).toBe('Cupón de evento editado');
    expect(dto.min_purchase).toBeNull();
    expect(dto.is_active).toBe(true);
  });

  it('edit mode: exposes the active/deactive switch', () => {
    render(
      <VoucherTemplateForm
        initialData={existingTemplate}
        onSuccess={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const switches = screen.getAllByRole('switch');
    expect(switches.length).toBeGreaterThanOrEqual(1);
    expect(switches[0]).toBeChecked();
  });

  it('validity by days: sends validity_days and no valid_until', async () => {
    mockCreate.mutateAsync.mockResolvedValue({});
    render(<VoucherTemplateForm onSuccess={vi.fn()} onCancel={vi.fn()} />);

    fillForm({ '#valid_until': '', '#validity_days': '30' });
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));

    await waitFor(() => {
      expect(mockCreate.mutateAsync).toHaveBeenCalledTimes(1);
    });
    const dto = mockCreate.mutateAsync.mock.calls[0]![0];
    expect(dto.validity_days).toBe(30);
    expect(dto.valid_until).toBeNull();
  });
});
