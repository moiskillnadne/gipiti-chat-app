import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SignInAttempt } from "@/server/db/schema";
import { sendSignInCode } from "@/server/modules/auth/external/sign-in-code";
import { hashToken } from "@/server/modules/auth/reset-token";

const mocks = vi.hoisted(() => ({
  checkSignInCodeSendRateLimit: vi.fn(),
  reserveCode: vi.fn(),
  dropCode: vi.fn(),
  sendSignInCodeEmail: vi.fn(),
}));

vi.mock("@/server/http/rate-limit", () => ({
  checkSignInCodeSendRateLimit: mocks.checkSignInCodeSendRateLimit,
}));
vi.mock("@/server/modules/auth/external/queries/sign-in-codes", () => ({
  reserveCode: mocks.reserveCode,
  dropCode: mocks.dropCode,
}));
vi.mock("@/server/modules/email/send-sign-in-code", () => ({
  sendSignInCodeEmail: mocks.sendSignInCodeEmail,
}));

const SIX_DIGITS = /^\d{6}$/;
const HALF_HOUR_MS = 30 * 60 * 1000;

const send = (attempt: Partial<SignInAttempt> = {}) =>
  sendSignInCode({
    attempt: {
      id: "attempt-1",
      codesSent: 0,
      codeExpiresAt: null,
      ...attempt,
    } as SignInAttempt,
    email: "ivan@mail.ru",
    ip: "203.0.113.1",
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.checkSignInCodeSendRateLimit.mockResolvedValue({ success: true });
  mocks.reserveCode.mockResolvedValue(true);
  mocks.sendSignInCodeEmail.mockResolvedValue({ success: true });
});

describe("sendSignInCode", () => {
  it("stores the hash of the six digits it mails", async () => {
    expect(await send()).toEqual({ status: "sent", resendInSeconds: 60 });

    const [{ code }] = mocks.sendSignInCodeEmail.mock.calls[0];
    expect(code).toMatch(SIX_DIGITS);
    expect(mocks.reserveCode).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "ivan@mail.ru",
        codeHash: hashToken(code),
      })
    );
  });

  it("makes the person wait a minute, without spending the limit", async () => {
    const result = await send({
      codesSent: 1,
      codeExpiresAt: new Date(Date.now() + HALF_HOUR_MS - 10_000),
    });

    expect(result).toEqual({ status: "wait", resendInSeconds: 50 });
    expect(mocks.checkSignInCodeSendRateLimit).not.toHaveBeenCalled();
    expect(mocks.sendSignInCodeEmail).not.toHaveBeenCalled();
  });

  it("stops after five letters", async () => {
    expect(await send({ codesSent: 5 })).toEqual({
      status: "too_many_letters",
    });
    expect(mocks.sendSignInCodeEmail).not.toHaveBeenCalled();
  });

  it.each([
    [{ success: false }, "too_many_letters"],
    [{ success: false, isUnavailable: true }, "send_failed"],
  ])("sends nothing when the limiter answers %o", async (limit, status) => {
    mocks.checkSignInCodeSendRateLimit.mockResolvedValue(limit);

    expect(await send()).toEqual({ status });
    expect(mocks.sendSignInCodeEmail).not.toHaveBeenCalled();
  });

  it("kills the code of a letter that did not leave", async () => {
    mocks.sendSignInCodeEmail.mockResolvedValue({ success: false });

    expect(await send()).toEqual({ status: "send_failed" });
    expect(mocks.dropCode).toHaveBeenCalledWith(
      "attempt-1",
      expect.any(String)
    );
  });
});
