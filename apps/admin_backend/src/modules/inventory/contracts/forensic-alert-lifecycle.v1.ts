import {
  canonicalizeOhac,
  ohacDigest,
} from '../../identity/human-authorization/contracts/canonical';
import { AppPermission } from '../../identity/security/permissions.enum';

/**
 * Versioned OHAC operation contract `forensic-alert.lifecycle.v1` (#492, T1/S5).
 */
export const FORENSIC_ALERT_LIFECYCLE_OPERATION_TYPE =
  'forensic_alert.lifecycle.transition' as const;

export const FORENSIC_ALERT_LIFECYCLE_SCHEMA =
  'forensic-alert.lifecycle.v1' as const;

export const FORENSIC_ALERT_LIFECYCLE_PERMISSION =
  AppPermission.INVENTORY_ALERTS_LIFECYCLE_MANAGE;

export const FORENSIC_ALERT_LIFECYCLE_MAX_NOTE_LENGTH = 500;

export type ForensicAlertLifecycleTransition = 'acknowledged' | 'resolved';

export type ForensicAlertProjectedStatus =
  | 'active'
  | 'acknowledged'
  | 'resolved'
  | 'superseded';

export const FORENSIC_ALERT_STATUS_RANK: Record<
  ForensicAlertProjectedStatus,
  number
> = {
  active: 0,
  acknowledged: 1,
  resolved: 2,
  superseded: 3,
};

export interface ForensicAlertLifecycleOperationInput {
  readonly lifecycleEventId: string;
  readonly idempotencyKey: string;
  readonly alertId: string;
  readonly requestedTransition: ForensicAlertLifecycleTransition;
  readonly note: string;
  readonly posActedAt: string;
  readonly localMonotonicSeq: string;
  readonly operatorUserId: string;
  readonly authorizerUserId: string;
  readonly sourceAlertVersion: string;
}

export interface ForensicAlertLifecycleCanonicalPayload {
  readonly schema: typeof FORENSIC_ALERT_LIFECYCLE_SCHEMA;
  readonly lifecycleEventId: string;
  readonly idempotencyKey: string;
  readonly alertId: string;
  readonly requestedTransition: ForensicAlertLifecycleTransition;
  readonly normalizedNote: string;
  readonly posActedAt: string;
  readonly localMonotonicSeq: string;
  readonly operatorUserId: string;
  readonly authorizerUserId: string;
  readonly sourceAlertVersion: string;
}

const LOWERCASE_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UTC_RFC3339_SECONDS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const POSITIVE_DECIMAL_RE = /^[1-9]\d{0,18}$/;
const SOURCE_VERSION_RE = /^(local|[0-9]{1,19})$/;

/**
 * Normalizes a lifecycle note consistently before digesting (S6):
 * CRLF/CR → LF, trim, non-empty, max 500 chars, no control chars outside
 * `\n` and `\t`.
 */
export function normalizeForensicAlertLifecycleNote(
  raw: string,
): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  if (
    normalized.length === 0 ||
    normalized.length > FORENSIC_ALERT_LIFECYCLE_MAX_NOTE_LENGTH
  ) {
    return null;
  }
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if ((code < 0x20 && code !== 0x09 && code !== 0x0a) || code === 0x7f) {
      return null;
    }
  }
  return normalized;
}

export function buildForensicAlertLifecycleCanonicalPayload(
  input: ForensicAlertLifecycleOperationInput,
):
  | {
      ok: true;
      payload: ForensicAlertLifecycleCanonicalPayload;
      digest: string;
    }
  | { ok: false; reason: string } {
  if (
    !LOWERCASE_UUID_RE.test(input.lifecycleEventId) ||
    !LOWERCASE_UUID_RE.test(input.idempotencyKey) ||
    input.idempotencyKey !== input.lifecycleEventId ||
    !LOWERCASE_UUID_RE.test(input.alertId) ||
    !LOWERCASE_UUID_RE.test(input.operatorUserId) ||
    !LOWERCASE_UUID_RE.test(input.authorizerUserId)
  ) {
    return { ok: false, reason: 'INVALID_OPERATION_IDENTIFIERS' };
  }
  if (
    input.requestedTransition !== 'acknowledged' &&
    input.requestedTransition !== 'resolved'
  ) {
    return { ok: false, reason: 'INVALID_REQUESTED_TRANSITION' };
  }
  if (!UTC_RFC3339_SECONDS_RE.test(input.posActedAt)) {
    return { ok: false, reason: 'INVALID_POS_ACTED_AT' };
  }
  if (!POSITIVE_DECIMAL_RE.test(input.localMonotonicSeq)) {
    return { ok: false, reason: 'INVALID_LOCAL_MONOTONIC_SEQ' };
  }
  if (!SOURCE_VERSION_RE.test(input.sourceAlertVersion)) {
    return { ok: false, reason: 'INVALID_SOURCE_ALERT_VERSION' };
  }
  const normalizedNote = normalizeForensicAlertLifecycleNote(input.note);
  if (normalizedNote === null) {
    return { ok: false, reason: 'NOTE_INVALID' };
  }

  const payload: ForensicAlertLifecycleCanonicalPayload = {
    schema: FORENSIC_ALERT_LIFECYCLE_SCHEMA,
    lifecycleEventId: input.lifecycleEventId,
    idempotencyKey: input.idempotencyKey,
    alertId: input.alertId,
    requestedTransition: input.requestedTransition,
    normalizedNote,
    posActedAt: input.posActedAt,
    localMonotonicSeq: input.localMonotonicSeq,
    operatorUserId: input.operatorUserId,
    authorizerUserId: input.authorizerUserId,
    sourceAlertVersion: input.sourceAlertVersion,
  };

  const canonical = canonicalizeOhac(
    Buffer.from(JSON.stringify(payload), 'utf8'),
  );
  if (!canonical.ok) {
    return {
      ok: false,
      reason: 'CANONICALIZATION_FAILED',
    };
  }
  return {
    ok: true,
    payload,
    digest: ohacDigest(canonical.value),
  };
}
