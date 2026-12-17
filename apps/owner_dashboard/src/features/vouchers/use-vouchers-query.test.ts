import { describe, it, expect } from 'vitest';
import { buildVoucherListQuery } from '@/hooks/use-vouchers';
import type { VoucherListQuery } from '@/types/vouchers';

/**
 * Issue #924 (T6, S26): the query string of GET /vouchers only carries the
 * filters that are set, so an absent filter never reaches the backend as an
 * empty string (the pipe would 400 it). Pagination follows the repo's
 * limit/offset convention.
 */
describe('buildVoucherListQuery', () => {
  it('returns an empty string when no filter is set', () => {
    expect(buildVoucherListQuery({})).toBe('');
  });

  it('carries only the set filters', () => {
    const query: VoucherListQuery = { batch_id: 'b-1', status: 'REDEEMED' };
    expect(buildVoucherListQuery(query)).toBe('?batch_id=b-1&status=REDEEMED');
  });

  it('combines batch_id, template_id, status and pagination', () => {
    const query: VoucherListQuery = {
      batch_id: 'b-1',
      template_id: 't-1',
      status: 'ACTIVE',
      limit: 50,
      offset: 100,
    };
    expect(buildVoucherListQuery(query)).toBe(
      '?batch_id=b-1&template_id=t-1&status=ACTIVE&limit=50&offset=100',
    );
  });

  it('ignores empty strings and undefined values', () => {
    const query: VoucherListQuery = {
      batch_id: '',
      status: undefined,
      limit: 20,
    };
    expect(buildVoucherListQuery(query)).toBe('?limit=20');
  });
});
