import { randomUUID } from "node:crypto";

import { asc, eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { CONSENT_TEXT_VERSIONS } from "@/lib/email-preferences/consent-text";
import { db } from "@/server/db/connection";
import {
  type EmailConsent,
  type EmailState,
  emailConsent,
  emailState,
  user,
} from "@/server/db/schema";
import { isLifecycleEmailsEnabled } from "@/server/flags";
import { eraseAccount } from "@/server/modules/account-deletion/erase-account";
import { closeBanner } from "@/server/modules/email-preferences/close-banner";
import { getSubscription } from "@/server/modules/email-preferences/get-subscription";
import {
  readLink,
  resubscribeByLink,
  unsubscribeByLink,
} from "@/server/modules/email-preferences/link-actions";
import { createLinkToken } from "@/server/modules/email-preferences/link-token";
import { loadEmailPreferences } from "@/server/modules/email-preferences/load-email-preferences";
import { setSubscription } from "@/server/modules/email-preferences/set-subscription";
import { stopEmails } from "@/server/modules/email-preferences/stop-emails";
import {
  closeDatabaseConnection,
  resetMoneyTables,
} from "@/tests/integration/helpers";

type SeedAccount = Partial<typeof user.$inferInsert>;

const seedAccount = async (values: SeedAccount = {}): Promise<string> => {
  const [account] = await db
    .insert(user)
    .values({
      email: `${randomUUID()}@example.test`,
      emailVerified: true,
      ...values,
    })
    .returning({ id: user.id });

  return account.id;
};

/** An account confirmed before the letters, as the migration leaves it. */
const seedOldAccount = async (
  state: Partial<typeof emailState.$inferInsert> = {}
): Promise<string> => {
  const userId = await seedAccount();
  await db.insert(emailState).values({ userId, ...state });

  return userId;
};

const grant = (userId: string): ReturnType<typeof setSubscription> =>
  setSubscription({
    userId,
    isSubscribed: true,
    source: "account",
    textVersion: CONSENT_TEXT_VERSIONS.account,
  });

const withdraw = (userId: string): ReturnType<typeof setSubscription> =>
  setSubscription({ userId, isSubscribed: false, source: "one_click" });

const readConsents = (userId: string): Promise<EmailConsent[]> =>
  db
    .select()
    .from(emailConsent)
    .where(eq(emailConsent.userId, userId))
    .orderBy(asc(emailConsent.id));

const readStates = (userId: string): Promise<EmailState[]> =>
  db.select().from(emailState).where(eq(emailState.userId, userId));

const shouldOffer = async (userId: string): Promise<boolean | undefined> =>
  (await loadEmailPreferences(userId))?.shouldOfferInChat;

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("consent to the letters against a real database", () => {
  beforeEach(async () => {
    // The flag service is outside the process; the flag is on in these tests.
    vi.spyOn(isLifecycleEmailsEnabled, "run").mockResolvedValue(true);
    await resetMoneyTables();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the history of a grant, a withdrawal and a grant", async () => {
    const userId = await seedAccount();

    await grant(userId);
    await grant(userId);
    await withdraw(userId);
    await withdraw(userId);
    await grant(userId);

    const consents = await readConsents(userId);
    expect(
      consents.map(({ isGranted, source, textVersion }) => ({
        isGranted,
        source,
        textVersion,
      }))
    ).toEqual([
      {
        isGranted: true,
        source: "account",
        textVersion: CONSENT_TEXT_VERSIONS.account,
      },
      { isGranted: false, source: "one_click", textVersion: null },
      {
        isGranted: true,
        source: "account",
        textVersion: CONSENT_TEXT_VERSIONS.account,
      },
    ]);
    await expect(getSubscription(userId)).resolves.toEqual({
      isSubscribed: true,
      consentedAt: consents[2].createdAt,
    });
  });

  it("creates no state row for a consent or a withdrawal", async () => {
    const userId = await seedAccount();

    await grant(userId);
    await withdraw(userId);

    await expect(readStates(userId)).resolves.toEqual([]);
  });

  it("writes one row for two grants at once", async () => {
    const userId = await seedAccount();

    await Promise.all([grant(userId), grant(userId)]);

    await expect(readConsents(userId)).resolves.toHaveLength(1);
  });

  it("keeps the history consistent when both changes come at once", async () => {
    const userId = await seedAccount();
    await grant(userId);

    await Promise.all([withdraw(userId), grant(userId), withdraw(userId)]);

    const states = (await readConsents(userId)).map((row) => row.isGranted);
    const repeats = states.filter(
      (state, index) => state === states[index - 1]
    );
    expect(repeats).toEqual([]);
  });

  it.each([
    [
      "a withheld welcome bonus",
      { signupBonusWithheldReason: "ip_limit" as const },
      "email_preferences_unavailable",
    ],
    [
      "a deleted account",
      { deletedAt: new Date() },
      "email_preferences_unavailable",
    ],
    ["an unconfirmed address", { emailVerified: false }, "email_not_verified"],
  ])("refuses to subscribe %s", async (_name, values, reason) => {
    const userId = await seedAccount(values);

    await expect(grant(userId)).resolves.toEqual({ kind: "refused", reason });
    await expect(withdraw(userId)).resolves.toEqual({ kind: "ok" });
    await expect(readConsents(userId)).resolves.toEqual([]);
  });

  it("refuses a grant without a version of its screen", async () => {
    const userId = await seedAccount();

    const result = await setSubscription({
      userId,
      isSubscribed: true,
      source: "account",
      textVersion: CONSENT_TEXT_VERSIONS.banner,
    });

    expect(result).toEqual({
      kind: "refused",
      reason: "unknown_text_version",
    });
  });

  it("lets a stop withdraw the consent and beat a later grant", async () => {
    const userId = await seedAccount();
    await grant(userId);

    await stopEmails({ userId, reason: "bounce" });
    await stopEmails({ userId, reason: "complaint" });

    await expect(grant(userId)).resolves.toEqual({
      kind: "refused",
      reason: "email_preferences_unavailable",
    });
    const consents = await readConsents(userId);
    expect(consents.map((row) => row.source)).toEqual(["account", "bounce"]);
    await expect(readStates(userId)).resolves.toMatchObject([
      { stopReason: "bounce", seriesStartedAt: null },
    ]);
  });

  it("stops nothing for a deleted account", async () => {
    const userId = await seedAccount({ deletedAt: new Date() });

    await stopEmails({ userId, reason: "bounce" });
    await closeBanner(userId);

    await expect(readStates(userId)).resolves.toEqual([]);
  });

  it("asks in the chat an account confirmed before the letters", async () => {
    const userId = await seedOldAccount();

    await expect(shouldOffer(userId)).resolves.toBe(true);
  });

  it("does not ask while the job has not decided", async () => {
    const userId = await seedAccount();

    await expect(shouldOffer(userId)).resolves.toBe(false);
  });

  it("does not ask whoever got the welcome letter", async () => {
    const userId = await seedOldAccount({ seriesStartedAt: new Date() });

    await expect(shouldOffer(userId)).resolves.toBe(false);
  });

  it("does not ask again after an answer, a withdrawal included", async () => {
    const userId = await seedOldAccount();

    await grant(userId);
    const afterGrant = await shouldOffer(userId);
    await withdraw(userId);

    expect(afterGrant).toBe(false);
    await expect(shouldOffer(userId)).resolves.toBe(false);
  });

  it("does not ask after the banner was closed", async () => {
    const userId = await seedOldAccount();

    await closeBanner(userId);
    const [first] = await readStates(userId);
    await closeBanner(userId);

    await expect(shouldOffer(userId)).resolves.toBe(false);
    await expect(readStates(userId)).resolves.toMatchObject([
      { bannerClosedAt: first.bannerClosedAt },
    ]);
  });

  it("does not ask after a stop", async () => {
    const userId = await seedOldAccount();

    await stopEmails({ userId, reason: "complaint" });

    await expect(loadEmailPreferences(userId)).resolves.toMatchObject({
      isAvailable: false,
      shouldOfferInChat: false,
    });
  });

  it("shows an unconfirmed address as available and not to be asked", async () => {
    const userId = await seedAccount({ emailVerified: false });

    await expect(loadEmailPreferences(userId)).resolves.toMatchObject({
      isAvailable: true,
      isEmailVerified: false,
      shouldOfferInChat: false,
    });
  });

  it("writes nothing for an account that is being deleted", async () => {
    const userId = await seedOldAccount();

    const [erased] = await Promise.all([
      eraseAccount({ userId, tokenVersion: 0 }),
      grant(userId),
      stopEmails({ userId, reason: "bounce" }),
      closeBanner(userId),
    ]);

    expect(erased.kind).toBe("erased");
    await expect(readConsents(userId)).resolves.toEqual([]);
    await expect(readStates(userId)).resolves.toEqual([]);
  });
});

describe("taking an unsubscribe back by a link", () => {
  beforeEach(async () => {
    await resetMoneyTables();
  });

  const tokenOf = (userId: string): string =>
    createLinkToken({ userId, purpose: "unsubscribe" });

  const resubscribe = (userId: string): ReturnType<typeof resubscribeByLink> =>
    resubscribeByLink(tokenOf(userId), CONSENT_TEXT_VERSIONS.resubscribe);

  const canResubscribe = async (userId: string): Promise<boolean | undefined> =>
    (await readLink({ token: tokenOf(userId), purpose: "unsubscribe" }))
      ?.canResubscribe;

  const REFUSED = { kind: "refused", reason: "no_recent_unsubscribe" };

  it("works just after the unsubscribe, and a repeat changes nothing", async () => {
    const userId = await seedAccount();
    await grant(userId);

    const unsubscribed = await unsubscribeByLink(tokenOf(userId), "one_click");
    await unsubscribeByLink(tokenOf(userId), "email_link");

    expect(unsubscribed).toMatchObject({ canResubscribe: true });
    await expect(resubscribe(userId)).resolves.toMatchObject({ kind: "done" });
    await expect(resubscribe(userId)).resolves.toMatchObject({ kind: "done" });
    const consents = await readConsents(userId);
    expect(consents.map((row) => row.isGranted)).toEqual([true, false, true]);
  });

  it("does not undo a withdrawal made in the account", async () => {
    const userId = await seedAccount();
    await grant(userId);
    await setSubscription({ userId, isSubscribed: false, source: "account" });

    await expect(
      unsubscribeByLink(tokenOf(userId), "email_link")
    ).resolves.toMatchObject({ canResubscribe: false });
    await expect(resubscribe(userId)).resolves.toEqual(REFUSED);
    await expect(readConsents(userId)).resolves.toHaveLength(2);
  });

  it("does not work an hour after the unsubscribe", async () => {
    const userId = await seedAccount();
    await grant(userId);
    await withdraw(userId);
    await db
      .update(emailConsent)
      .set({ createdAt: new Date(Date.now() - 60 * 60 * 1000) })
      .where(eq(emailConsent.userId, userId));

    await expect(canResubscribe(userId)).resolves.toBe(false);
    await expect(resubscribe(userId)).resolves.toEqual(REFUSED);
    await expect(getSubscription(userId)).resolves.toMatchObject({
      isSubscribed: false,
    });
  });

  it("does not subscribe whoever never agreed", async () => {
    const userId = await seedAccount();

    await unsubscribeByLink(tokenOf(userId), "one_click");

    await expect(resubscribe(userId)).resolves.toEqual(REFUSED);
    await expect(readConsents(userId)).resolves.toEqual([]);
  });

  it("is refused after a stop, also for a repeat", async () => {
    const userId = await seedAccount();
    await grant(userId);
    await withdraw(userId);
    await resubscribe(userId);
    await stopEmails({ userId, reason: "bounce" });

    await expect(resubscribe(userId)).resolves.toEqual({
      kind: "refused",
      reason: "email_preferences_unavailable",
    });
  });
});
