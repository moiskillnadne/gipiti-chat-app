import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  confirmExternalSignIn,
  resendSignInCode,
  submitExternalSignInCode,
  submitSignInEmail,
} from "@/app/(auth)/external-sign-in-actions";
import { APP_RETURN_COOKIE_NAME } from "@/server/modules/auth/external/browser-cookie";

const mocks = vi.hoisted(() => ({
  findStepAttempt: vi.fn(),
  findAppSignInOfBrowser: vi.fn(),
  submitSignInCode: vi.fn(),
  finishWithCode: vi.fn(),
  openExternalSession: vi.fn(),
  setCookie: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () =>
    Promise.resolve({
      get: () => ({ value: "secret" }),
      set: mocks.setCookie,
      delete: vi.fn(),
    }),
}));
vi.mock("@/server/modules/auth/external/sign-in-step", () => ({
  findStepAttempt: mocks.findStepAttempt,
  loadSignInStep: vi.fn(),
}));
vi.mock("@/server/modules/auth/external/app-return", async (importActual) => ({
  ...(await importActual<object>()),
  findAppSignInOfBrowser: mocks.findAppSignInOfBrowser,
}));
vi.mock("@/server/modules/auth/external/sign-in-code", () => ({
  sendSignInCode: vi.fn(),
}));
vi.mock("@/server/modules/auth/external/submit-sign-in-code", () => ({
  submitSignInCode: mocks.submitSignInCode,
}));
vi.mock("@/server/modules/auth/external/finish-with-code", () => ({
  finishWithCode: mocks.finishWithCode,
}));
vi.mock("@/server/modules/auth/external/open-session", () => ({
  openExternalSession: mocks.openExternalSession,
}));
vi.mock("@/server/modules/integrations/integration-config", () => ({
  getAppOrigin: () => "https://gipiti.ru",
}));

const APP_RETURN = "/api/sign-in/app-return/callback";
const TO_APP = { status: "app_return", redirectTo: APP_RETURN };
const enter = () =>
  submitExternalSignInCode({ code: "123456", isWipeAcknowledged: false });

/** What the cookie of the way back to the app was set to. */
const appReturnValue = (): string | undefined =>
  mocks.setCookie.mock.calls.find(
    ([name]) => name === APP_RETURN_COOKIE_NAME
  )?.[1];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findStepAttempt.mockResolvedValue({
    attempt: { appRedirect: "gipiti://sign-in", returnTo: "app:ios" },
    provider: "yandex",
    browserHash: "hash",
  });
});

describe("the code step of the app's attempt", () => {
  it("opens no web session and leaves the code for app-return", async () => {
    mocks.submitSignInCode.mockResolvedValue({
      status: "signed_in",
      ticket: "ticket",
      isNewAccount: false,
    });

    expect(await enter()).toEqual({
      status: "signed_in",
      redirectTo: APP_RETURN,
    });
    expect(mocks.openExternalSession).not.toHaveBeenCalled();
    expect(appReturnValue()).toBe("code.ticket");
  });

  it.each([
    ["signup_closed", "error.unavailable"],
    ["disposable_email", "error.unavailable"],
    ["rate_limited", "error.rate_limited"],
    ["expired", "error.expired"],
  ])("sends %s back to the app", async (status, value) => {
    mocks.finishWithCode.mockResolvedValue({ status });

    expect(await confirmExternalSignIn()).toEqual(TO_APP);
    expect(appReturnValue()).toBe(value);
  });

  it("stays on the page for a wrong code", async () => {
    const wrong = { status: "invalid_code", attemptsLeft: 4 };
    mocks.submitSignInCode.mockResolvedValue(wrong);

    expect(await enter()).toEqual(wrong);
    expect(appReturnValue()).toBeUndefined();
  });

  it("tells the app when its attempt is over", async () => {
    mocks.findStepAttempt.mockResolvedValue(null);
    mocks.findAppSignInOfBrowser.mockResolvedValue({ goneError: "expired" });

    expect(await enter()).toEqual(TO_APP);
    expect(appReturnValue()).toBe("error.expired");
  });

  it.each([
    ["the address", () => submitSignInEmail({ email: "ivan@mail.ru" })],
    ["another letter", () => resendSignInCode()],
  ])(
    "tells the app when asking for %s finds no attempt",
    async (_case, ask) => {
      mocks.findStepAttempt.mockResolvedValue(null);
      mocks.findAppSignInOfBrowser.mockResolvedValue({ goneError: "expired" });

      expect(await ask()).toEqual(TO_APP);
      expect(appReturnValue()).toBe("error.expired");
    }
  );
});
