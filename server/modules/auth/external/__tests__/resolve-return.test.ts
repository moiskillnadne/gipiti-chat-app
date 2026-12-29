import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SignInAttempt } from "@/server/db/schema";
import { resolveReturn } from "@/server/modules/auth/external/resolve-return";

const mocks = vi.hoisted(() => ({
  findIdentityOwner: vi.fn(),
  touchIdentity: vi.fn(),
  issueTicket: vi.fn(),
  getUserByEmail: vi.fn(),
  sendSignInCode: vi.fn(),
  registerWithService: vi.fn(),
}));

vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/auth/external/queries/user-identities", () => ({
  findIdentityOwner: mocks.findIdentityOwner,
  touchIdentity: mocks.touchIdentity,
}));
vi.mock("@/server/modules/auth/external/tickets", () => ({
  issueTicket: mocks.issueTicket,
}));
vi.mock("@/server/modules/users/queries/get-by-email", () => ({
  getUserByEmail: mocks.getUserByEmail,
}));
vi.mock("@/server/modules/auth/external/sign-in-code", () => ({
  sendSignInCode: mocks.sendSignInCode,
}));
vi.mock("@/server/modules/auth/external/register-with-service", () => ({
  registerWithService: mocks.registerWithService,
}));

const resolve = (providerEmail: string | null) =>
  resolveReturn({
    attempt: { id: "attempt-1", providerEmail } as SignInAttempt,
    key: { provider: "yandex", providerUserId: "7" },
    context: {
      ip: "203.0.113.1",
      geo: { country: null, region: null, city: null, language: null },
      deviceId: null,
      anonymousId: null,
      referralCode: null,
    },
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findIdentityOwner.mockResolvedValue(null);
  mocks.getUserByEmail.mockResolvedValue(null);
  mocks.issueTicket.mockResolvedValue("ticket");
  mocks.registerWithService.mockResolvedValue({
    status: "signed_in",
    ticket: "new-ticket",
  });
});

describe("resolveReturn", () => {
  it("reads the account before the identity, so a parallel return is seen", async () => {
    // The winner commits its account and identity between the two reads.
    let isCommitted = false;
    mocks.getUserByEmail.mockImplementation(() => {
      isCommitted = true;

      return Promise.resolve(null);
    });
    mocks.findIdentityOwner.mockImplementation(() =>
      Promise.resolve(
        isCommitted
          ? { identityId: "identity-1", userId: "user-1", tokenVersion: 0 }
          : null
      )
    );

    expect(await resolve("ivan@mail.ru")).toMatchObject({
      status: "signed_in",
    });
    expect(mocks.sendSignInCode).not.toHaveBeenCalled();
    expect(mocks.registerWithService).not.toHaveBeenCalled();
  });

  it("signs a known identity in, under the version read with it", async () => {
    mocks.findIdentityOwner.mockResolvedValue({
      identityId: "identity-1",
      userId: "user-1",
      tokenVersion: 4,
    });

    const result = await resolve("ivan@mail.ru");

    expect(result).toEqual({
      status: "signed_in",
      ticket: "ticket",
      isNewAccount: false,
    });
    expect(mocks.touchIdentity).toHaveBeenCalledWith("identity-1");
    expect(mocks.issueTicket).toHaveBeenCalledWith(
      {},
      { attemptId: "attempt-1", userId: "user-1", tokenVersion: 4 }
    );
    expect(mocks.registerWithService).not.toHaveBeenCalled();
  });

  it("registers an unknown person with a free address, unverified", async () => {
    const result = await resolve("ivan@mail.ru");

    expect(result).toMatchObject({ isNewAccount: true, ticket: "new-ticket" });
    expect(mocks.registerWithService).toHaveBeenCalledWith(
      expect.objectContaining({ isEmailVerified: false })
    );
  });

  it("mails a code when the address has an account", async () => {
    mocks.getUserByEmail.mockResolvedValue({ id: "user-1" });

    const result = await resolve("ivan@mail.ru");

    expect(result).toEqual({ status: "code_needed", page: "/login/confirm" });
    expect(mocks.sendSignInCode).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ivan@mail.ru" })
    );
    expect(mocks.issueTicket).not.toHaveBeenCalled();
  });

  it("asks for the address when the service gave none", async () => {
    const result = await resolve(null);

    expect(result).toEqual({ status: "code_needed", page: "/login/email" });
    expect(mocks.getUserByEmail).not.toHaveBeenCalled();
    expect(mocks.sendSignInCode).not.toHaveBeenCalled();
  });

  it.each(["signup_closed", "rate_limited", "disposable_email"])(
    "answers %s when the sign-up is refused",
    async (status) => {
      mocks.registerWithService.mockResolvedValue({ status });

      expect(await resolve("ivan@mail.ru")).toEqual({
        status: "failed",
        code: status,
      });
    }
  );

  it("resolves again after a lost race", async () => {
    mocks.registerWithService.mockResolvedValueOnce({ status: "raced" });
    mocks.findIdentityOwner.mockResolvedValueOnce(null).mockResolvedValueOnce({
      identityId: "identity-1",
      userId: "user-1",
      tokenVersion: 0,
    });

    expect(await resolve("ivan@mail.ru")).toMatchObject({
      status: "signed_in",
      isNewAccount: false,
    });
  });
});
