import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  confirmExternalSignIn,
  resendSignInCode,
  submitExternalSignInCode,
  submitSignInEmail,
} from "@/app/(auth)/external-sign-in-actions";
import { BROWSER_COOKIE_NAME } from "@/server/modules/auth/external/browser-cookie";

const mocks = vi.hoisted(() => ({
  findStepAttempt: vi.fn(),
  sendSignInCode: vi.fn(),
  submitSignInCode: vi.fn(),
  finishWithCode: vi.fn(),
  openExternalSession: vi.fn(),
  setCookie: vi.fn(),
  deleteCookie: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () =>
    Promise.resolve({
      get: () => ({ value: "secret" }),
      set: mocks.setCookie,
      delete: mocks.deleteCookie,
    }),
}));
vi.mock("@/server/modules/auth/external/sign-in-step", () => ({
  findStepAttempt: mocks.findStepAttempt,
  loadSignInStep: vi.fn(),
}));
vi.mock("@/server/modules/auth/external/sign-in-code", () => ({
  sendSignInCode: mocks.sendSignInCode,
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

const found = (attempt: object = {}) => ({
  attempt: {
    providerEmail: null,
    email: null,
    returnTo: "/projects",
    ...attempt,
  },
  provider: "yandex",
  browserHash: "hash",
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findStepAttempt.mockResolvedValue(found());
  mocks.openExternalSession.mockResolvedValue(true);
  mocks.sendSignInCode.mockResolvedValue({
    status: "sent",
    resendInSeconds: 60,
  });
});

describe("submitSignInEmail", () => {
  it("mails the normalized address", async () => {
    await submitSignInEmail({ email: " Ivan@Mail.ru " });

    expect(mocks.sendSignInCode).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ivan@mail.ru" })
    );
  });

  it.each([
    ["for the code's half hour", 50 * 60 * 1000, 30 * 60],
    ["for what is left of its hour, if longer", 5 * 60 * 1000, 55 * 60],
  ])("renews the browser cookie %s", async (_case, sinceReturn, maxAge) => {
    vi.useFakeTimers();
    mocks.findStepAttempt.mockResolvedValue(
      found({ stateUsedAt: new Date(Date.now() - sinceReturn) })
    );

    await submitSignInEmail({ email: "ivan@mail.ru" });

    expect(mocks.setCookie).toHaveBeenCalledWith(
      BROWSER_COOKIE_NAME,
      "secret",
      expect.objectContaining({ httpOnly: true, maxAge })
    );
    vi.useRealTimers();
  });

  it("refuses what is no address before looking anything up", async () => {
    expect(await submitSignInEmail({ email: "ivan@mail" })).toEqual({
      status: "invalid_email",
    });
    expect(mocks.findStepAttempt).not.toHaveBeenCalled();
  });

  it("does not replace an address the service named", async () => {
    mocks.findStepAttempt.mockResolvedValue(
      found({ providerEmail: "ivan@mail.ru" })
    );

    expect(await submitSignInEmail({ email: "other@mail.ru" })).toEqual({
      status: "expired",
    });
    expect(mocks.sendSignInCode).not.toHaveBeenCalled();
  });
});

describe("resendSignInCode", () => {
  it("sends to the address the service named", async () => {
    mocks.findStepAttempt.mockResolvedValue(
      found({ providerEmail: "ivan@mail.ru" })
    );

    await resendSignInCode();

    expect(mocks.sendSignInCode).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ivan@mail.ru" })
    );
  });

  it("has nothing to send before an address is known", async () => {
    expect(await resendSignInCode()).toEqual({ status: "expired" });
  });
});

describe("finishing", () => {
  it("opens the session, hands out no ticket and goes where asked", async () => {
    mocks.submitSignInCode.mockResolvedValue({
      status: "signed_in",
      ticket: "ticket",
      isNewAccount: true,
    });

    const result = await submitExternalSignInCode({
      code: "123456",
      isWipeAcknowledged: false,
    });

    expect(result).toEqual({ status: "signed_in", redirectTo: "/projects" });
    expect(mocks.openExternalSession).toHaveBeenCalledWith("ticket", "yandex");
    expect(mocks.setCookie).toHaveBeenCalledWith(
      "gipiti_signin_result",
      "success.yandex.new",
      expect.objectContaining({ httpOnly: false })
    );
  });

  it("passes a refusal on and opens nothing", async () => {
    mocks.submitSignInCode.mockResolvedValue({ status: "needs_confirmation" });

    expect(
      await submitExternalSignInCode({
        code: "123456",
        isWipeAcknowledged: false,
      })
    ).toEqual({ status: "needs_confirmation" });
    expect(mocks.openExternalSession).not.toHaveBeenCalled();
  });

  it("checks the code's form first", async () => {
    expect(
      await submitExternalSignInCode({
        code: "12ab",
        isWipeAcknowledged: false,
      })
    ).toEqual({ status: "invalid_data" });
    expect(mocks.submitSignInCode).not.toHaveBeenCalled();
  });

  it("acknowledges the wipe only through the confirmation", async () => {
    mocks.finishWithCode.mockResolvedValue({ status: "expired" });

    await confirmExternalSignIn();

    expect(mocks.finishWithCode).toHaveBeenCalledWith(
      expect.objectContaining({
        browserHash: "hash",
        isWipeAcknowledged: true,
      })
    );
  });

  it("answers expired without an attempt for this browser", async () => {
    mocks.findStepAttempt.mockResolvedValue(null);

    expect(await confirmExternalSignIn()).toEqual({ status: "expired" });
    expect(mocks.finishWithCode).not.toHaveBeenCalled();
  });
});
