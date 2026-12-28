import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { isReferralProgramEnabled } from "@/server/flags";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { getBalance } from "@/server/modules/billing/balance";
import { listReferredFriends } from "@/server/modules/referrals/queries/list-referred-friends";
import { sumReferralBonuses } from "@/server/modules/referrals/queries/sum-referral-bonuses";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

// The handler, the router, the service and the mapper are real; what reaches
// the database or the flag service is replaced.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn(),
  isReferralProgramEnabled: { run: vi.fn() },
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
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: vi.fn(),
}));
vi.mock("@/server/modules/referrals/queries/list-referred-friends", () => ({
  listReferredFriends: vi.fn(),
}));
vi.mock("@/server/modules/referrals/queries/sum-referral-bonuses", () => ({
  sumReferralBonuses: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const handlers = createHandler(v1Router, { prefix: PREFIX });

const getReferral = (): Promise<Response> =>
  handlers.GET(
    new Request(`${ORIGIN}${PREFIX}/me/referral`, {
      headers: { authorization: "Bearer token" },
    })
  );

const seedAccount = ({
  emailVerified = true,
  currencyCode = "RUB",
}: {
  emailVerified?: boolean;
  currencyCode?: string;
} = {}): void => {
  vi.mocked(getUserById).mockResolvedValue({
    id: USER_ID,
    emailVerified,
    referralCode: "0123456789",
  } as Awaited<ReturnType<typeof getUserById>>);
  vi.mocked(getBalance).mockResolvedValue({
    currencyCode,
    subscriptionAmount: 0,
    topupAmount: 0,
    total: 0,
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.gipiti.test");
  vi.mocked(resolveBearerSession).mockResolvedValue({
    userId: USER_ID,
    sessionId: "session-1",
  });
  vi.mocked(isReferralProgramEnabled.run).mockResolvedValue(true);
  seedAccount();
  vi.mocked(sumReferralBonuses).mockResolvedValue({
    earnedMinor: 22_500,
    pendingMinor: 15_000,
  });
  vi.mocked(listReferredFriends).mockResolvedValue([
    {
      joinedAt: new Date("2026-12-26T09:00:00.000Z"),
      blockedReason: null,
      paidAt: new Date("2026-12-26T10:00:00.000Z"),
      friendBonusMinor: 15_000,
      referrerBonusMinor: null,
      referrerDueAt: new Date("2027-01-02T10:00:00.000Z"),
      referrerSettledAt: null,
      referrerOutcome: null,
      isOverMonthlyLimit: false,
    },
  ]);
});

describe("GET /me/referral", () => {
  it("answers the link, the terms, the totals and the friends", async () => {
    // Act
    const response = await getReferral();

    // Assert
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      access: { state: "available" },
      link: "https://app.gipiti.test/i/0123456789",
      terms: {
        percent: 15,
        max: rub(50_000),
        minPayment: rub(50_000),
        holdDays: 7,
        monthlyFriendLimit: 20,
      },
      earned: rub(22_500),
      pending: rub(15_000),
      friends: [
        {
          joinedAt: "2026-12-26",
          status: "awaiting_payout",
          bonus: rub(15_000),
          payoutAt: "2027-01-02",
        },
      ],
    });
    expect(listReferredFriends).toHaveBeenCalledWith(USER_ID, 100);
  });

  it("gives Moscow days, without the time of a sign-up or payment", async () => {
    // Arrange: 22:00 UTC is already the next day in Moscow.
    const [row] = await listReferredFriends(USER_ID, 1);
    vi.mocked(listReferredFriends).mockResolvedValue([
      {
        ...row,
        joinedAt: new Date("2026-12-31T22:00:00.000Z"),
        referrerDueAt: new Date("2027-01-07T20:59:59.000Z"),
      },
    ]);

    // Act
    const body = await (await getReferral()).json();

    // Assert
    expect(body.friends[0]).toMatchObject({
      joinedAt: "2027-01-01",
      payoutAt: "2027-01-07",
    });
  });

  it("is 403 with the reason when the flag is off for the account", async () => {
    // Arrange
    vi.mocked(isReferralProgramEnabled.run).mockResolvedValue(false);

    // Act
    const response = await getReferral();

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      data: { reason: "referral_unavailable" },
    });
    expect(listReferredFriends).not.toHaveBeenCalled();
    expect(isReferralProgramEnabled.run).toHaveBeenCalledWith({
      identify: { user: { id: USER_ID } },
    });
  });

  it.each([
    [{ emailVerified: false }, "email_not_verified"],
    [{ currencyCode: "USD" }, "unavailable"],
    [{ currencyCode: "USD", emailVerified: false }, "unavailable"],
  ])("gives no link to %o", async (account, state) => {
    // Arrange
    seedAccount(account);

    // Act
    const body = await (await getReferral()).json();

    // Assert
    expect(body.access).toEqual({ state });
    expect(body.link).toBeNull();
  });
});
