import { createHash } from "node:crypto";

// Kept apart from `auth/reset-token.ts#hashToken` on purpose: it is the same
// SHA-256 today, but the stored hash of an API key must not change if the
// reset-token scheme does, and `server/modules/` units stay independent.

/** SHA-256 hex of the full key; this is what `ApiKey.key_hash` holds. */
export const hashApiKey = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");
