import { describe, expect, it } from "vitest";
import {
  localize,
  lifecycleStateLabels,
  alertSeverityLabels,
  importModeLabels,
  duplicateResolutionLabels,
  backendActivationErrorLabels,
  cashShiftStatusLabels,
  kardexQueueStatusLabels,
  kardexMovementTypeLabels,
  auditSeverityLabels,
  auditActionLabels,
  auditTargetTypeLabels,
  auditActorRefLabels,
  auditLedgerActionLabels,
  auditLedgerTargetTypeLabels,
  menuImportSkipReasonLabels,
  publicationStateLabels,
  normalizeMenuImportIssueMessage,
  onboardingBlockerLabels,
  onboardingWarningLabels,
  supervisionFlowLabels,
  credentialMethodLabels,
  mermaReasonLabels,
  lotExpirationStatusLabels,
  rotationStatusLabels,
  migrationExecutionTypeLabels,
} from "@/lib/labels";
import * as labelsLib from "@/lib/labels";
import { OnboardingLifecycleState } from "@/features/onboarding/types";
import type { CashShiftStatus } from "@/features/cash/types";

/**
 * Regression guard for the dashboard label layer (issue #587 / D2, D4).
 *
 * Every exported family must have: non-empty keys, non-empty Spanish values
 * (no raw SCREAMING_CASE values passed through as "labels"), and `localize`
 * must pass unknown codes through untouched so the UI never crashes on a new
 * backend code — the gap is caught here, at the map level.
 *
 * The SCREAMING_CASE check mirrors the POS guard in
 * apps/pos_app/test/core/localization/label_map_test.dart.
 */

const SCREAMING_CASE = /^[A-Z][A-Z_]+$/;

const families: Record<string, Record<string, string>> = {
  lifecycleStateLabels,
  alertSeverityLabels,
  importModeLabels,
  duplicateResolutionLabels,
  backendActivationErrorLabels,
  cashShiftStatusLabels,
  kardexQueueStatusLabels,
  kardexMovementTypeLabels,
  auditSeverityLabels,
  auditActionLabels,
  auditTargetTypeLabels,
  auditActorRefLabels,
  auditLedgerActionLabels,
  auditLedgerTargetTypeLabels,
  menuImportSkipReasonLabels,
  publicationStateLabels,
  onboardingBlockerLabels,
  onboardingWarningLabels,
  supervisionFlowLabels,
  credentialMethodLabels,
  mermaReasonLabels,
  lotExpirationStatusLabels,
  rotationStatusLabels,
  migrationExecutionTypeLabels,
};

describe("label families — guard coverage", () => {
  it("registers every exported *Labels family from @/lib/labels (reflection)", () => {
    const exportedFamilies = Object.entries(labelsLib)
      .filter(
        ([name, value]) =>
          name.endsWith("Labels") &&
          typeof value === "object" &&
          value !== null,
      )
      .map(([name]) => name)
      .sort();
    expect(Object.keys(families).sort()).toEqual(exportedFamilies);
  });
});

describe("label families — map hygiene", () => {
  it.each(Object.keys(families))("%s has non-empty keys and non-Screaming values", (familyName) => {
    const family = families[familyName];
    if (!family) throw new Error(`label family not found: ${familyName}`);
    expect(Object.keys(family).length).toBeGreaterThan(0);
    for (const [code, label] of Object.entries(family)) {
      expect(code.trim(), `${familyName}[${code}] key`).not.toBe("");
      expect(label.trim(), `${familyName}[${code}] value`).not.toBe("");
      expect(label, `${familyName}[${code}] must be human copy, not a raw code`).not.toMatch(
        SCREAMING_CASE,
      );
    }
  });
});

describe("label families — key sets verified against source enums", () => {
  it("lifecycleStateLabels matches OnboardingLifecycleState exactly", () => {
    expect(Object.keys(lifecycleStateLabels).sort()).toEqual(
      Object.values(OnboardingLifecycleState).sort(),
    );
  });

  it("alertSeverityLabels matches AlertSeverity exactly", () => {
    expect(Object.keys(alertSeverityLabels).sort()).toEqual(
      ["CRITICAL", "WARNING", "NEGATIVE_STOCK"].sort(),
    );
  });

  it("importModeLabels matches CommitMode exactly", () => {
    expect(Object.keys(importModeLabels).sort()).toEqual(
      ["VALID_ONLY", "ALL_OR_NOTHING"].sort(),
    );
  });

  it("duplicateResolutionLabels matches DuplicateResolution exactly", () => {
    expect(Object.keys(duplicateResolutionLabels).sort()).toEqual(
      ["REPLACE", "SKIP", "FAIL"].sort(),
    );
  });

  it("backendActivationErrorLabels covers the documented activation-attempt failure codes", () => {
    expect(Object.keys(backendActivationErrorLabels).sort()).toEqual(
      [
        "CANNOT_START_ACTIVATION_NOT_SALE_READY",
        "ACTIVE_ATTEMPT_EXISTS",
        "FISCAL_REVISION_NOT_AVAILABLE",
      ].sort(),
    );
  });

  it("cashShiftStatusLabels matches CashShiftStatus exactly", () => {
    const backendStatuses: CashShiftStatus[] = ["OPEN", "CLOSED"];
    expect(Object.keys(cashShiftStatusLabels).sort()).toEqual(
      [...backendStatuses].sort(),
    );
  });

  it("kardexQueueStatusLabels matches the actionable KardexQueueStatus values exactly", () => {
    // The pending route excludes COMPLETED (already-regularized rows), so
    // the dashboard map covers exactly the actionable statuses.
    expect(Object.keys(kardexQueueStatusLabels).sort()).toEqual(
      ["PENDING", "PROCESSING", "BLOCKED", "FAILED"].sort(),
    );
  });

  it("kardexMovementTypeLabels matches the backend MovementType enum exactly", () => {
    expect(Object.keys(kardexMovementTypeLabels).sort()).toEqual(
      [
        "SALE",
        "SALE_CANCEL",
        "PURCHASE",
        "ENTRADA_COMPRA",
        "SHRINKAGE",
        "PRODUCTION",
        "CREDIT_NOTE_RESTOCK",
        "ADJUSTMENT",
        "REVERSAL",
        "VALUATION_WRITEDOWN",
        "INITIAL_STOCK",
      ].sort(),
    );
  });
  it("auditLedgerActionLabels covers every POS ledger action code the backend can emit", () => {
    // Exact key set of the POS/audit_logs writer codes in the single backend
    // AuditRiskClassifier table (S4a block,
    // apps/admin_backend/src/modules/audit/audit-risk-classifier.ts). An
    // unmapped code would render as a raw SCREAMING_CASE token in the
    // owner's bitacora — this guard is the map-level catch for that gap.
    expect(Object.keys(auditLedgerActionLabels).sort()).toEqual(
      [
        "SALE_CREATED",
        "SALE_VOIDED",
        "CREDIT_NOTE_CREATED",
        "SUPERVISOR_OVERRIDE_MANUAL_DISCOUNT",
        "SUPERVISOR_OVERRIDE_CLOSE_SESSION",
        "SUPERVISOR_OVERRIDE_APPROVED",
        "SUPERVISOR_OVERRIDE_REJECTED",
        "SELF_AUTHORIZED_CLOSE_SESSION",
        "SELF_AUTHORIZED_MANUAL_DISCOUNT",
        "SELF_AUTHORIZED_DRAWER_OPENED",
        "MODIFIER_EFFECT_QUANTITY_ADJUSTED",
        "MODIFIER_EFFECT_QUANTITY_OVERRIDE",
        "SELF_AUTHORIZED_MODIFIER_EFFECT_QUANTITY",
        "DRAWER_OPENED_MANUALLY",
        "SHIFT_ABANDONED_ON_LOGOUT",
        "ADMINISTRATIVE_CLOSE_ORPHAN_SHIFT",
        "REPRINT_REQUESTED",
        "PRINT_PAYLOAD_CORRUPT",
        "SALE_INVENTORY_REMEDIATED",
        "USER_CREATED",
        "USER_UPDATED",
        "USER_DEACTIVATED",
        "USER_PERMISSIONS_UPDATED",
      ].sort(),
    );
  });

  it("auditLedgerTargetTypeLabels covers every POS ledger entity type the backend can emit", () => {
    // Exact `audit_logs.target_type` values written by the POS sales writers
    // (invoice, credit_note) and the identity services (CASH_DRAWER,
    // SUPERVISOR_OVERRIDE, USER).
    expect(Object.keys(auditLedgerTargetTypeLabels).sort()).toEqual(
      [
        "invoice",
        "INVOICE", // round-2 F-4a: the ingestion derivation writes it uppercase
        "credit_note",
        "CASH_DRAWER",
        "SUPERVISOR_OVERRIDE",
        "USER",
      ].sort(),
    );
  });

  it("menuImportSkipReasonLabels covers the documented skip reasons", () => {
    expect(Object.keys(menuImportSkipReasonLabels).sort()).toEqual(
      ["VERSION_ALREADY_EXISTS"].sort(),
    );
  });

  it("publicationStateLabels matches RecipePublicationState exactly", () => {
    expect(Object.keys(publicationStateLabels).sort()).toEqual(
      ["DRAFT", "PUBLISHED", "ARCHIVED"].sort(),
    );
  });
});

describe("normalizeMenuImportIssueMessage", () => {
  it.each([
    ["Row is missing 'producto'", "Falta la columna 'producto' en esta fila."],
    ["Sheet 'VACÍA' has no data rows", "La hoja 'VACÍA' no tiene filas de datos."],
    [
      "'precio' for product 'Espresso' is missing or not numeric",
      "El campo 'precio' del producto 'Espresso' falta o no es numérico.",
    ],
    [
      "Conflicting precio 2 for product 'Latte' (first-seen price 1)",
      "Precio contradictorio (2) para el producto 'Latte'; el primer precio visto fue 1.",
    ],
    [
      "'cantidad' for ingredient 'Leche' is missing or not numeric",
      "El campo 'cantidad' del insumo 'Leche' falta o no es numérico.",
    ],
    ["'unidad' for ingredient 'Leche' is missing", "Falta el campo 'unidad' del insumo 'Leche'."],
  ])("normalizes %j", (raw, expected) => {
    expect(normalizeMenuImportIssueMessage(raw)).toBe(expected);
  });

  it("passes unknown backend messages through unchanged", () => {
    expect(normalizeMenuImportIssueMessage("Some future backend message")).toBe(
      "Some future backend message",
    );
  });
});

describe("localize", () => {
  it("returns the mapped Spanish label for a known code", () => {
    expect(localize("SALE_READY", lifecycleStateLabels)).toBe("Listo para Venta");
    expect(localize("CRITICAL", alertSeverityLabels)).toBe("Crítica");
  });

  it("passes unknown codes through untouched (never crashes, never '(unknown)')", () => {
    expect(localize("SOME_FUTURE_CODE", lifecycleStateLabels)).toBe("SOME_FUTURE_CODE");
    expect(localize("SOME_FUTURE_CODE", backendActivationErrorLabels)).toBe("SOME_FUTURE_CODE");
    expect(localize("SOME_FUTURE_CODE", cashShiftStatusLabels)).toBe("SOME_FUTURE_CODE");
  });
});
