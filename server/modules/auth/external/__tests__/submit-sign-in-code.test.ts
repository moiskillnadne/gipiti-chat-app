import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SignInAttempt } from "@/server/db/schema";
import { submitSignInCode } from "@/server/modules/auth/external/submit-sign-in-code";
import { hashToken } from "@/server/modules/auth/reset-token";

const mocks = vi.hoisted(() => ({
  checkSignInCodeGuessRateLimit: vi.fn(),
  checkSignInCodeMailboxGuessRateLimit: vi.fn(),
  takeCodeCheck: vi.fn(),
  markCodeVerified: vi.fn(),
  finishWithCode: vi.fn(),
}));

vi.mock("@/server/http/rate-limit", () => ({
  checkSignInCodeGuessRateLimit: mocks.checkSignInCodeGuessRateLimit,
  checkSignInCodeMailboxGuessRateLimit:
    mocks.checkSignInCodeMailboxGuessRateLimit,
}));
vi.mock("@/server/modules/auth/external/sign-in-code", () => ({
  serviceAccountOf: () => "yandex:7",
}));
vi.mock("@/server/modules/auth/external/queries/sign-in-codes", () => ({
  takeCodeCheck: mocks.takeCodeCheck,
  markCodeVerified: mocks.markCodeVerified,
}));
vi.mock("@/server/modules/auth/external/finish-with-code", () => ({
  finishWithCode: mocks.finishWithCode,
}));

const CODE = "482961";

const submit = (code: string, attempt: Partial<SignInAttempt> = {}) =>
  submitSignInCode({
    found: {
      attempt: {
        id: "attempt-1",
        email: "ivan@mail.ru",
        codeAttempts: 0,
        codeVerifiedAt: null,
        ...attempt,
      } as SignInAttempt,
      provider: "yandex",
      browserHash: "browser-hash",
    },
    code,
    isWipeAcknowledged: false,
    context: {
      ip: null,
      geo: { country: null, region: null, city: null, language: null },
      deviceId: null,
      anonymousId: null,
      referralCode: null,
    },
  });

const liveCheck = (checksUsed: number) => ({
  codeHash: hashToken(CODE),
  email: "ivan@mail.ru",
  checksUsed,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.checkSignInCodeGuessRateLimit.mockResolvedValue({ success: true });
  mocks.checkSignInCodeMailboxGuessRateLimit.mockResolvedValue({
    success: true,
  });
  mocks.markCodeVerified.mockResolvedValue(true);
  mocks.finishWithCode.mockResolvedValue({ status: "needs_confirmation" });
});

describe("submitSignInCode", () => {
  it("limits by the address the code went to, not the one read earlier", async () => {
    mocks.takeCodeCheck.mockResolvedValue({
      ...liveCheck(1),
      email: "newer@mail.ru",
    });
    mocks.checkSignInCodeMailboxGuessRateLimit.mockResolvedValue({
      success: false,
    });

    expect(await submit(CODE)).toEqual({ status: "too_many_attempts" });
    expect(mocks.checkSignInCodeMailboxGuessRateLimit).toHaveBeenCalledWith(
      "newer@mail.ru"
    );
    expect(mocks.markCodeVerified).not.toHaveBeenCalled();
  });

  it("finishes after a right code", async () => {
    mocks.takeCodeCheck.mockResolvedValue(liveCheck(1));

    expect(await submit(CODE)).toEqual({ status: "needs_confirmation" });
    expect(mocks.markCodeVerified).toHaveBeenCalledOnce();
  });

  it("says how many checks are left after a wrong code", async () => {
    mocks.takeCodeCheck.mockResolvedValue(liveCheck(2));

    expect(await submit("000000")).toEqual({
      status: "invalid_code",
      attemptsLeft: 3,
    });
    expect(mocks.finishWithCode).not.toHaveBeenCalled();
  });

  it("ends with the fifth wrong code", async () => {
    mocks.takeCodeCheck.mockResolvedValue(liveCheck(5));

    expect(await submit("000000")).toEqual({ status: "too_many_attempts" });
  });

  it.each([
    [0, "expired_code"],
    [5, "too_many_attempts"],
  ])("without a live code and %i checks answers %s", async (used, status) => {
    mocks.takeCodeCheck.mockResolvedValue(null);

    expect(await submit(CODE, { codeAttempts: used })).toEqual({ status });
  });

  it.each([
    [{ success: false }, "too_many_attempts"],
    [{ success: false, isUnavailable: true }, "unavailable"],
  ])("compares nothing when the limiter answers %o", async (limit, status) => {
    mocks.checkSignInCodeGuessRateLimit.mockResolvedValue(limit);

    expect(await submit(CODE)).toEqual({ status });
    expect(mocks.takeCodeCheck).not.toHaveBeenCalled();
  });
});
