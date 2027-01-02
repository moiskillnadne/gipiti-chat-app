import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import {
  loadPaywall,
  type Paywall,
} from "@/server/modules/paywall/load-paywall";

// The handler, the router and the mapper are real; the loader has its own tests.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn(),
}));
vi.mock("@/server/modules/auth/cookie-session", () => ({
  getCookieSessionUserId: vi.fn().mockResolvedValue(null),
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
vi.mock("@/server/modules/paywall/load-paywall", () => ({
  loadPaywall: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const FLAGS = [
  "isEligible",
  "isPreviewAllowed",
  "isEmailBonusOffered",
  "hasFirstPaymentBonus",
  "hasAlternativePaymentMethods",
  "hasSubscriptionAlternativePaymentMethods",
] as const;

const handlers = createHandler(v1Router, { prefix: PREFIX });

const getPaywall = (): Promise<Response> =>
  handlers.GET(
    new Request(`${ORIGIN}${PREFIX}/me/paywall`, {
      headers: { authorization: "Bearer token" },
    })
  );

/** A paywall in which only the named boolean is true. */
const paywallWith = (trueFlag: (typeof FLAGS)[number]): Paywall => ({
  isEligible: trueFlag === "isEligible",
  isPreviewAllowed: trueFlag === "isPreviewAllowed",
  isEmailBonusOffered: trueFlag === "isEmailBonusOffered",
  hasFirstPaymentBonus: trueFlag === "hasFirstPaymentBonus",
  hasAlternativePaymentMethods: trueFlag === "hasAlternativePaymentMethods",
  hasSubscriptionAlternativePaymentMethods:
    trueFlag === "hasSubscriptionAlternativePaymentMethods",
  topupBounds: { currencyCode: "RUB", minMinor: 50_000, maxMinor: 5_000_000 },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveBearerSession).mockResolvedValue({
    userId: USER_ID,
    sessionId: "session-1",
  });
});

describe("GET /me/paywall", () => {
  it.each(FLAGS)("answers %s under its own name", async (trueFlag) => {
    // Arrange
    vi.mocked(loadPaywall).mockResolvedValue(paywallWith(trueFlag));

    // Act
    const response = await getPaywall();

    // Assert
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      isEligible: trueFlag === "isEligible",
      isPreviewAllowed: trueFlag === "isPreviewAllowed",
      isEmailBonusOffered: trueFlag === "isEmailBonusOffered",
      hasFirstPaymentBonus: trueFlag === "hasFirstPaymentBonus",
      hasAlternativePaymentMethods: trueFlag === "hasAlternativePaymentMethods",
      hasSubscriptionAlternativePaymentMethods:
        trueFlag === "hasSubscriptionAlternativePaymentMethods",
      topup: { min: rub(50_000), max: rub(5_000_000) },
    });
    expect(loadPaywall).toHaveBeenCalledWith(USER_ID);
  });

  it("is 401 when the account behind the session is gone", async () => {
    // Arrange
    vi.mocked(loadPaywall).mockResolvedValue(null);

    // Act
    const response = await getPaywall();

    // Assert
    expect(response.status).toBe(401);
  });
});
