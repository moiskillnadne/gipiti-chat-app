import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  checkPublicApiAccountRateLimit,
  checkPublicApiKeyRateLimit,
  checkPublicApiUnknownKeyIpLimit,
  recordPublicApiUnknownKeyAttempt,
} from "@/server/http/rate-limit";
import {
  catalogOf,
  PLAIN_ENTRY,
  TIERED_ENTRY,
  UNPRICED_ENTRY,
} from "@/server/integrations/ai-gateway/__tests__/catalog-fixtures";
import { getApiPaymentProgress } from "@/server/modules/api-keys/get-api-payment-progress";
import { generateApiKey } from "@/server/modules/api-keys/key-format";
import {
  type ApiKeyAuthentication,
  type ApiKeyRefusal,
  authenticateApiKey,
} from "@/server/modules/public-api/authenticate-key";
import {
  handleModelsRequest,
  type PublicApiRequestDeps,
} from "@/server/modules/public-api/handle-models";
import { recordApiKeyUse } from "@/server/modules/public-api/record-key-use";

vi.mock("@/server/http/rate-limit", () => ({
  checkPublicApiKeyRateLimit: vi.fn(),
  checkPublicApiAccountRateLimit: vi.fn(),
  checkPublicApiUnknownKeyIpLimit: vi.fn(),
  recordPublicApiUnknownKeyAttempt: vi.fn(),
  getRateLimitResetSeconds: (reset?: number) =>
    reset ? Math.ceil((reset - 1_000_000) / 1000) : 0,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
// The real `countsAgainstLookupBudget` stays; only the lookup is replaced.
vi.mock(
  "@/server/modules/public-api/authenticate-key",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/server/modules/public-api/authenticate-key")
    >()),
    authenticateApiKey: vi.fn(),
  })
);
vi.mock("@/server/modules/api-keys/get-api-payment-progress", () => ({
  getApiPaymentProgress: vi.fn(),
}));
vi.mock("@/server/modules/public-api/record-key-use", () => ({
  recordApiKeyUse: vi.fn(),
}));
// The parser stays real (the fixtures use it); the network read is replaced.
vi.mock("@/server/integrations/ai-gateway/catalog", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/server/integrations/ai-gateway/catalog")
  >()),
  getGatewayCatalog: vi.fn(),
}));

const progressOf = (paidMinor: number) => ({
  paid: { amountMinor: paidMinor, currencyCode: "RUB" },
  required: { amountMinor: 50_000, currencyCode: "RUB" },
  isMet: paidMinor >= 50_000,
});

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const KEY_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const { secret: SECRET } = generateApiKey();
const NOW = new Date("2026-12-08T10:00:00.000Z");
const CLIENT_IP = "203.0.113.7";
const ALLOWED = { success: true, remaining: 10, reset: 1_030_000 };

/** A refusal as the authentication returns it, whatever the kind. */
const AUTHENTICATED: ApiKeyAuthentication = {
  kind: "authenticated",
  userId: USER_ID,
  apiKey: {
    id: KEY_ID,
    userId: USER_ID,
    name: "Cursor",
    spendLimitMinor: null,
    shouldAnswerErrorsAsText: false,
  },
};

/** A refusal as the authenticator gives it: a known key carries its ids. */
const refusalOf = (kind: ApiKeyRefusal): ApiKeyAuthentication =>
  kind === "missing" || kind === "malformed" || kind === "unknown"
    ? { kind }
    : {
        kind,
        apiKeyId: KEY_ID,
        userId: USER_ID,
        shouldAnswerErrorsAsText: false,
        revokedReason: null,
      };

const afterTasks: (() => Promise<void>)[] = [];
const getCatalog = vi.fn();

const buildDeps = (
  overrides: Partial<PublicApiRequestDeps> = {}
): PublicApiRequestDeps => ({
  isEnabledForUser: vi.fn().mockResolvedValue(true),
  clientIp: CLIENT_IP,
  runAfterResponse: (task) => {
    afterTasks.push(task);
  },
  getCatalog,
  now: () => NOW,
  ...overrides,
});

const request = (authorization: string | null = `Bearer ${SECRET}`): Request =>
  new Request("https://gipiti.test/api/public/v1/models", {
    headers: authorization === null ? {} : { authorization },
  });

beforeEach(() => {
  vi.clearAllMocks();
  afterTasks.length = 0;
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  vi.spyOn(console, "log").mockReturnValue(undefined);
  vi.mocked(checkPublicApiUnknownKeyIpLimit).mockResolvedValue(ALLOWED);
  vi.mocked(checkPublicApiKeyRateLimit).mockResolvedValue(ALLOWED);
  vi.mocked(checkPublicApiAccountRateLimit).mockResolvedValue(ALLOWED);
  vi.mocked(authenticateApiKey).mockReset().mockResolvedValue(AUTHENTICATED);
  vi.mocked(getApiPaymentProgress).mockResolvedValue(progressOf(50_000));
  getCatalog.mockResolvedValue(
    catalogOf(PLAIN_ENTRY, TIERED_ENTRY, UNPRICED_ENTRY)
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /models, the answer", () => {
  it("lists the priced public models in OpenAI's list shape", async () => {
    // Act
    const response = await handleModelsRequest(request(), buildDeps());

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    const body = await response.json();
    expect(body).toEqual({
      object: "list",
      data: [
        {
          id: "grok-4.7",
          object: "model",
          created: expect.any(Number),
          owned_by: "xai",
        },
        {
          id: "sonnet-5.5",
          object: "model",
          created: expect.any(Number),
          owned_by: "anthropic",
          context_length: 1_000_000,
          context_window: 1_000_000,
          max_output_tokens: 64_000,
          supported_parameters: PLAIN_ENTRY.supported_parameters,
          reasoning_options: PLAIN_ENTRY.reasoning_options,
        },
      ],
    });
  });

  it("leaves out the limits a model has none of, and never sends max_tokens", async () => {
    // Act
    const response = await handleModelsRequest(request(), buildDeps());

    // Assert
    const { data } = (await response.json()) as {
      data: Record<string, unknown>[];
    };
    const [withoutLimits, withLimits] = data;
    for (const key of [
      "context_length",
      "context_window",
      "max_output_tokens",
    ]) {
      expect(key in withoutLimits).toBe(false);
    }
    expect(Object.keys(withLimits)).not.toContain("max_tokens");
    expect(Object.keys(withoutLimits)).not.toContain("max_tokens");
  });

  it("leaves out reasoning data a model has none of", async () => {
    // Act
    const response = await handleModelsRequest(request(), buildDeps());

    // Assert
    const { data } = (await response.json()) as {
      data: Record<string, unknown>[];
    };
    const [withoutReasoning, withReasoning] = data;
    expect("supported_parameters" in withoutReasoning).toBe(false);
    expect("reasoning_options" in withoutReasoning).toBe(false);
    expect(withReasoning.reasoning_options).toEqual([
      { type: "effort", values: ["low", "medium", "high", "xhigh", "max"] },
    ]);
  });

  it("does not advertise parameters the API refuses or strips", async () => {
    // Arrange
    getCatalog.mockResolvedValue(
      catalogOf(
        {
          ...PLAIN_ENTRY,
          supported_parameters: ["tools", "web_search_options", "service_tier"],
        },
        {
          ...TIERED_ENTRY,
          supported_parameters: ["background", "providerOptions"],
        }
      )
    );

    // Act
    const response = await handleModelsRequest(request(), buildDeps());

    // Assert
    const { data } = (await response.json()) as {
      data: Record<string, unknown>[];
    };
    const advertised = data.map((model) => model.supported_parameters);
    expect(advertised).toContainEqual(["tools"]);
    expect(advertised.filter((list) => list !== undefined)).toEqual([
      ["tools"],
    ]);
  });

  it("answers 503 service_unavailable when there is no catalog", async () => {
    getCatalog.mockResolvedValue(null);

    const response = await handleModelsRequest(request(), buildDeps());

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("service_unavailable");
  });

  it("schedules the last-used touch once, after the response", async () => {
    // Act
    await handleModelsRequest(request(), buildDeps());

    // Assert
    expect(afterTasks).toHaveLength(1);
    expect(recordApiKeyUse).not.toHaveBeenCalled();
    await afterTasks[0]();
    expect(recordApiKeyUse).toHaveBeenCalledExactlyOnceWith(KEY_ID, NOW);
  });

  it("still answers when scheduling the touch throws", async () => {
    const response = await handleModelsRequest(
      request(),
      buildDeps({
        runAfterResponse: () => {
          throw new Error("outside a request scope");
        },
      })
    );

    expect(response.status).toBe(200);
  });
});

describe("GET /models, refusals", () => {
  it.each([
    ["missing", 401, "invalid_api_key"],
    ["malformed", 401, "invalid_api_key"],
    ["unknown", 401, "invalid_api_key"],
    ["revoked", 401, "api_key_revoked"],
    ["expired", 401, "api_key_expired"],
    ["disabled", 403, "api_disabled"],
    ["email_not_verified", 403, "email_not_verified"],
  ] as const)("answers a %s key with %i %s", async (kind, status, code) => {
    // Arrange
    vi.mocked(authenticateApiKey).mockResolvedValue(refusalOf(kind));

    // Act
    const response = await handleModelsRequest(request(), buildDeps());

    // Assert
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({
      error: { code, param: null },
    });
    expect(afterTasks).toHaveLength(0);
    expect(getCatalog).not.toHaveBeenCalled();
  });

  it.each(["revoked", "expired", "disabled", "email_not_verified"] as const)(
    "lists the models for a %s key that has errors as answer on",
    async (kind) => {
      // Arrange
      vi.mocked(authenticateApiKey).mockResolvedValue({
        kind,
        shouldAnswerErrorsAsText: true,
        revokedReason: null,
      } as unknown as ApiKeyAuthentication);

      // Act
      const response = await handleModelsRequest(request(), buildDeps());

      // Assert
      expect(response.status).toBe(200);
      expect((await response.json()).object).toBe("list");
      expect(getApiPaymentProgress).not.toHaveBeenCalled();
    }
  );

  it("keeps the error for an unknown key and for a rate-limited address", async () => {
    // Arrange
    vi.mocked(authenticateApiKey).mockResolvedValue({ kind: "unknown" });

    // Act
    const unknown = await handleModelsRequest(request(), buildDeps());
    vi.mocked(authenticateApiKey).mockResolvedValue({
      kind: "lookup_limited",
      retryAfterSeconds: 5,
    });
    const limited = await handleModelsRequest(request(), buildDeps());

    // Assert
    expect(unknown.status).toBe(401);
    expect(limited.status).toBe(429);
  });

  it("lists the models for an owner under the payment threshold, without reading the payments", async () => {
    // Arrange
    vi.mocked(getApiPaymentProgress).mockResolvedValue(progressOf(0));

    // Act
    const response = await handleModelsRequest(request(), buildDeps());

    // Assert
    expect(response.status).toBe(200);
    expect(getApiPaymentProgress).not.toHaveBeenCalled();
    expect(afterTasks).toHaveLength(1);
  });

  it("answers 429 for a key over its rate limit without reading the payments", async () => {
    // Arrange
    vi.mocked(checkPublicApiKeyRateLimit).mockResolvedValue({
      success: false,
      remaining: 0,
      reset: 1_042_000,
    });

    // Act
    const response = await handleModelsRequest(request(), buildDeps());

    // Assert
    expect(response.status).toBe(429);
    expect(getApiPaymentProgress).not.toHaveBeenCalled();
  });

  it("counts an unknown key against the address", async () => {
    vi.mocked(authenticateApiKey).mockResolvedValue({ kind: "unknown" });

    await handleModelsRequest(request(), buildDeps());

    expect(recordPublicApiUnknownKeyAttempt).toHaveBeenCalledWith(CLIENT_IP);
  });

  it.each([
    "missing",
    "malformed",
    "revoked",
    "expired",
    "disabled",
    "email_not_verified",
  ] as const)(
    "does not count a %s request against the address",
    async (kind) => {
      // A revoked or expired key was real: a hosted client that still sends
      // one user's stale key must not lock out its other users.
      vi.mocked(authenticateApiKey).mockResolvedValue(refusalOf(kind));

      await handleModelsRequest(request(), buildDeps());

      expect(recordPublicApiUnknownKeyAttempt).not.toHaveBeenCalled();
      expect(checkPublicApiUnknownKeyIpLimit).not.toHaveBeenCalled();
    }
  );

  it("refuses an address that used up its lookup budget, through the injected step", async () => {
    // Arrange: the step runs where the authenticator would call it, before
    // the lookup. The accepted cost: even a valid key from that address is
    // refused, because the budget bounds lookups of unknown hashes.
    vi.mocked(checkPublicApiUnknownKeyIpLimit).mockResolvedValue({
      success: false,
      remaining: 0,
      reset: 1_042_000,
    });
    vi.mocked(authenticateApiKey).mockImplementation(
      async ({ checkLookupAllowed }) => {
        const permission = await checkLookupAllowed();

        return permission.isAllowed
          ? AUTHENTICATED
          : {
              kind: "lookup_limited",
              retryAfterSeconds: permission.retryAfterSeconds,
            };
      }
    );

    // Act
    const response = await handleModelsRequest(request(), buildDeps());

    // Assert
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect((await response.json()).error.code).toBe("rate_limit_exceeded");
    expect(checkPublicApiUnknownKeyIpLimit).toHaveBeenCalledWith(CLIENT_IP);
    expect(recordPublicApiUnknownKeyAttempt).not.toHaveBeenCalled();
    expect(afterTasks).toHaveLength(0);
  });

  it("works without a known address, with no address limiting", async () => {
    const response = await handleModelsRequest(
      request(),
      buildDeps({ clientIp: null })
    );

    expect(response.status).toBe(200);
    expect(checkPublicApiUnknownKeyIpLimit).not.toHaveBeenCalled();
  });

  it("answers 429 with Retry-After when the key is over its limit", async () => {
    vi.mocked(checkPublicApiKeyRateLimit).mockResolvedValue({
      success: false,
      remaining: 0,
      reset: 1_007_000,
    });

    const response = await handleModelsRequest(request(), buildDeps());

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("7");
    expect(checkPublicApiKeyRateLimit).toHaveBeenCalledWith(KEY_ID);
    expect(afterTasks).toHaveLength(0);
  });

  it("answers 429 when the account is over its limit", async () => {
    vi.mocked(checkPublicApiAccountRateLimit).mockResolvedValue({
      success: false,
      remaining: 0,
      reset: 1_003_000,
    });

    const response = await handleModelsRequest(request(), buildDeps());

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("3");
    expect(checkPublicApiAccountRateLimit).toHaveBeenCalledWith(USER_ID);
  });
});

describe("GET /models, failures and secrets", () => {
  it("answers 500 internal_error in OpenAI's format when something unexpected throws", async () => {
    vi.mocked(authenticateApiKey).mockRejectedValue(new Error("database down"));

    const response = await handleModelsRequest(request(), buildDeps());

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      error: { code: "internal_error", type: "api_error" },
    });
  });

  it("logs the key id, not the key, when a failure comes after authentication", async () => {
    getCatalog.mockRejectedValue(new Error("boom"));

    await handleModelsRequest(request(), buildDeps());

    expect(console.error).toHaveBeenCalledWith(
      "[public-api] GET /models failed",
      expect.objectContaining({ apiKeyId: KEY_ID })
    );
  });

  it("never writes the key or the Authorization header to any console method", async () => {
    // Arrange
    const methods = ["log", "info", "warn", "error", "debug"] as const;
    const spies = methods.map((method) =>
      vi.spyOn(console, method).mockReturnValue(undefined)
    );
    const failing = [
      () => vi.mocked(authenticateApiKey).mockRejectedValue(new Error("x")),
      () =>
        vi.mocked(authenticateApiKey).mockResolvedValue({ kind: "unknown" }),
      () => getCatalog.mockRejectedValue(new Error("y")),
    ];

    // Act
    for (const arrange of failing) {
      vi.mocked(authenticateApiKey).mockResolvedValue(AUTHENTICATED);
      getCatalog.mockResolvedValue(catalogOf(PLAIN_ENTRY));
      arrange();
      await handleModelsRequest(request(), buildDeps());
    }

    // Assert
    const everythingLogged = JSON.stringify(
      spies.flatMap((spy) => spy.mock.calls)
    );
    expect(everythingLogged).not.toContain(SECRET);
    expect(everythingLogged.toLowerCase()).not.toContain("bearer");
  });

  it("passes the Authorization header to the authenticator and nothing else of it", async () => {
    await handleModelsRequest(request(), buildDeps());

    expect(authenticateApiKey).toHaveBeenCalledWith({
      authorizationHeader: `Bearer ${SECRET}`,
      isEnabledForUser: expect.any(Function),
      checkLookupAllowed: expect.any(Function),
      deadKeys: expect.any(Object),
      now: NOW,
    });
  });
});
