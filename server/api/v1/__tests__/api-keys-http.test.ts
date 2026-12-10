import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import type { ApiKey } from "@/server/db/schema";
import { isApiKeysEnabled } from "@/server/flags";
import { getApiKeyAccess } from "@/server/modules/api-keys/get-api-key-access";
import {
  type IssueApiKeyResult,
  issueApiKey,
} from "@/server/modules/api-keys/issue-api-key";
import { listApiKeys } from "@/server/modules/api-keys/list-api-keys";
import { revokeApiKey } from "@/server/modules/api-keys/revoke-api-key";
import { updateApiKey } from "@/server/modules/api-keys/update-api-key";
import { getCookieSessionUserId } from "@/server/modules/auth/cookie-session";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { sendApiKeyCreatedEmail } from "@/server/modules/email/send-api-key-created";

// The handler, the router, the middlewares, the schemas and the mappers are
// real. The key services and what reaches outside the process are replaced,
// as in `payment-intents-http.test.ts`.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn(),
  isTopupEnabled: { run: vi.fn() },
  isApiKeysEnabled: { run: vi.fn() },
}));
vi.mock("@/server/modules/email/send-api-key-created", () => ({
  sendApiKeyCreatedEmail: vi.fn(),
}));
vi.mock("@/server/modules/auth/cookie-session", () => ({
  getCookieSessionUserId: vi.fn(),
}));
vi.mock("@/server/modules/auth/sessions", () => ({
  resolveBearerSession: vi.fn(),
}));
vi.mock("@/server/modules/auth/authenticate-credentials", () => ({
  authenticateCredentials: vi.fn(),
}));
vi.mock("@/server/modules/auth/change-password", () => ({
  changePassword: vi.fn(),
}));
vi.mock("@/server/modules/auth/register-user", () => ({
  registerUser: vi.fn(),
}));
vi.mock("@/server/modules/auth/request-password-reset", () => ({
  requestPasswordReset: vi.fn(),
}));
vi.mock("@/server/modules/auth/reset-password", () => ({
  resetPassword: vi.fn(),
}));
vi.mock("@/server/modules/auth/send-verification-code", () => ({
  sendVerificationCode: vi.fn(),
}));
vi.mock("@/server/modules/auth/verify-email-code", () => ({
  verifyEmailCode: vi.fn(),
}));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: vi.fn(),
}));
vi.mock("@/server/modules/billing/subscriptions", () => ({
  listActiveSubscriptionsWithPrices: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: vi.fn(),
}));
vi.mock(
  "@/server/modules/subscription/queries/get-active-user-subscription",
  () => ({
    getActiveUserSubscription: vi.fn(),
  })
);
vi.mock("@/server/modules/api-keys/get-api-key-access", () => ({
  getApiKeyAccess: vi.fn(),
}));
// The real one reads the Transaction table; nothing is spent in these tests.
vi.mock("@/server/modules/api-keys/get-api-key-spend", () => ({
  getApiKeySpendThisMonth: async (keyIds: readonly string[]) =>
    new Map(keyIds.map((keyId) => [keyId, 0])),
}));
vi.mock("@/server/modules/api-keys/issue-api-key", () => ({
  issueApiKey: vi.fn(),
}));
vi.mock("@/server/modules/api-keys/list-api-keys", () => ({
  listApiKeys: vi.fn(),
}));
vi.mock("@/server/modules/api-keys/update-api-key", () => ({
  updateApiKey: vi.fn(),
}));
vi.mock("@/server/modules/api-keys/revoke-api-key", () => ({
  revokeApiKey: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SESSION_ID = "9d1b3f0c-1b7e-4a52-8c0a-6e5d4c3b2a1d";
const KEY_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const ACCESS_TOKEN = "header.payload.signature";
const SECRET = "sk-gipiti-Xk3fSECRETSECRETSECRETSECRETSECRETSECRETa91Q";
const BEARER = { authorization: `Bearer ${ACCESS_TOKEN}` };
const CREATED_AT = new Date("2026-12-07T11:32:00.000Z");

const apiKeyRow = (overrides: Partial<ApiKey> = {}): ApiKey => ({
  id: KEY_ID,
  userId: USER_ID,
  name: "Cursor",
  keyHash: "a".repeat(64),
  keyPrefix: "sk-gipiti-Xk3f",
  keyLast4: "a91Q",
  shouldAnswerErrorsAsText: false,
  spendLimitMinor: 100_000,
  expiresAt: null,
  createdAt: CREATED_AT,
  lastUsedAt: null,
  revokedAt: null,
  revokedReason: null,
  ...overrides,
});

const NOTICE = {
  email: "user@example.test",
  keyName: "Cursor",
  displayKey: "sk-gipiti-Xk3f…a91Q",
  createdAt: CREATED_AT,
};

const VALID_CREATE_BODY = { name: "Cursor", password: "Str0ng!Passw0rd" };

const handlers = createHandler(v1Router, { prefix: PREFIX });

type Method = "GET" | "POST" | "PATCH" | "DELETE";

const call = (
  method: Method,
  path: string,
  {
    headers = BEARER,
    body,
  }: { headers?: Record<string, string>; body?: unknown } = {}
): Promise<Response> =>
  handlers[method](
    new Request(`${ORIGIN}${PREFIX}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );

const respondWithIssue = (result: IssueApiKeyResult): void => {
  vi.mocked(issueApiKey).mockResolvedValue(result);
};

const PAID_ENOUGH = {
  paid: { amountMinor: 50_000, currencyCode: "RUB" },
  required: { amountMinor: 50_000, currencyCode: "RUB" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCookieSessionUserId).mockResolvedValue(null);
  vi.mocked(resolveBearerSession).mockImplementation(async (token) =>
    token === ACCESS_TOKEN ? { userId: USER_ID, sessionId: SESSION_ID } : null
  );
  vi.mocked(isApiKeysEnabled.run).mockResolvedValue(true);
  vi.mocked(getApiKeyAccess).mockResolvedValue({
    state: "available",
    currencyCode: "RUB",
    email: "user@example.test",
    payments: PAID_ENOUGH,
  });
  vi.mocked(listApiKeys).mockResolvedValue([apiKeyRow()]);
  respondWithIssue({
    kind: "issued",
    apiKey: apiKeyRow(),
    secret: SECRET,
    currencyCode: "RUB",
    notice: NOTICE,
  });
  vi.mocked(sendApiKeyCreatedEmail).mockResolvedValue({ success: true });
  vi.mocked(updateApiKey).mockResolvedValue({
    kind: "updated",
    apiKey: apiKeyRow({ name: "Renamed" }),
  });
  vi.mocked(revokeApiKey).mockResolvedValue({ kind: "revoked" });
});

describe("GET /me/api-keys", () => {
  it("lists the keys with the access state, limits, base URL and summary", async () => {
    // Act
    const response = await call("GET", "/me/api-keys");

    // Assert
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      items: [
        {
          id: KEY_ID,
          name: "Cursor",
          displayKey: "sk-gipiti-Xk3f…a91Q",
          status: "active",
          spendLimit: { amountMinor: 100_000, currencyCode: "RUB" },
          spentThisMonth: { amountMinor: 0, currencyCode: "RUB" },
          expiresAt: null,
          createdAt: "2026-12-07T11:32:00.000Z",
          lastUsedAt: null,
          revokedAt: null,
          answerErrorsAsText: false,
        },
      ],
      access: {
        state: "available",
        payments: {
          paid: { amountMinor: 50_000, currencyCode: "RUB" },
          required: { amountMinor: 50_000, currencyCode: "RUB" },
        },
      },
      limits: { maxKeys: 10 },
      baseUrl: expect.stringContaining("/api/public/v1"),
      summary: {
        activeCount: 1,
        spentThisMonth: { amountMinor: 0, currencyCode: "RUB" },
      },
    });
  });

  it("never carries a hash", async () => {
    // Act
    const response = await call("GET", "/me/api-keys");

    // Assert
    const text = await response.text();
    expect(text).not.toContain("keyHash");
    expect(text).not.toContain("a".repeat(64));
  });

  it("derives revoked and expired statuses and counts only active keys", async () => {
    // Arrange
    vi.mocked(listApiKeys).mockResolvedValue([
      apiKeyRow(),
      apiKeyRow({
        id: "11111111-1111-4111-8111-111111111111",
        revokedAt: CREATED_AT,
      }),
      apiKeyRow({
        id: "22222222-2222-4222-8222-222222222222",
        expiresAt: new Date("2020-01-01T00:00:00.000Z"),
      }),
    ]);

    // Act
    const body = await (await call("GET", "/me/api-keys")).json();

    // Assert
    expect(body.items.map((item: { status: string }) => item.status)).toEqual([
      "active",
      "revoked",
      "expired",
    ]);
    expect(body.summary.activeCount).toBe(1);
  });

  it("shows no keys while the feature is off for the user", async () => {
    // Arrange
    vi.mocked(isApiKeysEnabled.run).mockResolvedValue(false);
    vi.mocked(getApiKeyAccess).mockResolvedValue({
      state: "disabled",
      currencyCode: "RUB",
      email: "user@example.test",
      payments: null,
    });

    // Act
    const response = await call("GET", "/me/api-keys");

    // Assert
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      items: [],
      access: { state: "disabled" },
      summary: { activeCount: 0 },
    });
    expect(listApiKeys).not.toHaveBeenCalled();
    expect(getApiKeyAccess).toHaveBeenCalledWith({
      userId: USER_ID,
      isEnabled: false,
    });
  });

  it("lists keys whatever the access state is, once the feature is on", async () => {
    // Arrange
    vi.mocked(getApiKeyAccess).mockResolvedValue({
      state: "no_balance",
      currencyCode: "RUB",
      email: "user@example.test",
      payments: PAID_ENOUGH,
    });

    // Act
    const body = await (await call("GET", "/me/api-keys")).json();

    // Assert
    expect(body.access.state).toBe("no_balance");
    expect(body.items).toHaveLength(1);
  });

  it("answers null amounts when the account has no balance row", async () => {
    // Arrange
    vi.mocked(getApiKeyAccess).mockResolvedValue({
      state: "no_balance",
      currencyCode: null,
      email: "user@example.test",
      payments: PAID_ENOUGH,
    });

    // Act
    const body = await (await call("GET", "/me/api-keys")).json();

    // Assert
    expect(body.items[0].spentThisMonth).toBeNull();
    expect(body.summary.spentThisMonth).toBeNull();
  });

  it("is 401 when the account behind the session is gone", async () => {
    // Arrange
    vi.mocked(getApiKeyAccess).mockResolvedValue(null);

    // Act
    const response = await call("GET", "/me/api-keys");

    // Assert
    expect(response.status).toBe(401);
  });
});

describe("POST /me/api-keys", () => {
  it("answers 201 with the key and the secret, which only this response has", async () => {
    // Act
    const response = await call("POST", "/me/api-keys", {
      body: { ...VALID_CREATE_BODY, spendLimitMinor: 100_000 },
    });

    // Assert
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.secret).toBe(SECRET);
    expect(body.key).toMatchObject({
      id: KEY_ID,
      displayKey: "sk-gipiti-Xk3f…a91Q",
      spentThisMonth: { amountMinor: 0, currencyCode: "RUB" },
    });
    expect(JSON.stringify(body.key)).not.toContain(SECRET);
    expect(JSON.stringify(body)).not.toContain("keyHash");
    expect(issueApiKey).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      isEnabled: true,
      ip: null,
      password: "Str0ng!Passw0rd",
      name: "Cursor",
      spendLimitMinor: 100_000,
      expiresAt: null,
      shouldAnswerErrorsAsText: undefined,
    });
  });

  it("passes the errors-as-answer option to the service and shows it on the key", async () => {
    // Arrange
    respondWithIssue({
      kind: "issued",
      apiKey: apiKeyRow({ shouldAnswerErrorsAsText: true }),
      secret: SECRET,
      currencyCode: "RUB",
      notice: NOTICE,
    });

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: { ...VALID_CREATE_BODY, answerErrorsAsText: true },
    });

    // Assert
    expect(response.status).toBe(201);
    expect((await response.json()).key.answerErrorsAsText).toBe(true);
    expect(issueApiKey).toHaveBeenCalledWith(
      expect.objectContaining({ shouldAnswerErrorsAsText: true })
    );
  });

  it("refuses an option that is not a boolean", async () => {
    // Act
    const response = await call("POST", "/me/api-keys", {
      body: { ...VALID_CREATE_BODY, answerErrorsAsText: "yes" },
    });

    // Assert
    expect(response.status).toBe(400);
    expect(issueApiKey).not.toHaveBeenCalled();
  });

  it("sends the notice with the data of the issued key, and only then", async () => {
    // Act
    await call("POST", "/me/api-keys", { body: VALID_CREATE_BODY });

    // Assert
    expect(sendApiKeyCreatedEmail).toHaveBeenCalledExactlyOnceWith(NOTICE);
  });

  it("sends no notice when no key was issued", async () => {
    // Arrange
    respondWithIssue({ kind: "invalid_password" });

    // Act
    await call("POST", "/me/api-keys", { body: VALID_CREATE_BODY });

    // Assert
    expect(sendApiKeyCreatedEmail).not.toHaveBeenCalled();
  });

  it("answers 201 with the secret when the notice cannot be sent", async () => {
    // Arrange
    vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.mocked(sendApiKeyCreatedEmail).mockRejectedValue(new Error("boom"));

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(201);
    expect((await response.json()).secret).toBe(SECRET);
  });

  it("answers 201 with the secret while the notice never finishes sending", async () => {
    // Arrange
    vi.mocked(sendApiKeyCreatedEmail).mockReturnValue(
      new Promise(() => {
        // never settles
      })
    );

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(201);
    expect((await response.json()).secret).toBe(SECRET);
  });

  it("accepts a 64-character name with surrounding spaces and passes it trimmed", async () => {
    // Arrange
    const name = "n".repeat(64);

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: { ...VALID_CREATE_BODY, name: `  ${name}  ` },
    });

    // Assert
    expect(response.status).toBe(201);
    expect(issueApiKey).toHaveBeenCalledWith(expect.objectContaining({ name }));
  });

  it("refuses a name of only spaces", async () => {
    // Act
    const response = await call("POST", "/me/api-keys", {
      body: { ...VALID_CREATE_BODY, name: "   " },
    });

    // Assert
    expect(response.status).toBe(400);
    expect(issueApiKey).not.toHaveBeenCalled();
  });

  it("serves a browser session from a page of the site", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    const response = await call("POST", "/me/api-keys", {
      headers: { "sec-fetch-site": "same-origin" },
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(201);
    expect(issueApiKey).toHaveBeenCalledOnce();
  });

  it("passes the expiry as a date", async () => {
    // Act
    await call("POST", "/me/api-keys", {
      body: { ...VALID_CREATE_BODY, expiresAt: "2027-01-01T00:00:00Z" },
    });

    // Assert
    expect(issueApiKey).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: new Date("2027-01-01T00:00:00Z") })
    );
  });

  it.each([
    ["unavailable", "api_keys_unavailable"],
    ["email_not_verified", "email_not_verified"],
    ["no_balance", "no_balance"],
    ["invalid_password", "invalid_password"],
  ] as const)("answers 403 for %s", async (kind, reason) => {
    // Arrange
    respondWithIssue({ kind });

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "FORBIDDEN",
      data: { reason },
    });
  });

  it("answers 403 purchase_required with what is paid and what is needed", async () => {
    // Arrange
    const paid = { amountMinor: 500, currencyCode: "RUB" };
    const required = { amountMinor: 50_000, currencyCode: "RUB" };
    respondWithIssue({ kind: "purchase_required", paid, required });

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "FORBIDDEN",
      data: { reason: "purchase_required", paid, required },
    });
  });

  it("answers 429 with the wait when the creation limit is hit", async () => {
    // Arrange
    respondWithIssue({ kind: "rate_limited", retryAfterSeconds: 120 });

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      code: "TOO_MANY_REQUESTS",
      data: { retryAfterSeconds: 120 },
    });
  });

  it("answers 429 without a wait when the password limits are hit", async () => {
    // Arrange
    respondWithIssue({ kind: "rate_limited", retryAfterSeconds: null });

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(429);
  });

  it("answers 503 when the password limits cannot be checked", async () => {
    // Arrange
    respondWithIssue({ kind: "limiter_unavailable" });

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(503);
  });

  it("answers 409 with the limit when the account holds the most keys", async () => {
    // Arrange
    respondWithIssue({ kind: "limit_reached", limit: 10 });

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "CONFLICT",
      data: { reason: "api_key_limit_reached", limit: 10 },
    });
  });

  it.each(["invalid_name", "invalid_spend_limit", "invalid_expiry"] as const)(
    "answers 400 %s",
    async (error) => {
      // Arrange
      respondWithIssue({ kind: "invalid_input", error });

      // Act
      const response = await call("POST", "/me/api-keys", {
        body: VALID_CREATE_BODY,
      });

      // Assert
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        data: { reason: error },
      });
    }
  );

  it("answers 401 when the account is gone", async () => {
    // Arrange
    respondWithIssue({ kind: "user_not_found" });

    // Act
    const response = await call("POST", "/me/api-keys", {
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(401);
  });

  it.each([
    ["an empty name", { ...VALID_CREATE_BODY, name: "" }],
    [
      "a name over 64 characters",
      { ...VALID_CREATE_BODY, name: "n".repeat(65) },
    ],
    ["a zero limit", { ...VALID_CREATE_BODY, spendLimitMinor: 0 }],
    ["a fractional limit", { ...VALID_CREATE_BODY, spendLimitMinor: 1.5 }],
    ["a malformed expiry", { ...VALID_CREATE_BODY, expiresAt: "tomorrow" }],
    ["no password", { name: "Cursor" }],
  ])("answers 400 for %s without asking the service", async (_label, body) => {
    // Act
    const response = await call("POST", "/me/api-keys", { body });

    // Assert
    expect(response.status).toBe(400);
    expect(issueApiKey).not.toHaveBeenCalled();
  });

  it("is refused for a browser session that does not come from a page of the site", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    const response = await call("POST", "/me/api-keys", {
      headers: {},
      body: VALID_CREATE_BODY,
    });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      data: { reason: "cross_site_request" },
    });
    expect(issueApiKey).not.toHaveBeenCalled();
  });
});

describe("PATCH /me/api-keys/{keyId}", () => {
  it("passes a trimmed name", async () => {
    // Act
    await call("PATCH", `/me/api-keys/${KEY_ID}`, {
      body: { name: "  Renamed  " },
    });

    // Assert
    expect(updateApiKey).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Renamed" })
    );
  });

  it("answers 200 with the changed key and passes only the given fields", async () => {
    // Act
    const response = await call("PATCH", `/me/api-keys/${KEY_ID}`, {
      body: { name: "Renamed" },
    });

    // Assert
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: KEY_ID,
      name: "Renamed",
    });
    expect(updateApiKey).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      keyId: KEY_ID,
      name: "Renamed",
      spendLimitMinor: undefined,
      expiresAt: undefined,
      shouldAnswerErrorsAsText: undefined,
    });
  });

  it("passes the errors-as-answer option through", async () => {
    // Act
    await call("PATCH", `/me/api-keys/${KEY_ID}`, {
      body: { answerErrorsAsText: true },
    });

    // Assert
    expect(updateApiKey).toHaveBeenCalledWith(
      expect.objectContaining({ shouldAnswerErrorsAsText: true })
    );
  });

  it("passes null through to clear the limit and the expiry", async () => {
    // Act
    await call("PATCH", `/me/api-keys/${KEY_ID}`, {
      body: { spendLimitMinor: null, expiresAt: null },
    });

    // Assert
    expect(updateApiKey).toHaveBeenCalledWith(
      expect.objectContaining({ spendLimitMinor: null, expiresAt: null })
    );
  });

  it("answers 403 api_keys_unavailable while the feature is off", async () => {
    // Arrange
    vi.mocked(isApiKeysEnabled.run).mockResolvedValue(false);

    // Act
    const response = await call("PATCH", `/me/api-keys/${KEY_ID}`, {
      body: { name: "Renamed" },
    });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      data: { reason: "api_keys_unavailable" },
    });
    expect(updateApiKey).not.toHaveBeenCalled();
  });

  it("answers 404 for a key that is missing, foreign, revoked, expired or malformed", async () => {
    // Arrange
    vi.mocked(updateApiKey).mockResolvedValue({ kind: "not_found" });

    // Act
    const response = await call("PATCH", "/me/api-keys/not-a-uuid", {
      body: { name: "Renamed" },
    });

    // Assert
    expect(response.status).toBe(404);
  });

  it("answers 400 with the reason when a rule refuses the change", async () => {
    // Arrange
    vi.mocked(updateApiKey).mockResolvedValue({
      kind: "invalid_input",
      error: "invalid_expiry",
    });

    // Act
    const response = await call("PATCH", `/me/api-keys/${KEY_ID}`, {
      body: { expiresAt: "2020-01-01T00:00:00Z" },
    });

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      data: { reason: "invalid_expiry" },
    });
  });
});

describe("DELETE /me/api-keys/{keyId}", () => {
  it("answers 204 and revokes with the reason user", async () => {
    // Act
    const response = await call("DELETE", `/me/api-keys/${KEY_ID}`);

    // Assert
    expect(response.status).toBe(204);
    expect(revokeApiKey).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      keyId: KEY_ID,
      reason: "user",
    });
  });

  it("works while the feature is off", async () => {
    // Arrange
    vi.mocked(isApiKeysEnabled.run).mockResolvedValue(false);

    // Act
    const response = await call("DELETE", `/me/api-keys/${KEY_ID}`);

    // Assert
    expect(response.status).toBe(204);
  });

  it("answers 404 for a key that is missing, foreign or malformed", async () => {
    // Arrange
    vi.mocked(revokeApiKey).mockResolvedValue({ kind: "not_found" });

    // Act
    const response = await call("DELETE", "/me/api-keys/not-a-uuid");

    // Assert
    expect(response.status).toBe(404);
  });
});
