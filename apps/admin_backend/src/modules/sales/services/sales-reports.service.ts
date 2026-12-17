import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  DataSource,
  FindOptionsWhere,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import {
  addLocalDays,
  currentLocalDateKey,
  localDateKeySpanDays,
  managuaHourBucket,
  parseLocalDateKey,
  ReportingPeriodValidationError,
  resolveReportingBounds,
  ResolvedReportingBounds,
} from '../../../core/reporting/reporting-period';
import {
  allocateInvoiceLineNetSales,
  computeDailySalesSeries,
  computeSalesReportingTipsSummary,
  computeSalesReportingTotals,
} from '../../../core/reporting/sales-reporting-semantics';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import { Invoice } from '../entities/invoice.entity';
import { InvoiceItem } from '../entities/invoice-item.entity';
import { Payment } from '../entities/payment.entity';
import {
  CashShiftSession,
  CashShiftStatus,
} from '../entities/cash-shift.entity';
import { User } from '../../identity/entities/user.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { Promotion } from '../../promotions/entities/promotion.entity';
import {
  Product,
  ProductInventoryPolicy,
} from '../../inventory/entities/product.entity';
import { ProductInventoryMappingVersion } from '../../inventory/entities/product-inventory-mapping-version.entity';
import { CatalogValue } from '../../catalog/entities/catalog-value.entity';
import {
  CashierPerformanceItemDto,
  CashierPerformanceQueryDto,
  CashierPerformanceReportDto,
  CorporateCustomerProductDto,
  CorporateCustomerSummaryDto,
  CorporateCustomerTimePatternDto,
  CorporateDayDistributionDto,
  CorporateMetricsKpisDto,
  CorporateMetricsQueryDto,
  CorporateMetricsReportDto,
  CorporatePeakHourDto,
  ConvenioReportDto,
  ConvenioReportQueryDto,
  ConvenioReportRowDto,
  DailySeriesQueryDto,
  DailySeriesReportDto,
  HourlySalesBucketDto,
  HourlySalesQueryDto,
  HourlySalesReportDto,
  LowRotationProductItemDto,
  LowRotationQueryDto,
  LowRotationReportDto,
  PaymentMethodsBreakdownDto,
  SalesDashboardQueryDto,
  SalesDashboardReportDto,
  TopProductItemDto,
  TopProductsQueryDto,
  TopProductsReportDto,
} from '../dto/sales-reports.dto';

/** PRD §14 FR-CHART-02: daily buckets for 2–60 day inclusive ranges. */
const DAILY_SERIES_MIN_DAYS = 2;
const DAILY_SERIES_MAX_DAYS = 60;

const round2 = (value: number): number =>
  Number((Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2));

const normalizeZero = (value: number): number => {
  const r = round2(value);
  return Object.is(r, -0) ? 0 : r;
};

const round4 = (value: number): number =>
  Number((Math.round((value + Number.EPSILON) * 10000) / 10000).toFixed(4));

const SPANISH_DAY_NAMES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
];

const formatHourAmPm = (hour: number): string => {
  if (hour === 0) return '12:00 AM';
  if (hour < 12) return `${hour}:00 AM`;
  if (hour === 12) return '12:00 PM';
  return `${hour - 12}:00 PM`;
};

@Injectable()
export class SalesReportsService {
  constructor(
    @InjectRepository(Invoice)
    private readonly invoiceRepo: Repository<Invoice>,
    @InjectRepository(InvoiceItem)
    private readonly itemRepo: Repository<InvoiceItem>,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    // Issue #556 stage 12d F1: the users read is bound through the
    // tenant-bound transaction manager (FORCE RLS on users fails closed
    // on a pooled connection); the pooled injection stays for module
    // wiring and as the spec's runtime-teeth tripwire.
    private readonly dataSource: DataSource,
  ) {}

  async getDashboard(
    tenantId: string,
    query?: SalesDashboardQueryDto,
  ): Promise<SalesDashboardReportDto> {
    const bounds = this.resolvePeriodBounds(query?.startDate, query?.endDate);
    const start = bounds.startInclusiveUtc;
    const end = bounds.endInclusiveUtc;
    const whereClause: FindOptionsWhere<Invoice> = {
      tenant_id: tenantId,
      isCanceled: false,
    };

    if (start && end) {
      whereClause.created_at = Between(start, end);
    } else if (start) {
      whereClause.created_at = MoreThanOrEqual(start);
    } else if (end) {
      whereClause.created_at = LessThanOrEqual(end);
    }

    // Issue #581 WU1: invoices is a direct:SIUD RLS-forced table — the
    // pooled find silently returned zero rows under the production
    // NOBYPASSRLS role. Bound read, identical query semantics.
    const invoices = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      (manager) =>
        manager.getRepository(Invoice).find({
          where: whereClause,
          relations: ['items', 'payments'],
          order: { created_at: 'DESC' },
        }),
    );

    let grossSales = 0;
    let netTaxableSales = 0;
    let totalTax = 0;
    let totalDiscounts = 0;

    let cashNio = 0;
    let cashUsd = 0;
    let cardNio = 0;
    let cardUsd = 0;
    let otherPaymentsNio = 0;
    let totalPaymentsNio = 0;

    for (const inv of invoices) {
      grossSales = round2(grossSales + Number(inv.total ?? 0));
      netTaxableSales = round2(netTaxableSales + Number(inv.subtotal ?? 0));
      totalTax = round2(totalTax + Number(inv.totalTax ?? 0));

      if (inv.items && inv.items.length > 0) {
        for (const item of inv.items) {
          totalDiscounts = round2(totalDiscounts + Number(item.discount ?? 0));
        }
      }

      if (inv.payments && inv.payments.length > 0) {
        for (const p of inv.payments) {
          const method = (p.method ?? '').trim().toUpperCase();
          const currency = (p.currency ?? 'NIO').trim().toUpperCase();
          const amount = Number(p.amount ?? 0);
          const exchangeRate = Number(p.exchangeRate ?? 1.0);
          const amountNio =
            Number(p.amountNio ?? 0) > 0
              ? Number(p.amountNio)
              : currency === 'USD'
                ? round2(amount * exchangeRate)
                : amount;

          // AG-08 reporting net: tendered amounts include over-tender change,
          // which must not count as collected money. `changeGiven` defaults to
          // 0 in the schema; legacy rows without the value are treated as
          // zero (reported as an approximation until decomposed).
          const changeRaw = Number(p.changeGiven ?? 0);
          const changeCurrency = (p.changeCurrency ?? 'NIO')
            .trim()
            .toUpperCase();
          const changeNio =
            changeRaw > 0
              ? changeCurrency === 'USD'
                ? round2(changeRaw * exchangeRate)
                : changeRaw
              : 0;
          const effectiveNio = round2(amountNio - changeNio);
          const effectiveUsd =
            changeRaw > 0 && changeCurrency === 'USD'
              ? round2(amount - changeRaw)
              : amount;

          totalPaymentsNio = round2(totalPaymentsNio + effectiveNio);

          if (method === 'CASH' || method === 'EFECTIVO') {
            if (currency === 'USD') {
              cashUsd = round2(cashUsd + effectiveUsd);
            } else {
              cashNio = round2(cashNio + effectiveNio);
            }
          } else if (
            method === 'CARD' ||
            method === 'TARJETA' ||
            method === 'BAC' ||
            method === 'BANPRO'
          ) {
            if (currency === 'USD') {
              cardUsd = round2(cardUsd + effectiveUsd);
            } else {
              cardNio = round2(cardNio + effectiveNio);
            }
          } else {
            otherPaymentsNio = round2(otherPaymentsNio + effectiveNio);
          }
        }
      }
    }

    const invoiceCount = invoices.length;
    const ticketAverage =
      invoiceCount > 0 ? round2(grossSales / invoiceCount) : 0;

    // V2 explicit semantics (spec §7.1/§7.2): same completed rows the legacy
    // fields aggregate over (isCanceled = false, credit notes net in as
    // persisted), expressed through the shared semantics helper.
    const salesTotals = computeSalesReportingTotals(invoices);

    // Batch 7 Slice 3 (PRD §21): voluntary-tip aggregation over the SAME
    // completed-row set. Tips stay strictly separate from Net Sales and every
    // other sales total (PRD §21.3); tipCoverage lets clients distinguish
    // legacy NULL rows from genuine zero-tip sales (AD-10) instead of
    // interpreting missing data as "tips disabled" (PRD §21.4).
    const tipsSummary = computeSalesReportingTipsSummary(invoices);

    const paymentMethodsBreakdown: PaymentMethodsBreakdownDto = {
      cashNio: round2(cashNio),
      cashUsd: round2(cashUsd),
      cardNio: round2(cardNio),
      cardUsd: round2(cardUsd),
      other: round2(otherPaymentsNio),
      totalNio: round2(totalPaymentsNio),
    };

    return {
      // Legacy fields — retained unchanged (spec §7.2/§7.3).
      grossSales: round2(grossSales),
      netTaxableSales: round2(netTaxableSales),
      totalTax: round2(totalTax),
      totalDiscounts: round2(totalDiscounts),
      invoiceCount,
      ticketAverage,

      // V2 additive semantics fields (spec §7.2).
      netSalesNio: salesTotals.netSalesNio,
      preDiscountSalesNio: salesTotals.preDiscountSalesNio,
      completedTicketCount: salesTotals.completedTicketCount,
      averageTicketNetNio: salesTotals.averageTicketNetNio,
      totalTaxNio: salesTotals.totalTaxNio,
      totalDiscountsNio: salesTotals.totalDiscountsNio,

      // S1c-3 (additive): per-origin discount attribution computed by the
      // shared semantics helper over the SAME completed-row set as every
      // total above. The four fields reconcile exactly against
      // totalDiscountsNio; discountOriginUnattributedNio carries the
      // legacy/unknown remainder (never a fabricated zero).
      manualDiscountNio: salesTotals.manualDiscountNio,
      promotionDiscountNio: salesTotals.promotionDiscountNio,
      loyaltyDiscountNio: salesTotals.loyaltyDiscountNio,
      discountOriginUnattributedNio: salesTotals.discountOriginUnattributedNio,

      // Batch 7 (PRD §21): additive tip summary — never folded into any
      // sales total above.
      tipsSummary: {
        totalTipsNio: tipsSummary.totalTipsNio,
        tippedTicketCount: tipsSummary.tippedTicketCount,
        averageTipNio: tipsSummary.averageTipNio,
        tipRate: tipsSummary.tipRate,
        tipCoverage: {
          recordedInvoicesCount: tipsSummary.tipCoverage.recordedInvoicesCount,
          totalInvoicesCount: tipsSummary.tipCoverage.totalInvoicesCount,
        },
      },

      paymentMethodsBreakdown,
      reportingPeriod: {
        timezone: 'America/Managua',
        localStartDate: bounds.localStartDate ?? null,
        localEndDate: bounds.localEndDate ?? null,
      },
      startDate: query?.startDate,
      endDate: query?.endDate,
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Daily Sales Trend (Dashboard V2 Batch 5a, PRD §14).
   *
   * §7.2 cross-widget invariant: the invoice set is selected with EXACTLY the
   * same query as getDashboard (same tenant predicate, same completed-sale
   * filter `isCanceled = false`, same inclusive `created_at` bounds), so
   * `Σ days.netSalesNio === getDashboard(tenantId, query).netSalesNio` over
   * any period. Rows are bucketed by their Managua local day
   * (resolveInvoiceLocalDayBucket: localIssueDate, legacy fallback created_at
   * → Managua); buckets outside the range are clamped to the nearest boundary
   * so the parity invariant holds unconditionally.
   *
   * Range window: 2–60 days inclusive (FR-CHART-02). A single day must use
   * the existing hourly route; longer ranges are a later roadmap batch.
   */
  async getDashboardDailySeries(
    tenantId: string,
    query?: DailySeriesQueryDto,
  ): Promise<DailySeriesReportDto> {
    const startDateStr = query?.startDate?.trim();
    const endDateStr = query?.endDate?.trim();
    if (!startDateStr || !endDateStr) {
      throw new BadRequestException(
        'startDate and endDate are both required for the daily series',
      );
    }

    const bounds = this.resolvePeriodBounds(startDateStr, endDateStr);
    // Both inputs were date keys, so both bounds and their local keys exist.
    const start = bounds.startInclusiveUtc;
    const end = bounds.endInclusiveUtc;
    const { localStartDate, localEndDate } = bounds;
    if (!start || !end || !localStartDate || !localEndDate) {
      // Unreachable: both inputs were validated calendar date keys, so
      // resolveReportingBounds always resolves both bounds (see parseDayRange).
      throw new Error(
        `Unresolvable daily-series bounds for '${startDateStr}'..'${endDateStr}'`,
      );
    }

    const dayCount = localDateKeySpanDays(localStartDate, localEndDate);
    if (dayCount < DAILY_SERIES_MIN_DAYS || dayCount > DAILY_SERIES_MAX_DAYS) {
      throw new BadRequestException(
        `Daily series supports a ${DAILY_SERIES_MIN_DAYS}-${DAILY_SERIES_MAX_DAYS} day range; got ${dayCount} day(s).` +
          ' Use the hourly-sales route for a single day.',
      );
    }

    // Issue #581 WU1 / #592: bound invoice read, identical semantics to the
    // dashboard KPI read (same where-clause, different ordering need).
    const invoices = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      (manager) =>
        manager.getRepository(Invoice).find({
          where: {
            tenant_id: tenantId,
            isCanceled: false,
            created_at: Between(start, end),
          },
          order: { created_at: 'ASC' },
        }),
    );

    const days = computeDailySalesSeries(
      localStartDate,
      localEndDate,
      invoices,
    );

    return {
      days,
      reportingPeriod: {
        timezone: 'America/Managua',
        localStartDate,
        localEndDate,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Sales by Hour (PRD §14 FR-HOURLY-01/02/03, Dashboard V2 Batch 5c-backend).
   *
   * Two modes:
   *
   * - Single day (legacy): optional `date`, defaulting to today. Response
   *   shape unchanged except the additive `meta: { dayCount: 1 }` and the
   *   additive per-bucket `netSalesNio`.
   * - Range (FR-HOURLY-01): `startDate`/`endDate` (both required together,
   *   mutually exclusive with `date`), 2–60 days inclusive — the same
   *   ReportingPeriod validation and BadRequest-before-read discipline as
   *   the daily series. Buckets aggregate the WHOLE range per hour-of-day
   *   so clients can show an averaged distribution; `meta.dayCount` carries
   *   the number of aggregated days.
   *
   * FR-HOURLY-03 reconciliation: each bucket gains `netSalesNio`
   * (Σ invoice.subtotal, post-discount, pre-tax, credit notes net in as
   * persisted) over EXACTLY the same invoice set and predicate as the KPI
   * route (tenant + `isCanceled = false` + inclusive created_at bounds), so
   * `Σ buckets.netSalesNio === getDashboard(...).netSalesNio` over the same
   * window. The legacy post-tax `totalSales` fields stay byte-identical
   * (hour-of-day is still the legacy UTC hour of `created_at`).
   */
  async getHourlySales(
    tenantId: string,
    query?: HourlySalesQueryDto,
  ): Promise<HourlySalesReportDto> {
    const requestedDate = query?.date?.trim();
    const requestedStart = query?.startDate?.trim();
    const requestedEnd = query?.endDate?.trim();
    const hasRange = Boolean(
      (requestedStart && requestedStart.length > 0) ||
      (requestedEnd && requestedEnd.length > 0),
    );

    let start: Date;
    let end: Date;
    let dateKey: string;
    let dayCount: number;

    if (hasRange) {
      if (requestedDate) {
        throw new BadRequestException(
          'Provide either a single date or a startDate/endDate range, not both.',
        );
      }
      if (!requestedStart || !requestedEnd) {
        throw new BadRequestException(
          'startDate and endDate are both required for the hourly-sales range',
        );
      }

      const bounds = this.resolvePeriodBounds(requestedStart, requestedEnd);
      const rangeStart = bounds.startInclusiveUtc;
      const rangeEnd = bounds.endInclusiveUtc;
      const { localStartDate, localEndDate } = bounds;
      if (!rangeStart || !rangeEnd || !localStartDate || !localEndDate) {
        // Unreachable: both inputs were validated calendar date keys.
        throw new Error(
          `Unresolvable hourly-sales bounds for '${requestedStart}'..'${requestedEnd}'`,
        );
      }

      dayCount = localDateKeySpanDays(localStartDate, localEndDate);
      if (
        dayCount < DAILY_SERIES_MIN_DAYS ||
        dayCount > DAILY_SERIES_MAX_DAYS
      ) {
        throw new BadRequestException(
          `Hourly sales supports a ${DAILY_SERIES_MIN_DAYS}-${DAILY_SERIES_MAX_DAYS} day range; got ${dayCount} day(s).` +
            ' Use the date parameter for a single day.',
        );
      }

      start = rangeStart;
      end = rangeEnd;
      dateKey = localStartDate;
    } else {
      const parsed = this.parseDayRange(query?.date);
      start = parsed.start;
      end = parsed.end;
      dateKey = parsed.dateStr;
      dayCount = 1;
    }

    // Issue #581 WU1: bound invoice read (see getDashboard). Same predicate
    // and bounds shape as the KPI route over the same window (FR-HOURLY-03
    // parity): tenant + isCanceled = false + inclusive created_at bounds.
    const invoices = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      (manager) =>
        manager.getRepository(Invoice).find({
          where: {
            tenant_id: tenantId,
            isCanceled: false,
            created_at: Between(start, end),
          },
          order: { created_at: 'ASC' },
        }),
    );

    const hourlyBuckets: HourlySalesBucketDto[] = Array.from(
      { length: 24 },
      (_, hour) => ({
        hour,
        invoiceCount: 0,
        totalSales: 0,
        netSalesNio: 0,
      }),
    );

    let totalSales = 0;
    let totalInvoices = 0;

    for (const inv of invoices) {
      const invDate = new Date(inv.created_at);
      const hour = managuaHourBucket(invDate);
      if (hour >= 0 && hour < 24) {
        const amount = Number(inv.total ?? 0);
        const netAmount = Number(inv.subtotal ?? 0);
        hourlyBuckets[hour].invoiceCount += 1;
        hourlyBuckets[hour].totalSales = round2(
          hourlyBuckets[hour].totalSales + amount,
        );
        hourlyBuckets[hour].netSalesNio = round2(
          hourlyBuckets[hour].netSalesNio + netAmount,
        );
        totalSales = round2(totalSales + amount);
        totalInvoices += 1;
      }
    }

    return {
      date: dateKey,
      totalSales: round2(totalSales),
      totalInvoices,
      meta: { dayCount },
      generatedAt: new Date().toISOString(),
      hourly: hourlyBuckets,
    };
  }

  async getTopProducts(
    tenantId: string,
    query?: TopProductsQueryDto,
  ): Promise<TopProductsReportDto> {
    const { startInclusiveUtc: start, endInclusiveUtc: end } =
      this.resolvePeriodBounds(query?.startDate, query?.endDate);
    const limit = query?.limit != null && query.limit > 0 ? query.limit : 10;

    const whereClause: FindOptionsWhere<Invoice> = {
      tenant_id: tenantId,
      isCanceled: false,
    };

    if (start && end) {
      whereClause.created_at = Between(start, end);
    } else if (start) {
      whereClause.created_at = MoreThanOrEqual(start);
    } else if (end) {
      whereClause.created_at = LessThanOrEqual(end);
    }

    // Issue #581 WU1: bound invoice read (see getDashboard).
    const invoices = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      (manager) =>
        manager.getRepository(Invoice).find({
          where: whereClause,
          relations: ['items'],
        }),
    );

    const productAggregates = new Map<
      string,
      {
        productId: string;
        productName: string;
        totalQuantity: number;
        totalRevenue: number;
        netRevenueNio: number;
      }
    >();

    for (const inv of invoices) {
      if (inv.items && inv.items.length > 0) {
        // FR-PRODUCT-01: per-line Net Sales (post-discount, pre-tax) with
        // any per-invoice rounding residue allocated so that
        // Σ products.netRevenueNio reconciles exactly with the KPI
        // netSalesNio over the same invoice set (see
        // allocateInvoiceLineNetSales for the largest-remainder policy).
        const lineNets = allocateInvoiceLineNetSales(inv);
        inv.items.forEach((item, lineIndex) => {
          const key = item.productId || item.productName || 'unknown';
          const existing = productAggregates.get(key);
          const qty = Number(item.quantity ?? 0);
          const revenue = Number(item.total ?? 0);
          const netRevenue = lineNets[lineIndex] ?? 0;

          if (existing) {
            existing.totalQuantity = round4(existing.totalQuantity + qty);
            existing.totalRevenue = round2(existing.totalRevenue + revenue);
            existing.netRevenueNio = round2(
              existing.netRevenueNio + netRevenue,
            );
          } else {
            productAggregates.set(key, {
              productId: item.productId,
              productName: item.productName || 'Producto sin nombre',
              totalQuantity: round4(qty),
              totalRevenue: round2(revenue),
              netRevenueNio: round2(netRevenue),
            });
          }
        });
      }
    }

    const sortedProducts: TopProductItemDto[] = Array.from(
      productAggregates.values(),
    )
      .sort((a, b) => {
        if (b.totalQuantity !== a.totalQuantity) {
          return b.totalQuantity - a.totalQuantity;
        }
        return b.totalRevenue - a.totalRevenue;
      })
      .slice(0, limit);

    // FR-PRODUCT-01 authoritative share denominator: the period's Net Sales
    // over the SAME bounded invoice set read above, computed with the same
    // shared semantics helper the dashboard KPI uses — never the deprecated
    // tax-inclusive `totalRevenue` (Σ item.total) and never a second read.
    // Because the read filters `isCanceled = false`, every row is a completed
    // sale, so this equals `getDashboard(query).netSalesNio` over the window.
    const periodNetSalesNio = computeSalesReportingTotals(invoices).netSalesNio;

    return {
      startDate: query?.startDate,
      endDate: query?.endDate,
      generatedAt: new Date().toISOString(),
      periodNetSalesNio,
      products: sortedProducts,
    };
  }

  async getCashierPerformance(
    tenantId: string,
    query?: CashierPerformanceQueryDto,
  ): Promise<CashierPerformanceReportDto> {
    const { startInclusiveUtc: start, endInclusiveUtc: end } =
      this.resolvePeriodBounds(query?.startDate, query?.endDate);
    const whereClause: FindOptionsWhere<Invoice> = {
      tenant_id: tenantId,
    };

    if (start && end) {
      whereClause.created_at = Between(start, end);
    } else if (start) {
      whereClause.created_at = MoreThanOrEqual(start);
    } else if (end) {
      whereClause.created_at = LessThanOrEqual(end);
    }

    // Issue #581 WU1: bound invoice read (see getDashboard) — joins the
    // users read, which was already bound in issue #556 stage 12d F1.
    const invoices = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      (manager) =>
        manager.getRepository(Invoice).find({
          where: whereClause,
        }),
    );

    // Issue #556 stage 12d F1: users is FORCE-RLS-protected — a pooled
    // read here silently returned zero rows and every cashier name
    // degraded to the raw id. Bound read, identical query semantics.
    const users = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      (manager) =>
        manager.getRepository(User).find({
          where: { tenant_id: tenantId },
        }),
    );
    const userMap = new Map<string, string>();
    for (const u of users) {
      userMap.set(u.id, u.name);
    }

    const shiftWhereClause: FindOptionsWhere<CashShiftSession> = {
      tenant_id: tenantId,
      status: CashShiftStatus.CLOSED,
    };

    if (start && end) {
      shiftWhereClause.closed_at = Between(start, end);
    } else if (start) {
      shiftWhereClause.closed_at = MoreThanOrEqual(start);
    } else if (end) {
      shiftWhereClause.closed_at = LessThanOrEqual(end);
    }

    const closedShifts = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      (manager) =>
        manager.getRepository(CashShiftSession).find({
          where: shiftWhereClause,
        }),
    );

    const cashierAggregates = new Map<
      string,
      {
        userId: string;
        cashierName: string;
        invoiceCount: number;
        totalSales: number;
        voidCount: number;
        voidAmountNio: number;
        shiftCount: number;
        shiftsWithDiscrepancyCount: number;
        cashDiscrepancyNetNio: number;
        cashDiscrepancyAbsNio: number;
      }
    >();

    const getOrCreateCashier = (userId: string, fallbackName?: string) => {
      const existing = cashierAggregates.get(userId);
      if (existing) {
        return existing;
      }
      const trimmedFallback = fallbackName?.trim();
      const cashierName =
        userMap.get(userId) ||
        (trimmedFallback ? trimmedFallback : undefined) ||
        (userId !== 'unknown' ? userId : 'Desconocido');
      const created = {
        userId,
        cashierName,
        invoiceCount: 0,
        totalSales: 0,
        voidCount: 0,
        voidAmountNio: 0,
        shiftCount: 0,
        shiftsWithDiscrepancyCount: 0,
        cashDiscrepancyNetNio: 0,
        cashDiscrepancyAbsNio: 0,
      };
      cashierAggregates.set(userId, created);
      return created;
    };

    for (const inv of invoices) {
      const userId = inv.userId || 'unknown';
      const entry = getOrCreateCashier(userId);
      const total = Number(inv.total ?? 0);

      if (inv.isCanceled || inv.type === 'creditNote') {
        entry.voidCount += 1;
        entry.voidAmountNio = normalizeZero(
          entry.voidAmountNio + Math.abs(total),
        );
      } else {
        entry.invoiceCount += 1;
        entry.totalSales = normalizeZero(entry.totalSales + total);
      }
    }

    for (const shift of closedShifts) {
      const userId = shift.cashier_id || 'unknown';
      const entry = getOrCreateCashier(userId, shift.cashier_name);
      entry.shiftCount += 1;
      const rawDiff = Number(shift.difference_nio ?? 0);
      const diff = Number.isFinite(rawDiff) ? normalizeZero(rawDiff) : 0;
      if (diff !== 0) {
        entry.shiftsWithDiscrepancyCount += 1;
      }
      entry.cashDiscrepancyNetNio = normalizeZero(
        entry.cashDiscrepancyNetNio + diff,
      );
      entry.cashDiscrepancyAbsNio = normalizeZero(
        entry.cashDiscrepancyAbsNio + Math.abs(diff),
      );
    }

    const cashiers: CashierPerformanceItemDto[] = Array.from(
      cashierAggregates.values(),
    )
      .map((c) => ({
        ...c,
        ticketAverage:
          c.invoiceCount > 0 ? normalizeZero(c.totalSales / c.invoiceCount) : 0,
      }))
      .sort(
        (a, b) =>
          b.totalSales - a.totalSales ||
          b.voidAmountNio - a.voidAmountNio ||
          b.cashDiscrepancyAbsNio - a.cashDiscrepancyAbsNio ||
          a.cashierName.localeCompare(b.cashierName),
      );

    return {
      startDate: query?.startDate,
      endDate: query?.endDate,
      generatedAt: new Date().toISOString(),
      cashiers,
    };
  }

  /**
   * Date parsing is consolidated behind the shared ReportingPeriod resolver
   * (spec §6.1/§6.2). NOTE: InventoryReportsService still parses its own
   * dates and migrates to this resolver in a later roadmap batch (Batch 1
   * keeps the diff small by design).
   *
   * Legacy one-sided/unbounded inputs are preserved: absent or unparseable
   * bounds resolve as unbounded. Inverted or invalid calendar dates are now
   * rejected with 400 instead of silently returning empty/invalid results.
   */
  private resolvePeriodBounds(
    startDateStr?: string,
    endDateStr?: string,
  ): ResolvedReportingBounds {
    try {
      return resolveReportingBounds(startDateStr, endDateStr);
    } catch (error) {
      if (error instanceof ReportingPeriodValidationError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  private parseDayRange(dateStr?: string): {
    dateStr: string;
    start: Date;
    end: Date;
  } {
    const requested = dateStr?.trim();
    let dateKey: string;
    if (!requested) {
      dateKey = currentLocalDateKey();
    } else {
      // Legacy tolerance: embedded timestamps were truncated at the 'T'.
      const candidate = requested.split('T')[0];
      try {
        dateKey = parseLocalDateKey(candidate);
      } catch (error) {
        if (error instanceof ReportingPeriodValidationError) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }
    }

    const bounds = this.resolvePeriodBounds(dateKey, dateKey);
    const start = bounds.startInclusiveUtc;
    const end = bounds.endInclusiveUtc;
    if (!start || !end) {
      // Unreachable: a validated date key always resolves both bounds.
      throw new Error(`Unresolvable day range for '${dateKey}'`);
    }

    return {
      dateStr: dateKey,
      start,
      end,
    };
  }

  async getCorporateMetrics(
    tenantId: string,
    query?: CorporateMetricsQueryDto,
  ): Promise<CorporateMetricsReportDto> {
    const bounds = this.resolvePeriodBounds(query?.startDate, query?.endDate);
    const start = bounds.startInclusiveUtc;
    const end = bounds.endInclusiveUtc;

    const whereClause: FindOptionsWhere<Invoice> = {
      tenant_id: tenantId,
      isCanceled: false,
    };

    if (start && end) {
      whereClause.created_at = Between(start, end);
    } else if (start) {
      whereClause.created_at = MoreThanOrEqual(start);
    } else if (end) {
      whereClause.created_at = LessThanOrEqual(end);
    }

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const invoices = await manager.getRepository(Invoice).find({
          where: whereClause,
          relations: ['items'],
        });

        const customers = await manager.getRepository(Customer).find({
          where: { tenant_id: tenantId },
        });
        const customerMap = new Map<string, Customer>();
        for (const c of customers) {
          customerMap.set(c.id, c);
        }

        const promotions = await manager.getRepository(Promotion).find({
          where: { tenant_id: tenantId, is_active: true },
        });
        const convenioByCustomerId = new Map<string, Promotion>();
        for (const p of promotions) {
          if (p.target_customer_id) {
            convenioByCustomerId.set(p.target_customer_id, p);
          }
        }

        interface CustomerProductAccumulator {
          productId: string;
          productName: string;
          quantity: number;
          netSalesNio: number;
          discountNio: number;
        }

        interface CustomerBucket {
          customerId: string;
          customerName: string;
          customerTaxId: string | null;
          customerType: string | null;
          ticketCount: number;
          grossSalesNio: number;
          discountNio: number;
          netSalesNio: number;
          products: Map<string, CustomerProductAccumulator>;
          dayCounts: number[];
          dayNetSales: number[];
          hourCounts: number[];
          hourNetSales: number[];
        }

        const buckets = new Map<string, CustomerBucket>();

        const globalProducts = new Map<string, CustomerProductAccumulator>();
        const globalDayCounts: number[] = [0, 0, 0, 0, 0, 0, 0];
        const globalDayNetSales: number[] = [0, 0, 0, 0, 0, 0, 0];
        const globalHourCounts: number[] = Array.from(
          { length: 24 },
          (): number => 0,
        );
        const globalHourNetSales: number[] = Array.from(
          { length: 24 },
          (): number => 0,
        );

        const createEmptyBucket = (
          id: string,
          name: string,
          taxId: string | null,
          type: string | null,
        ): CustomerBucket => ({
          customerId: id,
          customerName: name,
          customerTaxId: taxId,
          customerType: type,
          ticketCount: 0,
          grossSalesNio: 0,
          discountNio: 0,
          netSalesNio: 0,
          products: new Map<string, CustomerProductAccumulator>(),
          dayCounts: [0, 0, 0, 0, 0, 0, 0],
          dayNetSales: [0, 0, 0, 0, 0, 0, 0],
          hourCounts: Array.from({ length: 24 }, (): number => 0),
          hourNetSales: Array.from({ length: 24 }, (): number => 0),
        });

        // Pre-populate any customer of type 'EMPRESA' or with an active convenio
        for (const cust of customers) {
          if (
            cust.customer_type === 'EMPRESA' ||
            convenioByCustomerId.has(cust.id)
          ) {
            buckets.set(
              cust.id,
              createEmptyBucket(
                cust.id,
                cust.name,
                cust.tax_id || null,
                cust.customer_type || null,
              ),
            );
          }
        }

        for (const inv of invoices) {
          const cId = inv.customerId?.trim();
          if (!cId || cId === 'CONSUMIDOR FINAL' || cId === 'ANONYMOUS')
            continue;

          let bucket = buckets.get(cId);
          if (!bucket) {
            const cust = customerMap.get(cId);
            // Only aggregate if the customer is an EMPRESA or has a linked convenio
            if (
              cust?.customer_type === 'EMPRESA' ||
              convenioByCustomerId.has(cId)
            ) {
              bucket = createEmptyBucket(
                cId,
                cust?.name || inv.customerName || 'Empresa sin nombre',
                cust?.tax_id || inv.customerTaxId || null,
                cust?.customer_type || 'EMPRESA',
              );
              buckets.set(cId, bucket);
            } else {
              // Individual consumer or anonymous sale without convenio; skip from B2B metrics
              continue;
            }
          }

          bucket.ticketCount += 1;

          const invNetSales = Number(inv.subtotal || 0);

          // Managua local date time (UTC-6 year-round)
          const epochMs = new Date(inv.created_at).getTime() - 6 * 3600 * 1000;
          const localDate = new Date(epochMs);
          const dayOfWeek = localDate.getUTCDay(); // 0..6
          const hour = localDate.getUTCHours(); // 0..23

          bucket.dayCounts[dayOfWeek] += 1;
          bucket.dayNetSales[dayOfWeek] += invNetSales;
          bucket.hourCounts[hour] += 1;
          bucket.hourNetSales[hour] += invNetSales;

          globalDayCounts[dayOfWeek] += 1;
          globalDayNetSales[dayOfWeek] += invNetSales;
          globalHourCounts[hour] += 1;
          globalHourNetSales[hour] += invNetSales;

          let invPromoDiscount = 0;
          if (inv.items && inv.items.length > 0) {
            for (const item of inv.items) {
              let itemPromoDiscount = 0;
              if (
                item.discountOrigin &&
                typeof item.discountOrigin === 'object'
              ) {
                const promoVal = (
                  item.discountOrigin as Record<string, unknown>
                ).promotion;
                if (typeof promoVal === 'number' && promoVal > 0) {
                  itemPromoDiscount = promoVal;
                }
              }
              if (itemPromoDiscount === 0 && Number(item.discount || 0) > 0) {
                itemPromoDiscount = Number(item.discount || 0);
              }
              invPromoDiscount += itemPromoDiscount;

              const pKey =
                item.productId || item.productName || 'unknown-product';
              const itemQty = Number(item.quantity || 0);
              const itemNet = Number(item.total || 0);

              // Accumulate in company products
              let companyProd = bucket.products.get(pKey);
              if (!companyProd) {
                companyProd = {
                  productId: item.productId || pKey,
                  productName: item.productName || 'Producto',
                  quantity: 0,
                  netSalesNio: 0,
                  discountNio: 0,
                };
                bucket.products.set(pKey, companyProd);
              }
              companyProd.quantity += itemQty;
              companyProd.netSalesNio += itemNet;
              companyProd.discountNio += itemPromoDiscount;

              // Accumulate in global products
              let globProd = globalProducts.get(pKey);
              if (!globProd) {
                globProd = {
                  productId: item.productId || pKey,
                  productName: item.productName || 'Producto',
                  quantity: 0,
                  netSalesNio: 0,
                  discountNio: 0,
                };
                globalProducts.set(pKey, globProd);
              }
              globProd.quantity += itemQty;
              globProd.netSalesNio += itemNet;
              globProd.discountNio += itemPromoDiscount;
            }
          }

          bucket.netSalesNio += invNetSales;
          bucket.discountNio += invPromoDiscount;
          bucket.grossSalesNio += invNetSales + invPromoDiscount;
        }

        const buildTopProducts = (
          productsMap: Map<string, CustomerProductAccumulator>,
          limit = 5,
        ): CorporateCustomerProductDto[] => {
          const list = Array.from(productsMap.values()).map((p) => ({
            productId: p.productId,
            productName: p.productName,
            quantity: round2(p.quantity),
            netSalesNio: round2(p.netSalesNio),
            discountNio: round2(p.discountNio),
          }));

          list.sort((a, b) => {
            if (b.quantity !== a.quantity) {
              return b.quantity - a.quantity;
            }
            return b.netSalesNio - a.netSalesNio;
          });

          return list.slice(0, limit);
        };

        const buildTimePattern = (
          dayCounts: number[],
          dayNetSales: number[],
          hourCounts: number[],
          hourNetSales: number[],
        ): CorporateCustomerTimePatternDto => {
          const daysOfWeek: CorporateDayDistributionDto[] = dayCounts.map(
            (count, dayIndex) => ({
              dayOfWeek: dayIndex,
              dayName: SPANISH_DAY_NAMES[dayIndex],
              ticketCount: count,
              netSalesNio: round2(dayNetSales[dayIndex]),
            }),
          );

          const peakHours: CorporatePeakHourDto[] = hourCounts
            .map((count, hourIndex) => ({
              hour: hourIndex,
              formattedHour: formatHourAmPm(hourIndex),
              ticketCount: count,
              netSalesNio: round2(hourNetSales[hourIndex]),
            }))
            .filter((h) => h.ticketCount > 0)
            .sort((a, b) => {
              if (b.ticketCount !== a.ticketCount) {
                return b.ticketCount - a.ticketCount;
              }
              return b.netSalesNio - a.netSalesNio;
            })
            .slice(0, 5);

          return { daysOfWeek, peakHours };
        };

        const companies: CorporateCustomerSummaryDto[] = [];
        let totalGross = 0;
        let totalDiscount = 0;
        let totalNet = 0;
        let totalTickets = 0;

        for (const bucket of buckets.values()) {
          const convenio = convenioByCustomerId.get(bucket.customerId);
          const gross = round2(bucket.grossSalesNio);
          const discount = round2(bucket.discountNio);
          const net = round2(bucket.netSalesNio);
          const rate = gross > 0 ? round2((discount / gross) * 100) : 0;
          const avgTicket =
            bucket.ticketCount > 0 ? round2(net / bucket.ticketCount) : 0;

          totalGross += gross;
          totalDiscount += discount;
          totalNet += net;
          totalTickets += bucket.ticketCount;

          companies.push({
            customerId: bucket.customerId,
            customerName: bucket.customerName,
            customerTaxId: bucket.customerTaxId,
            customerType: bucket.customerType,
            convenioCode: convenio?.code || null,
            convenioName: convenio?.name || null,
            ticketCount: bucket.ticketCount,
            grossSalesNio: gross,
            discountNio: discount,
            netSalesNio: net,
            effectiveDiscountRate: rate,
            averageTicketNio: avgTicket,
            topProducts: buildTopProducts(bucket.products, 5),
            timePattern: buildTimePattern(
              bucket.dayCounts,
              bucket.dayNetSales,
              bucket.hourCounts,
              bucket.hourNetSales,
            ),
          });
        }

        // Sort ranking by netSalesNio descending, then ticketCount descending
        companies.sort((a, b) => {
          if (b.netSalesNio !== a.netSalesNio) {
            return b.netSalesNio - a.netSalesNio;
          }
          return b.ticketCount - a.ticketCount;
        });

        totalGross = round2(totalGross);
        totalDiscount = round2(totalDiscount);
        totalNet = round2(totalNet);
        const overallAvgTicket =
          totalTickets > 0 ? round2(totalNet / totalTickets) : 0;
        const overallRate =
          totalGross > 0 ? round2((totalDiscount / totalGross) * 100) : 0;

        const kpis: CorporateMetricsKpisDto = {
          totalCorporateGrossSalesNio: totalGross,
          totalCorporateDiscountNio: totalDiscount,
          totalCorporateNetSalesNio: totalNet,
          totalCorporateTickets: totalTickets,
          overallAverageTicketNio: overallAvgTicket,
          overallEffectiveDiscountRate: overallRate,
          activeCompaniesCount: companies.filter(
            (c) => c.ticketCount > 0 || c.convenioCode !== null,
          ).length,
        };

        const globalTimePattern = buildTimePattern(
          globalDayCounts,
          globalDayNetSales,
          globalHourCounts,
          globalHourNetSales,
        );

        return {
          startDate: query?.startDate,
          endDate: query?.endDate,
          generatedAt: new Date().toISOString(),
          kpis,
          companies,
          overallTopProducts: buildTopProducts(globalProducts, 10),
          overallDayDistribution: globalTimePattern.daysOfWeek,
          overallPeakHours: globalTimePattern.peakHours,
        };
      },
    );
  }

  /**
   * Issue #949 (S1/S4/S7, D3): convenio consumption aggregation by
   * `(invoice_items.promotion_id, invoices.customer_id)`. The dueño sees
   * which companies buy the most under a commercial convenio, with the
   * accumulated amount and usage count, so renewals/key accounts can be
   * negotiated.
   *
   * Tenant scoping: the whole read runs inside `runInTenantTransaction`
   * (bound `app.tenant_id`, RLS-evaluated) and every read is additionally
   * tenant-predicated, mirroring `getCorporateMetrics`. Only completed
   * documents (`isCanceled = false`) in the resolved reporting period
   * aggregate.
   *
   * Amount convention: a line's promotion portion is
   * `discount_origin.promotion` when positive, falling back to the line's
   * `discount` when a positive promotion portion is absent — the SAME
   * fallback convention as `getCorporateMetrics`. Only lines with a
   * POSITIVE portion join a bucket, so a row's amounts are always discounts
   * actually attributed to the convenio.
   *
   * Legacy rows: lines with `promotion_id` NULL but a positive promotion
   * portion aggregate per customer under `promotionId: null` (no
   * promotion code/name is fabricated for them), so no discount is lost
   * from the report.
   *
   * Ordering: `totalDiscountNio` DESC with the stable tie-break
   * promotionId then customerId (nulls sort first as ''), so pagination
   * and dashboards see a deterministic order.
   */
  async getConvenioReport(
    tenantId: string,
    query?: ConvenioReportQueryDto,
  ): Promise<ConvenioReportDto> {
    const bounds = this.resolvePeriodBounds(query?.startDate, query?.endDate);
    const start = bounds.startInclusiveUtc;
    const end = bounds.endInclusiveUtc;

    const whereClause: FindOptionsWhere<Invoice> = {
      tenant_id: tenantId,
      isCanceled: false,
    };

    if (start && end) {
      whereClause.created_at = Between(start, end);
    } else if (start) {
      whereClause.created_at = MoreThanOrEqual(start);
    } else if (end) {
      whereClause.created_at = LessThanOrEqual(end);
    }

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const invoices = await manager.getRepository(Invoice).find({
          where: whereClause,
          relations: ['items'],
        });

        const customers = await manager.getRepository(Customer).find({
          where: { tenant_id: tenantId },
        });
        const customerById = new Map<string, Customer>();
        for (const customer of customers) {
          customerById.set(customer.id, customer);
        }

        // NOT filtered by is_active: a convenio may be deactivated after
        // the period; its historical lines must still resolve code/name.
        const promotions = await manager.getRepository(Promotion).find({
          where: { tenant_id: tenantId },
        });
        const promotionById = new Map<string, Promotion>();
        for (const promotion of promotions) {
          promotionById.set(promotion.id, promotion);
        }

        interface ConvenioBucket {
          promotionId: string | null;
          customerId: string | null;
          customerName: string | null;
          totalDiscountNio: number;
          invoiceIds: Set<string>;
          itemCount: number;
        }

        const LEGACY_PROMOTION_KEY = '__legacy_null_promotion__';
        const NO_CUSTOMER_KEY = '__no_customer__';
        const buckets = new Map<string, ConvenioBucket>();

        const bucketKey = (
          promotionId: string | null,
          customerId: string | null,
        ): string =>
          `${promotionId ?? LEGACY_PROMOTION_KEY}|${customerId ?? NO_CUSTOMER_KEY}`;

        for (const invoice of invoices) {
          // Defense-in-depth with the `isCanceled = false` predicate: a
          // canceled document must NEVER aggregate into a convenio row
          // (same-day cancellation only, DGI norms).
          if (invoice.isCanceled === true) continue;
          const customerId = invoice.customerId?.trim() || null;
          if (!invoice.items || invoice.items.length === 0) continue;

          for (const item of invoice.items) {
            // Same fallback convention as getCorporateMetrics: the
            // promotion portion of the breakdown when present and
            // positive, otherwise the line discount when positive.
            let promotionPortion = 0;
            if (
              item.discountOrigin &&
              typeof item.discountOrigin === 'object'
            ) {
              const promoVal = (item.discountOrigin as Record<string, unknown>)
                .promotion;
              if (typeof promoVal === 'number' && promoVal > 0) {
                promotionPortion = promoVal;
              }
            }
            if (promotionPortion === 0 && Number(item.discount || 0) > 0) {
              promotionPortion = Number(item.discount || 0);
            }
            if (!(promotionPortion > 0)) continue;

            const promotionId = item.promotionId?.trim() || null;
            const key = bucketKey(promotionId, customerId);
            let bucket = buckets.get(key);
            if (!bucket) {
              const customer = customerId
                ? customerById.get(customerId)
                : undefined;
              bucket = {
                promotionId,
                customerId,
                customerName: customer?.name || invoice.customerName || null,
                totalDiscountNio: 0,
                invoiceIds: new Set<string>(),
                itemCount: 0,
                // promotionCode/promotionName are resolved at row build
                // time from the promotion map, never fabricated.
              };
              buckets.set(key, bucket);
            }

            bucket.totalDiscountNio += promotionPortion;
            bucket.invoiceIds.add(invoice.id);
            bucket.itemCount += 1;
          }
        }

        const rows: ConvenioReportRowDto[] = Array.from(buckets.values()).map(
          (bucket) => {
            const promotion = bucket.promotionId
              ? promotionById.get(bucket.promotionId)
              : undefined;
            return {
              promotionId: bucket.promotionId,
              promotionCode: promotion?.code ?? null,
              promotionName: promotion?.name ?? null,
              customerId: bucket.customerId,
              customerName: bucket.customerName,
              totalDiscountNio: round2(bucket.totalDiscountNio),
              usageCount: bucket.invoiceIds.size,
              itemCount: bucket.itemCount,
            };
          },
        );

        rows.sort((a, b) => {
          if (b.totalDiscountNio !== a.totalDiscountNio) {
            return b.totalDiscountNio - a.totalDiscountNio;
          }
          const promotionTie = (a.promotionId ?? '').localeCompare(
            b.promotionId ?? '',
          );
          if (promotionTie !== 0) return promotionTie;
          return (a.customerId ?? '').localeCompare(b.customerId ?? '');
        });

        return {
          rows,
          startDate: query?.startDate,
          endDate: query?.endDate,
          generatedAt: new Date().toISOString(),
        };
      },
    );
  }

  /**
   * Issue #1028: Low-rotation and zero-sales active products report.
   * Evaluates active products against completed (non-canceled) invoices in
   * the Managua-local date window, enriches DIRECT_STOCK products with live
   * Insumo stock & CPP valuation, and tracks all-time last positive sale date.
   */
  async getLowRotationReport(
    tenantId: string,
    query?: LowRotationQueryDto,
  ): Promise<LowRotationReportDto> {
    const {
      localStartDate,
      localEndDate,
      periodDays,
      startInclusiveUtc,
      endInclusiveUtc,
    } = this.resolveLowRotationPeriod(query?.startDate, query?.endDate);

    const limit = Math.min(Math.max(query?.limit ?? 50, 1), 200);
    const categoryCode = query?.categoryCode?.trim() || undefined;
    const generatedAt = new Date().toISOString();

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager): Promise<LowRotationReportDto> => {
        const productWhere: FindOptionsWhere<Product> = {
          tenant_id: tenantId,
          is_active: true,
        };
        if (categoryCode) {
          productWhere.category_code = categoryCode;
        }

        const activeProducts = await manager.getRepository(Product).find({
          where: productWhere,
          order: { name: 'ASC' },
        });

        if (activeProducts.length === 0) {
          return {
            startDate: localStartDate,
            endDate: localEndDate,
            periodDays,
            reportingPeriod: {
              timezone: 'America/Managua',
              localStartDate,
              localEndDate,
            },
            summary: {
              totalActiveProducts: 0,
              zeroSalesCount: 0,
              withSalesCount: 0,
              zeroSalesWithStockCount: 0,
              zeroSalesImmobilizedCapitalNio: 0,
              trackedDirectStockCount: 0,
            },
            zeroSalesProducts: [],
            lowRotationProducts: [],
            generatedAt,
          };
        }

        const activeProductIds = activeProducts.map((p) => p.id);
        const activeProductIdSet = new Set(activeProductIds);

        const categoryCodes = Array.from(
          new Set(
            activeProducts
              .map((p) => p.category_code)
              .filter((code): code is string => Boolean(code)),
          ),
        );

        const categoryLabelMap = new Map<string, string>();
        if (categoryCodes.length > 0) {
          const catalogValues = await manager.getRepository(CatalogValue).find({
            where: {
              tenant_id: tenantId,
              code: In(categoryCodes),
            },
          });
          for (const cv of catalogValues) {
            if (!categoryLabelMap.has(cv.code)) {
              categoryLabelMap.set(cv.code, cv.name);
            }
          }
        }

        const directStockMap = new Map<
          string,
          { stock: number; averageCost: number }
        >();
        const activeMappings = await manager
          .getRepository(ProductInventoryMappingVersion)
          .find({
            where: {
              tenant_id: tenantId,
              product_id: In(activeProductIds),
              superseded_at: IsNull(),
            },
            relations: ['insumo'],
          });

        for (const mapping of activeMappings) {
          if (mapping.insumo && mapping.insumo.tenant_id === tenantId) {
            directStockMap.set(mapping.product_id, {
              stock: round4(Number(mapping.insumo.stock ?? 0)),
              averageCost: round4(Number(mapping.insumo.averageCost ?? 0)),
            });
          }
        }

        const invoices = await manager.getRepository(Invoice).find({
          where: {
            tenant_id: tenantId,
            isCanceled: false,
            created_at: Between(startInclusiveUtc, endInclusiveUtc),
          },
          relations: ['items'],
        });

        const periodSalesMap = new Map<
          string,
          { unitsSold: number; netRevenueNio: number; totalRevenueNio: number }
        >();

        for (const inv of invoices) {
          if (!inv.items || inv.items.length === 0) {
            continue;
          }
          const lineNets = allocateInvoiceLineNetSales(inv);
          inv.items.forEach((item, lineIndex) => {
            if (!item.productId || !activeProductIdSet.has(item.productId)) {
              return;
            }
            const qty = Number(item.quantity ?? 0);
            const totalRev = Number(item.total ?? 0);
            const netRev = lineNets[lineIndex] ?? 0;

            const existing = periodSalesMap.get(item.productId);
            if (existing) {
              existing.unitsSold = round4(existing.unitsSold + qty);
              existing.netRevenueNio = round2(existing.netRevenueNio + netRev);
              existing.totalRevenueNio = round2(
                existing.totalRevenueNio + totalRev,
              );
            } else {
              periodSalesMap.set(item.productId, {
                unitsSold: round4(qty),
                netRevenueNio: round2(netRev),
                totalRevenueNio: round2(totalRev),
              });
            }
          });
        }

        const lastSaleRows = await manager
          .createQueryBuilder(InvoiceItem, 'item')
          .innerJoin(Invoice, 'inv', 'inv.id = item.invoice_id')
          .select('item.product_id', 'productId')
          .addSelect('MAX(inv.created_at)', 'lastSoldAt')
          .where('inv.tenant_id = :tenantId', { tenantId })
          .andWhere('inv.is_canceled = false')
          .andWhere("inv.type != 'creditNote'")
          .andWhere('item.quantity > 0')
          .andWhere('item.product_id IN (:...activeProductIds)', {
            activeProductIds,
          })
          .groupBy('item.product_id')
          .getRawMany<{
            productId: string;
            lastSoldAt: Date | string | null;
          }>();

        const lastSaleMap = new Map<string, Date>();
        for (const row of lastSaleRows) {
          if (row.productId && row.lastSoldAt) {
            const parsed =
              row.lastSoldAt instanceof Date
                ? row.lastSoldAt
                : new Date(row.lastSoldAt);
            if (!Number.isNaN(parsed.getTime())) {
              lastSaleMap.set(row.productId, parsed);
            }
          }
        }

        const referenceEndMs = Math.min(Date.now(), endInclusiveUtc.getTime());
        const zeroSalesProducts: LowRotationProductItemDto[] = [];
        const allWithSales: LowRotationProductItemDto[] = [];
        let trackedDirectStockCount = 0;

        for (const product of activeProducts) {
          const directStock =
            product.inventory_policy === ProductInventoryPolicy.DIRECT_STOCK
              ? directStockMap.get(product.id)
              : undefined;

          const tracksDirectStock = Boolean(directStock);
          if (tracksDirectStock) {
            trackedDirectStockCount += 1;
          }

          const currentStock = directStock ? directStock.stock : null;
          const unitCostNio = directStock ? directStock.averageCost : null;
          const immobilizedCapitalNio =
            directStock !== undefined
              ? directStock.stock > 0
                ? round2(directStock.stock * directStock.averageCost)
                : 0
              : null;

          const periodAgg = periodSalesMap.get(product.id);
          const unitsSold = periodAgg ? periodAgg.unitsSold : 0;
          const lastSoldDate = lastSaleMap.get(product.id) ?? null;
          const lastSoldAt = lastSoldDate ? lastSoldDate.toISOString() : null;
          const daysSinceLastSale = lastSoldDate
            ? Math.max(
                0,
                Math.floor(
                  (referenceEndMs - lastSoldDate.getTime()) / 86_400_000,
                ),
              )
            : null;

          const isZeroSales = unitsSold <= 0;

          const itemDto: LowRotationProductItemDto = {
            productId: product.id,
            productName: product.name,
            categoryCode: product.category_code ?? null,
            categoryLabel: product.category_code
              ? (categoryLabelMap.get(product.category_code) ?? null)
              : null,
            productType: product.product_type,
            uom: product.uom,
            sellPriceNio: round2(Number(product.sellPrice ?? 0)),
            unitsSold: isZeroSales ? 0 : unitsSold,
            netRevenueNio: isZeroSales ? 0 : (periodAgg?.netRevenueNio ?? 0),
            totalRevenueNio: isZeroSales
              ? 0
              : (periodAgg?.totalRevenueNio ?? 0),
            lastSoldAt,
            daysSinceLastSale,
            tracksDirectStock,
            currentStock,
            unitCostNio,
            immobilizedCapitalNio,
            rotationStatus: isZeroSales ? 'ZERO_SALES' : 'LOW_ROTATION',
          };

          if (isZeroSales) {
            zeroSalesProducts.push(itemDto);
          } else {
            allWithSales.push(itemDto);
          }
        }

        zeroSalesProducts.sort((a, b) => {
          const capA = a.immobilizedCapitalNio ?? -1;
          const capB = b.immobilizedCapitalNio ?? -1;
          if (capB !== capA) {
            return capB - capA;
          }
          const daysA =
            a.daysSinceLastSale === null
              ? Number.POSITIVE_INFINITY
              : a.daysSinceLastSale;
          const daysB =
            b.daysSinceLastSale === null
              ? Number.POSITIVE_INFINITY
              : b.daysSinceLastSale;
          if (daysB !== daysA) {
            return daysB - daysA;
          }
          return a.productName.localeCompare(b.productName, 'es');
        });

        allWithSales.sort((a, b) => {
          if (a.unitsSold !== b.unitsSold) {
            return a.unitsSold - b.unitsSold;
          }
          if (a.netRevenueNio !== b.netRevenueNio) {
            return a.netRevenueNio - b.netRevenueNio;
          }
          return a.productName.localeCompare(b.productName, 'es');
        });

        const zeroSalesWithStockCount = zeroSalesProducts.filter(
          (p) => p.currentStock !== null && p.currentStock > 0,
        ).length;
        const zeroSalesImmobilizedCapitalNio = round2(
          zeroSalesProducts.reduce(
            (sum, p) => sum + (p.immobilizedCapitalNio ?? 0),
            0,
          ),
        );

        return {
          startDate: localStartDate,
          endDate: localEndDate,
          periodDays,
          reportingPeriod: {
            timezone: 'America/Managua',
            localStartDate,
            localEndDate,
          },
          summary: {
            totalActiveProducts: activeProducts.length,
            zeroSalesCount: zeroSalesProducts.length,
            withSalesCount: allWithSales.length,
            zeroSalesWithStockCount,
            zeroSalesImmobilizedCapitalNio,
            trackedDirectStockCount,
          },
          zeroSalesProducts,
          lowRotationProducts: allWithSales.slice(0, limit),
          generatedAt,
        };
      },
    );
  }

  private resolveLowRotationPeriod(
    startDateStr?: string,
    endDateStr?: string,
  ): {
    localStartDate: string;
    localEndDate: string;
    periodDays: number;
    startInclusiveUtc: Date;
    endInclusiveUtc: Date;
  } {
    const initialBounds = this.resolvePeriodBounds(startDateStr, endDateStr);
    let localStartDate = initialBounds.localStartDate;
    let localEndDate = initialBounds.localEndDate;

    if (!localStartDate && !localEndDate) {
      localEndDate = currentLocalDateKey();
      localStartDate = addLocalDays(localEndDate, -29);
    } else if (!localEndDate && localStartDate) {
      localEndDate = currentLocalDateKey();
    } else if (!localStartDate && localEndDate) {
      localStartDate = addLocalDays(localEndDate, -29);
    }

    const finalBounds = this.resolvePeriodBounds(localStartDate, localEndDate);
    const resolvedStart = finalBounds.localStartDate;
    const resolvedEnd = finalBounds.localEndDate;

    return {
      localStartDate: resolvedStart,
      localEndDate: resolvedEnd,
      periodDays: localDateKeySpanDays(resolvedStart, resolvedEnd),
      startInclusiveUtc: finalBounds.startInclusiveUtc,
      endInclusiveUtc: finalBounds.endInclusiveUtc,
    };
  }
}
