import { useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  fetchOnboardingSession,
  fetchOnboardingReadiness,
  startOnboardingSession,
  createManualOnboardingProduct,
  fetchOnboardingCatalogSummary,
  startActivationAttempt,
  fetchActiveActivationAttempt,
  cancelActivationAttempt,
  generateLinkingCode,
  fetchLinkingCodes,
  listInstallTokens,
  createInstallToken,
  revokeInstallToken,
  fetchReactivationChallenges,
  approveReactivationChallenge,
  cancelReactivationChallenge,
  initiateTerminalReactivation,
  rotateTerminalRecoveryCode,
} from "./onboarding-api";
import {
  OnboardingLifecycleState,
  ActivationAttemptStatus,
  type OnboardingSession,
  type OnboardingReadinessSnapshot,
  type OnboardingStep,
  type SetupCenterProgress,
  type CreateManualProductDto,
  type StartActivationDto,
  type CreateInstallTokenDto,
  type InitiateTerminalReactivationDto,
} from "./types";

import { getActiveTenantId, useTenantId } from "@/lib/tenant";

export const onboardingKeys = {
  all: ["onboarding"] as const,
  session: (tenantId?: string) => ["onboarding", tenantId ?? getActiveTenantId(), "session"] as const,
  readiness: (tenantId?: string) => ["onboarding", tenantId ?? getActiveTenantId(), "readiness"] as const,
  catalogSummary: (tenantId?: string) => ["onboarding", tenantId ?? getActiveTenantId(), "catalog-summary"] as const,
  activationAttempt: (tenantId?: string) => ["onboarding", tenantId ?? getActiveTenantId(), "activation-attempt"] as const,
  linkingCodes: (tenantId?: string) => ["onboarding", tenantId ?? getActiveTenantId(), "linking-codes"] as const,
  installTokens: (tenantId?: string) => ["onboarding", tenantId ?? getActiveTenantId(), "install-tokens"] as const,
  reactivationChallenges: (tenantId?: string) =>
    ["onboarding", tenantId ?? getActiveTenantId(), "reactivation-challenges"] as const,
};

export function calculateSetupCenterProgress(
  session?: OnboardingSession | null,
  readiness?: OnboardingReadinessSnapshot | null,
): SetupCenterProgress {
  const currentLifecycle =
    session?.lifecycleState ?? OnboardingLifecycleState.PROVISIONED;
  const isLegacyBaseline = session?.legacyBaseline ?? false;
  const isMeasurementEligible = session?.measurementEligible ?? true;
  const saleReadyFirstAt = session?.saleReadyFirstAt ?? null;
  const optimisticVersion = session?.optimisticVersion ?? 1;

  const identityReady =
    Boolean(readiness?.identity.tenantExists) &&
    Boolean(readiness?.identity.initialOwnerExists) &&
    Boolean(readiness?.identity.ownerCanAuthenticate);

  const fiscalReady = Boolean(readiness?.fiscal.minimumConfigurationValid);
  const catalogReady = (readiness?.catalog.sellableProductCount ?? 0) >= 1;
  const isSaleReady = Boolean(readiness?.saleReady);
  const isActivated = currentLifecycle === OnboardingLifecycleState.ACTIVATED;
  const isActivating = currentLifecycle === OnboardingLifecycleState.ACTIVATION_IN_PROGRESS;

  const steps: OnboardingStep[] = [
    {
      key: "identity",
      title: "1. Identidad & Propietario",
      description: "Provisionamiento del tenant y validación del usuario propietario.",
      status: identityReady ? "COMPLETED" : "BLOCKED",
      isRequired: true,
      blockers: identityReady ? [] : (readiness?.blockers.filter((b) => b.startsWith("IDENTITY")) ?? []),
      actionKey: "identity",
      actionLabel: identityReady ? "Verificado" : "Verificar Cuenta",
    },
    {
      key: "fiscal",
      title: "2. Datos Fiscales",
      description:
        "Razón social, RUC, régimen tributario (Cuota Fija / Régimen General), tipo de operación y tipo de cambio comercial.",
      status: fiscalReady ? "COMPLETED" : "IN_PROGRESS",
      isRequired: true,
      blockers: fiscalReady ? [] : (readiness?.blockers.filter((b) => b.startsWith("FISCAL")) ?? []),
      actionKey: "fiscal",
      actionLabel: fiscalReady ? "Configurado" : "Configurar Fiscal",
    },
    {
      key: "catalog",
      title: "3. Catálogo de Productos Vendibles",
      description: "Mínimo 1 producto con precio para poder operar la caja registradora.",
      status: catalogReady ? "COMPLETED" : "IN_PROGRESS",
      isRequired: true,
      blockers: catalogReady ? [] : (readiness?.blockers.filter((b) => b.startsWith("CATALOG")) ?? []),
      actionKey: "catalog",
      actionLabel: catalogReady ? "Listo" : "Cargar Productos",
    },
    {
      key: "activation",
      title: "4. Activación de Terminal POS",
      description: "Sincronización inicial del terminal offline-first y primera venta exitosa.",
      status: isActivated
        ? "COMPLETED"
        : isActivating || isSaleReady
        ? "IN_PROGRESS"
        : "BLOCKED",
      isRequired: true,
      blockers: isSaleReady ? [] : ["PREREQUISITES_NOT_MET"],
      actionKey: "activation",
      actionLabel: isActivated ? "Activado" : isSaleReady ? "Activar POS" : "Bloqueado",
    },
  ];

  const completedStepsCount = steps.filter((s) => s.status === "COMPLETED").length;
  const totalStepsCount = steps.length;
  const percentage = Math.round((completedStepsCount / totalStepsCount) * 100);

  let nextRecommendedAction: SetupCenterProgress["nextRecommendedAction"];

  if (!identityReady) {
    nextRecommendedAction = {
      actionKey: "identity",
      label: "Verificar Identidad",
      description: "Es necesario confirmar el tenant y el usuario propietario inicial.",
    };
  } else if (!fiscalReady) {
    nextRecommendedAction = {
      actionKey: "fiscal",
      label: "Configurar Régimen Fiscal",
      description: "Completá el régimen tributario y datos de facturación para habilitar ventas.",
    };
  } else if (!catalogReady) {
    nextRecommendedAction = {
      actionKey: "catalog",
      label: "Cargar Primer Producto",
      description: "Agregá productos vendibles mediante plantillas o carga masiva.",
    };
  } else if (!isActivated) {
    nextRecommendedAction = {
      actionKey: "activation",
      label: "Activar Terminal POS",
      description: "Tu negocio está listo para vender. Iniciá sesión en la terminal POS para completar la activación.",
    };
  } else {
    nextRecommendedAction = {
      actionKey: "activation",
      label: "Configuración Completada",
      description:
        "Tu negocio ya está vendiendo. Podés seguir cargando recetas, costos e inventario cuando quieras.",
    };
  }

  return {
    currentLifecycle,
    steps,
    completedStepsCount,
    totalStepsCount,
    percentage,
    nextRecommendedAction,
    isSaleReady,
    isLegacyBaseline,
    isMeasurementEligible,
    saleReadyFirstAt,
    optimisticVersion,
    blockers: readiness?.blockers ?? [],
    warnings: readiness?.warnings ?? [],
  };
}

export function useOnboardingSession() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: onboardingKeys.session(),
    queryFn: fetchOnboardingSession,
    staleTime: 10_000,
    refetchInterval: (q) =>
      q.state.data?.session?.lifecycleState ===
      OnboardingLifecycleState.ACTIVATION_IN_PROGRESS
        ? 5000
        : false,
  });

  const progress = calculateSetupCenterProgress(
    query.data?.session,
    query.data?.readiness,
  );

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: onboardingKeys.all });

  return {
    ...query,
    session: query.data?.session,
    readiness: query.data?.readiness,
    progress,
    invalidate,
  };
}

export function useOnboardingReadiness() {
  return useQuery({
    queryKey: onboardingKeys.readiness(),
    queryFn: fetchOnboardingReadiness,
    staleTime: 10_000,
  });
}

export function useStartOnboardingSession() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (source?: string) => startOnboardingSession(source),
    onSuccess: (data) => {
      queryClient.setQueryData(onboardingKeys.session(), data);
      queryClient.setQueryData(onboardingKeys.readiness(), data.readiness);
      queryClient.invalidateQueries({ queryKey: onboardingKeys.all });
    },
  });
}

export function useOnboardingCatalogSummary() {
  return useQuery({
    queryKey: onboardingKeys.catalogSummary(),
    queryFn: fetchOnboardingCatalogSummary,
    staleTime: 10_000,
  });
}

export function useCreateManualProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (dto: CreateManualProductDto) => createManualOnboardingProduct(dto),
    onSuccess: (data) => {
      queryClient.setQueryData(onboardingKeys.session(), {
        session: data.session,
        readiness: data.readiness,
      });
      queryClient.setQueryData(onboardingKeys.readiness(), data.readiness);
      queryClient.invalidateQueries({ queryKey: onboardingKeys.all });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    },
  });
}

function generateActivationIdempotencyKey(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  if (c && typeof c.randomUUID === "function") {
    return c.randomUUID();
  }
  return `activation-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function useActiveActivationAttempt() {
  const queryClient = useQueryClient();
  const prevStatusRef = useRef<ActivationAttemptStatus | undefined>(undefined);

  const query = useQuery({
    queryKey: onboardingKeys.activationAttempt(),
    queryFn: fetchActiveActivationAttempt,
    staleTime: 10_000,
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      return status === ActivationAttemptStatus.CREATED ||
        status === ActivationAttemptStatus.IN_PROGRESS
        ? 5000
        : false;
    },
  });

  const currentStatus = query.data?.status;
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = currentStatus;
    const wasActive =
      prev === ActivationAttemptStatus.CREATED ||
      prev === ActivationAttemptStatus.IN_PROGRESS;
    const isNowFinished =
      currentStatus !== undefined &&
      currentStatus !== ActivationAttemptStatus.CREATED &&
      currentStatus !== ActivationAttemptStatus.IN_PROGRESS;
    if (wasActive && isNowFinished) {
      queryClient.invalidateQueries({ queryKey: onboardingKeys.all });
    }
  }, [currentStatus, queryClient]);

  return query;
}

/**
 * Polls the tenant's linking codes every 5 seconds (issue #569 single
 * linking flow): the owner generates a code and keeps this view open; when
 * the POS claims the code the status flips ACTIVE -> CLAIMED and the setup
 * center offers one-click activation for the claimed deviceId. Polling (not
 * push) matches the offline-first reality where the POS and the dashboard
 * share no direct channel.
 */
export function useLinkingCodes(options?: { enabled?: boolean }) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: onboardingKeys.linkingCodes(tenantId),
    queryFn: fetchLinkingCodes,
    enabled: options?.enabled ?? true,
    refetchInterval: 3000,
    refetchIntervalInBackground: true,
  });
}

/**
 * Creates an activation attempt for a terminal. The idempotency key is
 * generated per submission and kept stable across retries of the same
 * submission so the backend replays the existing attempt instead of failing
 * with CANNOT_START_ACTIVATION_NOT_SALE_READY. It is regenerated only after a
 * successful create or when the terminal id changes.
 */
export function useStartActivationAttempt() {
  const queryClient = useQueryClient();
  const idempotencyKeyRef = useRef<string | null>(null);
  const idempotencyTerminalIdRef = useRef<string | null>(null);

  return useMutation({
    mutationFn: (input: Omit<StartActivationDto, "idempotencyKey">) => {
      if (
        !idempotencyKeyRef.current ||
        idempotencyTerminalIdRef.current !== input.candidateTerminalId
      ) {
        idempotencyKeyRef.current = generateActivationIdempotencyKey();
        idempotencyTerminalIdRef.current = input.candidateTerminalId;
      }
      return startActivationAttempt({
        ...input,
        idempotencyKey: idempotencyKeyRef.current,
      });
    },
    onSuccess: () => {
      // The backend moved the session to ACTIVATION_IN_PROGRESS: cached
      // lifecycle state is stale and must be refetched.
      idempotencyKeyRef.current = null;
      idempotencyTerminalIdRef.current = null;
      queryClient.invalidateQueries({ queryKey: onboardingKeys.all });
    },
  });
}

/**
 * Generates a single-use terminal linking code (issue #556 stage 12c). No
 * cache invalidation: generating a code does not change the onboarding
 * session, readiness snapshot or activation attempt state — the code is
 * ephemeral display-only data owned by the calling component.
 */
export function useGenerateLinkingCode() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: () => generateLinkingCode(),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: onboardingKeys.linkingCodes(tenantId),
      });
    },
  });
}

/**
 * Fetches the current active activation attempt (CREATED or IN_PROGRESS),
 * or null when none exists.
 */
/**
 * Cancels an active activation attempt, releasing the ACTIVE_ATTEMPT_EXISTS
 * lock so a new attempt can be started (e.g., after terminal re-link).
 */
export function useCancelActivationAttempt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ attemptId, reason }: { attemptId: string; reason?: string }) =>
      cancelActivationAttempt(attemptId, reason),
    onSuccess: () => {
      // Immediately clear the cached active attempt so the card disappears
      // without waiting for the next background poll.
      queryClient.setQueryData(onboardingKeys.activationAttempt(), null);
      queryClient.invalidateQueries({ queryKey: onboardingKeys.all });
    },
  });
}

/**
 * Lists the tenant's POS install kit tokens (issue #958).
 */
export function useInstallTokens(options?: { enabled?: boolean }) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: onboardingKeys.installTokens(tenantId),
    queryFn: listInstallTokens,
    enabled: options?.enabled ?? true,
    staleTime: 10_000,
  });
}

/**
 * Creates or rotates a POS install kit token for the caller's tenant (issue #958).
 */
export function useCreateInstallToken() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (dto: CreateInstallTokenDto = {}) => createInstallToken(dto),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: onboardingKeys.installTokens(tenantId) });
    },
  });
}

/**
 * Revokes an install kit token by id (issue #958).
 */
export function useRevokeInstallToken() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (tokenId: string) => revokeInstallToken(tokenId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: onboardingKeys.installTokens(tenantId) });
    },
  });
}

/**
 * Polls active (PENDING / APPROVED) terminal reactivation challenges every 5s
 * while mounted (issue #566).
 */
export function useReactivationChallenges(options?: { enabled?: boolean }) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: onboardingKeys.reactivationChallenges(tenantId),
    queryFn: fetchReactivationChallenges,
    enabled: options?.enabled ?? true,
    refetchInterval: 5000,
    staleTime: 2500,
  });
}

/**
 * Approves a pending reactivation challenge (issue #566).
 * Invalidates both reactivation challenges and the devices table snapshot.
 */
export function useApproveReactivationChallenge() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (challengeId: string) => approveReactivationChallenge(challengeId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: onboardingKeys.reactivationChallenges(tenantId),
      });
      queryClient.invalidateQueries({ queryKey: ["devices", tenantId] });
    },
  });
}

/**
 * Cancels/rejects a pending or approved reactivation challenge (issue #566).
 */
export function useCancelReactivationChallenge() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (challengeId: string) => cancelReactivationChallenge(challengeId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: onboardingKeys.reactivationChallenges(tenantId),
      });
      queryClient.invalidateQueries({ queryKey: ["devices", tenantId] });
    },
  });
}

/**
 * Initiates reactivation for an existing terminal (either challenge mode for
 * reinstall or factory_reset mode for device replacement) (issue #566).
 */
export function useInitiateTerminalReactivation() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: ({
      terminalId,
      payload,
    }: {
      terminalId: string;
      payload: InitiateTerminalReactivationDto;
    }) => initiateTerminalReactivation(terminalId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: onboardingKeys.reactivationChallenges(tenantId),
      });
      queryClient.invalidateQueries({ queryKey: ["devices", tenantId] });
    },
  });
}

/**
 * Issues or rotates a one-time 6-digit recovery code for a terminal (issue #566).
 */
export function useRotateTerminalRecoveryCode() {
  return useMutation({
    mutationFn: (terminalId: string) => rotateTerminalRecoveryCode(terminalId),
  });
}
