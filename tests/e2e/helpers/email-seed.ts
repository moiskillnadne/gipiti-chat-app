import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";

import type { Page } from "@playwright/test";
import { desc, eq } from "drizzle-orm";
import { encryptOverrides } from "flags";

import { emailConsent, emailState, user } from "@/server/db/schema";
import { type SeededAccount, seedAccount, withDatabase } from "./billing-seed";

export const PREFERENCES_ROUTE = "**/api/v1/me/email-preferences";
export const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
export const PHONE_VIEWPORT = { width: 375, height: 760 };
export const VERIFICATION_CODE = "123456";

export const setLettersFlag = async (
  page: Page,
  isEnabled: boolean,
  baseUrl: string
): Promise<void> => {
  const value = await encryptOverrides(
    { isLifecycleEmailsEnabled: isEnabled },
    process.env.FLAGS_SECRET
  );
  await page.context().addCookies([
    {
      name: "vercel-flag-overrides",
      value,
      url: new URL("/", baseUrl).href,
    },
  ]);
};

/** An account of its own; `hasState` is what the job writes before launch. */
export const seedReader = async ({
  isEmailVerified = true,
  hasState = true,
}: {
  isEmailVerified?: boolean;
  hasState?: boolean;
} = {}): Promise<SeededAccount> => {
  const account = await seedAccount({
    email: `e2e-letters-${randomUUID().slice(0, 12)}@example.com`,
    subscriptionPoolMinor: 0,
    topupPoolMinor: 10_000,
    isEmailVerified,
  });
  if (hasState) {
    await withDatabase(async (db) => {
      await db.insert(emailState).values({ userId: account.userId });
    });
  }

  return account;
};

export const removeReader = (userId: string): Promise<void> =>
  withDatabase(async (db) => {
    await db.delete(user).where(eq(user.id, userId));
  });

export const giveConsent = (account: SeededAccount): Promise<void> =>
  withDatabase(async (db) => {
    await db.insert(emailConsent).values({
      userId: account.userId,
      isGranted: true,
      email: account.email,
      source: "account",
      textVersion: "account-2027-01-02",
    });
  });

/** The consent in force and where it came from, or null. */
export const readConsent = (
  userId: string
): Promise<{ isGranted: boolean; source: string } | null> =>
  withDatabase(async (db) => {
    const [latest] = await db
      .select({
        isGranted: emailConsent.isGranted,
        source: emailConsent.source,
      })
      .from(emailConsent)
      .where(eq(emailConsent.userId, userId))
      .orderBy(desc(emailConsent.id))
      .limit(1);

    return latest ?? null;
  });

export const readBannerClosedAt = (userId: string): Promise<Date | null> =>
  withDatabase(async (db) => {
    const [state] = await db
      .select({ bannerClosedAt: emailState.bannerClosedAt })
      .from(emailState)
      .where(eq(emailState.userId, userId));

    return state?.bannerClosedAt ?? null;
  });

/** Puts a known code where the letter's code would be: no letter is sent. */
export const seedVerificationCode = (userId: string): Promise<void> =>
  withDatabase(async (db) => {
    await db
      .update(user)
      .set({
        emailVerificationCode: createHash("sha256")
          .update(VERIFICATION_CODE)
          .digest("hex"),
        emailVerificationCodeExpiry: new Date(Date.now() + 30 * 60 * 1000),
      })
      .where(eq(user.id, userId));
  });

/** The screen at both widths, only when `EMAIL_SHOTS_DIR` says where to. */
export const shoot = async (page: Page, name: string): Promise<void> => {
  const directory = process.env.EMAIL_SHOTS_DIR;
  if (!directory) {
    return;
  }
  mkdirSync(directory, { recursive: true });
  const initial = page.viewportSize();
  for (const viewport of [PHONE_VIEWPORT, DESKTOP_VIEWPORT]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(600);
    await page.screenshot({
      path: `${directory}/${name}-${viewport.width}.png`,
    });
  }
  if (initial) {
    await page.setViewportSize(initial);
  }
};
