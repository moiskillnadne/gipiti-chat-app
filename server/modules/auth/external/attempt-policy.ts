export const ATTEMPT_TTL_MS = 60 * 60 * 1000;
export const TICKET_TTL_MS = 2 * 60 * 1000;
export const CODE_TTL_MS = 30 * 60 * 1000;
export const CODE_RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_CODES_PER_ATTEMPT = 5;
export const MAX_CODE_CHECKS = 5;
/**
 * A return address is kept up to this length (a prefilled prompt makes long
 * ones); a longer one is dropped, because an anonymous GET writes the row.
 */
export const MAX_RETURN_TO_LENGTH = 4096;
