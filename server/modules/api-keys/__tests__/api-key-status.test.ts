import { describe, expect, it } from "vitest";

import { deriveApiKeyStatus } from "@/server/modules/api-keys/api-key-status";

const NOW = new Date("2026-12-08T12:00:00Z");
const PAST = new Date("2026-12-01T00:00:00Z");
const FUTURE = new Date("2027-01-01T00:00:00Z");

describe("deriveApiKeyStatus", () => {
  it("is active without revocation and expiry", () => {
    expect(deriveApiKeyStatus({ revokedAt: null, expiresAt: null }, NOW)).toBe(
      "active"
    );
  });

  it("is active before the expiry date", () => {
    expect(
      deriveApiKeyStatus({ revokedAt: null, expiresAt: FUTURE }, NOW)
    ).toBe("active");
  });

  it("is expired once the expiry date has passed", () => {
    expect(deriveApiKeyStatus({ revokedAt: null, expiresAt: PAST }, NOW)).toBe(
      "expired"
    );
  });

  it("is expired exactly at the expiry moment", () => {
    expect(deriveApiKeyStatus({ revokedAt: null, expiresAt: NOW }, NOW)).toBe(
      "expired"
    );
  });

  it("is revoked when revoked", () => {
    expect(deriveApiKeyStatus({ revokedAt: PAST, expiresAt: null }, NOW)).toBe(
      "revoked"
    );
  });

  it("lets revoked win over expired", () => {
    expect(deriveApiKeyStatus({ revokedAt: PAST, expiresAt: PAST }, NOW)).toBe(
      "revoked"
    );
  });
});
