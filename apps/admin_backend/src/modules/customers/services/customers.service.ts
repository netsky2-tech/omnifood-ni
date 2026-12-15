import { randomUUID } from 'crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import { Customer } from '../entities/customer.entity';
import {
  CustomerPointTransaction,
  PointTransactionType,
  LoyaltyTransactionOrigin,
} from '../entities/customer-point-transaction.entity';
import { CustomerLoyaltyAccountProjection } from '../../loyalty/entities/customer-loyalty-account-projection.entity';
import { recomputeCustomerPointsBalance } from '../../loyalty/services/loyalty-ledger.service';
import { CreateCustomerDto } from '../dto/create-customer.dto';
import { UpdateCustomerDto } from '../dto/update-customer.dto';
import { CustomerQueryDto } from '../dto/customer-query.dto';
import { AdjustPointsDto } from '../dto/adjust-points.dto';

@Injectable()
export class CustomersService {
  constructor(
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    @InjectRepository(CustomerPointTransaction)
    private readonly pointTransactionRepository: Repository<CustomerPointTransaction>,
    // Issue #512 slice 4: the tenant-bound transaction manager is the only
    // access path to the customers/loyalty tables; the pooled repositories
    // above stay declared for Nest DI compatibility only.
    private readonly dataSource: DataSource,
  ) {}

  async findAll(
    tenantId: string,
    query: CustomerQueryDto,
  ): Promise<{ data: Customer[]; total: number }> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const qb = manager
          .getRepository(Customer)
          .createQueryBuilder('c')
          .where('c.tenant_id = :tenantId', { tenantId });

        if (query.status === 'inactive') {
          qb.andWhere('c.is_active = false');
        } else if (query.status === 'all') {
          // Do not filter by is_active (return both active and inactive)
        } else {
          qb.andWhere('c.is_active = true');
        }

        if (query.customer_type) {
          qb.andWhere('c.customer_type = :customerType', {
            customerType: query.customer_type,
          });
        }

        if (query.search && query.search.trim().length > 0) {
          const s = `%${query.search.trim().toLowerCase()}%`;
          qb.andWhere(
            '(LOWER(c.name) LIKE :s OR LOWER(c.tax_id) LIKE :s OR LOWER(c.phone) LIKE :s OR LOWER(c.email) LIKE :s)',
            { s },
          );
        }

        qb.orderBy('c.name', 'ASC')
          .take(query.limit ?? 20)
          .skip(query.offset ?? 0);

        const [data, total] = await qb.getManyAndCount();
        return { data, total };
      },
    );
  }

  async findOne(tenantId: string, id: string): Promise<Customer> {
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      this.findCustomer(manager, tenantId, id),
    );
  }

  async findByTaxId(tenantId: string, taxId: string): Promise<Customer | null> {
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      manager.getRepository(Customer).findOne({
        where: { tenant_id: tenantId, tax_id: taxId },
      }),
    );
  }

  async create(tenantId: string, dto: CreateCustomerDto): Promise<Customer> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const customerRepo = manager.getRepository(Customer);
        const customer = customerRepo.create({
          ...dto,
          tenant_id: tenantId,
          points_balance: 0.0,
          is_active: true,
        });
        return customerRepo.save(customer);
      },
    );
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdateCustomerDto,
  ): Promise<Customer> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const customer = await this.findCustomer(manager, tenantId, id);
        Object.assign(customer, dto);
        return manager.getRepository(Customer).save(customer);
      },
    );
  }

  async remove(tenantId: string, id: string): Promise<void> {
    await runInTenantTransaction(this.dataSource, tenantId, async (manager) => {
      const customer = await this.findCustomer(manager, tenantId, id);
      customer.is_active = false;
      await manager.getRepository(Customer).save(customer);
    });
  }

  async getPointTransactions(
    tenantId: string,
    customerId: string,
  ): Promise<CustomerPointTransaction[]> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        await this.findCustomer(manager, tenantId, customerId); // Ensure customer exists
        return manager.getRepository(CustomerPointTransaction).find({
          where: { tenant_id: tenantId, customer_id: customerId },
          order: { created_at: 'DESC' },
        });
      },
    );
  }

  async adjustPoints(
    tenantId: string,
    customerId: string,
    dto: AdjustPointsDto,
    actorUserId?: string,
  ): Promise<{ customer: Customer; transaction: CustomerPointTransaction }> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const customer = await this.findCustomer(manager, tenantId, customerId);
        const currentBalance = Number(customer.points_balance) || 0.0;
        // LV1.7 / M7: Adjustments can leave negative balance (AV-10, AV-41)
        const newBalance = currentBalance + dto.points_delta;
        const now = new Date();

        const txRepo = manager.getRepository(CustomerPointTransaction);
        const transaction = txRepo.create({
          tenant_id: tenantId,
          customer_id: customerId,
          invoice_id: dto.invoice_id,
          loyalty_program_id: dto.loyalty_program_id ?? null,
          type: PointTransactionType.ADJUST,
          transaction_type: PointTransactionType.ADJUST,
          points: dto.points_delta,
          units: Math.round(dto.points_delta),
          balance_after: newBalance,
          conversion_rate: 0.1,
          reason: dto.reason,
          actor_user_id: actorUserId ?? null,
          // ck_loyalty_tx_v1_shape_residual (migration 1809750000000) requires
          // an idempotency_key on every ledger row; the adjust path mints its
          // own per adjustment.
          idempotency_key: `adjust:${randomUUID()}`,
          origin: LoyaltyTransactionOrigin.CLOUD,
          occurred_at: now,
          recorded_at: now,
          legacy_imported: false,
        });

        const savedTx = await txRepo.save(transaction);
        // Batch 11a: the balance column is ledger-authoritative. The ADJUST
        // ledger row was just inserted, so both ingestion paths (backoffice
        // adjust and POS append) share ONE balance semantic: recompute over
        // SUM(points) instead of a delta write, which also self-heals a
        // previously stale column.
        const savedCust =
          (await recomputeCustomerPointsBalance(
            manager,
            tenantId,
            customerId,
          )) ?? customer;

        if (dto.loyalty_program_id) {
          try {
            // SAVEPOINT: a failed projection update must not abort the enclosing
            // tenant transaction (25P02 in_failed_sql_transaction); the failure
            // tolerance of the original code is preserved (issue #512 slice 4).
            await manager.transaction(async (inner) => {
              const projRepo = inner.getRepository(
                CustomerLoyaltyAccountProjection,
              );
              const sumResult = await inner
                .getRepository(CustomerPointTransaction)
                .createQueryBuilder('tx')
                .select('COALESCE(SUM(tx.units), 0)', 'total')
                .where('tx.tenant_id = :tenantId', { tenantId })
                .andWhere('tx.customer_id = :customerId', { customerId })
                .andWhere('tx.loyalty_program_id = :programId', {
                  programId: dto.loyalty_program_id,
                })
                .getRawOne<{ total?: string | number | null }>();
              const totalUnits = Number(sumResult?.total ?? 0);

              let projection = await projRepo.findOne({
                where: {
                  tenant_id: tenantId,
                  customer_id: customerId,
                  loyalty_program_id: dto.loyalty_program_id,
                },
              });

              if (projection) {
                projection.balance_units = totalUnits;
                projection.projection_version =
                  projection.projection_version + 1;
                projection.last_transaction_id = savedTx.id;
                projection.recomputed_at = now;
                await projRepo.save(projection);
              } else {
                projection = projRepo.create({
                  tenant_id: tenantId,
                  customer_id: customerId,
                  loyalty_program_id: dto.loyalty_program_id,
                  balance_units: totalUnits,
                  last_transaction_id: savedTx.id,
                  projection_version: 1,
                  recomputed_at: now,
                });
                await projRepo.save(projection);
              }
            });
          } catch {
            // Safe fallback if projection table not wired in current context
          }
        }

        return { customer: savedCust, transaction: savedTx };
      },
    );
  }

  /**
   * Manager-taking read helper shared by the transactional units (issue #512
   * slice 4): public methods must never call each other's transactional
   * wrappers, so every unit reads through this helper instead of `findOne`.
   */
  private async findCustomer(
    manager: EntityManager,
    tenantId: string,
    id: string,
  ): Promise<Customer> {
    const customer = await manager.getRepository(Customer).findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!customer) {
      throw new NotFoundException(`Customer with ID ${id} not found`);
    }
    return customer;
  }
}
