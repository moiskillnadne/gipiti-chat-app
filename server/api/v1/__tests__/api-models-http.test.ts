import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { isApiKeysEnabled } from "@/server/flags";
import {
  catalogOf,
  PLAIN_ENTRY,
  TIERED_ENTRY,
  UNPRICED_ENTRY,
} from "@/server/integrations/ai-gateway/__tests__/catalog-fixtures";
import { getGatewayCatalog } from "@/server/integrations/ai-gateway/catalog";
import { getCookieSessionUserId } from "@/server/modules/auth/cookie-session";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { getBalance } from "@/server/modules/billing/balance";
import { getCurrencyPricing } from "@/server/modules/billing/fx";

// The handler, the router, the middlewares, the schemas and the mappers are
// real. What reaches outside the process is replaced, as in
// `api-keys-http.test.ts`.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn(),
  isTopupEnabled: { run: vi.fn() },
  isApiKeysEnabled: { run: vi.fn() },
}));
vi.mock("@/server/modules/auth/cookie-session", () => ({
  getCookieSessionUserId: vi.fn(),
}));
vi.mock("@/server/modules/auth/sessions", () => ({
  resolveBearerSession: vi.fn(),
}));
vi.mock("@/server/modules/email/send-api-key-created", () => ({
  sendApiKeyCreatedEmail: vi.fn(),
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
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/billing/fx", () => ({
  getCurrencyPricing: vi.fn(),
}));
// The parser stays real (the fixtures use it); the network read is replaced.
vi.mock("@/server/integrations/ai-gateway/catalog", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/server/integrations/ai-gateway/catalog")
  >()),
  getGatewayCatalog: vi.fn(),
}));

// A registry translation key such as `grok47.name`.
const TRANSLATION_KEY = /^[a-z0-9]+\.name$/;
const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SESSION_ID = "9d1b3f0c-1b7e-4a52-8c0a-6e5d4c3b2a1d";
const ACCESS_TOKEN = "header.payload.signature";
const BEARER = { authorization: `Bearer ${ACCESS_TOKEN}` };

const handlers = createHandler(v1Router, { prefix: PREFIX });

const getApiModels = (
  headers: Record<string, string> = BEARER
): Promise<Response> =>
  handlers.GET(
    new Request(`${ORIGIN}${PREFIX}/api-models`, { method: "GET", headers })
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCookieSessionUserId).mockResolvedValue(null);
  vi.mocked(resolveBearerSession).mockImplementation(async (token) =>
    token === ACCESS_TOKEN ? { userId: USER_ID, sessionId: SESSION_ID } : null
  );
  vi.mocked(isApiKeysEnabled.run).mockResolvedValue(true);
  vi.mocked(getGatewayCatalog).mockResolvedValue(
    catalogOf(PLAIN_ENTRY, TIERED_ENTRY, UNPRICED_ENTRY)
  );
  vi.mocked(getBalance).mockResolvedValue({
    currencyCode: "RUB",
    subscriptionAmount: 0,
    topupAmount: 5000,
    total: 5000,
  });
  vi.mocked(getCurrencyPricing).mockResolvedValue({
    minorUnits: 2,
    fxRate: 80,
  });
});

describe("GET /api-models", () => {
  it("lists the public models with prices per million tokens in the account's currency", async () => {
    // Act
    const response = await getApiModels();

    // Assert
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      markup: 1.5,
      items: [
        {
          id: "grok-4.7",
          name: "Grok 4.7",
          provider: "xai",
          inputPricePerMillion: { amountMinor: 24_000, currencyCode: "RUB" },
          outputPricePerMillion: { amountMinor: 72_000, currencyCode: "RUB" },
        },
        {
          id: "sonnet-5.5",
          name: expect.any(String),
          provider: "anthropic",
          inputPricePerMillion: { amountMinor: 24_000, currencyCode: "RUB" },
          outputPricePerMillion: { amountMinor: 120_000, currencyCode: "RUB" },
        },
      ],
    });
  });

  it("resolves the display name, not the translation key", async () => {
    const body = await (await getApiModels()).json();

    for (const item of body.items) {
      expect(item.name).not.toMatch(TRANSLATION_KEY);
    }
  });

  it("answers null prices when the account has no balance row", async () => {
    vi.mocked(getBalance).mockResolvedValue(null);

    const body = await (await getApiModels()).json();

    expect(body.items.length).toBeGreaterThan(0);
    expect(body.items[0]).toMatchObject({
      inputPricePerMillion: null,
      outputPricePerMillion: null,
    });
    expect(getCurrencyPricing).not.toHaveBeenCalled();
  });

  it("answers null prices when no FX rate is cached", async () => {
    vi.mocked(getCurrencyPricing).mockResolvedValue({
      minorUnits: 2,
      fxRate: null,
    });

    const body = await (await getApiModels()).json();

    expect(body.items[0].inputPricePerMillion).toBeNull();
  });

  it("answers 403 api_keys_unavailable while the feature is off for the caller", async () => {
    vi.mocked(isApiKeysEnabled.run).mockResolvedValue(false);

    const response = await getApiModels();

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "FORBIDDEN",
      data: { reason: "api_keys_unavailable" },
    });
    expect(getGatewayCatalog).not.toHaveBeenCalled();
  });

  it("answers 503 when the catalog is unavailable", async () => {
    vi.mocked(getGatewayCatalog).mockResolvedValue(null);

    const response = await getApiModels();

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      code: "SERVICE_UNAVAILABLE",
    });
  });

  it("answers 401 without credentials", async () => {
    const response = await getApiModels({});

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("refuses an API key, which only the public API accepts", async () => {
    const response = await getApiModels({
      authorization:
        "Bearer sk-gipiti-notAnAccessTokenNotAnAccessTokenNotAnAccessT",
    });

    expect(response.status).toBe(401);
    expect(getGatewayCatalog).not.toHaveBeenCalled();
  });
});
