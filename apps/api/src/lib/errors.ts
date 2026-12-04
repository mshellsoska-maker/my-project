import { ErrorCode, type ErrorCodeT } from '@parallel/shared';

const STATUS: Partial<Record<ErrorCodeT, number>> = {
  bad_request: 400,
  validation_error: 400,
  unauthorized: 401,
  forbidden: 403,
  no_permission: 403,
  not_owner: 403,
  restricted: 403,
  not_found: 404,
  conflict: 409,
  already_exists: 409,
  name_taken: 409,
  rate_limited: 429,
  chat_limit: 429,
  chat_age_required: 403,
  chat_blocked: 403,
  maintenance: 503,
  feature_disabled: 403,
  internal_error: 500,
};

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCodeT,
    message?: string,
    readonly details?: unknown,
  ) {
    super(message ?? code);
  }
  get status(): number {
    return STATUS[this.code] ?? 422;
  }
}

export const fail = (code: ErrorCodeT, message?: string, details?: unknown): never => {
  throw new ApiError(code, message, details);
};

export function assertFound<T>(v: T | null | undefined, what = 'resource'): T {
  if (v === null || v === undefined) throw new ApiError(ErrorCode.NOT_FOUND, `${what} not found`);
  return v;
}
