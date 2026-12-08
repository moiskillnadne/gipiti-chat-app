/** Active keys (not revoked, not expired) one account may hold. */
export const MAX_ACTIVE_API_KEYS = 10;

export const API_KEY_NAME_MAX_LENGTH = 64;

/** `last_used_at` is written at most this often per key. */
export const LAST_USED_WRITE_INTERVAL_MS = 5 * 60 * 1000;

export const API_KEY_REVOCATION_REASONS = {
  user: "user",
  passwordReset: "password_reset",
  logoutAll: "logout_all",
  admin: "admin",
} as const;

export type ApiKeyRevocationReason =
  (typeof API_KEY_REVOCATION_REASONS)[keyof typeof API_KEY_REVOCATION_REASONS];
