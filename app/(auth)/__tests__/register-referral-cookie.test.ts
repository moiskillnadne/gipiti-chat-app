import { beforeEach, describe, expect, it, vi } from "vitest";

import { register } from "@/app/(auth)/actions";
import { registerUser } from "@/server/modules/auth/register-user";

const { cookieGetMock, cookieDeleteMock } = vi.hoisted(() => ({
  cookieGetMock: vi.fn(),
  cookieDeleteMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({ get: cookieGetMock, delete: cookieDeleteMock }),
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("@/server/modules/auth/register-user", () => ({
  registerUser: vi.fn(),
}));
vi.mock("@/server/modules/auth/next-auth", () => ({ signIn: vi.fn() }));
vi.mock("@/server/modules/auth/registration-geo", () => ({
  getRegistrationGeoFromHeaders: vi.fn().mockResolvedValue({}),
  sanitizeLanguage: vi.fn(),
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
vi.mock("@/server/flags", () => ({ isSignupEnabled: vi.fn() }));
vi.mock("@/server/http/rate-limit", () => ({
  getRateLimitResetMinutes: vi.fn(),
  getRateLimitResetSeconds: vi.fn(),
}));

const CODE = "0a1b2c3d4e";

const submit = () => {
  const formData = new FormData();
  formData.set("email", "friend@example.test");
  formData.set("password", "Str0ng!Pass");
  return register({ status: "idle" }, formData);
};

const arrangeCookie = (value: string | undefined): void => {
  cookieGetMock.mockImplementation((name: string) =>
    name === "gipiti_ref" && value !== undefined ? { value } : undefined
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(registerUser).mockResolvedValue({
    status: "registered",
    account: {
      id: "user-1",
      email: "friend@example.test",
      emailVerified: false,
      isTester: false,
      tokenVersion: 0,
    },
  });
});

describe("register with a referral cookie", () => {
  it("passes the code on and clears the cookie after success", async () => {
    // Arrange
    arrangeCookie(CODE);

    // Act
    await submit();

    // Assert
    expect(registerUser).toHaveBeenCalledWith(
      expect.objectContaining({ referralCode: CODE })
    );
    expect(cookieDeleteMock).toHaveBeenCalledWith("gipiti_ref");
  });

  it("keeps the cookie when no account was created", async () => {
    // Arrange
    arrangeCookie(CODE);
    vi.mocked(registerUser).mockResolvedValue({ status: "user_exists" });

    // Act
    await submit();

    // Assert
    expect(cookieDeleteMock).not.toHaveBeenCalled();
  });

  it("passes no code for a malformed cookie", async () => {
    // Arrange
    arrangeCookie("<script>");

    // Act
    await submit();

    // Assert
    expect(registerUser).toHaveBeenCalledWith(
      expect.objectContaining({ referralCode: null })
    );
  });
});
