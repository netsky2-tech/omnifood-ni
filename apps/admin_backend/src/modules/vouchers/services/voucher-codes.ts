/**
 * Issue #924 (D4, S8/T2): opaque voucher code generation.
 *
 * - CSPRNG only: `randomInt` draws from OpenSSL's CSPRNG — never
 *   Math.random.
 * - Ambiguity-free alphabet (D4): no I/O/0/1/S/5/B/8/Z/2 look-alikes, so a
 *   code read aloud or typed from a printed ticket cannot be misread into a
 *   different valid code. The alphabet is also the ONLY character set of the
 *   random body.
 * - 10 random chars stored NORMALIZED (uppercase, no separators, D4). The
 *   dash-grouped presentation form ("ABCD-EFGH-JK") lives only in API
 *   responses and is rebuilt on demand.
 * - An optional campaign prefix ([A-Z0-9], <= 8 chars) is PREPENDED to the
 *   stored code with no separator; it is part of what the bearer types and
 *   of what the UNIQUE (tenant_id, code) index covers.
 */
import { randomInt } from 'crypto';

/** Ambiguity-free alphabet (D4): 25 chars, no look-alike pairs. */
export const VOUCHER_CODE_ALPHABET = 'ACDEFGHJKLMNPQRTUVWXY346789' as const;

/** Length of the random (non-prefix) body of a stored code. */
export const VOUCHER_CODE_BODY_LENGTH = 10;

/** Campaign prefix: at most 8 chars of [A-Z0-9]. */
export const VOUCHER_CODE_PREFIX_MAX_LENGTH = 8;
export const VOUCHER_CODE_PREFIX_PATTERN = /^[A-Z0-9]{1,8}$/;

/** Draws one character of the alphabet from Node's CSPRNG. */
function randomAlphabetChar(): string {
  return VOUCHER_CODE_ALPHABET[randomInt(0, VOUCHER_CODE_ALPHABET.length)];
}

/**
 * One 10-character random code body (uppercase, no separators, D4). The
 * caller retries against the per-tenant UNIQUE (tenant_id, code) conflict —
 * see VouchersService.issue.
 */
export function generateVoucherCodeBody(): string {
  let code = '';
  for (let i = 0; i < VOUCHER_CODE_BODY_LENGTH; i++) {
    code += randomAlphabetChar();
  }
  return code;
}

/**
 * Normalizes a bearer-typed code to its STORED form: uppercase, separators
 * (dashes/spaces) removed. It deliberately does NOT strip other characters:
 * a campaign prefix is free [A-Z0-9] (which is wider than the body
 * alphabet), so stripping arbitrary letters would corrupt prefixed codes.
 * Shape validation (alphabet/length) is a separate, caller-owned step.
 */
export function normalizeVoucherCode(input: string): string {
  return input.toUpperCase().replace(/[-\s]/g, '');
}

/**
 * Builds the dash-grouped presentation form of a stored code (D4): when the
 * code carries a campaign prefix, the prefix is its OWN dash group followed
 * by chunks of 4 of the body ("EVE924AB-ABCD-EFGH-JK"); without a prefix the
 * whole code is chunked into groups of 4 with the remainder as the last
 * group — a plain 10-char body reads "ABCD-EFGH-JK". Deterministic and
 * always the exact inverse of `normalizeVoucherCode` (strip the dashes and
 * the stored code comes back).
 */
export function formatVoucherCode(
  storedCode: string,
  prefixLength = 0,
): string {
  const head =
    prefixLength > 0 && prefixLength < storedCode.length
      ? storedCode.slice(0, prefixLength)
      : '';
  const body = head ? storedCode.slice(prefixLength) : storedCode;
  const groups: string[] = [];
  for (let i = 0; i < body.length; i += 4) {
    groups.push(body.slice(i, i + 4));
  }
  return head ? [head, ...groups].join('-') : groups.join('-');
}

/**
 * True when the stored code carries only alphabet body characters (plus an
 * optional [A-Z0-9] prefix). The alphabet is a subset of [A-Z0-9], so the
 * stored shape check is simply: uppercase alphanumeric, never a separator.
 */
export function isValidStoredVoucherCode(storedCode: string): boolean {
  return /^[A-Z0-9]+$/.test(storedCode);
}
