import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { encryptOverrides } from "flags";
import { paymentIntent, quizResponse } from "@/server/db/schema";
import {
  PLAN_CODE_PREFIX,
  removeAccount,
  seedAccount,
  seedSubscription,
  signIn,
  sweepStaleLeftovers,
  textOf,
  withDatabase,
} from "./helpers/billing-seed";

const LOGIN_URL_REGEX = /\/login/;
const PURCHASE_URL_REGEX = /\/manage-subscription$/;
const ACCOUNT_SUBSCRIPTION_URL_REGEX = /\/account\/subscription$/;
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1280, height: 860 };

/** Turns API keys on for this browser. */
const enableFlags = async (page: Page): Promise<void> => {
  const value = await encryptOverrides(
    { isApiKeysEnabled: true },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    .addCookies([{ name: FLAG_COOKIE_NAME, value, url: page.url() }]);
};

const seedQuizAnswers = async (userId: string): Promise<void> => {
  await withDatabase(async (db) => {
    await db
      .insert(quizResponse)
      .values({ userId, quizKey: "onboarding", answers: {} });
  });
};

/** A top-up of 500 ₽ the server knows about and nobody has credited. */
const seedPendingTopup = async (
  userId: string
): Promise<{ intentId: string; expiresAt: string }> => {
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const intentId = await withDatabase(async (db) => {
    const [intent] = await db
      .insert(paymentIntent)
      .values({
        sessionId: randomUUID(),
        userId,
        kind: "topup",
        currencyCode: "RUB",
        amount: 50_000,
        status: "pending",
        expiresAt,
      })
      .returning({ id: paymentIntent.id });

    return intent.id;
  });

  return { intentId, expiresAt: expiresAt.toISOString() };
};

const openAccount = async (page: Page, email: string): Promise<void> => {
  await signIn(page, email);
  await enableFlags(page);
  await page.goto("/account");
  await expect(page.getByRole("navigation")).toBeVisible();
};

const sectionLink = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("link", { name });

const topUpButtons = (page: Page) =>
  page.getByRole("button", { name: "Пополнить", exact: true });

test.describe("Account home", () => {
  let email = "";
  let planCode = "";

  test.beforeAll(async () => {
    await sweepStaleLeftovers();
  });

  test.beforeEach(async ({ page }) => {
    const runToken = randomUUID().slice(0, 8);
    email = `e2e-billing-acct-${runToken}@example.com`;
    planCode = `${PLAN_CODE_PREFIX}${runToken}`;
    await page.setViewportSize(PHONE);
  });

  test.afterEach(async () => {
    await removeAccount(email, planCode);
  });

  test("an unconfirmed top-up is said, can be repeated and hidden", async ({
    page,
  }) => {
    // Two page loads, each with about 10 s of status checks.
    test.slow();
    const { userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 5000,
    });
    const { intentId, expiresAt } = await seedPendingTopup(userId);
    await signIn(page, email);
    await page.evaluate(
      (entry) => {
        localStorage.setItem("topup_intent_id", entry.intentId);
        localStorage.setItem("topup_intent_expires_at", entry.expiresAt);
        localStorage.setItem("topup_intent_amount", "500");
      },
      { intentId, expiresAt }
    );
    let checks = 0;
    page.on("response", (response) => {
      if (response.url().includes(intentId)) {
        checks += 1;
      }
    });
    await page.goto("/account");

    const card = page.getByRole("heading", {
      name: "Оплата 500 ₽ пока не подтверждена",
    });
    await expect(card).toBeVisible({ timeout: 40_000 });

    await page.getByRole("button", { name: "Повторить" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("button", { name: "Перейти к оплате · 500 ₽" })
    ).toBeVisible();
    await expect(card).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(topUpButtons(page)).toBeFocused();
    // Closing asks about the payment again, and the card returns.
    await expect(card).toBeVisible();

    await page.getByRole("button", { name: "Скрыть" }).click();
    await expect(card).toHaveCount(0);
    await expect(topUpButtons(page)).toBeFocused();

    checks = 0;
    await page.reload();
    // All the checks of a load, after which the card would have shown.
    await expect.poll(() => checks, { timeout: 40_000 }).toBe(5);
    await expect(card).toHaveCount(0);
  });

  test("a subscriber sees both pools, the sections and one top-up button", async ({
    page,
  }) => {
    const { userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 52_880,
      topupPoolMinor: 90_989,
    });
    await seedSubscription(userId, planCode);
    await seedQuizAnswers(userId);
    await openAccount(page, email);

    const body = await textOf(page, "body");
    expect(body).toContain("1 438");
    expect(body).toContain("подписка, сгорит 15 марта");
    expect(body).toContain("528,80 ₽");
    expect(body).toContain("бонусы без срока, пополнения 180 дней");
    expect(body).toContain("909,89 ₽");
    expect(body).toContain("продлится 15 марта");
    expect(body).not.toContain("Можно получить ещё");
    await expect(sectionLink(page, "Расходы")).toHaveAttribute(
      "href",
      "/account/spending"
    );
    await expect(sectionLink(page, "Подписка")).toHaveAttribute(
      "href",
      "/account/subscription"
    );
    await expect(sectionLink(page, "API-ключи")).toContainText("после оплат");
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(sectionLink(page, "Помощь")).toHaveAttribute(
      "href",
      "/legal/support"
    );

    await expect(topUpButtons(page)).toHaveCount(1);
    await topUpButtons(page).click();
    await expect(page.getByRole("dialog")).toContainText("Пополнить баланс");
  });

  test("a cancelled subscription says until when and offers to resume", async ({
    page,
  }) => {
    const { userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 52_880,
      topupPoolMinor: 90_989,
    });
    await seedSubscription(userId, planCode, { cancelAtPeriodEnd: true });
    await openAccount(page, email);

    const body = await textOf(page, "body");
    expect(body).toContain("Подписка отменена · доступ до 15 марта 2030 г.");
    expect(body).toContain("Дополнительные 909,89 ₽ останутся на балансе.");
    expect(body).toContain("доступ до 15 марта");
    await page.getByRole("link", { name: "Возобновить" }).click();
    await expect(page).toHaveURL(ACCOUNT_SUBSCRIPTION_URL_REGEX);
  });

  test("a failed payment leads, and the top-up button steps back", async ({
    page,
  }) => {
    const { userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 90_989,
    });
    await seedSubscription(userId, planCode, { status: "past_due" });
    await openAccount(page, email);

    const block = page.getByRole("region", { name: "Платёж не прошёл" });
    await expect(block).toContainText("Не удалось списать 990");
    await expect(block).toContainText("Карта заканчивается на 4242.");
    await expect(sectionLink(page, "Подписка")).toContainText(
      "платёж не прошёл"
    );
    await expect(topUpButtons(page)).toHaveCount(1);
    await block.getByRole("link", { name: "Оплатить другой картой" }).click();
    await expect(page).toHaveURL(PURCHASE_URL_REGEX);
  });

  test("a user without a subscription sees one pool", async ({ page }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 25_075,
    });
    await openAccount(page, email);

    const body = await textOf(page, "body");
    expect(body).toContain("бонусы без срока, пополнения 180 дней");
    expect(body).not.toContain("подписка, сгорит");
    await expect(sectionLink(page, "Подписка")).toContainText("не подключена");
    await expect(sectionLink(page, "Подписка")).toHaveAttribute(
      "href",
      "/account/subscription"
    );
  });

  test("a zero balance shows zero and an empty bar", async ({ page }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 0,
    });
    await openAccount(page, email);

    await expect(page.getByRole("main").getByTestId("pool-bar")).toBeVisible();
    await expect(
      page.getByRole("main").getByTestId("pool-bar").locator("span")
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("main")
        .getByText("Сообщения, поиск и генерация недоступны.")
    ).toBeVisible();
  });

  test("an API debt shows the minus and no bar", async ({ page }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: -12_550,
    });
    await openAccount(page, email);

    const body = await textOf(page, "body");
    expect(body).toContain("−125");
    expect(body).toContain("Долг по API: 125,50 ₽.");
    expect(body).toContain("Сообщения, поиск и генерация недоступны.");
    await expect(page.getByRole("main").getByTestId("pool-bar")).toHaveCount(0);
  });

  test("a new user is offered the bonuses", async ({ page }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 5000,
      isEmailVerified: false,
    });
    await openAccount(page, email);

    const body = await textOf(page, "body");
    expect(body).toContain("Можно получить ещё 150 ₽");
    expect(body).toContain("+100 ₽");
    expect(body).toContain("Откроется после почты");
    await expect(
      page.getByRole("button", { name: "Подтвердить почту" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Пройти короткий опрос" })
    ).toHaveCount(0);
  });

  test("a verified user can open the quiz", async ({ page }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 5000,
    });
    await openAccount(page, email);

    await page.getByRole("button", { name: "Пройти короткий опрос" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("a withheld account is promised nothing", async ({ page }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 0,
      isEmailVerified: false,
      signupBonusWithheldReason: "device",
    });
    await openAccount(page, email);

    const body = await textOf(page, "body");
    expect(body).toContain("Бонусы для новых пользователей недоступны");
    expect(body).not.toContain("+100 ₽");
    expect(body).not.toContain("Можно получить ещё");
    expect(body).not.toContain("Пройти короткий опрос");
  });

  for (const { name, isTester, isSubscriber, minimum } of [
    { name: "a subscriber", isTester: false, isSubscriber: true, minimum: 500 },
    {
      name: "a user without a subscription",
      isTester: false,
      isSubscriber: false,
      minimum: 500,
    },
    { name: "a tester", isTester: true, isSubscriber: true, minimum: 1 },
  ]) {
    test(`${name} is offered a top-up from ${minimum} ₽`, async ({ page }) => {
      const { userId } = await seedAccount({
        email,
        subscriptionPoolMinor: 0,
        topupPoolMinor: 25_075,
        isTester,
      });
      if (isSubscriber) {
        await seedSubscription(userId, planCode);
      }
      await openAccount(page, email);

      await topUpButtons(page).click();

      await expect(page.getByText(`₽ · от ${minimum} до`)).toBeVisible();
    });
  }

  test("a balance not in RUB has no top-up button", async ({ page }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 5000,
      currencyCode: "XTS",
    });
    await openAccount(page, email);

    await expect(topUpButtons(page)).toHaveCount(0);
  });

  test("the column is beside the content on a desktop only", async ({
    page,
  }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 5000,
    });
    await openAccount(page, email);

    const heading = page.getByRole("heading", { name: "Аккаунт" });
    const backToChat = page.getByRole("link", { name: "Назад в чат" });
    const desktopBack = page.getByRole("link", { name: "В чат", exact: true });
    await expect(heading).toBeVisible();
    await expect(backToChat).toBeVisible();
    await expect(desktopBack).toBeHidden();
    await expect(
      page.getByRole("main").getByTestId("account-content")
    ).toBeHidden();

    await page.setViewportSize(DESKTOP);

    await expect(desktopBack).toBeVisible();
    await expect(backToChat).toBeHidden();
    await expect(
      page.getByRole("main").getByTestId("account-content")
    ).toBeAttached();
    await expect(page.getByRole("navigation")).toBeVisible();
    await expect(topUpButtons(page)).toHaveCount(1);
  });

  test("a signed-out visitor is sent to the login page", async ({ page }) => {
    await page.goto("/account");

    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });
});
