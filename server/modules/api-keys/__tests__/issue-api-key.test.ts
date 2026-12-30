import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiKey } from "@/server/db/schema";
import {
  checkApiKeyCreateRateLimit,
  getRateLimitResetSeconds,
} from "@/server/http/rate-limit";
import { createApiKey } from "@/server/modules/api-keys/create-api-key";
import { getApiKeyAccess } from "@/server/modules/api-keys/get-api-key-access";
import { issueApiKey } from "@/server/modules/api-keys/issue-api-key";
import { authenticateCredentials } from "@/server/modules/auth/authenticate-credentials";

vi.mock("@/server/http/rate-limit", () => ({
  checkApiKeyCreateRateLimit: vi.fn(),
  getRateLimitResetSeconds: vi.fn(),
}));
vi.mock("@/server/modules/api-keys/create-api-key", () => ({
  createApiKey: vi.fn(),
}));
vi.mock("@/server/modules/api-keys/get-api-key-access", () => ({
  getApiKeyAccess: vi.fn(),
}));
vi.mock("@/server/modules/auth/authenticate-credentials", () => ({
  authenticateCredentials: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const EMAIL = "user@example.test";
const TOKEN_VERSION = 4;
const SECRET = "sk-gipiti-secret";
const CREATED_AT = new Date("2026-12-07T11:32:00.000Z");

const PAYMENTS = {
  paid: { amountMinor: 50_000, currencyCode: "RUB" },
  required: { amountMinor: 50_000, currencyCode: "RUB" },
};

const apiKeyRow = {
  id: "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b",
  userId: USER_ID,
  name: "Cursor",
  keyHash: "h".repeat(64),
  keyPrefix: "sk-gipiti-Xk3f",
  keyLast4: "a91Q",
  spendLimitMinor: null,
  expiresAt: null,
  createdAt: CREATED_AT,
  lastUsedAt: null,
  revokedAt: null,
  revokedReason: null,
  shouldAnswerErrorsAsText: false,
} satisfies ApiKey;

const issue = () =>
  issueApiKey({
    userId: USER_ID,
    isEnabled: true,
    ip: "203.0.113.7",
    password: "Str0ng!Passw0rd",
    name: "Cursor",
    spendLimitMinor: null,
    expiresAt: null,
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getApiKeyAccess).mockResolvedValue({
    state: "available",
    currencyCode: "RUB",
    email: EMAIL,
    payments: PAYMENTS,
  });
  vi.mocked(checkApiKeyCreateRateLimit).mockResolvedValue({ success: true });
  vi.mocked(getRateLimitResetSeconds).mockReturnValue(90);
  vi.mocked(authenticateCredentials).mockResolvedValue({
    status: "authenticated",
    account: { id: USER_ID, tokenVersion: TOKEN_VERSION } as never,
  });
  vi.mocked(createApiKey).mockResolvedValue({
    kind: "created",
    apiKey: apiKeyRow,
    secret: SECRET,
  });
});

describe("issueApiKey", () => {
  it("asks for a password to be set before anything is spent", async () => {
    // Arrange
    vi.mocked(getApiKeyAccess).mockResolvedValue({
      state: "available",
      currencyCode: "RUB",
      email: EMAIL,
      payments: PAYMENTS,
      isPasswordMissing: true,
    });

    // Act
    const result = await issue();

    // Assert
    expect(result).toEqual({ kind: "password_not_set" });
    expect(checkApiKeyCreateRateLimit).not.toHaveBeenCalled();
    expect(authenticateCredentials).not.toHaveBeenCalled();
  });

  it("issues the key, checks the password of the account's email and returns the notice data", async () => {
    // Act
    const result = await issue();

    // Assert
    expect(result).toEqual({
      kind: "issued",
      apiKey: apiKeyRow,
      secret: SECRET,
      currencyCode: "RUB",
      notice: {
        email: EMAIL,
        keyName: "Cursor",
        displayKey: "sk-gipiti-Xk3f…a91Q",
        createdAt: CREATED_AT,
      },
    });
    expect(authenticateCredentials).toHaveBeenCalledExactlyOnceWith({
      email: EMAIL,
      password: "Str0ng!Passw0rd",
      ip: "203.0.113.7",
    });
  });

  it("creates the key under the token version of the account whose password was checked", async () => {
    // Act
    await issue();

    // Assert
    expect(createApiKey).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        userId: USER_ID,
        expectedTokenVersion: TOKEN_VERSION,
      })
    );
  });

  it("answers invalid_password when the version moved after the password check", async () => {
    // Arrange
    vi.mocked(createApiKey).mockResolvedValue({ kind: "credentials_changed" });

    // Act
    const result = await issue();

    // Assert
    expect(result).toEqual({ kind: "invalid_password" });
  });

  it("answers invalid_password when the authenticated account is not the caller", async () => {
    // Arrange
    vi.mocked(authenticateCredentials).mockResolvedValue({
      status: "authenticated",
      account: { id: "someone-else", tokenVersion: 0 } as never,
    });

    // Act
    const result = await issue();

    // Assert
    expect(result).toEqual({ kind: "invalid_password" });
    expect(createApiKey).not.toHaveBeenCalled();
  });

  it("never puts the secret or the password in the notice", async () => {
    // Act
    const result = await issue();

    // Assert
    const notice = JSON.stringify(
      result.kind === "issued" ? result.notice : null
    );
    expect(notice).not.toContain(SECRET);
    expect(notice).not.toContain("Str0ng");
  });

  it("refuses an invalid expiry before the limiter and the password check", async () => {
    // Act
    const result = await issueApiKey({
      userId: USER_ID,
      isEnabled: true,
      ip: null,
      password: "Str0ng!Passw0rd",
      name: "Cursor",
      spendLimitMinor: null,
      expiresAt: new Date("2020-01-01T00:00:00.000Z"),
    });

    // Assert
    expect(result).toEqual({ kind: "invalid_input", error: "invalid_expiry" });
    expect(checkApiKeyCreateRateLimit).not.toHaveBeenCalled();
    expect(authenticateCredentials).not.toHaveBeenCalled();
    expect(createApiKey).not.toHaveBeenCalled();
  });

  it("is unavailable while the flag is off, before anything is checked", async () => {
    // Arrange
    vi.mocked(getApiKeyAccess).mockResolvedValue({
      state: "disabled",
      currencyCode: "RUB",
      email: EMAIL,
      payments: PAYMENTS,
    });

    // Act
    const result = await issue();

    // Assert
    expect(result).toEqual({ kind: "unavailable" });
    expect(checkApiKeyCreateRateLimit).not.toHaveBeenCalled();
    expect(authenticateCredentials).not.toHaveBeenCalled();
  });

  it.each(["email_not_verified", "no_balance"] as const)(
    "refuses with %s before the password is checked",
    async (state) => {
      // Arrange
      vi.mocked(getApiKeyAccess).mockResolvedValue({
        state,
        currencyCode: "RUB",
        email: EMAIL,
        payments: PAYMENTS,
      });

      // Act
      const result = await issue();

      // Assert
      expect(result).toEqual({ kind: state });
      expect(authenticateCredentials).not.toHaveBeenCalled();
      expect(createApiKey).not.toHaveBeenCalled();
    }
  );

  it("refuses with purchase_required and the numbers before the password is checked", async () => {
    // Arrange
    const paid = { amountMinor: 500, currencyCode: "RUB" };
    vi.mocked(getApiKeyAccess).mockResolvedValue({
      state: "purchase_required",
      currencyCode: "RUB",
      email: EMAIL,
      payments: { paid, required: PAYMENTS.required },
    });

    // Act
    const result = await issue();

    // Assert
    expect(result).toEqual({
      kind: "purchase_required",
      paid,
      required: PAYMENTS.required,
    });
    expect(authenticateCredentials).not.toHaveBeenCalled();
    expect(createApiKey).not.toHaveBeenCalled();
  });

  it("is user_not_found when the account is gone", async () => {
    // Arrange
    vi.mocked(getApiKeyAccess).mockResolvedValue(null);

    // Act
    const result = await issue();

    // Assert
    expect(result).toEqual({ kind: "user_not_found" });
  });

  it("is rate limited with the wait when too many keys were made", async () => {
    // Arrange
    vi.mocked(checkApiKeyCreateRateLimit).mockResolvedValue({
      success: false,
      reset: 1,
    });

    // Act
    const result = await issue();

    // Assert
    expect(result).toEqual({ kind: "rate_limited", retryAfterSeconds: 90 });
    expect(authenticateCredentials).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: "invalid_credentials" }, { kind: "invalid_password" }],
    [
      { status: "rate_limited" },
      { kind: "rate_limited", retryAfterSeconds: null },
    ],
    [{ status: "limiter_unavailable" }, { kind: "limiter_unavailable" }],
  ] as const)(
    "maps the password check %j to %j and creates no key",
    async (authentication, expected) => {
      // Arrange
      vi.mocked(authenticateCredentials).mockResolvedValue(authentication);

      // Act
      const result = await issue();

      // Assert
      expect(result).toEqual(expected);
      expect(createApiKey).not.toHaveBeenCalled();
    }
  );

  it.each([
    [{ kind: "limit_reached", limit: 10 }],
    [{ kind: "invalid_input", error: "invalid_name" }],
    [{ kind: "user_not_found" }],
  ] as const)("passes %j through", async (created) => {
    // Arrange
    vi.mocked(createApiKey).mockResolvedValue(created);

    // Act
    const result = await issue();

    // Assert
    expect(result).toEqual(created);
  });
});
