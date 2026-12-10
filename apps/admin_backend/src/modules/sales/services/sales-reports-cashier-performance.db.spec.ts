import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { User, UserRole } from '../../identity/entities/user.entity';
import { SecurityProfile } from '../../identity/entities/security-profile.entity';
import { Invoice } from '../entities/invoice.entity';
import { InvoiceItem } from '../entities/invoice-item.entity';
import { InvoiceItemModifier } from '../entities/invoice-item-modifier.entity';
import { Payment } from '../entities/payment.entity';
import {
  CashShiftSession,
  CashShiftStatus,
} from '../entities/cash-shift.entity';
import { SalesReportsService } from './sales-reports.service';

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required for DB-backed service tests`);
  }
  return value;
}

function readPostgresPort(): number {
  const value = process.env.DB_PORT?.trim() ?? '5432';
  const port = Number(value);
  if (!Number.isInteger(port)) {
    throw new Error('DB_PORT must be a valid integer');
  }
  return port;
}

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: readPostgresPort(),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: getRequiredEnv('DB_PASSWORD'),
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

async function withIsolatedSchema(
  schemaPrefix: string,
  assertion: (ctx: { dataSource: DataSource }) => Promise<void>,
): Promise<void> {
  const bootstrap = new DataSource({ type: 'postgres', ...postgresConnection });
  const schema = `${schemaPrefix}_${randomUUID().replace(/-/g, '')}`;
  let dataSource: DataSource | null = null;

  try {
    await bootstrap.initialize();
    await bootstrap.query(`CREATE SCHEMA "${schema}"`);

    dataSource = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema,
      entities: [
        Tenant,
        User,
        SecurityProfile,
        Invoice,
        InvoiceItem,
        InvoiceItemModifier,
        Payment,
        CashShiftSession,
      ],
      synchronize: true,
    });
    await dataSource.initialize();
    await dataSource.query(`SET search_path TO "${schema}"`);

    await assertion({ dataSource });
  } finally {
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (bootstrap.isInitialized) {
      await bootstrap.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await bootstrap.destroy();
    }
  }
}

describe('SalesReportsService.getCashierPerformance — real PostgreSQL', () => {
  const TEST_TIMEOUT_MS = 30000;

  it(
    'aggregates sales, voids, credit notes, and compensating shift discrepancies across real PG numeric/date columns',
    async () => {
      await withIsolatedSchema('cashier_perf', async ({ dataSource }) => {
        const tenantId = randomUUID();
        const otherTenantId = randomUUID();
        const cashierMariaId = randomUUID();
        const cashierVoidOnlyId = randomUUID();
        const cashierShiftOnlyId = randomUUID();
        const otherCashierId = randomUUID();

        const tenantRepo = dataSource.getRepository(Tenant);
        const userRepo = dataSource.getRepository(User);
        const invoiceRepo = dataSource.getRepository(Invoice);
        const shiftRepo = dataSource.getRepository(CashShiftSession);

        await tenantRepo.save([
          tenantRepo.create({
            id: tenantId,
            name: 'Café Demo',
            slug: `cafe-demo-${tenantId.slice(0, 8)}`,
          }),
          tenantRepo.create({
            id: otherTenantId,
            name: 'Otro Negocio',
            slug: `otro-${otherTenantId.slice(0, 8)}`,
          }),
        ]);

        await userRepo.save([
          userRepo.create({
            id: cashierMariaId,
            tenant_id: tenantId,
            name: 'María Cajera',
            role: UserRole.CASHIER,
          }),
          userRepo.create({
            id: cashierVoidOnlyId,
            tenant_id: tenantId,
            name: 'Lucía Anulación',
            role: UserRole.CASHIER,
          }),
          userRepo.create({
            id: otherCashierId,
            tenant_id: otherTenantId,
            name: 'Ajeno',
            role: UserRole.CASHIER,
          }),
        ]);

        const inRangeTs = new Date('2026-08-15T18:00:00.000Z'); // 12:00 Managua
        const outOfRangeTs = new Date('2026-07-10T18:00:00.000Z');

        await invoiceRepo.save([
          // María: regular sale
          invoiceRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            number: 'A-0001',
            created_at: inRangeTs,
            userId: cashierMariaId,
            subtotal: 1000,
            totalTax: 150,
            total: 1150,
            isCanceled: false,
            type: 'regular',
          }),
          // María: same-day void
          invoiceRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            number: 'A-0002',
            created_at: inRangeTs,
            userId: cashierMariaId,
            subtotal: 200,
            totalTax: 30,
            total: 230,
            isCanceled: true,
            type: 'regular',
          }),
          // María: cross-day credit note (negative total in DB)
          invoiceRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            number: 'NC-0001',
            created_at: inRangeTs,
            userId: cashierMariaId,
            subtotal: -100,
            totalTax: -15,
            total: -115,
            isCanceled: false,
            type: 'creditNote',
          }),
          // Lucía: void-only cashier
          invoiceRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            number: 'A-0003',
            created_at: inRangeTs,
            userId: cashierVoidOnlyId,
            subtotal: 50,
            totalTax: 7.5,
            total: 57.5,
            isCanceled: true,
            type: 'regular',
          }),
          // Out-of-range invoice (excluded)
          invoiceRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            number: 'A-0000',
            created_at: outOfRangeTs,
            userId: cashierMariaId,
            subtotal: 9000,
            totalTax: 1350,
            total: 10350,
            isCanceled: false,
            type: 'regular',
          }),
          // Other tenant invoice (excluded)
          invoiceRepo.create({
            id: randomUUID(),
            tenant_id: otherTenantId,
            number: 'B-0001',
            created_at: inRangeTs,
            userId: otherCashierId,
            subtotal: 500,
            totalTax: 75,
            total: 575,
            isCanceled: false,
            type: 'regular',
          }),
        ]);

        await shiftRepo.save([
          // María: shortage -50.25
          shiftRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            terminal_id: 'POS-1',
            cashier_id: cashierMariaId,
            cashier_name: 'María Cajera',
            opened_at: inRangeTs,
            closed_at: inRangeTs,
            status: CashShiftStatus.CLOSED,
            difference_nio: -50.25,
          }),
          // María: overage +50.25 (compensates net to 0, abs to 100.5)
          shiftRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            terminal_id: 'POS-1',
            cashier_id: cashierMariaId,
            cashier_name: 'María Cajera',
            opened_at: inRangeTs,
            closed_at: inRangeTs,
            status: CashShiftStatus.CLOSED,
            difference_nio: 50.25,
          }),
          // María: balanced shift
          shiftRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            terminal_id: 'POS-1',
            cashier_id: cashierMariaId,
            cashier_name: 'María Cajera',
            opened_at: inRangeTs,
            closed_at: inRangeTs,
            status: CashShiftStatus.CLOSED,
            difference_nio: 0,
          }),
          // María: OPEN shift (must be excluded)
          shiftRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            terminal_id: 'POS-1',
            cashier_id: cashierMariaId,
            cashier_name: 'María Cajera',
            opened_at: inRangeTs,
            closed_at: null,
            status: CashShiftStatus.OPEN,
            difference_nio: -999,
          }),
          // Shift-only cashier (not in users table, resolves cashier_name from shift)
          shiftRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            terminal_id: 'POS-2',
            cashier_id: cashierShiftOnlyId,
            cashier_name: 'Pedro Turno',
            opened_at: inRangeTs,
            closed_at: inRangeTs,
            status: CashShiftStatus.CLOSED,
            difference_nio: -25.5,
          }),
          // Out-of-range closed shift (excluded)
          shiftRepo.create({
            id: randomUUID(),
            tenant_id: tenantId,
            terminal_id: 'POS-1',
            cashier_id: cashierMariaId,
            cashier_name: 'María Cajera',
            opened_at: outOfRangeTs,
            closed_at: outOfRangeTs,
            status: CashShiftStatus.CLOSED,
            difference_nio: -800,
          }),
          // Other tenant closed shift (excluded)
          shiftRepo.create({
            id: randomUUID(),
            tenant_id: otherTenantId,
            terminal_id: 'POS-9',
            cashier_id: otherCashierId,
            cashier_name: 'Ajeno',
            opened_at: inRangeTs,
            closed_at: inRangeTs,
            status: CashShiftStatus.CLOSED,
            difference_nio: -300,
          }),
        ]);

        const service = new SalesReportsService(
          invoiceRepo,
          dataSource.getRepository(InvoiceItem),
          dataSource.getRepository(Payment),
          userRepo,
          dataSource,
        );

        const report = await service.getCashierPerformance(tenantId, {
          startDate: '2026-08-01',
          endDate: '2026-08-31',
        });

        expect(report.cashiers).toHaveLength(3);

        const maria = report.cashiers.find((c) => c.userId === cashierMariaId);
        expect(maria).toEqual({
          userId: cashierMariaId,
          cashierName: 'María Cajera',
          invoiceCount: 1,
          totalSales: 1150,
          ticketAverage: 1150,
          voidCount: 2,
          voidAmountNio: 345,
          shiftCount: 3,
          shiftsWithDiscrepancyCount: 2,
          cashDiscrepancyNetNio: 0,
          cashDiscrepancyAbsNio: 100.5,
        });

        const lucia = report.cashiers.find(
          (c) => c.userId === cashierVoidOnlyId,
        );
        expect(lucia).toEqual({
          userId: cashierVoidOnlyId,
          cashierName: 'Lucía Anulación',
          invoiceCount: 0,
          totalSales: 0,
          ticketAverage: 0,
          voidCount: 1,
          voidAmountNio: 57.5,
          shiftCount: 0,
          shiftsWithDiscrepancyCount: 0,
          cashDiscrepancyNetNio: 0,
          cashDiscrepancyAbsNio: 0,
        });

        const pedro = report.cashiers.find(
          (c) => c.userId === cashierShiftOnlyId,
        );
        expect(pedro).toEqual({
          userId: cashierShiftOnlyId,
          cashierName: 'Pedro Turno',
          invoiceCount: 0,
          totalSales: 0,
          ticketAverage: 0,
          voidCount: 0,
          voidAmountNio: 0,
          shiftCount: 1,
          shiftsWithDiscrepancyCount: 1,
          cashDiscrepancyNetNio: -25.5,
          cashDiscrepancyAbsNio: 25.5,
        });
      });
    },
    TEST_TIMEOUT_MS,
  );
});
