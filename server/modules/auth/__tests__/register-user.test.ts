import { inspect } from "node:util";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ChatSDKError } from "@/lib/errors";

import type { User } from "@/server/db/schema";
import { isSignupEnabled } from "@/server/flags";
import { TRUSTED_PROXY_IPS } from "@/server/http/client-ip";
import { checkRegisterRateLimit } from "@/server/http/rate-limit";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import {
  type RegisterUserInput,
  registerInvitedUser,
  registerUser,
} from "@/server/modules/auth/register-user";
import { isInvitingReferralCode } from "@/server/modules/referrals/is-inviting-referral-code";
import { recordReferral } from "@/server/modules/referrals/record-referral";
import {
  createUser,
  createUserWithDeferredWelcomeGrant,
  DuplicateEmailError,
} from "@/server/modules/users/queries/create-user";
import { getUserByEmail } from "@/server/modules/users/queries/get-by-email";

vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));
vi.mock("@/server/modules/referrals/record-referral", () => ({
  recordReferral: vi.fn(),
}));
vi.mock("@/server/modules/referrals/is-inviting-referral-code", () => ({
  isInvitingReferralCode: vi.fn(),
}));
vi.mock("@/server/flags", () => ({ isSignupEnabled: vi.fn() }));
vi.mock("@/server/http/rate-limit", () => ({
  checkRegisterRateLimit: vi.fn(),
}));
vi.mock("@/server/modules/users/queries/create-user", () => {
  class DuplicateEmailErrorStub extends Error {}

  return {
    createUser: vi.fn(),
    createUserWithDeferredWelcomeGrant: vi.fn(),
    DuplicateEmailError: DuplicateEmailErrorStub,
  };
});
vi.mock("@/server/modules/users/queries/get-by-email", () => ({
  getUserByEmail: vi.fn(),
}));

const EMAIL = "new@example.test";
const PASSWORD = "Str0ng!Pass";
const IP = "203.0.113.7";
const DEVICE_ID = "22222222-2222-4222-8222-222222222222";
const UTM = {
  utmSource: "newsletter",
  utmMedium: null,
  utmCampaign: null,
  utmContent: null,
  utmTerm: null,
};
const GEO = { country: "RU", region: "MOW", city: "Moscow", language: "ru" };

const input: RegisterUserInput = {
  email: EMAIL,
  password: PASSWORD,
  ip: IP,
  utm: UTM,
  geo: GEO,
};
const createdUser = {
  id: "user-1",
  email: EMAIL,
  emailVerified: false,
  isTester: false,
  password: "stored-hash",
} as User;
const createdAccount = {
  id: "user-1",
  email: EMAIL,
  emailVerified: false,
  isTester: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isSignupEnabled).mockResolvedValue(true);
  vi.mocked(checkRegisterRateLimit).mockResolvedValue({ success: true });
  vi.mocked(getUserByEmail).mockResolvedValue(null);
  vi.mocked(createUser).mockResolvedValue(createdUser);
  vi.mocked(createUserWithDeferredWelcomeGrant).mockResolvedValue(createdUser);
});

describe("registerUser", () => {
  it("creates the account with the attribution it was given", async () => {
    // Act
    const result = await registerUser(input);

    // Assert
    // The account, without the password hash of the row.
    expect(result).toEqual({ status: "registered", account: createdAccount });
    expect(createUser).toHaveBeenCalledExactlyOnceWith(
      EMAIL,
      PASSWORD,
      UTM,
      GEO,
      { ipKey: IP, deviceId: null }
    );
    expect(checkRegisterRateLimit).toHaveBeenCalledWith(IP);
  });

  it("passes the device id on", async () => {
    // Act
    await registerUser({ ...input, deviceId: DEVICE_ID });

    // Assert
    expect(createUser).toHaveBeenCalledExactlyOnceWith(
      EMAIL,
      PASSWORD,
      UTM,
      GEO,
      { ipKey: IP, deviceId: DEVICE_ID }
    );
  });

  it("passes the anonymous analytics id on", async () => {
    // Act
    await registerUser({ ...input, anonymousId: DEVICE_ID });

    // Assert
    expect(createUser).toHaveBeenCalledExactlyOnceWith(
      EMAIL,
      PASSWORD,
      UTM,
      GEO,
      { ipKey: IP, deviceId: null, anonymousId: DEVICE_ID }
    );
  });

  it("keys an IPv6 address by its /64", async () => {
    // Act
    await registerUser({ ...input, ip: "2001:db8:1:2:aaaa:bbbb:cccc:dddd" });

    // Assert
    expect(createUser).toHaveBeenCalledExactlyOnceWith(
      EMAIL,
      PASSWORD,
      UTM,
      GEO,
      { ipKey: "2001:db8:1:2::/64", deviceId: null }
    );
  });

  it("passes no address key when the address is unknown", async () => {
    // Act
    await registerUser({ ...input, ip: null });

    // Assert
    expect(createUser).toHaveBeenCalledExactlyOnceWith(
      EMAIL,
      PASSWORD,
      UTM,
      GEO,
      { ipKey: null, deviceId: null }
    );
  });

  it("skips the address check and warns when the address is our proxy's", async () => {
    // Arrange
    const [proxyAddress] = [...TRUSTED_PROXY_IPS];
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    await registerUser({ ...input, ip: `::ffff:${proxyAddress}` });

    // Assert
    expect(createUser).toHaveBeenCalledExactlyOnceWith(
      EMAIL,
      PASSWORD,
      UTM,
      GEO,
      { ipKey: null, deviceId: null }
    );
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("creates a website account with its welcome grant when no platform is given", async () => {
    // Act
    await registerUser(input);

    // Assert
    expect(createUserWithDeferredWelcomeGrant).not.toHaveBeenCalled();
  });

  it("creates an API account without a welcome grant when a platform is given", async () => {
    // Act
    const result = await registerUser({ ...input, signupPlatform: "ios" });

    // Assert
    expect(result).toEqual({ status: "registered", account: createdAccount });
    expect(createUserWithDeferredWelcomeGrant).toHaveBeenCalledExactlyOnceWith({
      email: EMAIL,
      password: PASSWORD,
      utmData: UTM,
      registrationGeo: GEO,
      signupPlatform: "ios",
      signals: { ipKey: IP, deviceId: null },
    });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("answers user_exists when an API sign-up loses a race for the email", async () => {
    // Arrange
    vi.mocked(createUserWithDeferredWelcomeGrant).mockRejectedValue(
      new DuplicateEmailError(EMAIL)
    );

    // Act
    const result = await registerUser({ ...input, signupPlatform: "android" });

    // Assert
    expect(result).toEqual({ status: "user_exists" });
  });

  it("answers signup_disabled before anything else when the flag is off", async () => {
    // Arrange
    vi.mocked(isSignupEnabled).mockResolvedValue(false);

    // Act
    const result = await registerUser({ ...input, password: "weak" });

    // Assert
    expect(result).toEqual({ status: "signup_disabled" });
    expect(checkRegisterRateLimit).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
  });

  it("answers weak_password without spending the sign-up limit", async () => {
    // Act
    const result = await registerUser({ ...input, password: "weak" });

    // Assert
    expect(result).toEqual({ status: "weak_password" });
    expect(checkRegisterRateLimit).not.toHaveBeenCalled();
  });

  it.each<[string, { success: boolean; isUnavailable?: boolean }, string]>([
    ["the limit is reached", { success: false }, "rate_limited"],
    [
      "the limit cannot be checked",
      { success: false, isUnavailable: true },
      "limiter_unavailable",
    ],
  ])("creates nothing when %s", async (_case, limit, expectedStatus) => {
    // Arrange
    vi.mocked(checkRegisterRateLimit).mockResolvedValue(limit);

    // Act
    const result = await registerUser(input);

    // Assert
    expect(result).toEqual({ status: expectedStatus });
    expect(getUserByEmail).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
  });

  it("answers disposable_email for a throwaway mailbox", async () => {
    // Act
    const result = await registerUser({
      ...input,
      email: "someone@mailinator.com",
    });

    // Assert
    expect(result).toEqual({ status: "disposable_email" });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("answers user_exists when the email already has an account", async () => {
    // Arrange
    vi.mocked(getUserByEmail).mockResolvedValue(createdUser);

    // Act
    const result = await registerUser(input);

    // Assert
    expect(result).toEqual({ status: "user_exists" });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("answers user_exists when the insert loses a race for the email", async () => {
    // Arrange
    vi.mocked(createUser).mockRejectedValue(new DuplicateEmailError(EMAIL));

    // Act
    const result = await registerUser(input);

    // Assert
    expect(result).toEqual({ status: "user_exists" });
  });

  it("lets any other failure of the insert through to the caller", async () => {
    // Arrange
    const failure = new Error("connection lost");
    vi.mocked(createUser).mockRejectedValue(failure);

    // Act and assert
    await expect(registerUser(input)).rejects.toBe(failure);
  });
});

describe("registerUser with a referral code", () => {
  const referralCode = "0a1b2c3d4e";

  it("records the referral of the account it created", async () => {
    // Act
    await registerUser({ ...input, referralCode });

    // Assert
    expect(recordReferral).toHaveBeenCalledWith({
      friendUserId: createdUser.id,
      referralCode,
    });
  });

  it("records nothing without a code", async () => {
    // Act
    await registerUser(input);

    // Assert
    expect(recordReferral).not.toHaveBeenCalled();
  });

  it("records nothing when no account was created", async () => {
    // Arrange
    vi.mocked(getUserByEmail).mockResolvedValue(createdUser);

    // Act
    await registerUser({ ...input, referralCode });

    // Assert
    expect(recordReferral).not.toHaveBeenCalled();
  });

  it("tells the owner about a lost referral, without the code", async () => {
    // Arrange
    vi.mocked(recordReferral).mockRejectedValue(new Error("database is down"));
    vi.spyOn(console, "error").mockReturnValue(undefined);

    // Act
    await registerUser({ ...input, referralCode });

    // Assert
    expect(scheduleOpsAlert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        key: "referral-record-failed",
        dedupeId: createdUser.id,
        details: { userId: createdUser.id, errorName: "Error" },
      })
    );
    const [alert] = vi.mocked(scheduleOpsAlert).mock.calls[0];
    expect(JSON.stringify(alert)).not.toContain(referralCode);
    expect(JSON.stringify(alert)).not.toContain(EMAIL);
  });

  it("still registers when recording the referral fails", async () => {
    // Arrange
    vi.mocked(recordReferral).mockRejectedValue(new Error("database is down"));
    vi.spyOn(console, "error").mockReturnValue(undefined);

    // Act
    const result = await registerUser({ ...input, referralCode });

    // Assert
    expect(result).toEqual({ status: "registered", account: createdAccount });
  });
});

describe("registerInvitedUser", () => {
  const invitationCode = "0a1b2c3d4e";
  const invited = {
    ...input,
    signupPlatform: "ios" as const,
    invitationCode,
  };

  beforeEach(() => {
    vi.mocked(isInvitingReferralCode).mockResolvedValue(true);
  });

  it("creates the account and records the referral of a code that invites", async () => {
    // Act
    const result = await registerInvitedUser(invited);

    // Assert
    expect(result).toEqual({ status: "registered", account: createdAccount });
    expect(isInvitingReferralCode).toHaveBeenCalledWith(invitationCode);
    expect(createUserWithDeferredWelcomeGrant).toHaveBeenCalledTimes(1);
    expect(recordReferral).toHaveBeenCalledWith({
      friendUserId: createdUser.id,
      referralCode: invitationCode,
    });
  });

  it("writes no account for a code that does not invite", async () => {
    // Arrange
    vi.mocked(isInvitingReferralCode).mockResolvedValue(false);

    // Act
    const result = await registerInvitedUser(invited);

    // Assert
    expect(result).toEqual({ status: "invalid_referral_code" });
    expect(createUser).not.toHaveBeenCalled();
    expect(createUserWithDeferredWelcomeGrant).not.toHaveBeenCalled();
    expect(recordReferral).not.toHaveBeenCalled();
  });

  it.each<[string, () => void]>([
    [
      "sign-up is off",
      () => vi.mocked(isSignupEnabled).mockResolvedValue(false),
    ],
    [
      "the limit is reached",
      () =>
        vi.mocked(checkRegisterRateLimit).mockResolvedValue({ success: false }),
    ],
  ])("does not try the code when %s", async (_case, arrange) => {
    // Arrange
    arrange();

    // Act
    const result = await registerInvitedUser(invited);

    // Assert
    expect(result.status).not.toBe("registered");
    expect(isInvitingReferralCode).not.toHaveBeenCalled();
  });

  it.each<[string, User | null]>([
    ["taken", createdUser],
    ["free", null],
  ])(
    "answers a bad code the same when the email is %s",
    async (_case, found) => {
      // Arrange
      vi.mocked(getUserByEmail).mockResolvedValue(found);
      vi.mocked(isInvitingReferralCode).mockResolvedValue(false);

      // Act
      const result = await registerInvitedUser(invited);

      // Assert
      expect(result).toEqual({ status: "invalid_referral_code" });
      expect(getUserByEmail).not.toHaveBeenCalled();
    }
  );

  it("says the email is taken only after a code that invites", async () => {
    // Arrange
    vi.mocked(getUserByEmail).mockResolvedValue(createdUser);

    // Act
    const result = await registerInvitedUser(invited);

    // Assert
    expect(result).toEqual({ status: "user_exists" });
    expect(createUserWithDeferredWelcomeGrant).not.toHaveBeenCalled();
    expect(recordReferral).not.toHaveBeenCalled();
  });

  it("checks and records a typed code trimmed and in lower case", async () => {
    // Act
    await registerInvitedUser({
      ...invited,
      invitationCode: ` ${invitationCode.toUpperCase()} `,
    });

    // Assert
    expect(isInvitingReferralCode).toHaveBeenCalledWith(invitationCode);
    expect(recordReferral).toHaveBeenCalledWith({
      friendUserId: createdUser.id,
      referralCode: invitationCode,
    });
  });

  it("keeps the code out of the log and the error of a failed lookup", async () => {
    // Arrange
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.mocked(isInvitingReferralCode).mockRejectedValue(
      Object.assign(
        new Error(`Failed query: select ... params: ${invitationCode}`, {
          cause: Object.assign(new Error(invitationCode), { code: "57014" }),
        }),
        { params: [invitationCode] }
      )
    );

    // Act
    const failure: unknown = await registerInvitedUser(invited).catch(
      (error: unknown) => error
    );

    // Assert
    expect(failure).toBeInstanceOf(ChatSDKError);
    expect(inspect(failure, { depth: null })).not.toContain(invitationCode);
    expect(logged).toHaveBeenCalled();
    expect(inspect(logged.mock.calls, { depth: null })).not.toContain(
      invitationCode
    );
    expect(createUser).not.toHaveBeenCalled();
    expect(createUserWithDeferredWelcomeGrant).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("does not ask whether the website's cookie code invites", async () => {
    // Act
    await registerUser({ ...input, referralCode: "ffffffffff" });

    // Assert
    expect(isInvitingReferralCode).not.toHaveBeenCalled();
    expect(createUser).toHaveBeenCalledTimes(1);
  });
});
