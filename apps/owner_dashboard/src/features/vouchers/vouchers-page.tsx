import { useState } from 'react';
import {
  LayoutTemplate,
  Printer,
  Package,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { VoucherTemplatesTab } from './VoucherTemplatesTab';
import { VouchersIssueTab } from './VouchersIssueTab';
import { VoucherBatchesTab } from './VoucherBatchesTab';

const TABS = [
  { id: 'templates', label: 'Plantillas', icon: LayoutTemplate },
  { id: 'issue', label: 'Emitir lote', icon: Printer },
  { id: 'batches', label: 'Lotes y canjes', icon: Package },
] as const;

type VouchersTabId = (typeof TABS)[number]['id'];

/**
 * Issue #924 (T7, S26/S11/S19, D11): the "Vales" page — plantillas, emisión
 * en lote con hoja imprimible/CSV, y lotes y canjes con métricas y anulación
 * individual. Copy inline en español (sin framework de i18n, convención del
 * repo).
 */
export function VouchersPage() {
  const [activeTab, setActiveTab] = useState<VouchersTabId>('templates');

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Vales</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Plantillas de vales de descuento, emisión en lote de códigos únicos y
            control de canjes por lote
          </p>
        </div>
      </div>

      <div className="border-b border-border">
        <nav
          className="-mb-px flex gap-4 sm:gap-6 overflow-x-auto pb-1 sm:pb-0"
          aria-label="Secciones de vales"
          role="tablist"
        >
          {TABS.map((tab) => (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              role="tab"
              aria-selected={activeTab === tab.id}
              data-testid={`vouchers-tab-${tab.id}`}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'rounded border-b-2 px-1 py-3 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:ring-offset-2',
                activeTab === tab.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <div
        role="tabpanel"
        id={`tabpanel-${activeTab}`}
        aria-labelledby={`tab-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === 'templates' && <VoucherTemplatesTab />}
        {activeTab === 'issue' && <VouchersIssueTab />}
        {activeTab === 'batches' && <VoucherBatchesTab />}
      </div>
    </div>
  );
}
