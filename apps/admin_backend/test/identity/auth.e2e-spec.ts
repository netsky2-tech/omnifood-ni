import { Test, TestingModule } from '@nestjs/testing';
import {
  Global,
  INestApplication,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { authThrottlers } from '../../src/modules/identity/security/auth-throttle.config';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { IdentityModule } from '../../src/modules/identity/identity.module';
import { User } from '../../src/modules/identity/entities/user.entity';
import { UserSession } from '../../src/modules/identity/entities/user-session.entity';
import { AuditLog } from '../../src/modules/identity/entities/audit-log.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { AuditIntegrityAlert } from '../../src/modules/identity/entities/audit-integrity-alert.entity';
import { TenantCapabilityEvent } from '../../src/modules/identity/entities/tenant-capability-event.entity';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';

@Global()
@Module({
  providers: [
    {
      provide: DataSource,
      useValue: {
        entityMetadatas: [],
        getRepository: jest.fn().mockReturnValue({}),
      },
    },
  ],
  exports: [DataSource],
})
class TestDatabaseModule {}

describe('AuthController (e2e)', () => {
  let app: INestApplication<App>;
  let userRepository: Partial<Record<keyof Repository<User>, jest.Mock>>;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET =
      'supersecretjwtkeyforadminbackenddevelopmentonly-32bytes';
    process.env.JWT_ISSUER = 'omnifood-admin-api';
    process.env.JWT_AUDIENCE = 'omnifood-pos-client';

    userRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        // These harnesses compile IdentityModule directly; its throttled
        // routes resolve the auth throttler options from this registration.
        ThrottlerModule.forRoot(authThrottlers()),
        EventEmitterModule.forRoot(),
        TestDatabaseModule,
        IdentityModule,
      ],
    })
      .overrideProvider(DataSource)
      .useValue({
        // Issue #556 stage 12d: every login resolves the slug through
        // `query` (no tenant rows -> generic 401) before any binding.
        query: jest.fn().mockResolvedValue([]),
        transaction: jest.fn((operation: (manager: unknown) => unknown) =>
          operation({
            query: jest.fn().mockResolvedValue(undefined),
            getRepository: jest.fn(),
          }),
        ),
      })
      .overrideProvider(getRepositoryToken(User))
      .useValue(userRepository)
      .overrideProvider(getRepositoryToken(UserSession))
      .useValue({})
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({ save: jest.fn() })
      .overrideProvider(getRepositoryToken(SecurityProfile))
      .useValue({ findOne: jest.fn() })
      .overrideProvider(getRepositoryToken(AuditIntegrityAlert))
      .useValue({})
      .overrideProvider(getRepositoryToken(TenantCapabilityEvent))
      .useValue({})
      // D-18 part 2: the audit push route now declares SyncTransportGuard,
      // whose DEVICE_SYNC_JWT_CONFIG dependency lives outside this fixture's
      // IdentityModule imports. These specs exercise human JWT flows only, so
      // the device transport guard is stubbed.
      .overrideGuard(SyncTransportGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();
  });

  describe('/identity/login (POST)', () => {
    it('should return 400 when the required tenant slug is missing', () => {
      return request(app.getHttpServer())
        .post('/identity/login')
        .send({ email: 'wrong@test.com', pass: 'wrong' })
        .expect(400);
    });

    it('should return 401 for invalid credentials', () => {
      return request(app.getHttpServer())
        .post('/identity/login')
        .send({ email: 'wrong@test.com', pass: 'wrong', tenantSlug: 'nope' })
        .expect(401);
    });
  });

  describe('/identity/staff (GET)', () => {
    it('should return 401 when no token is provided', () => {
      return request(app.getHttpServer()).get('/identity/staff').expect(401);
    });
  });

  afterAll(async () => {
    await app?.close();
  });
});
