import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  OVERRIDE_REJECTION_CODES,
  OverrideRejectedError,
} from '../../entitlements/entitlement-override-input';
import {
  SUBSCRIPTION_REJECTION_CODES,
  SubscriptionRejectedError,
} from '../../entitlements/tenant-subscription.service';
import {
  describeResolutionError,
  mapOverrideErrorToHttp,
  mapSubscriptionErrorToHttp,
} from './platform-entitlement-error.mapper';

describe('platform-entitlement-error.mapper', () => {
  it('maps SubscriptionRejectedError codes to expected HTTP exceptions', () => {
    expect(
      mapSubscriptionErrorToHttp(
        new SubscriptionRejectedError(
          SUBSCRIPTION_REJECTION_CODES.SUBSCRIPTION_WOULD_BREAK_SNAPSHOT,
          'contradiction',
        ),
      ),
    ).toBeInstanceOf(UnprocessableEntityException);

    expect(
      mapSubscriptionErrorToHttp(
        new SubscriptionRejectedError(
          SUBSCRIPTION_REJECTION_CODES.PLAN_CODE_NOT_REGISTERED,
          'unknown plan',
        ),
      ),
    ).toBeInstanceOf(BadRequestException);
  });

  it('maps OverrideRejectedError codes to expected HTTP exceptions', () => {
    expect(
      mapOverrideErrorToHttp(
        new OverrideRejectedError(
          OVERRIDE_REJECTION_CODES.OVERRIDE_ALREADY_ACTIVE,
          'duplicate',
        ),
      ),
    ).toBeInstanceOf(ConflictException);

    expect(
      mapOverrideErrorToHttp(
        new OverrideRejectedError(
          OVERRIDE_REJECTION_CODES.OVERRIDE_NOT_ACTIVE,
          'missing',
        ),
      ),
    ).toBeInstanceOf(NotFoundException);

    expect(
      mapOverrideErrorToHttp(
        new OverrideRejectedError(
          OVERRIDE_REJECTION_CODES.OVERRIDE_WOULD_BREAK_SNAPSHOT,
          'breaks snapshot',
        ),
      ),
    ).toBeInstanceOf(UnprocessableEntityException);

    const coreErr = mapOverrideErrorToHttp(
      new OverrideRejectedError(
        OVERRIDE_REJECTION_CODES.OVERRIDE_TARGET_NOT_GATEABLE,
        'core.*',
      ),
    );
    expect(coreErr).toBeInstanceOf(BadRequestException);
  });

  it('describes resolution errors cleanly in Spanish', () => {
    const res = describeResolutionError(
      new Error(
        'CAPABILITY_PREREQUISITE_MISSING: promotions.convenio requires promotions',
      ),
    );
    expect(res.code).toBe('CAPABILITY_PREREQUISITE_MISSING');
    expect(res.message).toContain('promotions');
  });
});
