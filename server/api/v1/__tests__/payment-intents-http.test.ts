import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { isTopupEnabled } from "@/server/flags";
import { getCloudPaymentsPublicId } from "@/server/integrations/cloudpayments/cloudpayments-config";
import { getCookieSessionUserId } from "@/server/modules/auth/cookie-session";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import {
  type CreatePaymentIntentResult,
  createPaymentIntent,
  type PaymentIntentView,
} from "@/server/modules/payments/create-payment-intent";
import { getPaymentIntentStatus } from "@/server/modules/payments/get-payment-intent-status";

// The handler, the router, the middlewares, the schemas, the mappers and the
// widget payload builder are real. The payment services and what reaches
// outside the process are replaced, as in `uploads-http.test.ts`.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/email/send-api-key-created", () => ({
  sendApiKeyCreatedEmail: vi.fn(),
}));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn(),
  isTopupEnabled: { run: vi.fn() },
}));
vi.mock("@/server/integrations/cloudpayments/cloudpayments-config", () => ({
  getCloudPaymentsPublicId: vi.fn(),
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
vi.mock("@/server/modules/payments/create-payment-intent", () => ({
  createPaymentIntent: vi.fn(),
}));
vi.mock("@/server/modules/payments/get-payment-intent-status", () => ({
  getPaymentIntentStatus: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SESSION_ID = "9d1b3f0c-1b7e-4a52-8c0a-6e5d4c3b2a1d";
const ACCESS_TOKEN = "header.payload.signature";
const INTENT_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const KEY = "0123456789abcdef0123";

const BEARER = { authorization: `Bearer ${ACCESS_TOKEN}` };
const WITH_KEY = { ...BEARER, "idempotency-key": KEY };
const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };

const EXPIRES_AT = new Date("2026-03-04T05:21:07.000Z");

const topupView = (): PaymentIntentView => ({
  intent: {
    id: INTENT_ID,
    sessionId: "tu_abc",
    userId: USER_ID,
    kind: "topup",
    subscriptionId: null,
    currencyCode: "RUB",
    amount: 75_000,
    status: "pending",
    externalTransactionId: null,
    externalSubscriptionId: null,
    failureReason: null,
    idempotencyKey: KEY,
    metadata: null,
    expiresAt: EXPIRES_AT,
    createdAt: EXPIRES_AT,
    updatedAt: EXPIRES_AT,
  },
  plan: null,
  email: "user@example.test",
  minorUnits: 2,
});

const subscriptionView = (): PaymentIntentView => ({
  ...topupView(),
  intent: {
    ...topupView().intent,
    kind: "subscription",
    sessionId: "ps_abc",
    amount: 99_900,
  },
  plan: {
    code: "basic_monthly",
    displayName: null,
    billingPeriod: "monthly",
    billingPeriodCount: 1,
  },
});

const TOPUP_BODY = { kind: "topup", amountMinor: 75_000 };
const SUBSCRIPTION_BODY = { kind: "subscription", planCode: "basic_monthly" };

const handlers = createHandler(v1Router, { prefix: PREFIX });

type CallInit = { headers?: Record<string, string>; body?: unknown };

const call = (
  method: "GET" | "POST",
  path: string,
  { headers = {}, body }: CallInit = {}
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

const respondWith = (result: CreatePaymentIntentResult): void => {
  vi.mocked(createPaymentIntent).mockResolvedValue(result);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCookieSessionUserId).mockResolvedValue(null);
  vi.mocked(resolveBearerSession).mockImplementation(async (token) =>
    token === ACCESS_TOKEN ? { userId: USER_ID, sessionId: SESSION_ID } : null
  );
  vi.mocked(isTopupEnabled.run).mockResolvedValue(true);
  vi.mocked(getCloudPaymentsPublicId).mockReturnValue("pk_test_public_id");
  respondWith({ status: "ready", view: topupView(), isReplay: false });
});

describe("POST /payment-intents", () => {
  it("answers 201 with the widget payload of a top-up, amount in major units", async () => {
    // Act
    const response = await call("POST", "/payment-intents", {
      headers: WITH_KEY,
      body: TOPUP_BODY,
    });

    // Assert
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      id: INTENT_ID,
      kind: "topup",
      status: "pending",
      amount: { amountMinor: 75_000, currencyCode: "RUB" },
      planCode: null,
      expiresAt: "2026-03-04T05:21:07.000Z",
      provider: "cloudpayments",
      cloudpayments: {
        publicId: "pk_test_public_id",
        scheme: "charge",
        accountId: USER_ID,
        email: "user@example.test",
        description: "Пополнить баланс",
        amount: 750,
        currency: "RUB",
        skin: "classic",
        data: { kind: "topup", sessionId: "tu_abc" },
      },
    });
    expect(createPaymentIntent).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      idempotencyKey: KEY,
      request: { kind: "topup", amountMinor: 75_000 },
      isTopupEnabled: true,
    });
  });

  it("falls back to the plan code when the plan has no display name", async () => {
    // Arrange
    respondWith({ status: "ready", view: subscriptionView(), isReplay: false });

    // Act
    const response = await call("POST", "/payment-intents", {
      headers: WITH_KEY,
      body: SUBSCRIPTION_BODY,
    });

    // Assert
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      planCode: "basic_monthly",
      cloudpayments: {
        description: "basic_monthly",
        amount: 999,
        data: {
          planName: "basic_monthly",
          CloudPayments: { recurrent: { interval: "Month", period: 1 } },
        },
      },
    });
    expect(isTopupEnabled.run).not.toHaveBeenCalled();
  });

  it("inserts nothing when the public id is not configured", async () => {
    // Arrange
    vi.mocked(getCloudPaymentsPublicId).mockImplementation(() => {
      throw new Error(
        "CLOUDPAYMENTS_PUBLIC_ID environment variable is required"
      );
    });

    // Act
    const response = await call("POST", "/payment-intents", {
      headers: WITH_KEY,
      body: TOPUP_BODY,
    });

    // Assert
    expect(response.status).toBe(500);
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });

  it("does not ask the service when the key is missing", async () => {
    // Act
    const response = await call("POST", "/payment-intents", {
      headers: BEARER,
      body: TOPUP_BODY,
    });

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "BAD_REQUEST",
      data: { reason: "idempotency_key_required" },
    });
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });

  it.each([
    ["too short", "short"],
    ["too long", "k".repeat(129)],
    ["with a character outside the set", "0123456789abcdef 0123"],
  ])(
    "answers 400 idempotency_key_invalid for a key that is %s",
    async (_name, key) => {
      // Act
      const response = await call("POST", "/payment-intents", {
        headers: { ...BEARER, "idempotency-key": key },
        body: TOPUP_BODY,
      });

      // Assert
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        data: { reason: "idempotency_key_invalid" },
      });
      expect(createPaymentIntent).not.toHaveBeenCalled();
    }
  );

  it("is refused for a browser session that does not come from a page of the site", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    const response = await call("POST", "/payment-intents", {
      headers: { "idempotency-key": KEY },
      body: TOPUP_BODY,
    });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      data: { reason: "cross_site_request" },
    });
  });

  it("serves a browser session from a page of the site", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    const response = await call("POST", "/payment-intents", {
      headers: { ...SAME_ORIGIN, "idempotency-key": KEY },
      body: TOPUP_BODY,
    });

    // Assert
    expect(response.status).toBe(201);
  });

  it.each([
    ["idempotency_key_mismatch"],
    ["idempotency_key_spent"],
    ["already_subscribed"],
  ] as const)("answers 409 %s", async (status) => {
    // Arrange
    respondWith({ status });

    // Act
    const response = await call("POST", "/payment-intents", {
      headers: WITH_KEY,
      body: TOPUP_BODY,
    });

    // Assert
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "CONFLICT",
      data: { reason: status },
    });
  });

  it("answers 400 invalid_plan", async () => {
    // Arrange
    respondWith({ status: "invalid_plan" });

    // Act
    const response = await call("POST", "/payment-intents", {
      headers: WITH_KEY,
      body: SUBSCRIPTION_BODY,
    });

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      data: { reason: "invalid_plan" },
    });
  });

  it("answers 400 invalid_amount with the bounds", async () => {
    // Arrange
    const min = { amountMinor: 50_000, currencyCode: "RUB" };
    const max = { amountMinor: 5_000_000, currencyCode: "RUB" };
    respondWith({ status: "invalid_amount", min, max });

    // Act
    const response = await call("POST", "/payment-intents", {
      headers: WITH_KEY,
      body: { kind: "topup", amountMinor: 100 },
    });

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      data: { reason: "invalid_amount", min, max },
    });
  });

  it.each([["topup_unavailable"], ["subscription_required"]] as const)(
    "answers 403 %s",
    async (status) => {
      // Arrange
      respondWith({ status });

      // Act
      const response = await call("POST", "/payment-intents", {
        headers: WITH_KEY,
        body: TOPUP_BODY,
      });

      // Assert
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        defined: true,
        code: "FORBIDDEN",
        data: { reason: status },
      });
    }
  );

  it("answers 429 with the seconds to wait", async () => {
    // Arrange
    respondWith({ status: "rate_limited", retryAfterSeconds: 1234 });

    // Act
    const response = await call("POST", "/payment-intents", {
      headers: WITH_KEY,
      body: TOPUP_BODY,
    });

    // Assert
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "TOO_MANY_REQUESTS",
      data: { retryAfterSeconds: 1234 },
    });
  });

  it("answers 401 without credentials", async () => {
    // Act
    const response = await call("POST", "/payment-intents", {
      headers: { "idempotency-key": KEY },
      body: TOPUP_BODY,
    });

    // Assert
    expect(response.status).toBe(401);
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });
});

describe("GET /payment-intents/{intentId}", () => {
  const found = {
    result: "found" as const,
    intent: topupView().intent,
    status: "succeeded" as const,
    failureCode: null,
    subscription: null,
    balance: {
      currencyCode: "RUB",
      subscriptionAmount: 1000,
      topupAmount: 75_000,
      total: 76_000,
    },
  };

  it("answers the status with the balance of a succeeded top-up", async () => {
    // Arrange
    vi.mocked(getPaymentIntentStatus).mockResolvedValue(found);

    // Act
    const response = await call("GET", `/payment-intents/${INTENT_ID}`, {
      headers: BEARER,
    });

    // Assert
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id: INTENT_ID,
      kind: "topup",
      status: "succeeded",
      amount: { amountMinor: 75_000, currencyCode: "RUB" },
      expiresAt: "2026-03-04T05:21:07.000Z",
      failureCode: null,
      subscription: null,
      balance: {
        subscription: { amountMinor: 1000, currencyCode: "RUB" },
        topup: { amountMinor: 75_000, currencyCode: "RUB" },
        total: { amountMinor: 76_000, currencyCode: "RUB" },
      },
    });
    expect(getPaymentIntentStatus).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      intentId: INTENT_ID,
    });
  });

  it("answers 404 for a missing or another user's intent", async () => {
    // Arrange
    vi.mocked(getPaymentIntentStatus).mockResolvedValue({
      result: "not_found",
    });

    // Act
    const response = await call("GET", `/payment-intents/${INTENT_ID}`, {
      headers: BEARER,
    });

    // Assert
    expect(response.status).toBe(404);
  });

  it("answers 429 with the seconds to wait", async () => {
    // Arrange
    vi.mocked(getPaymentIntentStatus).mockResolvedValue({
      result: "rate_limited",
      retryAfterSeconds: 7,
    });

    // Act
    const response = await call("GET", `/payment-intents/${INTENT_ID}`, {
      headers: BEARER,
    });

    // Assert
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      data: { retryAfterSeconds: 7 },
    });
  });

  it("answers 401 without credentials", async () => {
    // Act
    const response = await call("GET", `/payment-intents/${INTENT_ID}`);

    // Assert
    expect(response.status).toBe(401);
    expect(getPaymentIntentStatus).not.toHaveBeenCalled();
  });
});
