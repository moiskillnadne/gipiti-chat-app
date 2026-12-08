export type ApiKeyStatus = "active" | "revoked" | "expired";

/** A revoked key stays revoked even after its expiry date passes. */
export const deriveApiKeyStatus = (
  { revokedAt, expiresAt }: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date
): ApiKeyStatus => {
  if (revokedAt) {
    return "revoked";
  }
  if (expiresAt && expiresAt.getTime() <= now.getTime()) {
    return "expired";
  }

  return "active";
};
