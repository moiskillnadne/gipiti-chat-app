import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { and, eq, inArray, like, lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { encryptOverrides } from "flags";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import {
  balance,
  chat,
  currency,
  subscription,
  subscriptionPrice,
  transaction,
  user,
  userSubscription,
} from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const LOGIN_URL_REGEX = /\/login/;
const SUBSCRIPTION_URL_REGEX = /\/subscription$/;
const SEED_PASSWORD = "TestPassword123!";
const PLAN_CODE_PREFIX = "e2e_billing_";
const STALE_AFTER_MS = 60 * 60 * 1000;
const SECOND_CURRENCY_CODE = "XTS";
const NBSP_REGEX = /\u00A0/g;
const HERO_TOTAL_REGEX = /1 751\s*,25\s*₽/;
const TOPUP_POOL_REGEX = /250,75\s*₽/;

const V1_BALANCE_PATH = "/api/v1/me/billing/balance";
const V1_TRANSACTIONS_PATH = "/api/v1/me/billing/transactions";
const LEGACY_USAGE_PATH = "/api/usage";
const LEGACY_TRANSACTIONS_PATH = "/api/transactions";

// Amounts in kopecks, chosen so a wrong unit or sign shows in the text.
const SUBSCRIPTION_POOL_MINOR = 150_050;
const TOPUP_POOL_MINOR = 25_075;
const PLAN_PRICE_MINOR = 99_000;
const TOPUP_CHARGE_MINOR = 50_000;
const NEXT_BILLING_DATE = new Date("2030-03-15T09:30:00.000Z");

const PAGE_SIZE = 20;
const SEEDED_TRANSACTION_COUNT = 45;

type RecordedRequest = { method: string; pathname: string; search: string };

type SeededAccount = { userId: string; email: string };

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed billing data");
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

/**
 * What a killed run left behind: plans and accounts of this spec that are over
 * an hour old. Younger ones belong to tests running on other workers.
 */
async function sweepStaleLeftovers(): Promise<void> {
  await withDatabase(async (db) => {
    const staleBefore = new Date(Date.now() - STALE_AFTER_MS);
    await db
      .delete(user)
      .where(
        and(like(user.email, "e2e-billing-%"), lt(user.createdAt, staleBefore))
      );
    const stalePlans = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(
        and(
          like(subscription.code, `${PLAN_CODE_PREFIX}%`),
          lt(subscription.createdAt, staleBefore)
        )
      );
    const stalePlanIds = stalePlans.map(({ id }) => id);
    if (stalePlanIds.length === 0) {
      return;
    }
    await db
      .delete(userSubscription)
      .where(inArray(userSubscription.subscriptionId, stalePlanIds));
    await db.delete(subscription).where(inArray(subscription.id, stalePlanIds));
  });
}

/** A verified account of its own, with a RUB balance of the given pools. */
async function seedAccount({
  email,
  subscriptionPoolMinor,
  topupPoolMinor,
  isTester = false,
  currencyCode = "RUB",
}: {
  email: string;
  subscriptionPoolMinor: number;
  topupPoolMinor: number;
  isTester?: boolean;
  currencyCode?: string;
}): Promise<SeededAccount> {
  return await withDatabase(async (db) => {
    // The dictionary row may not exist in a fresh database.
    await db
      .insert(currency)
      .values({ code: "RUB", name: "Russian ruble", symbol: "₽" })
      .onConflictDoNothing();
    // A second dictionary row, added once and left (nothing else uses the code).
    await db
      .insert(currency)
      .values({
        code: SECOND_CURRENCY_CODE,
        name: "Test currency",
        symbol: "¤",
      })
      .onConflictDoNothing();
    const [account] = await db
      .insert(user)
      .values({
        email,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: true,
        isTester,
      })
      .returning({ id: user.id });
    await db.insert(balance).values({
      userId: account.id,
      currencyCode,
      subscriptionAmount: subscriptionPoolMinor,
      topupAmount: topupPoolMinor,
    });

    return { userId: account.id, email };
  });
}

type SubscriptionSeed = {
  status?: "active" | "past_due";
  cancelAtPeriodEnd?: boolean;
  currencyCode?: string;
};

/**
 * A monthly plan of the catalogue and the user's subscription to it. The plan
 * is inactive in the catalogue, so a run that is killed leaves nothing on the
 * pricing pages (`getLatestSubscription` and `priceForCurrency` do not look at
 * `Subscription.isActive`; the price row stays active, which they do check).
 */
async function seedSubscription(
  userId: string,
  planCode: string,
  {
    status = "active",
    cancelAtPeriodEnd = false,
    currencyCode = "RUB",
  }: SubscriptionSeed = {}
): Promise<void> {
  await withDatabase(async (db) => {
    const [plan] = await db
      .insert(subscription)
      .values({
        code: planCode,
        displayName: "E2E План",
        billingPeriod: "monthly",
        isActive: false,
      })
      .returning({ id: subscription.id });
    await db.insert(subscriptionPrice).values({
      subscriptionId: plan.id,
      currencyCode,
      price: PLAN_PRICE_MINOR,
    });
    await db.insert(userSubscription).values({
      userId,
      subscriptionId: plan.id,
      currencyCode,
      status,
      cancelAtPeriodEnd,
      cancelledAt: cancelAtPeriodEnd ? new Date() : null,
      currentPeriodStart: new Date("2030-02-15T09:30:00.000Z"),
      currentPeriodEnd: NEXT_BILLING_DATE,
      nextBillingDate: NEXT_BILLING_DATE,
      cardMask: "Visa ****4242",
    });
  });
}

/** A tester's renewal: at the plan price, with no card and no plan code in its metadata. */
async function seedCardlessRenewal(userId: string): Promise<void> {
  await withDatabase(async (db) => {
    await db.insert(transaction).values({
      userId,
      type: "subscription_renewal",
      currencyCode: "RUB",
      pool: "subscription",
      amount: PLAN_PRICE_MINOR,
      subscriptionBalanceAfter: PLAN_PRICE_MINOR,
      topupBalanceAfter: TOPUP_POOL_MINOR,
      description: "E2E cardless renewal",
      createdAt: new Date(Date.now() - 2 * 60_000),
    });
  });
}

/** Two chats with usage debits, and the card charges of the manage page. */
async function seedSpendAndCharges(
  userId: string,
  planCode: string
): Promise<void> {
  await withDatabase(async (db) => {
    const now = Date.now();
    const minutesAgo = (minutes: number): Date =>
      new Date(now - minutes * 60_000);
    const [chatA, chatB] = await db
      .insert(chat)
      .values([
        { title: "E2E чат А", userId, createdAt: minutesAgo(60) },
        { title: "E2E чат Б", userId, createdAt: minutesAgo(50) },
      ])
      .returning({ id: chat.id });
    const base = {
      userId,
      currencyCode: "RUB",
      pool: "subscription" as const,
      subscriptionBalanceAfter: SUBSCRIPTION_POOL_MINOR,
      topupBalanceAfter: TOPUP_POOL_MINOR,
    };
    await db.insert(transaction).values([
      {
        ...base,
        type: "usage_debit",
        amount: -1234,
        chatId: chatA.id,
        modelId: "e2e-model",
        createdAt: minutesAgo(20),
      },
      {
        ...base,
        type: "usage_debit",
        amount: -500,
        chatId: chatA.id,
        modelId: "e2e-model",
        createdAt: minutesAgo(19),
      },
      {
        ...base,
        type: "usage_debit",
        amount: -3000,
        chatId: chatB.id,
        modelId: "e2e-model",
        createdAt: minutesAgo(10),
      },
      // The card charges: a purchase of the plan and a top-up.
      {
        ...base,
        type: "subscription_purchase",
        amount: PLAN_PRICE_MINOR,
        subscriptionBalanceAfter: PLAN_PRICE_MINOR,
        metadata: { subscriptionCode: planCode },
        createdAt: minutesAgo(40),
      },
      {
        ...base,
        type: "topup_purchase",
        pool: "topup" as const,
        amount: TOPUP_CHARGE_MINOR,
        referenceType: "payment_intent",
        referenceId: randomUUID(),
        createdAt: minutesAgo(30),
      },
      // A renewal at zero, as a subscription ending writes it: not a charge.
      {
        ...base,
        type: "subscription_renewal",
        amount: 0,
        subscriptionBalanceAfter: 0,
        description: "E2E zero renewal",
        createdAt: minutesAgo(5),
      },
    ]);
  });
}

/** Numbered transactions, number 1 the newest, one second apart. */
async function seedNumberedTransactions(userId: string): Promise<void> {
  await withDatabase(async (db) => {
    const newestTime = Date.now();
    await db.insert(transaction).values(
      Array.from({ length: SEEDED_TRANSACTION_COUNT }, (_, index) => ({
        userId,
        type: "usage_debit" as const,
        currencyCode: "RUB",
        pool: "topup" as const,
        // Number 1 costs 10,01 ₽, number 2 costs 10,02 ₽, and so on.
        amount: -(1000 + index + 1),
        subscriptionBalanceAfter: 0,
        topupBalanceAfter: TOPUP_POOL_MINOR,
        description: `E2E tx ${String(index + 1).padStart(2, "0")}`,
        createdAt: new Date(newestTime - index * 1000),
      }))
    );
  });
}

/** The account goes with its balance, chats and transactions (cascade); the plan is removed after. */
async function removeAccount(email: string, planCode: string): Promise<void> {
  await withDatabase(async (db) => {
    await db.delete(user).where(eq(user.email, email));
    await db.delete(subscription).where(eq(subscription.code, planCode));
  });
}

const recordRequests = (page: Page): RecordedRequest[] => {
  const recorded: RecordedRequest[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    recorded.push({
      method: request.method(),
      pathname: url.pathname,
      search: url.search,
    });
  });
  return recorded;
};

/** Sets the top-up flag for this browser, as the local setup does with its override cookie. */
const setTopupFlag = async (page: Page, isEnabled: boolean): Promise<void> => {
  const value = await encryptOverrides(
    { isTopupEnabled: isEnabled },
    process.env.FLAGS_SECRET
  );
  await page.context().addCookies([
    {
      name: "vercel-flag-overrides",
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
};

/** The visible text of a locator with the non-breaking spaces of ru-RU turned to plain ones. */
const textOf = async (page: Page, selector: string): Promise<string> =>
  ((await page.locator(selector).first().innerText()) ?? "").replace(
    NBSP_REGEX,
    " "
  );

const pageNumbers = async (page: Page): Promise<string[]> => {
  const titles = await page.locator("tbody tr td:nth-child(4)").allInnerTexts();
  return titles.map((title) => title.replace("E2E tx ", ""));
};

const numbersOf = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, index) =>
    String(from + index).padStart(2, "0")
  );

test.describe("Billing pages on /api/v1", () => {
  let email = "";
  let planCode = "";
  let account: SeededAccount;

  test.beforeAll(async () => {
    await sweepStaleLeftovers();
  });

  test.beforeEach(() => {
    const runToken = randomUUID().slice(0, 8);
    email = `e2e-billing-${runToken}@example.com`;
    planCode = `${PLAN_CODE_PREFIX}${runToken}`;
  });

  test.afterEach(async () => {
    await removeAccount(email, planCode);
  });

  test("the balance page of a subscriber shows the pools, the plan and the spend per chat", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: SUBSCRIPTION_POOL_MINOR,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await seedSubscription(account.userId, planCode);
    await seedSpendAndCharges(account.userId, planCode);
    await signIn(page, email);

    await page.goto("/subscription");

    const body = await textOf(page, "main");
    // The hero: the total 1 751,25 ₽, and the two pools.
    expect(body).toMatch(HERO_TOTAL_REGEX);
    // formatCurrency drops a trailing zero of the fraction, as it always did.
    expect(body).toContain("1 500,5 ₽");
    expect(body).toContain("250,75 ₽");
    // The plan card: name, price with its period suffix, the next payment, the card.
    expect(body).toContain("E2E План");
    expect(body).toContain("ежемесячно");
    expect(body).toContain("990 ₽/мес");
    expect(body).toContain("15 марта 2030 г.");
    expect(body).toContain("12:30 МСК");
    expect(body).toContain("Visa ****4242");
    // Spend per chat: 12,34 + 5 = 17,34 and 30; the last seven days: 47,34.
    expect(body).toContain("E2E чат А");
    expect(body).toContain("−17,34 ₽");
    expect(body).toContain("E2E чат Б");
    expect(body).toContain("−30 ₽");
    expect(body).toContain("e2e-model · 2 сообщения");
    expect(body).toContain("−47,34 ₽");
  });

  test("the manage page shows the plan, the card and only the real card charges", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: SUBSCRIPTION_POOL_MINOR,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await seedSubscription(account.userId, planCode);
    await seedSpendAndCharges(account.userId, planCode);
    await signIn(page, email);

    await page.goto("/subscription/manage");

    const body = await textOf(page, "main");
    expect(body).toContain("E2E План");
    expect(body).toContain("990 ₽/мес");
    expect(body).toContain("Visa ****4242");
    expect(body).toContain("15 марта 2030 г.");
    // The plan purchase and the top-up are listed; the zero renewal is not.
    expect(body).toContain("Подписка E2E План");
    expect(body).toContain("Пополнение баланса");
    expect(body).toContain("500 ₽");
    const paymentTitles = body.match(/Подписка E2E План|Пополнение баланса/g);
    expect(paymentTitles).toHaveLength(2);
  });

  test("a user who never subscribed sees the free state and no manage page", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await signIn(page, email);
    // The flag may default to on in a local environment: pin it off here.
    await setTopupFlag(page, false);

    await page.goto("/subscription");
    const body = await textOf(page, "main");
    expect(body).toContain("бесплатный режим");
    expect(body).toContain("Подписаться");
    expect(body).toMatch(TOPUP_POOL_REGEX);
    expect(body).not.toContain("Следующий платёж");
    // With the flag off, neither the button nor the copy offers a top-up.
    expect(body).toContain("Тратьте остаток баланса или оформите подписку");
    await expect(
      page.getByRole("button", { name: "Пополнить баланс" })
    ).toHaveCount(0);

    // Nothing to manage: the manage page sends the user back to the balance.
    await page.goto("/subscription/manage");
    await expect(page).toHaveURL(SUBSCRIPTION_URL_REGEX);
  });

  test("the usage table pages by cursor, without legacy calls", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await seedNumberedTransactions(account.userId);
    await signIn(page, email);
    const requests = recordRequests(page);
    const nextButton = page.getByRole("button", { name: "Следующая страница" });
    const previousButton = page.getByRole("button", {
      name: "Предыдущая страница",
    });

    await page.goto("/subscription/usage");

    // The summary: the balance, 250,75 ₽.
    await expect(page.getByText("Текущий баланс")).toBeVisible();
    expect(await textOf(page, "main, body")).toMatch(TOPUP_POOL_REGEX);

    await expect(page.getByText("Показано 1-20 из 45")).toBeVisible();
    expect(await pageNumbers(page)).toEqual(numbersOf(1, PAGE_SIZE));
    // Number 1: a debit of 10,01 ₽, with the typographic minus.
    await expect(page.locator("tbody tr").first()).toContainText("−10,01 ₽");

    await nextButton.click();
    await expect(page.getByText("Показано 21-40 из 45")).toBeVisible();
    expect(await pageNumbers(page)).toEqual(numbersOf(21, 40));

    await nextButton.click();
    await expect(page.getByText("Показано 41-45 из 45")).toBeVisible();
    expect(await pageNumbers(page)).toEqual(numbersOf(41, 45));
    await expect(nextButton).toBeDisabled();

    await previousButton.click();
    await expect(page.getByText("Показано 21-40 из 45")).toBeVisible();
    expect(await pageNumbers(page)).toEqual(numbersOf(21, 40));

    await previousButton.click();
    await expect(page.getByText("Показано 1-20 из 45")).toBeVisible();
    await expect(previousButton).toBeDisabled();

    const transactionRequests = requests.filter(
      ({ pathname }) => pathname === V1_TRANSACTIONS_PATH
    );
    expect(transactionRequests.length).toBeGreaterThanOrEqual(3);
    expect(
      transactionRequests.some(({ search }) => search.includes("cursor="))
    ).toBe(true);
    expect(requests.some(({ pathname }) => pathname === V1_BALANCE_PATH)).toBe(
      true
    );
    expect(
      requests.filter(
        ({ pathname }) =>
          pathname === LEGACY_TRANSACTIONS_PATH ||
          pathname === LEGACY_USAGE_PATH
      )
    ).toEqual([]);
  });

  test("the spend banner reads the v1 balance, not /api/usage", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await signIn(page, email);
    const requests = recordRequests(page);

    await page.goto("/");

    await expect
      .poll(() => requests.some(({ pathname }) => pathname === V1_BALANCE_PATH))
      .toBe(true);
    expect(
      requests.some(({ pathname }) => pathname === LEGACY_USAGE_PATH)
    ).toBe(false);
  });

  test("a subscriber is offered a top-up with the regular minimum", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: SUBSCRIPTION_POOL_MINOR,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await seedSubscription(account.userId, planCode);
    await signIn(page, email);
    await setTopupFlag(page, true);

    await page.goto("/subscription");
    await page.getByRole("button", { name: "Пополнить баланс" }).click();

    await expect(page.getByText("₽ · от 500 до")).toBeVisible();
  });

  test("an account without a subscription is offered a top-up", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await signIn(page, email);
    await setTopupFlag(page, true);

    await page.goto("/subscription");
    await page.getByRole("button", { name: "Пополнить баланс" }).click();

    await expect(page.getByText("₽ · от 500 до")).toBeVisible();
  });

  test("a cancelled subscription with access left shows the burn-off and no next payment", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: SUBSCRIPTION_POOL_MINOR,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await seedSubscription(account.userId, planCode, {
      cancelAtPeriodEnd: true,
    });
    await signIn(page, email);

    await page.goto("/subscription");
    const body = await textOf(page, "main");
    expect(body).toContain(
      "Подписка отменена · доступ до 15 марта 2030 г. в 12:30 МСК"
    );
    expect(body).toContain(
      "Остаток подписки 1 500,5 ₽ сгорит в эту дату. Дополнительные 250,75 ₽ останутся на балансе."
    );
    expect(body).not.toContain("Следующий платёж");
    expect(body).not.toContain("Следующая попытка");

    await page.goto("/subscription/manage");
    const manageBody = await textOf(page, "main");
    expect(manageBody).toContain(
      "Подписка отменена · доступ до 15 марта 2030 г. в 12:30 МСК"
    );
    await expect(
      page.getByRole("button", { name: "Возобновить подписку" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Возобновить", exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Отменить подписку" })
    ).toHaveCount(0);
  });

  test("a past-due subscription shows the retry date without an amount", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: SUBSCRIPTION_POOL_MINOR,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await seedSubscription(account.userId, planCode, { status: "past_due" });
    await signIn(page, email);

    await page.goto("/subscription");

    const body = await textOf(page, "main");
    expect(body).toContain("Не удалось списать 990 ₽ с карты Visa ****4242");
    const planCard = (
      await page.getByRole("region", { name: "Тариф" }).innerText()
    )
      .replace(NBSP_REGEX, " ")
      // The labels are upper-cased by the page's CSS.
      .toLowerCase();
    expect(planCard).toContain("следующая попытка");
    expect(planCard).toContain("15 марта 2030 г.");
    expect(planCard).toContain("990 ₽/мес");
    expect(planCard).not.toContain(" · 990");
    expect(planCard).not.toContain("следующий платёж");
  });

  test("a tester is offered the lowered minimum and no card-less renewal is listed", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: SUBSCRIPTION_POOL_MINOR,
      topupPoolMinor: TOPUP_POOL_MINOR,
      isTester: true,
    });
    await seedSubscription(account.userId, planCode);
    await seedSpendAndCharges(account.userId, planCode);
    await seedCardlessRenewal(account.userId);
    await signIn(page, email);
    await setTopupFlag(page, true);

    await page.goto("/subscription");
    await page.getByRole("button", { name: "Пополнить баланс" }).click();
    await expect(page.getByText("₽ · от 1 до")).toBeVisible();

    await page.goto("/subscription/manage");
    const body = await textOf(page, "main");
    // The purchase and the top-up only: the renewal with no card is left out.
    const paymentTitles = body.match(/Подписка E2E План|Пополнение баланса/g);
    expect(paymentTitles).toHaveLength(2);
  });

  test("a balance in another currency is offered no top-up", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: SUBSCRIPTION_POOL_MINOR,
      topupPoolMinor: TOPUP_POOL_MINOR,
      currencyCode: SECOND_CURRENCY_CODE,
    });
    await seedSubscription(account.userId, planCode, {
      currencyCode: SECOND_CURRENCY_CODE,
    });
    await signIn(page, email);
    await setTopupFlag(page, true);

    await page.goto("/subscription");

    await expect(
      page.getByRole("link", { name: "Управлять подпиской" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Пополнить баланс" })
    ).toHaveCount(0);
  });

  test("a failed next page shows the error and previous goes back to the rows", async ({
    page,
  }) => {
    account = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: TOPUP_POOL_MINOR,
    });
    await seedNumberedTransactions(account.userId);
    await signIn(page, email);
    const nextButton = page.getByRole("button", { name: "Следующая страница" });
    const previousButton = page.getByRole("button", {
      name: "Предыдущая страница",
    });
    let failCursorReads = false;
    await page.route(
      (url) =>
        url.pathname === V1_TRANSACTIONS_PATH && url.searchParams.has("cursor"),
      async (route) => {
        if (!failCursorReads) {
          await route.fallback();
          return;
        }
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            defined: false,
            code: "INTERNAL_SERVER_ERROR",
            status: 500,
            message: "Internal error",
          }),
        });
      }
    );

    await page.goto("/subscription/usage");
    await nextButton.click();
    await expect(page.getByText("Показано 21-40 из 45")).toBeVisible();

    // Page 3 has not been read yet, so there is nothing cached to show.
    failCursorReads = true;
    await nextButton.click();

    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "На нашей стороне что-то пошло не так" })
    ).toBeVisible();
    await expect(page.getByText("Показано 41-20")).toHaveCount(0);
    await expect(page.getByText("из 0")).toHaveCount(0);

    failCursorReads = false;
    await previousButton.click();
    await expect(page.getByText("Показано 21-40 из 45")).toBeVisible();
    expect(await pageNumbers(page)).toEqual(numbersOf(21, 40));
  });

  test("a signed-out visitor to /subscription is sent to the login page", async ({
    page,
  }) => {
    await page.goto("/subscription");

    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });
});
