import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { readLifecycleEmailsFlag } from "@/server/http/read-lifecycle-emails-flag";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { closeBanner } from "@/server/modules/email-preferences/close-banner";
import { loadEmailPreferences } from "@/server/modules/email-preferences/load-email-preferences";
import { setSubscription } from "@/server/modules/email-preferences/set-subscription";

// The handler and the router are real; the services have their own tests.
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
vi.mock("@/server/http/read-lifecycle-emails-flag", () => ({
  readLifecycleEmailsFlag: vi.fn(),
}));
vi.mock("@/server/modules/email-preferences/close-banner", () => ({
  closeBanner: vi.fn(),
}));
vi.mock("@/server/modules/email-preferences/load-email-preferences", () => ({
  loadEmailPreferences: vi.fn(),
}));
vi.mock("@/server/modules/email-preferences/set-subscription", () => ({
  setSubscription: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const PATH = "/me/email-preferences";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const PREFERENCES = {
  isAvailable: true,
  isSubscribed: true,
  isEmailVerified: true,
  shouldOfferInChat: false,
  email: "anna@example.test",
};
const GRANT = {
  isSubscribed: true,
  source: "account",
  textVersion: "account-version",
};

const handlers = createHandler(v1Router, { prefix: PREFIX });

const send = (
  method: "GET" | "PUT" | "POST",
  body?: unknown,
  path = PATH
): Promise<Response> =>
  handlers[method](
    new Request(`${ORIGIN}${PREFIX}${path}`, {
      method,
      headers: {
        authorization: "Bearer token",
        ...(body !== undefined && { "content-type": "application/json" }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveBearerSession).mockResolvedValue({
    userId: USER_ID,
    sessionId: "session-1",
  });
  vi.mocked(readLifecycleEmailsFlag).mockResolvedValue(true);
  vi.mocked(loadEmailPreferences).mockResolvedValue(PREFERENCES);
  vi.mocked(setSubscription).mockResolvedValue({ kind: "ok" });
});

describe("GET /me/email-preferences", () => {
  it("answers the caller's preferences", async () => {
    const response = await send("GET");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(PREFERENCES);
    expect(loadEmailPreferences).toHaveBeenCalledWith(USER_ID);
  });

  it("is 401 when the account behind the session is gone", async () => {
    vi.mocked(loadEmailPreferences).mockResolvedValue(null);

    expect((await send("GET")).status).toBe(401);
  });
});

describe("PUT /me/email-preferences", () => {
  it("subscribes and answers the new state", async () => {
    const response = await send("PUT", GRANT);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(PREFERENCES);
    expect(setSubscription).toHaveBeenCalledWith({
      userId: USER_ID,
      ...GRANT,
    });
  });

  it("refuses to subscribe while the feature is off", async () => {
    vi.mocked(readLifecycleEmailsFlag).mockResolvedValue(false);

    const response = await send("PUT", GRANT);

    expect(response.status).toBe(403);
    expect((await response.json()).data).toEqual({
      reason: "email_preferences_unavailable",
    });
    expect(setSubscription).not.toHaveBeenCalled();
  });

  it("unsubscribes whatever the flag says", async () => {
    vi.mocked(readLifecycleEmailsFlag).mockResolvedValue(false);

    const response = await send("PUT", {
      isSubscribed: false,
      source: "account",
    });

    expect(response.status).toBe(200);
    expect(setSubscription).toHaveBeenCalledOnce();
  });

  it.each([
    ["email_not_verified", 403],
    ["email_preferences_unavailable", 403],
    ["unknown_text_version", 400],
  ] as const)("says %s with %i", async (reason, status) => {
    vi.mocked(setSubscription).mockResolvedValue({ kind: "refused", reason });

    const response = await send("PUT", GRANT);

    expect(response.status).toBe(status);
    expect((await response.json()).data).toEqual({ reason });
  });

  it("does not take a source of the letters themselves", async () => {
    const response = await send("PUT", { ...GRANT, source: "one_click" });

    expect(response.status).toBe(400);
    expect(setSubscription).not.toHaveBeenCalled();
  });
});

describe("POST /me/email-preferences/banner-dismissal", () => {
  it("closes the question and answers 204", async () => {
    const response = await send("POST", undefined, `${PATH}/banner-dismissal`);

    expect(response.status).toBe(204);
    expect(closeBanner).toHaveBeenCalledWith(USER_ID);
  });
});
