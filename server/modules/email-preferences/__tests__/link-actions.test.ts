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
import { findEmailState } from "@/server/modules/email-preferences/queries/email-state";
import {
  restoreSubscription,
  setSubscription,
} from "@/server/modules/email-preferences/set-subscription";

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
vi.mock("@/server/modules/email-preferences/queries/email-state", () => ({
  findEmailState: vi.fn(),
}));
vi.mock("@/server/modules/email-preferences/set-subscription", () => ({
  restoreSubscription: vi.fn(),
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
  vi.mocked(restoreSubscription).mockResolvedValue({ kind: "ok" });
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

    expect(view).toEqual({
      maskedEmail: MASKED,
      isSubscribed: false,
      canResubscribe: false,
    });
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

const withdrawal = (
  source: "account" | "one_click",
  ageMs: number
): Awaited<ReturnType<typeof findLatestConsent>> => ({
  id: 1,
  userId: USER_ID,
  isGranted: false,
  email: ACCOUNT.email,
  source,
  textVersion: null,
  createdAt: new Date(Date.now() - ageMs),
});

describe("canResubscribe", () => {
  const read = async (): Promise<boolean | undefined> =>
    (await readLink({ token: unsubscribeToken, purpose: "unsubscribe" }))
      ?.canResubscribe;

  it("is true just after an unsubscribe by a link", async () => {
    vi.mocked(findLatestConsent).mockResolvedValue(withdrawal("one_click", 0));

    await expect(read()).resolves.toBe(true);
  });

  it.each([
    ["withdrawn in the account", withdrawal("account", 0)],
    ["withdrawn by a link an hour ago", withdrawal("one_click", 3_600_000)],
  ])("is false when %s", async (_name, consent) => {
    vi.mocked(findLatestConsent).mockResolvedValue(consent);

    await expect(read()).resolves.toBe(false);
  });

  it("is false when the letters are stopped since", async () => {
    vi.mocked(findLatestConsent).mockResolvedValue(withdrawal("one_click", 0));
    vi.mocked(findEmailState).mockResolvedValue({
      stoppedAt: new Date(),
    } as Awaited<ReturnType<typeof findEmailState>>);

    await expect(read()).resolves.toBe(false);
  });
});

describe("acting on a link", () => {
  it("unsubscribes with the source of the request", async () => {
    vi.mocked(findLatestConsent).mockResolvedValue(withdrawal("one_click", 0));

    const result = await unsubscribeByLink(unsubscribeToken, "one_click");

    expect(result).toEqual({
      kind: "done",
      maskedEmail: MASKED,
      canResubscribe: true,
    });
    expect(setSubscription).toHaveBeenCalledWith({
      userId: USER_ID,
      isSubscribed: false,
      source: "one_click",
    });
  });

  it("takes an unsubscribe back with the version shown", async () => {
    const result = await resubscribeByLink(unsubscribeToken, "shown-version");

    expect(result).toEqual({ kind: "done", maskedEmail: MASKED });
    expect(restoreSubscription).toHaveBeenCalledWith({
      userId: USER_ID,
      textVersion: "shown-version",
    });
    expect(setSubscription).not.toHaveBeenCalled();
  });

  it("subscribes with the version shown", async () => {
    const result = await subscribeByLink(subscribeToken, "shown-version");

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
    expect(restoreSubscription).not.toHaveBeenCalled();
  });

  it("passes a refusal on", async () => {
    vi.mocked(restoreSubscription).mockResolvedValue({
      kind: "refused",
      reason: "no_recent_unsubscribe",
    });

    await expect(resubscribeByLink(unsubscribeToken, "v")).resolves.toEqual({
      kind: "refused",
      reason: "no_recent_unsubscribe",
    });
  });
});
