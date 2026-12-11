export interface PaymentMethodsBreakdown {
  cashNio: number;
  cashUsd: number;
  cardNio: number;
  cardUsd: number;
  other: number;
  totalNio: number;
}

export interface SalesDashboardReport {
  grossSales: number;
  netTaxableSales: number;
  totalTax: number;
  totalDiscounts: number;
  invoiceCount: number;
  ticketAverage: number;
  paymentMethodsBreakdown: PaymentMethodsBreakdown;
  startDate?: string;
  endDate?: string;
  generatedAt: string;
}

export interface HourlySalesBucket {
  hour: number;
  invoiceCount: number;
  totalSales: number;
}

export interface HourlySalesReport {
  date: string;
  totalSales: number;
  totalInvoices: number;
  generatedAt: string;
  meta?: {
    dayCount?: number;
  };
  hourly: HourlySalesBucket[];
}

export interface TopProductItem {
  productId: string;
  productName: string;
  totalQuantity: number;
  /**
   * Optional V2 field (older backends omit it): post-discount, pre-tax Net
   * Sales contribution per product (FR-PRODUCT-01). The legacy tax-inclusive
   * `totalRevenue` is never displayed.
   */
  netRevenueNio?: number;
  totalRevenue: number;
}

export interface TopProductsReport {
  startDate?: string;
  endDate?: string;
  generatedAt: string;
  /**
   * Optional V2 field (older backends omit it): the period's Net Sales
   * (post-discount, pre-tax) over the same invoice set the products
   * aggregate from — the authoritative share denominator. Absent/zero
   * means shares fail closed to an em-dash on the dashboard.
   */
  periodNetSalesNio?: number;
  products: TopProductItem[];
}

export interface CashierPerformanceItem {
  userId: string;
  cashierName: string;
  invoiceCount: number;
  totalSales: number;
  ticketAverage: number;
  voidCount: number;
  voidAmountNio: number;
  shiftCount: number;
  shiftsWithDiscrepancyCount: number;
  cashDiscrepancyNetNio: number;
  cashDiscrepancyAbsNio: number;
}

export interface CashierPerformanceReport {
  startDate?: string;
  endDate?: string;
  generatedAt: string;
  cashiers: CashierPerformanceItem[];
}

export interface DateRange {
  startDate: string;
  endDate: string;
}
