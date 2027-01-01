import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { isAccountDeletionEnabled } from "@/server/flags";
import { deleteAccount } from "@/server/modules/account-deletion/delete-account";
import { requestDeletionCode } from "@/server/modules/account-deletion/request-deletion-code";
import { resolveBearerSession } from "@/server/modules/auth/sessions";

// The handler and the router are real; the services are replaced.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn(),
  isAccountDeletionEnabled: { run: vi.fn() },
}));
vi.mock("@/server/modules/auth/cookie-session", () => ({
  getCookieSessionUserId: vi.fn().mockResolvedValue(null),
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
vi.mock("@/server/modules/email/send-api-key-created", () => ({
  sendApiKeyCreatedEmail: vi.fn(),
}));
vi.mock("@/server/modules/account-deletion/delete-account", () => ({
  deleteAccount: vi.fn(),
}));
vi.mock("@/server/modules/account-deletion/request-deletion-code", () => ({
  requestDeletionCode: vi.fn(),
}));
vi.mock("@/server/modules/account-deletion/after-deletion", () => ({
  finishDeletion: vi.fn().mockResolvedValue(undefined),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";

const handlers = createHandler(v1Router, { prefix: PREFIX });

const post = async (
  path: string,
  body?: Record<string, unknown>
): Promise<{ status: number; reason?: string; balance?: unknown }> => {
  const response = await handlers.POST(
    new Request(`${ORIGIN}${PREFIX}${path}`, {
      method: "POST",
      headers: {
        authorization: "Bearer token",
        "content-type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  );
  const text = await response.text();
  const data = text ? JSON.parse(text).data : undefined;

  return {
    status: response.status,
    reason: data?.reason,
    balance: data?.balance,
  };
};

const PROOF = { password: "Str0ng!Passw0rd", expectedForfeitMinor: 100 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveBearerSession).mockResolvedValue({
    userId: USER_ID,
    sessionId: "session",
  } as Awaited<ReturnType<typeof resolveBearerSession>>);
  vi.mocked(isAccountDeletionEnabled.run).mockResolvedValue(true);
});

describe("account deletion over HTTP", () => {
  it.each(["/me/deletion", "/me/deletion/code"])(
    "refuses %s while the flag is off",
    async (path) => {
      vi.mocked(isAccountDeletionEnabled.run).mockResolvedValue(false);

      const answer = await post(
        path,
        path === "/me/deletion" ? PROOF : undefined
      );

      expect(answer).toMatchObject({
        status: 403,
        reason: "account_deletion_unavailable",
      });
      expect(deleteAccount).not.toHaveBeenCalled();
      expect(requestDeletionCode).not.toHaveBeenCalled();
    }
  );

  it.each(["/me/deletion", "/me/deletion/code"])(
    "refuses %s when the flag cannot be read",
    async (path) => {
      vi.mocked(isAccountDeletionEnabled.run).mockRejectedValue(
        new TypeError("no flags")
      );
      const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

      const answer = await post(
        path,
        path === "/me/deletion" ? PROOF : undefined
      );

      expect(answer).toMatchObject({
        status: 403,
        reason: "account_deletion_unavailable",
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(deleteAccount).not.toHaveBeenCalled();
      expect(requestDeletionCode).not.toHaveBeenCalled();
      warn.mockRestore();
    }
  );

  it.each([
    ["deleted", { kind: "deleted", email: "a@b.test" }, 204, undefined],
    ["invalid_password", { kind: "invalid_password" }, 403, "invalid_password"],
    ["invalid_code", { kind: "invalid_code" }, 403, "invalid_code"],
    ["rate_limited", { kind: "rate_limited" }, 429, undefined],
    ["limiter_unavailable", { kind: "limiter_unavailable" }, 503, undefined],
    [
      "subscription_not_cancelled",
      { kind: "subscription_not_cancelled" },
      502,
      "subscription_not_cancelled",
    ],
    ["account_changed", { kind: "account_changed" }, 401, undefined],
    ["busy", { kind: "busy" }, 503, "try_later"],
  ] as const)("answers %s", async (_label, result, status, reason) => {
    vi.mocked(deleteAccount).mockResolvedValue(result);

    const answer = await post("/me/deletion", PROOF);

    expect(answer).toMatchObject({ status, reason });
  });

  it("answers 409 with the amount when the balance changed", async () => {
    const current = { amountMinor: 500, currencyCode: "RUB" };
    vi.mocked(deleteAccount).mockResolvedValue({
      kind: "balance_changed",
      current,
    });

    const answer = await post("/me/deletion", PROOF);

    expect(answer).toEqual({
      status: 409,
      reason: "balance_changed",
      balance: current,
    });
  });

  it.each([
    ["neither a password nor a code", {}],
    ["both", { password: "Str0ng!Passw0rd", code: "123456" }],
  ])("refuses a body with %s", async (_label, body) => {
    const answer = await post("/me/deletion", body);

    expect(answer.status).toBe(400);
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it.each([
    ["sent", { status: "sent" }, 204],
    ["password_required", { status: "password_required" }, 409],
    ["send_failed", { status: "send_failed" }, 503],
    ["wait", { status: "wait", resendInSeconds: 30 }, 429],
  ] as const)("answers a code request: %s", async (_label, result, status) => {
    vi.mocked(requestDeletionCode).mockResolvedValue(result);

    expect((await post("/me/deletion/code")).status).toBe(status);
  });
});
