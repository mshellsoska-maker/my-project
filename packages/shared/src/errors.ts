/** Stable error codes returned by the API (`{ error: { code, message, details? } }`). */
export const ErrorCode = {
  BAD_REQUEST: 'bad_request',
  VALIDATION: 'validation_error',
  UNAUTHORIZED: 'unauthorized',
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  CONFLICT: 'conflict',
  RATE_LIMITED: 'rate_limited',
  MAINTENANCE: 'maintenance',
  FEATURE_DISABLED: 'feature_disabled',
  INTERNAL: 'internal_error',
  // Game rules
  INSUFFICIENT_FUNDS: 'insufficient_funds',
  INSUFFICIENT_ITEMS: 'insufficient_items',
  INSUFFICIENT_ENERGY: 'insufficient_energy',
  LEVEL_TOO_LOW: 'level_too_low',
  NOT_AT_LOCATION: 'not_at_location',
  TRAVELING: 'traveling',
  ALREADY_EXISTS: 'already_exists',
  NAME_TAKEN: 'name_taken',
  INVALID_NAME: 'invalid_name',
  NO_CHARACTER: 'no_character',
  BUSY: 'busy',
  LIMIT_REACHED: 'limit_reached',
  INVALID_STATE: 'invalid_state',
  UNREACHABLE: 'unreachable',
  NOT_OWNER: 'not_owner',
  NO_PERMISSION: 'no_permission',
  RESTRICTED: 'restricted',
  /** Public text refused by the safety filter; details.reason = link | contact | profanity | spam. */
  TEXT_REJECTED: 'text_rejected',
  /** Private chat: both players must have declared 16+ in settings; details.who = you | them. */
  CHAT_AGE_REQUIRED: 'chat_age_required',
  /** Private chat: one of the two players blocked the other (or the player is unavailable). */
  CHAT_BLOCKED: 'chat_blocked',
  /** Private chat anti-spam limit; details.reason = minute | day | new_chats | awaiting_reply | repeat. */
  CHAT_LIMIT: 'chat_limit',
} as const;
export type ErrorCodeT = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ApiErrorBody {
  error: { code: ErrorCodeT; message: string; details?: unknown };
}
