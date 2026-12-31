/**
 * What the sign-in specs share: the flags, the accounts, and the code of an
 * attempt. A letter is never read: the code is written over in the database.
 */
import { randomUUID } from "node:crypto";

import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq, inArray, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { encryptOverrides } from "flags";
import postgres from "postgres";
import { signInAttempt, user, userIdentity } from "@/server/db/schema";
import { hashToken } from "@/server/modules/auth/reset-token";
import ru from "../../../messages/ru.json" with { type: "json" };
import { TEST_USER } from "../../fixtures";

export const texts = ru.auth.external;
export const CODE = "123456";
export const WRONG_CODE = "654321";

const CODE_LIFETIME_MS = 30 * 60 * 1000;
const SERVICE_SLOT = "{service}";

export type Version = "old" | "new";

/** A text of the feature with the service's name in it. */
export const withService = (text: string, service: string): string =>
  text.replace(SERVICE_SLOT, service);

const createdEmails: string[] = [];

export const newEmail = (label: string): string => {
  const email = `external-sign-in-${label}-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
};

export const withDatabase = async <Result>(
  work: (db: ReturnType<typeof drizzle>) => Promise<Result>
): Promise<Result> => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required for these tests");
  }
  const client = postgres(connectionString);
  try {
    return await work(drizzle(client));
  } finally {
    await client.end();
  }
};

export const seedAccount = async ({
  email,
  isVerified,
}: {
  email: string;
  isVerified: boolean;
}): Promise<void> => {
  await withDatabase((db) =>
    db.insert(user).values({
      email,
      password: hashSync(TEST_USER.password, genSaltSync(10)),
      emailVerified: isVerified,
    })
  );
};

export const readAccount = (
  email: string
): Promise<{ hasPassword: boolean; providers: string[] } | null> =>
  withDatabase(async (db) => {
    const [account] = await db.select().from(user).where(eq(user.email, email));
    if (!account) {
      return null;
    }
    const identities = await db
      .select({ provider: userIdentity.provider })
      .from(userIdentity)
      .where(eq(userIdentity.userId, account.id));

    return {
      hasPassword: account.password !== null,
      providers: identities.map((identity) => identity.provider),
    };
  });

export const removeAccounts = async (): Promise<void> => {
  if (createdEmails.length === 0) {
    return;
  }
  await withDatabase(async (db) => {
    await db
      .delete(signInAttempt)
      .where(
        or(
          inArray(signInAttempt.email, createdEmails),
          inArray(signInAttempt.providerEmail, createdEmails)
        )
      );
    await db.delete(user).where(inArray(user.email, createdEmails));
  });
};

/** Gives the attempt mailed to `email` a code the test knows. */
export const seedCode = async (
  email: string,
  lifetimeMs = CODE_LIFETIME_MS
): Promise<void> => {
  const rows = await withDatabase((db) =>
    db
      .update(signInAttempt)
      .set({
        codeHash: hashToken(CODE),
        codeExpiresAt: new Date(Date.now() + lifetimeMs),
        codeAttempts: 0,
      })
      .where(eq(signInAttempt.email, email))
      .returning({ id: signInAttempt.id })
  );
  expect(rows).toHaveLength(1);
};

/** Turns the flags on for this browser, or off again. */
export const setFlags = async (
  context: BrowserContext,
  overrides: Record<string, boolean>,
  baseUrl: string
): Promise<void> => {
  const value = await encryptOverrides(overrides, process.env.FLAGS_SECRET);
  await context.addCookies([
    {
      name: "vercel-flag-overrides",
      value,
      url: new URL("/", baseUrl).href,
    },
  ]);
};

export const SERVICES_ON = {
  isYandexSignInEnabled: true,
  isVkSignInEnabled: true,
  isSignupEnabled: true,
};

/** Opens a page in the given version, through the preview link. */
export const open = async (
  page: Page,
  path: string,
  version: Version
): Promise<void> => {
  const separator = path.includes("?") ? "&" : "?";
  await page.goto(`${path}${separator}landing=${version}`);
  await expect(page.locator('[data-site="v2"]')).toHaveCount(
    version === "new" ? 1 : 0
  );
};

export const button = (page: Page, service: string) =>
  page.getByRole("link", { name: withService(texts.signInWith, service) });

export const codeField = (page: Page) => page.getByLabel(texts.code.label);

/**
 * These pages are drawn by the server: what is typed or pressed before React
 * has taken an element over is lost. React puts its props on a DOM node as it
 * hydrates it.
 */
export const waitForHydration = async (locator: Locator): Promise<void> => {
  await expect
    .poll(() =>
      locator.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith("__reactProps"))
      )
    )
    .toBe(true);
};
