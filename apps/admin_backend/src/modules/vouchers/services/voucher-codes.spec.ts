import {
  VOUCHER_CODE_ALPHABET,
  VOUCHER_CODE_BODY_LENGTH,
  formatVoucherCode,
  generateVoucherCodeBody,
  isValidStoredVoucherCode,
  normalizeVoucherCode,
} from './voucher-codes';
import { resolveTemplateExpiresAt } from './vouchers.service';

describe('voucher code utilities (issue #924, D4)', () => {
  describe('generateVoucherCodeBody', () => {
    it('emits the exact body length over the ambiguity-free alphabet only', () => {
      for (let i = 0; i < 200; i++) {
        const body = generateVoucherCodeBody();
        expect(body).toHaveLength(VOUCHER_CODE_BODY_LENGTH);
        for (const char of body) {
          expect(VOUCHER_CODE_ALPHABET).toContain(char);
        }
      }
    });

    it('is random enough that 200 draws collide nowhere near always (CSPRNG smoke)', () => {
      const draws = new Set(
        Array.from({ length: 200 }, () => generateVoucherCodeBody()),
      );
      expect(draws.size).toBeGreaterThan(190);
    });
  });

  describe('normalizeVoucherCode', () => {
    it('uppercases and strips separators only (a campaign prefix survives)', () => {
      expect(normalizeVoucherCode('abcd-efgh-jk')).toBe('ABCDEFGHJK');
      expect(normalizeVoucherCode('EVE924AB-abcd-efgh-jk')).toBe(
        'EVE924ABABCDEFGHJK',
      );
      expect(normalizeVoucherCode(' ABCD EFGH ')).toBe('ABCDEFGH');
    });
  });

  describe('formatVoucherCode', () => {
    it('chunks an unprefixed 10-char code as ABCD-EFGH-JK', () => {
      expect(formatVoucherCode('ABCDEFGHJK')).toBe('ABCD-EFGH-JK');
    });

    it('keeps a campaign prefix as its own group and chunks the body in 4s', () => {
      expect(formatVoucherCode('EVE924ABABCDEFGHJK', 'EVE924AB'.length)).toBe(
        'EVE924AB-ABCD-EFGH-JK',
      );
    });

    it('round-trips through normalize for both shapes', () => {
      expect(normalizeVoucherCode(formatVoucherCode('ABCDEFGHJK'))).toBe(
        'ABCDEFGHJK',
      );
      expect(
        normalizeVoucherCode(formatVoucherCode('EVEABCDEFGHJK', 'EVE'.length)),
      ).toBe('EVEABCDEFGHJK');
    });
  });

  describe('isValidStoredVoucherCode', () => {
    it('accepts uppercase alphanumeric stored codes and rejects separators/lowercase', () => {
      expect(isValidStoredVoucherCode('EVEABCDEFGHJK')).toBe(true);
      expect(isValidStoredVoucherCode('EVE-ABCD')).toBe(false);
      expect(isValidStoredVoucherCode('eve-abcd')).toBe(false);
      expect(isValidStoredVoucherCode('')).toBe(false);
    });
  });

  describe('resolveTemplateExpiresAt', () => {
    const issuedAt = new Date('2026-12-20T12:00:00.000Z');
    const day = 86400000;

    it('uses valid_until alone as the expiry', () => {
      const until = new Date('2027-01-31T00:00:00.000Z');
      expect(
        resolveTemplateExpiresAt(
          { valid_until: until, validity_days: null },
          issuedAt,
        ),
      ).toEqual(until);
    });

    it('uses issued_at + validity_days alone', () => {
      expect(
        resolveTemplateExpiresAt(
          { valid_until: null, validity_days: 30 },
          issuedAt,
        ),
      ).toEqual(new Date(issuedAt.getTime() + 30 * day));
    });

    it('picks the EARLIER of both policies', () => {
      const until = new Date('2026-12-21T00:00:00.000Z');
      expect(
        resolveTemplateExpiresAt(
          { valid_until: until, validity_days: 365 },
          issuedAt,
        ),
      ).toEqual(until);
      expect(
        resolveTemplateExpiresAt(
          {
            valid_until: new Date('2027-06-01T00:00:00.000Z'),
            validity_days: 30,
          },
          issuedAt,
        ),
      ).toEqual(new Date(issuedAt.getTime() + 30 * day));
    });

    it('returns null only for a template with no policy at all (rejected upstream)', () => {
      expect(
        resolveTemplateExpiresAt(
          { valid_until: null, validity_days: null },
          issuedAt,
        ),
      ).toBeNull();
    });
  });
});
