import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  CheckoutFxMode,
  DGI_AUTHORIZATION_CODE_CHARSET_MESSAGE,
  DGI_AUTHORIZATION_CODE_TOO_LONG_MESSAGE,
  DGI_AUTHORIZATION_DATE_RANGE_MESSAGE,
  DGI_INITIAL_SEQUENCE_MIN_MESSAGE,
  DGI_PREFIX_CHARSET_MESSAGE,
  DGI_PREFIX_TOO_LONG_MESSAGE,
  FiscalRegime,
  FiscalSetupDto,
  TenantOperationMode,
} from './fiscal-setup.dto';

/**
 * DTO/ValidationPipe seam tests: exercises the REAL Nest global ValidationPipe
 * behavior (whitelist + forbidNonWhitelisted + transform) against the actual
 * FiscalSetupDto metatype — the same validation boundary the HTTP layer uses.
 * The controller unit spec bypasses this pipe by design, so 400-shaped
 * validation behavior is pinned here (and end-to-end in
 * test/onboarding/fiscal-setup.e2e-spec.ts).
 */
const validationPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

const transformBody = (
  body: Record<string, unknown>,
): Promise<FiscalSetupDto> =>
  validationPipe.transform(body, {
    type: 'body',
    metatype: FiscalSetupDto,
  }) as Promise<FiscalSetupDto>;

const validBody = (): Record<string, unknown> => ({
  regime: FiscalRegime.CUOTA_FIJA,
  businessName: 'Comedor Doña Mary',
  ruc: 'J0310000055555',
  commercialFxSpread: 36.5,
  pricesIncludeTax: true,
  operationMode: TenantOperationMode.FOODPARK_QSR,
  checkoutFxMode: CheckoutFxMode.COMMERCIAL,
});

describe('FiscalSetupDto (ValidationPipe boundary)', () => {
  describe('rejects an unusable issuer RUC (FR-1)', () => {
    it.each([
      ['absent', undefined],
      ['empty string', ''],
      ['whitespace only', '   '],
      ['non-RUC prefix (CF)', 'CF-12345'],
      ['wrong letter (K)', 'K0310000055555'],
      ['J-RUC too short (12 digits)', 'J031000005555'],
    ])('rejects %s', async (_label, ruc) => {
      const body = { ...validBody() };
      if (ruc === undefined) {
        delete body.ruc;
      } else {
        body.ruc = ruc;
      }

      await expect(transformBody(body)).rejects.toThrow(BadRequestException);
    });
  });

  it('names RUC and the accepted forms in the rejection message', async () => {
    const error: BadRequestException = await transformBody({
      ...validBody(),
      ruc: 'CF-12345',
    }).catch((e) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    const response = error.getResponse() as { message: string | string[] };
    const messages = Array.isArray(response.message)
      ? response.message
      : [response.message];
    expect(messages).toContain(
      'El RUC del emisor es obligatorio: RUC jurídico (J + 13 dígitos) o cédula válida',
    );
  });

  describe('CONTROL_INTERNO regime (issue #1049, S1)', () => {
    it.each([
      ['omitted', undefined],
      ['null', null],
      ['empty string', ''],
      ['whitespace only', '   '],
    ])('accepts CONTROL_INTERNO when RUC is %s', async (_label, ruc) => {
      const body: Record<string, unknown> = {
        ...validBody(),
        regime: FiscalRegime.CONTROL_INTERNO,
      };
      if (ruc === undefined) {
        delete body.ruc;
      } else {
        body.ruc = ruc;
      }

      const dto = await transformBody(body);
      expect(dto.regime).toBe(FiscalRegime.CONTROL_INTERNO);
    });

    it('accepts CONTROL_INTERNO when a valid RUC is provided', async () => {
      const dto = await transformBody({
        ...validBody(),
        regime: FiscalRegime.CONTROL_INTERNO,
        ruc: '  001-150885-1004J  ',
      });
      expect(dto.regime).toBe(FiscalRegime.CONTROL_INTERNO);
      expect(dto.ruc).toBe('001-150885-1004J');
    });

    it.each([
      ['non-RUC prefix (CF)', 'CF-12345'],
      ['wrong letter (K)', 'K0310000055555'],
      ['J-RUC too short (12 digits)', 'J031000005555'],
    ])(
      'rejects CONTROL_INTERNO when a non-empty invalid RUC is provided (%s)',
      async (_label, ruc) => {
        await expect(
          transformBody({
            ...validBody(),
            regime: FiscalRegime.CONTROL_INTERNO,
            ruc,
          }),
        ).rejects.toThrow(BadRequestException);
      },
    );

    it.each([FiscalRegime.CUOTA_FIJA, FiscalRegime.REGIMEN_GENERAL])(
      'still rejects %s when RUC is omitted',
      async (regime) => {
        const body: Record<string, unknown> = { ...validBody(), regime };
        delete body.ruc;

        await expect(transformBody(body)).rejects.toThrow(BadRequestException);
      },
    );
  });

  describe('accepts valid issuer RUC values', () => {
    it('accepts a legal J-RUC', async () => {
      const dto = await transformBody(validBody());
      expect(dto.ruc).toBe('J0310000055555');
    });

    it('accepts a valid natural-person cédula with hyphens', async () => {
      const dto = await transformBody({
        ...validBody(),
        ruc: '001-150885-1004J',
      });
      expect(dto.ruc).toBe('001-150885-1004J');
    });

    it('trims surrounding whitespace before validating', async () => {
      const dto = await transformBody({
        ...validBody(),
        ruc: '  J0310000055555  ',
      });
      expect(dto.ruc).toBe('J0310000055555');
    });
  });

  // Issue #75: strict FX range — the commercial rate is a C$ per USD rate,
  // so anything below 10 or above 100 is a data-entry error, not a spread.
  describe('commercialFxSpread range (issue #75)', () => {
    it.each([10, 36.5, 100])(
      'accepts commercialFxSpread %s',
      async (spread) => {
        const dto = await transformBody({
          ...validBody(),
          commercialFxSpread: spread,
        });
        expect(dto.commercialFxSpread).toBe(spread);
      },
    );

    it.each([
      [9.99, 'commercialFxSpread must be greater than or equal to 10'],
      [-0.5, 'commercialFxSpread must be greater than or equal to 10'],
      [100.01, 'commercialFxSpread must be less than or equal to 100'],
    ])('rejects commercialFxSpread %s', async (spread, message) => {
      const error: BadRequestException = await transformBody({
        ...validBody(),
        commercialFxSpread: spread,
      }).catch((e) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      const response = error.getResponse() as { message: string | string[] };
      const messages = Array.isArray(response.message)
        ? response.message
        : [response.message];
      expect(messages).toContain(message);
    });
  });

  // BXW-007 U1 rev 2: the Business Profile fields are OPTIONAL. Absence
  // asserts nothing and must leave the persisted parameter untouched (D-16/
  // D-21 spirit: absence looks like absence). An INVALID value is still
  // rejected at the boundary with the same wording; an explicit null is the
  // clear sentinel, never defaulted into persistence.
  describe('operationMode & checkoutFxMode (BXW-007 U1, rev 2)', () => {
    it.each([
      ['FOODPARK_QSR', TenantOperationMode.FOODPARK_QSR],
      ['RESTAURANT', TenantOperationMode.RESTAURANT],
      ['HYBRID', TenantOperationMode.HYBRID],
    ])('accepts operationMode %s', async (_label, mode) => {
      const dto = await transformBody({ ...validBody(), operationMode: mode });
      expect(dto.operationMode).toBe(mode);
    });

    it.each([
      ['COMMERCIAL', CheckoutFxMode.COMMERCIAL],
      ['BCN_OFFICIAL', CheckoutFxMode.BCN_OFFICIAL],
    ])('accepts checkoutFxMode %s', async (_label, mode) => {
      const dto = await transformBody({ ...validBody(), checkoutFxMode: mode });
      expect(dto.checkoutFxMode).toBe(mode);
    });

    it('accepts a body without operationMode and checkoutFxMode (absence asserts nothing)', async () => {
      const body = { ...validBody() };
      delete body.operationMode;
      delete body.checkoutFxMode;

      const dto = await transformBody(body);
      expect(dto.operationMode).toBeUndefined();
      expect(dto.checkoutFxMode).toBeUndefined();
    });

    it('accepts an explicit null as the clear sentinel', async () => {
      const dto = await transformBody({
        ...validBody(),
        operationMode: null,
        checkoutFxMode: null,
      });
      expect(dto.operationMode).toBeNull();
      expect(dto.checkoutFxMode).toBeNull();
    });

    it.each([
      ['an empty string', ''],
      ['an unknown string', 'FOOD_PARK'],
      ['a number', 123],
    ])('rejects an operationMode that is %s', async (_label, mode) => {
      const error: BadRequestException = await transformBody({
        ...validBody(),
        operationMode: mode,
      }).catch((e) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      const response = error.getResponse() as { message: string | string[] };
      const messages = Array.isArray(response.message)
        ? response.message
        : [response.message];
      expect(messages).toContain(
        'operationMode must be either FOODPARK_QSR, RESTAURANT or HYBRID',
      );
    });

    it.each([
      ['an empty string', ''],
      ['an unknown string', 'BCN'],
      ['a number', 42],
    ])('rejects a checkoutFxMode that is %s', async (_label, mode) => {
      const error: BadRequestException = await transformBody({
        ...validBody(),
        checkoutFxMode: mode,
      }).catch((e) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      const response = error.getResponse() as { message: string | string[] };
      const messages = Array.isArray(response.message)
        ? response.message
        : [response.message];
      expect(messages).toContain(
        'checkoutFxMode must be either COMMERCIAL or BCN_OFFICIAL',
      );
    });
  });

  // D-21 (#554): the DGI authorization code carries a charset + length
  // ceiling only. DGI's format is not officially documented (e.g.
  // 'DGI-SFC-2024-00123', 'RES-SFC-145/2025'), so no structural mask and
  // no format enforcement — the operator types what the letter says.
  describe('DGI authorization code (D-21, #554)', () => {
    it('accepts a body without any DGI authorization fields', async () => {
      const dto = await transformBody(validBody());
      expect(dto.dgiAuthorizationCode).toBeUndefined();
      expect(dto.dgiAuthorizationIssuedAt).toBeUndefined();
      expect(dto.dgiAuthorizationExpiresAt).toBeUndefined();
    });

    it.each([
      ['DGI-style reference', 'DGI-SFC-2024-00123'],
      ['resolution-style reference with slash', 'RES-SFC-145/2025'],
    ])('accepts a %s', async (_label, code) => {
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationCode: code,
      });
      expect(dto.dgiAuthorizationCode).toBe(code);
    });

    it('accepts a 50-character code at the length ceiling', async () => {
      const code = 'A'.repeat(50);
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationCode: code,
      });
      expect(dto.dgiAuthorizationCode).toBe(code);
    });

    it('rejects a 51-character code with the ceiling message', async () => {
      const error: BadRequestException = await transformBody({
        ...validBody(),
        dgiAuthorizationCode: 'A'.repeat(51),
      }).catch((e) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      const response = error.getResponse() as { message: string | string[] };
      const messages = Array.isArray(response.message)
        ? response.message
        : [response.message];
      expect(messages).toContain(DGI_AUTHORIZATION_CODE_TOO_LONG_MESSAGE);
    });

    it('accepts an empty string so the clear path is reachable from HTTP', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationCode: '',
      });
      expect(dto.dgiAuthorizationCode).toBe('');
    });

    it.each([
      ['internal spaces', 'DGI SFC 2024'],
      ['underscore (symbol outside the charset)', 'RES_SFC_2025'],
      ['hash (symbol outside the charset)', 'RES-SFC-#145'],
      ['non-ASCII letters', 'RESOLUCIÓN-2025'],
    ])('rejects a code with %s', async (_label, code) => {
      const error: BadRequestException = await transformBody({
        ...validBody(),
        dgiAuthorizationCode: code,
      }).catch((e) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      const response = error.getResponse() as { message: string | string[] };
      const messages = Array.isArray(response.message)
        ? response.message
        : [response.message];
      expect(messages).toContain(DGI_AUTHORIZATION_CODE_CHARSET_MESSAGE);
    });
  });

  // SOHO P3 D-A: the manual-discount caps are OPTIONAL numbers. Absence
  // asserts nothing and must leave the persisted parameter untouched (same
  // optionality contract as the DGI fields); an explicit null (or an empty
  // string, via the same blankStringToNull transform the dates use) is the
  // clear sentinel. Nonsense values are rejected at the boundary: a negative
  // amount, and a percent that is <= 0 or > 100.
  describe('manual discount caps (SOHO P3, D-A)', () => {
    it('accepts a body without the cap fields (absence asserts nothing)', async () => {
      const dto = await transformBody(validBody());
      expect(dto.maxDiscountAmount).toBeUndefined();
      expect(dto.maxDiscountPercent).toBeUndefined();
    });

    it('accepts valid caps', async () => {
      const dto = await transformBody({
        ...validBody(),
        maxDiscountAmount: 500,
        maxDiscountPercent: 15,
      });
      expect(dto.maxDiscountAmount).toBe(500);
      expect(dto.maxDiscountPercent).toBe(15);
    });

    it('accepts an amount of 0 (a zero-amount cap forbids manual discounts outright)', async () => {
      const dto = await transformBody({ ...validBody(), maxDiscountAmount: 0 });
      expect(dto.maxDiscountAmount).toBe(0);
    });

    it('accepts a percent of 100 (the ceiling)', async () => {
      const dto = await transformBody({
        ...validBody(),
        maxDiscountPercent: 100,
      });
      expect(dto.maxDiscountPercent).toBe(100);
    });

    it('accepts an explicit null as the clear sentinel', async () => {
      const dto = await transformBody({
        ...validBody(),
        maxDiscountAmount: null,
        maxDiscountPercent: null,
      });
      expect(dto.maxDiscountAmount).toBeNull();
      expect(dto.maxDiscountPercent).toBeNull();
    });

    it('accepts an empty string and transforms it to the null clear sentinel', async () => {
      const dto = await transformBody({
        ...validBody(),
        maxDiscountAmount: '',
        maxDiscountPercent: '',
      });
      expect(dto.maxDiscountAmount).toBeNull();
      expect(dto.maxDiscountPercent).toBeNull();
    });

    it.each([-0.01, -500])(
      'rejects a negative maxDiscountAmount %s',
      async (amount) => {
        const error: BadRequestException = await transformBody({
          ...validBody(),
          maxDiscountAmount: amount,
        }).catch((e) => e);

        expect(error).toBeInstanceOf(BadRequestException);
        const response = error.getResponse() as { message: string | string[] };
        const messages = Array.isArray(response.message)
          ? response.message
          : [response.message];
        expect(messages).toContain(
          'maxDiscountAmount must be greater than or equal to 0',
        );
      },
    );

    it.each([-1, 0, 100.01, 1000])(
      'rejects a maxDiscountPercent of %s',
      async (percent) => {
        const error: BadRequestException = await transformBody({
          ...validBody(),
          maxDiscountPercent: percent,
        }).catch((e) => e);

        expect(error).toBeInstanceOf(BadRequestException);
        const response = error.getResponse() as { message: string | string[] };
        const messages = Array.isArray(response.message)
          ? response.message
          : [response.message];
        expect(messages).toContain(
          'maxDiscountPercent must be greater than 0 and less than or equal to 100',
        );
      },
    );

    it.each([
      ['maxDiscountAmount', 'not-a-number'],
      ['maxDiscountPercent', 'half'],
    ])('rejects a non-numeric %s', async (_field, value) => {
      await expect(
        transformBody({ ...validBody(), [_field]: value }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('DGI authorization dates (D-21, #554)', () => {
    it('accepts a valid ISO-8601 issuedAt/expiresAt pair', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationIssuedAt: '2025-01-15',
        dgiAuthorizationExpiresAt: '2026-01-15',
      });
      expect(dto.dgiAuthorizationIssuedAt).toBe('2025-01-15');
      expect(dto.dgiAuthorizationExpiresAt).toBe('2026-01-15');
    });

    it.each([
      ['dgiAuthorizationIssuedAt', { dgiAuthorizationIssuedAt: '15/01/2025' }],
      [
        'dgiAuthorizationExpiresAt',
        { dgiAuthorizationExpiresAt: 'not-a-date' },
      ],
    ])('rejects a non-ISO-8601 %s', async (_field, extra) => {
      await expect(transformBody({ ...validBody(), ...extra })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects an expiresAt earlier than issuedAt', async () => {
      const error: BadRequestException = await transformBody({
        ...validBody(),
        dgiAuthorizationIssuedAt: '2025-01-15',
        dgiAuthorizationExpiresAt: '2024-01-15',
      }).catch((e) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      const response = error.getResponse() as { message: string | string[] };
      const messages = Array.isArray(response.message)
        ? response.message
        : [response.message];
      expect(messages).toContain(DGI_AUTHORIZATION_DATE_RANGE_MESSAGE);
    });

    it('accepts an expiresAt equal to issuedAt', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationIssuedAt: '2025-01-15',
        dgiAuthorizationExpiresAt: '2025-01-15',
      });
      expect(dto.dgiAuthorizationExpiresAt).toBe('2025-01-15');
    });

    it('accepts an expiresAt without an issuedAt (no comparison possible)', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationExpiresAt: '2026-01-15',
      });
      expect(dto.dgiAuthorizationExpiresAt).toBe('2026-01-15');
    });

    it('accepts an issuedAt without an expiresAt', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationIssuedAt: '2025-01-15',
      });
      expect(dto.dgiAuthorizationIssuedAt).toBe('2025-01-15');
    });

    // D-16 symmetry (D-21, #554): absence must look like absence. A client
    // that receives a set date must be able to clear it over HTTP; the empty
    // string (and explicit null) is the clear sentinel, never a stored ''.
    it('accepts an empty string date and transforms it to the null clear sentinel', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationIssuedAt: '',
        dgiAuthorizationExpiresAt: '',
      });
      expect(dto.dgiAuthorizationIssuedAt).toBeNull();
      expect(dto.dgiAuthorizationExpiresAt).toBeNull();
    });

    it('accepts a whitespace-only date as the null clear sentinel', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationExpiresAt: '   ',
      });
      expect(dto.dgiAuthorizationExpiresAt).toBeNull();
    });

    it('accepts an explicit null date as the clear sentinel', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiAuthorizationIssuedAt: null,
        dgiAuthorizationExpiresAt: null,
      });
      expect(dto.dgiAuthorizationIssuedAt).toBeNull();
      expect(dto.dgiAuthorizationExpiresAt).toBeNull();
    });
  });

  describe('dgiPrefix & dgiInitialSequence (#1058)', () => {
    it('accepts valid dgiPrefix and dgiInitialSequence', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiPrefix: ' 001-001-01- ',
        dgiInitialSequence: 25,
      });
      expect(dto.dgiPrefix).toBe('001-001-01-');
      expect(dto.dgiInitialSequence).toBe(25);
    });

    it('accepts empty string / null clear sentinels for dgiPrefix and dgiInitialSequence', async () => {
      const dto = await transformBody({
        ...validBody(),
        dgiPrefix: '',
        dgiInitialSequence: '',
      });
      expect(dto.dgiPrefix).toBe('');
      expect(dto.dgiInitialSequence).toBeNull();
    });

    it('rejects dgiPrefix exceeding 30 characters or invalid charset', async () => {
      const tooLong: BadRequestException = await transformBody({
        ...validBody(),
        dgiPrefix: 'A'.repeat(31),
      }).catch((e) => e);
      expect(tooLong).toBeInstanceOf(BadRequestException);
      expect(
        (tooLong.getResponse() as { message: string[] }).message,
      ).toContain(DGI_PREFIX_TOO_LONG_MESSAGE);

      const badChars: BadRequestException = await transformBody({
        ...validBody(),
        dgiPrefix: 'A_1!',
      }).catch((e) => e);
      expect(badChars).toBeInstanceOf(BadRequestException);
      expect(
        (badChars.getResponse() as { message: string[] }).message,
      ).toContain(DGI_PREFIX_CHARSET_MESSAGE);
    });

    it('rejects dgiInitialSequence < 1 or non-integer', async () => {
      const zeroErr: BadRequestException = await transformBody({
        ...validBody(),
        dgiInitialSequence: 0,
      }).catch((e) => e);
      expect(zeroErr).toBeInstanceOf(BadRequestException);
      expect(
        (zeroErr.getResponse() as { message: string[] }).message,
      ).toContain(DGI_INITIAL_SEQUENCE_MIN_MESSAGE);

      const floatErr: BadRequestException = await transformBody({
        ...validBody(),
        dgiInitialSequence: 1.5,
      }).catch((e) => e);
      expect(floatErr).toBeInstanceOf(BadRequestException);
      expect(
        (floatErr.getResponse() as { message: string[] }).message,
      ).toContain(DGI_INITIAL_SEQUENCE_MIN_MESSAGE);
    });
  });
});
