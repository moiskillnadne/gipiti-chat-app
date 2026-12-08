import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { and, eq, like, lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { encryptOverrides } from "flags";
import postgres from "postgres";
import {
  apiKey,
  balance,
  currency,
  subscription,
  transaction,
  user,
  userSubscription,
} from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const LOGIN_URL_REGEX = /\/login/;
const API_KEYS_URL_REGEX = /\/api-keys$/;
const SECRET_REGEX = /sk-gipiti-[A-Za-z0-9_-]+/;
const FULL_KEY_REGEX = /sk-gipiti-[A-Za-z0-9]{46}/;
const WRONG_PASSWORD_TEXT =
  "Пароль не подошёл. Проверьте его и попробуйте ещё раз.";
const OLD_KEY_NAME = "E2E старый";
const PHONE_VIEWPORT = { width: 390, height: 844 };
const KEY_LINK_REGEX = /ключ/i;
const BASE_URL_REGEX = /https?:\/\/\S+\/v1$/;
const CURSOR_URL_REGEX = /\/cursor\/v1$/;
const PRICES_UNAVAILABLE_TEXT = "Цены временно недоступны";
const COPY_MODEL_ID_REGEX = /Скопировать идентификатор/;
const SEED_PASSWORD = "TestPassword123!";
const STALE_AFTER_MS = 60 * 60 * 1000;
const SEED_BALANCE_MINOR = 100_000;
const SUBSCRIPTION_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;
const FLAG_COOKIE_NAME = "vercel-flag-overrides";

type SeededAccount = { userId: string; email: string };

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed API key data");
  }
  const client = postgres(connectionString);
  return { client, db: drizzle(client) };
};

type Database = ReturnType<typeof openDatabase>["db"];

const withDatabase = async <TResult>(
  work: (db: Database) => Promise<TResult>
): Promise<TResult> => {
  const { client, db } = openDatabase();
  try {
    return await work(db);
  } finally {
    await client.end();
  }
};

/** Accounts of this spec that a killed run left behind (over an hour old). */
async function sweepStaleAccounts(): Promise<void> {
  await withDatabase(async (db) => {
    const staleBefore = new Date(Date.now() - STALE_AFTER_MS);
    await db
      .delete(user)
      .where(
        and(like(user.email, "e2e-api-keys-%"), lt(user.createdAt, staleBefore))
      );
  });
}

/** An account of its own, with a RUB balance and an active subscription; each of the three can be switched off. */
async function seedAccount({
  email,
  isEmailVerified = true,
  balanceMinor = SEED_BALANCE_MINOR,
  hasSubscription = true,
}: {
  email: string;
  isEmailVerified?: boolean;
  balanceMinor?: number;
  hasSubscription?: boolean;
}): Promise<SeededAccount> {
  return await withDatabase(async (db) => {
    await db
      .insert(currency)
      .values({ code: "RUB", name: "Russian ruble", symbol: "₽" })
      .onConflictDoNothing();
    const [account] = await db
      .insert(user)
      .values({
        email,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: isEmailVerified,
      })
      .returning({ id: user.id });
    await db.insert(balance).values({
      userId: account.id,
      currencyCode: "RUB",
      subscriptionAmount: 0,
      topupAmount: balanceMinor,
    });
    if (hasSubscription) {
      const [plan] = await db
        .insert(subscription)
        .values({ code: `e2e_api_keys_${randomUUID()}` })
        .returning({ id: subscription.id });
      const periodEnd = new Date(Date.now() + SUBSCRIPTION_PERIOD_MS);
      await db.insert(userSubscription).values({
        userId: account.id,
        subscriptionId: plan.id,
        currencyCode: "RUB",
        status: "active",
        currentPeriodStart: new Date(),
        currentPeriodEnd: periodEnd,
        nextBillingDate: periodEnd,
      });
    }

    return { userId: account.id, email };
  });
}

/** A key that is already there, so a test can start from a list. */
async function seedKey(userId: string, name: string): Promise<void> {
  await withDatabase(async (db) => {
    await db.insert(apiKey).values({
      userId,
      name,
      keyHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      keyPrefix: "sk-gipiti-Seed",
      keyLast4: "a91Q",
    });
  });
}

/** A usage debit; with `apiKeyId` it counts as made through that key. */
async function seedUsageDebit({
  userId,
  description,
  apiKeyId = null,
}: {
  userId: string;
  description: string;
  apiKeyId?: string | null;
}): Promise<void> {
  await withDatabase(async (db) => {
    await db.insert(transaction).values({
      userId,
      type: "usage_debit",
      currencyCode: "RUB",
      pool: "topup",
      amount: -150,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: SEED_BALANCE_MINOR - 150,
      modelId: "openai/gpt-5",
      description,
      apiKeyId,
    });
  });
}

const findKeyId = async (userId: string): Promise<string> =>
  await withDatabase(async (db) => {
    const [row] = await db
      .select({ id: apiKey.id })
      .from(apiKey)
      .where(eq(apiKey.userId, userId));

    return row.id;
  });

const countKeysOf = async (userId: string): Promise<number> =>
  await withDatabase(async (db) => {
    const rows = await db
      .select({ id: apiKey.id })
      .from(apiKey)
      .where(eq(apiKey.userId, userId));

    return rows.length;
  });

const removeAccount = async (email: string): Promise<void> => {
  await withDatabase(async (db) => {
    // The plan of a seeded subscription is not removed with the account.
    const plans = await db
      .select({ id: userSubscription.subscriptionId })
      .from(userSubscription)
      .innerJoin(user, eq(user.id, userSubscription.userId))
      .where(eq(user.email, email));
    await db.delete(user).where(eq(user.email, email));
    for (const plan of plans) {
      await db.delete(subscription).where(eq(subscription.id, plan.id));
    }
  });
};

/** Turns `isApiKeysEnabled` on for this browser through the flags override cookie. */
const enableApiKeysFlag = async (page: Page): Promise<void> => {
  const value = await encryptOverrides(
    { isApiKeysEnabled: true },
    process.env.FLAGS_SECRET
  );
  await page.context().addCookies([
    {
      name: FLAG_COOKIE_NAME,
      value,
      url: page.url(),
    },
  ]);
};

const signIn = async (page: Page, email: string): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(email, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
  await enableApiKeysFlag(page);
};

test.describe("API keys page", () => {
  let email = "";

  test.beforeAll(async () => {
    await sweepStaleAccounts();
  });

  test.beforeEach(() => {
    email = `e2e-api-keys-${randomUUID().slice(0, 8)}@example.com`;
  });

  test.afterEach(async () => {
    await removeAccount(email);
  });

  test("an anonymous visitor is sent to the login page", async ({ page }) => {
    await page.goto("/api-keys");

    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });

  test("an account with no keys sees the empty state and creates a key", async ({
    page,
  }) => {
    const account = await seedAccount({ email });
    await signIn(page, email);

    await page.goto("/api-keys");
    await expect(page.getByText("Ключей пока нет")).toBeVisible();
    await page.getByRole("button", { name: "Создать первый ключ" }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Название").fill("E2E ключ");
    await dialog.getByLabel("Пароль от аккаунта").fill(SEED_PASSWORD);
    await dialog.getByRole("button", { name: "Создать ключ" }).click();

    // The secret is on screen once, with the warning beside it.
    await expect(dialog.getByText("Сохраните ключ")).toBeVisible();
    const secretLocator = dialog.getByText(SECRET_REGEX).first();
    await expect(secretLocator).toBeVisible();
    const secret = (await secretLocator.innerText()).trim();
    expect(secret).toMatch(FULL_KEY_REGEX);
    await expect(dialog.getByText("Мы показываем ключ один раз")).toBeVisible();
    expect(await countKeysOf(account.userId)).toBe(1);

    // Closing without a copy asks first; going back keeps the secret.
    await dialog.getByRole("button", { name: "Закрыть" }).first().click();
    await expect(page.getByText("Закрыть, не скопировав ключ?")).toBeVisible();
    await page.getByRole("button", { name: "Вернуться к ключу" }).click();
    await expect(dialog.getByText(SECRET_REGEX).first()).toBeVisible();

    await dialog.getByRole("button", { name: "Я сохранил ключ" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The list now has the key, masked, and the secret is nowhere in the page.
    await expect(page.getByText("E2E ключ").first()).toBeVisible();
    await expect(page.getByText("Активных: 1")).toBeVisible();
    const html = await page.content();
    expect(html).not.toContain(secret);
    expect(html).not.toMatch(FULL_KEY_REGEX);
  });

  test("an account without a subscription sees the subscription step and its link", async ({
    page,
  }) => {
    await seedAccount({ email, hasSubscription: false });
    await signIn(page, email);

    await page.goto("/api-keys");

    await expect(page.getByText("Оформите подписку").first()).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Оформить подписку" })
    ).toHaveAttribute("href", "/manage-subscription");
  });

  test("a wrong password keeps the form open with the reason and creates nothing", async ({
    page,
  }) => {
    const account = await seedAccount({ email });
    await signIn(page, email);

    await page.goto("/api-keys");
    await page.getByRole("button", { name: "Создать первый ключ" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Название").fill("E2E ключ");
    await dialog.getByLabel("Пароль от аккаунта").fill("WrongPassword123!");
    await dialog.getByRole("button", { name: "Создать ключ" }).click();

    // The refusal is worded for a wrong password, and the password is gone.
    await expect(
      dialog.getByRole("alert").filter({ hasText: WRONG_PASSWORD_TEXT })
    ).toHaveText(WRONG_PASSWORD_TEXT);
    await expect(dialog.getByLabel("Пароль от аккаунта")).toHaveValue("");
    await expect(dialog.getByText("Сохраните ключ")).toHaveCount(0);
    expect(await countKeysOf(account.userId)).toBe(0);
  });

  test("a key can be revoked with the button of its own row on a wide screen", async ({
    page,
  }) => {
    const account = await seedAccount({ email });
    await seedKey(account.userId, OLD_KEY_NAME);
    await seedKey(account.userId, "E2E другой");
    await signIn(page, email);

    await page.goto("/api-keys");
    const row = page.getByRole("listitem").filter({ hasText: OLD_KEY_NAME });
    await row
      .getByRole("button", { name: `Отозвать ключ «${OLD_KEY_NAME}»` })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Отозвать", exact: true })
      .click();

    await expect(
      page.getByText(`Ключ «${OLD_KEY_NAME}» отозван`)
    ).toBeVisible();
    // The other key is untouched.
    await expect(page.getByText("Активных: 1")).toBeVisible();
  });

  test("a key can be revoked from the menu of its row on a phone", async ({
    page,
  }) => {
    const account = await seedAccount({ email });
    await seedKey(account.userId, OLD_KEY_NAME);
    await signIn(page, email);
    await page.setViewportSize(PHONE_VIEWPORT);

    await page.goto("/api-keys");
    await page
      .getByRole("button", { name: `Действия с ключом «${OLD_KEY_NAME}»` })
      .click();
    await page.getByRole("menuitem", { name: "Отозвать", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Отозвать", exact: true })
      .click();

    await expect(
      page.getByText(`Ключ «${OLD_KEY_NAME}» отозван`)
    ).toBeVisible();
    await expect(page.getByText("Активных: 0")).toBeVisible();
  });

  test("the usage table filters rows by API and chats", async ({ page }) => {
    const account = await seedAccount({ email });
    await seedKey(account.userId, OLD_KEY_NAME);
    const keyId = await findKeyId(account.userId);
    await seedUsageDebit({
      userId: account.userId,
      description: "E2E chat row",
    });
    await seedUsageDebit({
      userId: account.userId,
      description: "E2E api row",
      apiKeyId: keyId,
    });
    await signIn(page, email);

    await page.goto("/subscription/usage");
    const table = page.locator("table");
    await expect(table.getByText(`API \u00b7 ${OLD_KEY_NAME}`)).toBeVisible();
    await expect(table.getByText("E2E chat row")).toBeVisible();

    await page.getByRole("radio", { name: "API", exact: true }).check({
      force: true,
    });
    await expect(table.getByText(`API \u00b7 ${OLD_KEY_NAME}`)).toBeVisible();
    await expect(table.getByText("E2E chat row")).toBeHidden();

    await page.getByRole("radio", { name: "Чаты", exact: true }).check({
      force: true,
    });
    await expect(table.getByText("E2E chat row")).toBeVisible();
    await expect(table.getByText(`API \u00b7 ${OLD_KEY_NAME}`)).toBeHidden();
  });

  test("an unverified email sees the gate instead of the form", async ({
    page,
  }) => {
    await seedAccount({ email, isEmailVerified: false });
    await signIn(page, email);

    await page.goto("/api-keys");

    await expect(page).toHaveURL(API_KEYS_URL_REGEX);
    await expect(page.getByText("Ключей пока нет")).toHaveCount(0);
    await expect(page.getByText("подтвердите email").first()).toBeVisible();
  });

  test("the balance page carries the API card that links to the keys", async ({
    page,
  }) => {
    await seedAccount({ email });
    await signIn(page, email);

    await page.goto("/subscription");
    await page.getByRole("link", { name: KEY_LINK_REGEX }).first().click();

    await expect(page).toHaveURL(API_KEYS_URL_REGEX);
  });

  test("the docs page shows the base URL and the model table for a flagged account", async ({
    page,
  }) => {
    await seedAccount({ email });
    await signIn(page, email);

    await page.goto("/api-keys/docs");

    await expect(
      page.getByRole("heading", { name: "Подключение" })
    ).toBeVisible();
    // The base URL as the keys page shows it: the same address ends in /v1.
    await expect(page.getByText(BASE_URL_REGEX).first()).toBeVisible();
    await expect(page.getByText(CURSOR_URL_REGEX).first()).toBeVisible();
    // The gateway catalog is live: either a model row with a copy button of its
    // own or the note that prices are unavailable, exactly one of the two.
    const modelCopyButtons = page.getByRole("button", {
      name: COPY_MODEL_ID_REGEX,
    });
    const unavailableNote = page.getByText(PRICES_UNAVAILABLE_TEXT);
    await expect(modelCopyButtons.first().or(unavailableNote)).toBeVisible();
    const hasModels = (await modelCopyButtons.count()) > 0;
    expect(hasModels).not.toBe(await unavailableNote.isVisible());
  });

  test("the docs page sends an anonymous visitor to the login page", async ({
    page,
  }) => {
    await page.goto("/api-keys/docs");

    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });
});
