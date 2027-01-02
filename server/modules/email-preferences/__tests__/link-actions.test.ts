import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  readLink,
  readLinkPurpose,
  resubscribeByLink,
  subscribeByLink,
  unsubscribeByLink,
} from "@/server/modules/email-preferences/link-actions";
import { createLinkToken } from "@/server/modules/email-preferences/link-token";
import {
  oneClickUrl,
  subscribeUrl,
  unsubscribeUrl,
} from "@/server/modules/email-preferences/links";
import { findLettersAccount } from "@/server/modules/email-preferences/queries/account";
import { findLatestConsent } from "@/server/modules/email-preferences/queries/consents";
import { setSubscription } from "@/server/modules/email-preferences/set-subscription";

vi.mock("@/server/integrations/resend/client", () => ({
  emailConfig: { appUrl: "https://gipiti.test" },
}));
vi.mock("@/server/modules/auth/secret", () => ({
  getAuthSecret: () => "test-secret",
}));
vi.mock("@/server/modules/email-preferences/queries/account", () => ({
  findLettersAccount: vi.fn(),
}));
vi.mock("@/server/modules/email-preferences/queries/consents", () => ({
  findLatestConsent: vi.fn(),
}));
vi.mock("@/server/modules/email-preferences/set-subscription", () => ({
  setSubscription: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const MASKED = "a•••@example.test";
const ACCOUNT = {
  email: "anna@example.test",
  deletedAt: null,
  emailVerified: true,
  signupBonusWithheldReason: null,
};
const unsubscribeToken = createLinkToken({
  userId: USER_ID,
  purpose: "unsubscribe",
});
const subscribeToken = createLinkToken({
  userId: USER_ID,
  purpose: "subscribe",
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(findLettersAccount).mockResolvedValue(ACCOUNT);
  vi.mocked(setSubscription).mockResolvedValue({ kind: "ok" });
});

describe("the links of a letter", () => {
  it("carry a token of their purpose", () => {
    const readToken = (url: string): string =>
      new URL(url).searchParams.get("token") ?? "";

    expect(unsubscribeUrl(USER_ID)).toContain("gipiti.test/email/open?token=");
    expect(subscribeUrl(USER_ID)).toContain("gipiti.test/email/open?token=");
    expect(oneClickUrl(USER_ID)).toContain(
      "gipiti.test/api/email/unsubscribe?token="
    );
    expect(readLinkPurpose(readToken(unsubscribeUrl(USER_ID)))).toBe(
      "unsubscribe"
    );
    expect(readLinkPurpose(readToken(subscribeUrl(USER_ID)))).toBe("subscribe");
    expect(readLinkPurpose(readToken(oneClickUrl(USER_ID)))).toBe(
      "unsubscribe"
    );
    expect(readLinkPurpose("garbage")).toBeNull();
  });
});

describe("readLink", () => {
  it("shows the masked address and the state", async () => {
    const view = await readLink({
      token: unsubscribeToken,
      purpose: "unsubscribe",
    });

    expect(view).toEqual({ maskedEmail: MASKED, isSubscribed: false });
    expect(findLatestConsent).toHaveBeenCalledWith(USER_ID);
  });

  it("is null for a token of the other purpose", async () => {
    const view = await readLink({
      token: subscribeToken,
      purpose: "unsubscribe",
    });

    expect(view).toBeNull();
    expect(findLettersAccount).not.toHaveBeenCalled();
  });

  it("is null for a deleted account", async () => {
    vi.mocked(findLettersAccount).mockResolvedValue({
      ...ACCOUNT,
      deletedAt: new Date(),
    });

    const view = await readLink({
      token: unsubscribeToken,
      purpose: "unsubscribe",
    });

    expect(view).toBeNull();
  });
});

describe("acting on a link", () => {
  it("unsubscribes with the source of the request", async () => {
    const result = await unsubscribeByLink(unsubscribeToken, "one_click");

    expect(result).toEqual({ kind: "done", maskedEmail: MASKED });
    expect(setSubscription).toHaveBeenCalledWith({
      userId: USER_ID,
      isSubscribed: false,
      source: "one_click",
    });
  });

  it.each([
    ["resubscribeByLink", resubscribeByLink, unsubscribeToken],
    ["subscribeByLink", subscribeByLink, subscribeToken],
  ])("%s grants with the version shown", async (_name, act, token) => {
    const result = await act(token, "shown-version");

    expect(result).toEqual({ kind: "done", maskedEmail: MASKED });
    expect(setSubscription).toHaveBeenCalledWith({
      userId: USER_ID,
      isSubscribed: true,
      source: "email_link",
      textVersion: "shown-version",
    });
  });

  it.each([
    [
      "unsubscribeByLink",
      () => unsubscribeByLink(subscribeToken, "email_link"),
    ],
    ["resubscribeByLink", () => resubscribeByLink(subscribeToken, "v")],
    ["subscribeByLink", () => subscribeByLink(unsubscribeToken, "v")],
  ])("%s refuses a token of the other purpose", async (_name, act) => {
    await expect(act()).resolves.toEqual({ kind: "bad_link" });
    expect(setSubscription).not.toHaveBeenCalled();
  });

  it("passes a refusal on", async () => {
    vi.mocked(setSubscription).mockResolvedValue({
      kind: "refused",
      reason: "email_preferences_unavailable",
    });

    await expect(subscribeByLink(subscribeToken, "v")).resolves.toEqual({
      kind: "refused",
      reason: "email_preferences_unavailable",
    });
  });
});
