import { createHash } from "node:crypto";

const FINGERPRINT_LENGTH = 16;

/**
 * Names the token a page was rendered for without carrying it. The cookie is
 * one per browser, so another link opened in between must not be acted on.
 */
export const getTokenFingerprint = (token: string): string =>
  createHash("sha256")
    .update(token)
    .digest("base64url")
    .slice(0, FINGERPRINT_LENGTH);
