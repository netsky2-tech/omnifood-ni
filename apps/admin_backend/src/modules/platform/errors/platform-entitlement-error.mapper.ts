import {
  BadRequestException,
  ConflictException,
  HttpException,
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

const SUBSCRIPTION_MESSAGES: Record<string, string> = {
  [SUBSCRIPTION_REJECTION_CODES.PLAN_CODE_NOT_REGISTERED]:
    'El plan seleccionado no existe en el catálogo vigente (ESENCIAL, OPERACION o PRO).',
  [SUBSCRIPTION_REJECTION_CODES.ADD_ON_NOT_REGISTERED]:
    'Uno o más add-ons seleccionados no existen en el catálogo vigente.',
  [SUBSCRIPTION_REJECTION_CODES.SUBSCRIPTION_STATUS_INVALID]:
    'El estado de la suscripción debe ser active, suspended o expired.',
  [SUBSCRIPTION_REJECTION_CODES.SUBSCRIPTION_SUPPORT_TIER_INVALID]:
    'El nivel de soporte debe ser standard o priority.',
  [SUBSCRIPTION_REJECTION_CODES.SUBSCRIPTION_STARTS_AT_INVALID]:
    'La fecha de inicio de vigencia es inválida.',
  [SUBSCRIPTION_REJECTION_CODES.SUBSCRIPTION_ENDS_AT_INVALID]:
    'La fecha de fin de vigencia es inválida o anterior al inicio.',
  [SUBSCRIPTION_REJECTION_CODES.SUBSCRIPTION_ACTOR_REQUIRED]:
    'Se requiere identificar al operador responsable del cambio.',
  [SUBSCRIPTION_REJECTION_CODES.SUBSCRIPTION_REASON_REQUIRED]:
    'Debe indicar un motivo para el cambio de suscripción.',
  [SUBSCRIPTION_REJECTION_CODES.SUBSCRIPTION_WOULD_BREAK_SNAPSHOT]:
    'El cambio solicitado rompe los prerequisitos de capacidades o las excepciones activas del comercio.',
};

const OVERRIDE_MESSAGES: Record<string, string> = {
  [OVERRIDE_REJECTION_CODES.CAPABILITY_KEY_NOT_REGISTERED]:
    'La clave de capacidad indicada no existe en el catálogo.',
  [OVERRIDE_REJECTION_CODES.OVERRIDE_TARGET_NOT_GATEABLE]:
    'No se puede crear una excepción sobre una capacidad del núcleo (core.*).',
  [OVERRIDE_REJECTION_CODES.OVERRIDE_VALUE_INVALID]:
    'El valor de la excepción no coincide con el tipo de la capacidad (bandera booleana o límite numérico).',
  [OVERRIDE_REJECTION_CODES.OVERRIDE_ACTOR_REQUIRED]:
    'Se requiere identificar al operador responsable de la excepción.',
  [OVERRIDE_REJECTION_CODES.OVERRIDE_REASON_REQUIRED]:
    'Debe indicar un motivo para conceder o revocar la excepción.',
  [OVERRIDE_REJECTION_CODES.OVERRIDE_EXPIRATION_REQUIRED]:
    'La fecha de vencimiento de la excepción es obligatoria y debe ser futura.',
  [OVERRIDE_REJECTION_CODES.OVERRIDE_ALREADY_ACTIVE]:
    'Ya existe una excepción vigente para esta capacidad en el comercio.',
  [OVERRIDE_REJECTION_CODES.OVERRIDE_NOT_ACTIVE]:
    'No se encontró una excepción activa para revocar.',
  [OVERRIDE_REJECTION_CODES.OVERRIDE_WOULD_BREAK_SNAPSHOT]:
    'Esta excepción rompería la coherencia del snapshot efectivo (por ejemplo, activar promotions.convenio sin promotions).',
};

export function mapSubscriptionErrorToHttp(error: unknown): unknown {
  if (error instanceof HttpException) {
    return error;
  }
  if (error instanceof SubscriptionRejectedError) {
    const message =
      SUBSCRIPTION_MESSAGES[error.code] ??
      `No se pudo aplicar el cambio de suscripción (${error.code}).`;
    const payload = {
      code: error.code,
      message,
      detail: error.message,
    };
    if (
      error.code ===
      SUBSCRIPTION_REJECTION_CODES.SUBSCRIPTION_WOULD_BREAK_SNAPSHOT
    ) {
      return new UnprocessableEntityException(payload);
    }
    return new BadRequestException(payload);
  }
  return error;
}

export function mapOverrideErrorToHttp(error: unknown): unknown {
  if (error instanceof HttpException) {
    return error;
  }
  if (error instanceof OverrideRejectedError) {
    const message =
      OVERRIDE_MESSAGES[error.code] ??
      `No se pudo procesar la excepción (${error.code}).`;
    const payload = {
      code: error.code,
      message,
      detail: error.message,
    };
    switch (error.code) {
      case OVERRIDE_REJECTION_CODES.OVERRIDE_ALREADY_ACTIVE:
        return new ConflictException(payload);
      case OVERRIDE_REJECTION_CODES.OVERRIDE_NOT_ACTIVE:
        return new NotFoundException(payload);
      case OVERRIDE_REJECTION_CODES.OVERRIDE_WOULD_BREAK_SNAPSHOT:
        return new UnprocessableEntityException(payload);
      default:
        return new BadRequestException(payload);
    }
  }
  return error;
}

export function describeResolutionError(error: unknown): {
  code: string;
  message: string;
} {
  if (error instanceof SubscriptionRejectedError) {
    return {
      code: error.code,
      message: SUBSCRIPTION_MESSAGES[error.code] ?? error.message,
    };
  }
  if (error instanceof Error) {
    const prefix = error.message.split(':')[0]?.trim() || 'RESOLUTION_ERROR';
    if (prefix === 'CAPABILITY_PREREQUISITE_MISSING') {
      return {
        code: prefix,
        message:
          'Falta un prerequisito de capacidad (por ejemplo, promotions.convenio requiere tener promotions activo).',
      };
    }
    if (prefix === 'PLAN_CODE_NOT_IN_CATALOG') {
      return {
        code: prefix,
        message:
          SUBSCRIPTION_MESSAGES[
            SUBSCRIPTION_REJECTION_CODES.PLAN_CODE_NOT_REGISTERED
          ],
      };
    }
    if (prefix === 'ADD_ON_NOT_IN_CATALOG') {
      return {
        code: prefix,
        message:
          SUBSCRIPTION_MESSAGES[
            SUBSCRIPTION_REJECTION_CODES.ADD_ON_NOT_REGISTERED
          ],
      };
    }
    return {
      code: prefix,
      message: error.message,
    };
  }
  return {
    code: 'RESOLUTION_ERROR',
    message: 'No se pudo resolver la combinación de plan y add-ons.',
  };
}
