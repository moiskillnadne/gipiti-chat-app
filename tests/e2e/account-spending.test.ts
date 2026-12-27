import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { encryptOverrides } from "flags";

import { apiKey, balance, chat, transaction } from "@/server/db/schema";
import {
  NBSP_REGEX,
  PLAN_CODE_PREFIX,
  removeAccount,
  seedAccount,
  signIn,
  sweepStaleLeftovers,
  withDatabase,
} from "./helpers/billing-seed";

const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1280, height: 860 };
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;
const SPENDING_REQUEST = "/api/v1/me/billing/spending";
const MONTH_URL_REGEX = /\?month=/;
const CHAT_HREF_REGEX = /\/chat\//;
const OPERATIONS_URL_REGEX = /\/account\/spending\/operations$/;
const SPENDING_URL_REGEX = /\/account\/spending$/;

const PAY_BUTTON_REGEX = /Перейти к оплате/;
const WIDGET_SCRIPT_URL =
  "https://widget.cloudpayments.ru/bundles/cloudpayments.js";
/** Keeps the callbacks of the payment widget; nothing is charged. */
const FAKE_WIDGET_SCRIPT = `
window.cp = { CloudPayments: function () {
  this.pay = function (scheme, options, callbacks) {
    window.__widgetCallbacks = callbacks;
  };
} };
`;

type FakeWidgetWindow = { __widgetCallbacks?: { onSuccess: () => void } };

const MONTHS = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

/** The clock as Moscow reads it, in the UTC fields of the result. */
const moscowNow = (): Date => new Date(Date.now() + MOSCOW_OFFSET_MS);

const previousMonth = () => {
  const now = moscowNow();
  const first = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)
  );
  const isOtherYear = first.getUTCFullYear() !== now.getUTCFullYear();

  return {
    param: first.toISOString().slice(0, 7),
    title: `${MONTHS[first.getUTCMonth()]}${isOtherYear ? ` ${first.getUTCFullYear()}` : ""}`,
    /** Noon Moscow time of the 22nd of that month. */
    at: new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 22, 9)),
  };
};

const currentMonthTitle = (): string => MONTHS[moscowNow().getUTCMonth()];

type DebitSeed = {
  amountMinor: number;
  at?: Date;
  chatId?: string | null;
  apiKeyId?: string | null;
  modelId?: string | null;
  description?: string | null;
  referenceType?: string;
  type?: "usage_debit" | "topup_purchase" | "welcome";
};

const seedTransactions = async (
  userId: string,
  seeds: DebitSeed[]
): Promise<void> => {
  await withDatabase(async (db) => {
    await db.insert(transaction).values(
      seeds.map(
        ({
          amountMinor,
          at,
          type = "usage_debit",
          referenceType,
          ...rest
        }) => ({
          userId,
          type,
          currencyCode: "RUB",
          pool: "topup" as const,
          amount: type === "usage_debit" ? -amountMinor : amountMinor,
          subscriptionBalanceAfter: 0,
          topupBalanceAfter: 0,
          createdAt: at ?? new Date(),
          referenceType,
          referenceId: referenceType ? randomUUID() : null,
          ...rest,
        })
      )
    );
  });
};

const seedChat = async (userId: string, title: string): Promise<string> =>
  await withDatabase(async (db) => {
    const [row] = await db
      .insert(chat)
      .values({ userId, title, createdAt: new Date() })
      .returning({ id: chat.id });

    return row.id;
  });

const seedKey = async (userId: string, name: string): Promise<string> =>
  await withDatabase(async (db) => {
    const [row] = await db
      .insert(apiKey)
      .values({
        userId,
        name,
        keyHash: randomUUID().replaceAll("-", "").repeat(2),
        keyPrefix: "sk-gipiti-abcd",
        keyLast4: "wxyz",
      })
      .returning({ id: apiKey.id });

    return row.id;
  });

/** Today: a chat, a deleted chat, a key and a deleted key; before: one chat. */
const seedMonths = async (userId: string): Promise<void> => {
  const leaseId = await seedChat(userId, "Договор аренды офиса");
  const planId = await seedChat(userId, "План тренировок");
  const keyId = await seedKey(userId, "Телеграм-бот");

  await seedTransactions(userId, [
    {
      amountMinor: 8620,
      chatId: leaseId,
      modelId: "anthropic/claude-sonnet-5.6",
      description: "Chat completion",
    },
    {
      amountMinor: 9600,
      chatId: planId,
      description: "Image generation",
    },
    { amountMinor: 500, description: "Chat completion" },
    { amountMinor: 796, apiKeyId: keyId },
    { amountMinor: 100, referenceType: "gateway_generation" },
    {
      amountMinor: 22_935,
      at: previousMonth().at,
      chatId: leaseId,
      description: "Video generation",
    },
  ]);
};

const enableFlags = async (
  page: Page,
  isApiKeysEnabled = true
): Promise<void> => {
  const value = await encryptOverrides(
    { isApiKeysEnabled },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    .addCookies([{ name: FLAG_COOKIE_NAME, value, url: page.url() }]);
};

const open = async (
  page: Page,
  email: string,
  path: string,
  isApiKeysEnabled = true
): Promise<void> => {
  await signIn(page, email);
  await enableFlags(page, isApiKeysEnabled);
  await page.goto(path);
};

const contentText = async (page: Page): Promise<string> =>
  (await page.getByTestId("account-content").innerText()).replace(
    NBSP_REGEX,
    " "
  );

const summary = (page: Page) => page.getByTestId("spending-summary");
const month = (page: Page) => page.getByTestId("spending-month");
const previousButton = (page: Page) =>
  page.getByRole("button", { name: "Предыдущий месяц" });
const nextButton = (page: Page) =>
  page.getByRole("button", { name: "Следующий месяц" });
const spendingLink = (page: Page) =>
  page.getByRole("navigation").getByRole("link", { name: "Расходы" });

test.describe("Account spending", () => {
  let email = "";
  let userId = "";

  test.beforeAll(async () => {
    await sweepStaleLeftovers();
  });

  test.beforeEach(async ({ page }) => {
    email = `e2e-billing-spend-${randomUUID().slice(0, 8)}@example.com`;
    ({ userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 100_000,
    }));
    await page.setViewportSize(PHONE);
  });

  test.afterEach(async () => {
    await removeAccount(email, `${PLAN_CODE_PREFIX}none`);
  });

  test("shows the month's total, types and days", async ({ page }) => {
    await seedMonths(userId);
    await open(page, email, "/account/spending");

    await expect(month(page)).toHaveText(currentMonthTitle());
    await expect(summary(page)).toContainText("196");
    await expect(summary(page)).toContainText(",16");
    await expect(summary(page)).toContainText("потрачено с 1 ");
    await expect(summary(page).getByRole("listitem")).toContainText([
      "Картинки",
      "Текст",
      "API",
    ]);

    await expect(page.getByRole("heading", { name: "Сегодня" })).toBeVisible();
    const body = await contentText(page);
    expect(body).toContain("Удалённые чаты");
    expect(body).toContain("API, ключ «Телеграм-бот»");
    expect(body).toContain("API, удалённый ключ");
    expect(body).toContain("1 картинка");
    expect(body).toContain("1 запрос");
    expect(body).toContain("−86,20 ₽");
    await expect(
      page.getByRole("link", { name: "Договор аренды офиса" })
    ).toHaveAttribute("href", CHAT_HREF_REGEX);
    await expect(
      page.getByRole("link", { name: "Удалённые чаты" })
    ).toHaveCount(0);
  });

  test("switches months by the buttons, keeping them in the URL", async ({
    page,
  }) => {
    await seedMonths(userId);
    await open(page, email, "/account/spending");
    const previous = previousMonth();
    await expect(summary(page)).toContainText("196");
    await expect(nextButton(page)).toHaveAttribute("aria-disabled", "true");

    await previousButton(page).click();

    await expect(page).toHaveURL(`/account/spending?month=${previous.param}`);
    await expect(month(page)).toHaveText(previous.title);
    await expect(summary(page)).toContainText("229");
    await expect(summary(page)).toContainText("потрачено за ");
    await expect(previousButton(page)).toHaveAttribute("aria-disabled", "true");

    await page.reload();
    await expect(month(page)).toHaveText(previous.title);
    await expect(summary(page)).toContainText("229");

    await nextButton(page).click();
    await expect(page).toHaveURL(SPENDING_URL_REGEX);
    await expect(summary(page)).toContainText("196");

    await page.goBack();
    await expect(page).toHaveURL(MONTH_URL_REGEX);
    await expect(month(page)).toHaveText(previous.title);
  });

  test("falls back to the current month for a bad value", async ({ page }) => {
    await seedMonths(userId);
    await open(page, email, "/account/spending?month=2099-01");

    await expect(month(page)).toHaveText(currentMonthTitle());
    await expect(summary(page)).toContainText("196");
  });

  test("filters the days by where the money went", async ({ page }) => {
    await seedMonths(userId);
    await open(page, email, "/account/spending");
    await expect(page.getByText("Договор аренды офиса")).toBeVisible();

    await page.getByText("API", { exact: true }).last().click();
    await expect(page.getByRole("radio", { name: "API" })).toBeChecked();
    await expect(page.getByText("API, удалённый ключ")).toBeVisible();
    await expect(page.getByText("Договор аренды офиса")).toHaveCount(0);

    await page.getByText("Чаты", { exact: true }).click();
    await expect(page.getByText("Договор аренды офиса")).toBeVisible();
    await expect(page.getByText("API, удалённый ключ")).toHaveCount(0);

    await previousButton(page).click();
    await page.getByText("API", { exact: true }).last().click();
    await expect(
      page.getByText("Через API списаний за этот месяц нет")
    ).toBeVisible();
  });

  test("has no filter without API keys", async ({ page }) => {
    await seedMonths(userId);
    await open(page, email, "/account/spending", false);

    await expect(page.getByText("Договор аренды офиса")).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(0);
  });

  test("stays calm about a month without spend", async ({ page }) => {
    await open(page, email, "/account/spending");

    await expect(
      page.getByText("В этом месяце расходов пока нет")
    ).toBeVisible();
    await expect(summary(page)).toHaveCount(0);
    await expect(previousButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(
      page.getByRole("link", { name: "Все операции" })
    ).toBeVisible();
  });

  test("keeps the total when the days fail, and retries", async ({ page }) => {
    await seedMonths(userId);
    let shouldFail = true;
    await page.route(`**${SPENDING_REQUEST}/days**`, (route) =>
      shouldFail ? route.abort() : route.continue()
    );
    await open(page, email, "/account/spending");

    const alert = page
      .getByRole("alert")
      .filter({ hasText: "Не удалось загрузить расходы по дням" });
    await expect(alert).toBeVisible();
    await expect(summary(page)).toContainText("196");

    shouldFail = false;
    await alert.getByRole("button", { name: "Повторить" }).click();
    await expect(page.getByText("Договор аренды офиса")).toBeVisible();
    await expect(alert).toHaveCount(0);
  });

  test("shows ten days at first and says when some are left out", async ({
    page,
  }) => {
    await seedMonths(userId);
    const days = Array.from({ length: 12 }, (_, index) => ({
      date: `${previousMonth().param}-${String(28 - index).padStart(2, "0")}`,
      items: [
        {
          kind: "chat",
          id: null,
          title: null,
          modelName: null,
          amount: { amountMinor: 100, currencyCode: "RUB" },
          counts: {
            messages: 1,
            images: 0,
            videos: 0,
            searches: 0,
            requests: 0,
          },
          lastAt: new Date().toISOString(),
        },
      ],
    }));
    await page.route(`**${SPENDING_REQUEST}/days**`, (route) =>
      route.fulfill({
        json: { month: previousMonth().param, days, isTruncated: true },
      })
    );
    await open(page, email, `/account/spending?month=${previousMonth().param}`);

    await expect(page.getByText("Удалённые чаты")).toHaveCount(10);
    await expect(page.getByText("поместились не все")).toBeVisible();
    await page.getByRole("button", { name: "Показать ещё" }).click();
    await expect(page.getByText("Удалённые чаты")).toHaveCount(12);
  });

  test("a phone's account home asks nothing about spending", async ({
    page,
  }) => {
    await seedMonths(userId);
    await signIn(page, email);
    await enableFlags(page);
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes(SPENDING_REQUEST)) {
        requests.push(request.url());
      }
    });

    await page.goto("/account");
    await expect(spendingLink(page)).toBeVisible();
    await page.waitForLoadState("networkidle");

    expect(requests).toEqual([]);
    await expect(spendingLink(page)).not.toHaveAttribute("aria-current");
    await expect(spendingLink(page)).toContainText("196 ₽ в ");
    await spendingLink(page).click();
    await expect(page).toHaveURL(SPENDING_URL_REGEX);
    await expect(summary(page)).toContainText("196");
  });

  test("a desktop's account home shows the section beside the list", async ({
    page,
  }) => {
    await seedMonths(userId);
    await page.setViewportSize(DESKTOP);
    await open(page, email, "/account");

    await expect(summary(page)).toContainText("196");
    await expect(spendingLink(page)).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(spendingLink(page)).toContainText("196 ₽");

    await previousButton(page).click();
    await expect(page).toHaveURL(`/account?month=${previousMonth().param}`);
    await expect(summary(page)).toContainText("229");
    await page.goBack();
    await expect(summary(page)).toContainText("196");
  });

  test("reads the operations again after a top-up made beside them", async ({
    page,
  }) => {
    const intentId = randomUUID();
    const rub = (amountMinor: number) => ({
      amountMinor,
      currencyCode: "RUB",
    });
    const intent = {
      id: intentId,
      kind: "topup",
      status: "pending",
      amount: rub(75_000),
      planCode: null,
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      provider: "cloudpayments",
    };
    await page.route(WIDGET_SCRIPT_URL, (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: FAKE_WIDGET_SCRIPT,
      })
    );
    await page.route("**/api/v1/payment-intents", (route) =>
      route.fulfill({
        status: 201,
        json: {
          ...intent,
          cloudpayments: {
            publicId: "pk_e2e_fake",
            scheme: "charge",
            accountId: "e2e",
            email: "e2e@example.com",
            description: "Пополнить баланс",
            amount: 750,
            currency: "RUB",
            skin: "classic",
            data: { kind: "topup" },
          },
        },
      })
    );
    await page.route(`**/api/v1/payment-intents/${intentId}`, (route) =>
      route.fulfill({
        json: {
          ...intent,
          status: "succeeded",
          failureCode: null,
          subscription: null,
          balance: {
            subscription: rub(0),
            topup: rub(175_000),
            total: rub(175_000),
          },
        },
      })
    );
    await page.setViewportSize(DESKTOP);
    await open(page, email, "/account/spending/operations");
    await expect(page.getByText("Операций пока нет")).toBeVisible();

    await page.getByRole("button", { name: "Пополнить", exact: true }).click();
    await page.getByPlaceholder("Сумма").fill("750");
    await page.getByRole("button", { name: PAY_BUTTON_REGEX }).click();
    await page.waitForFunction(() =>
      Boolean((window as unknown as FakeWidgetWindow).__widgetCallbacks)
    );
    // What the webhook would write.
    await seedTransactions(userId, [
      { type: "topup_purchase", amountMinor: 75_000 },
    ]);
    await withDatabase(async (db) => {
      await db
        .update(balance)
        .set({ topupAmount: 175_000 })
        .where(eq(balance.userId, userId));
    });
    await page.evaluate(() =>
      (window as unknown as FakeWidgetWindow).__widgetCallbacks?.onSuccess()
    );

    await expect(
      page.getByTestId("account-content").getByText("+750,00 ₽")
    ).toBeAttached();
  });

  test("keeps the month on the way to the operations and back", async ({
    page,
  }) => {
    await seedMonths(userId);
    const previous = previousMonth();
    await open(page, email, `/account/spending?month=${previous.param}`);

    await page.getByRole("link", { name: "Все операции" }).click();
    await expect(page).toHaveURL(
      `/account/spending/operations?month=${previous.param}`
    );
    await page.getByRole("link", { name: "Назад к расходам" }).click();
    await expect(page).toHaveURL(`/account/spending?month=${previous.param}`);
  });

  test("does not call a new month empty while it loads", async ({ page }) => {
    const previous = previousMonth();
    await seedTransactions(userId, [
      { amountMinor: 1000, at: previous.at, description: "Chat completion" },
    ]);
    let release: (value?: unknown) => void = Boolean;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(`**${SPENDING_REQUEST}?**`, async (route) => {
      if (route.request().url().includes(previous.param)) {
        await held;
      }
      await route.continue();
    });
    await open(page, email, "/account/spending");
    await expect(page.getByText("расходов пока нет")).toBeVisible();

    // The month before is known to exist: the current one is empty.
    await previousButton(page).click();
    await expect(month(page)).toHaveText(previous.title);
    await expect(page.getByTestId("spending-loading")).toBeVisible();
    await expect(page.getByText("расходов пока нет")).toHaveCount(0);

    release();
    await expect(summary(page)).toContainText("10");
  });

  test("lists every operation and loads more of them", async ({ page }) => {
    const chatId = await seedChat(userId, "План тренировок");
    const minutesAgo = (minutes: number) =>
      new Date(Date.now() - minutes * 60_000);
    await seedTransactions(userId, [
      { type: "topup_purchase", amountMinor: 50_000, at: minutesAgo(1) },
      {
        type: "welcome",
        amountMinor: 5000,
        description: "Welcome grant",
        at: minutesAgo(2),
      },
      ...Array.from({ length: 22 }, (_, index) => ({
        amountMinor: 100 + index,
        chatId,
        modelId: "anthropic/claude-sonnet-5.6",
        description: "Chat completion",
        at: minutesAgo(3 + index),
      })),
    ]);
    await open(page, email, "/account/spending");
    await page.getByRole("link", { name: "Все операции" }).click();
    await expect(page).toHaveURL(OPERATIONS_URL_REGEX);
    await expect(spendingLink(page)).toBeHidden();

    const rows = page.getByTestId("account-content").locator("li");
    await expect(rows).toHaveCount(20);
    const body = await contentText(page);
    expect(body).toContain("Пополнение");
    expect(body).toContain("+500,00 ₽");
    expect(body).toContain("Приветственный бонус");
    expect(body).toContain("−1,00 ₽");
    expect(body).toContain("Ответ в чате");
    expect(body).not.toContain("Welcome grant");
    expect(body).not.toContain("anthropic/");

    await page.getByRole("button", { name: "Показать ещё" }).click();
    await expect(rows).toHaveCount(24);
    await expect(
      page.getByRole("button", { name: "Показать ещё" })
    ).toHaveCount(0);
    // The focus moves to the first of the new rows.
    await expect(rows.nth(20)).toBeFocused();

    await page.getByText("API", { exact: true }).click();
    await expect(page.getByText("Списаний через API пока нет")).toBeVisible();

    await page.getByRole("link", { name: "Назад к расходам" }).click();
    await expect(page).toHaveURL(SPENDING_URL_REGEX);
  });

  test("keeps the rows when a further page fails, and retries", async ({
    page,
  }) => {
    await seedTransactions(
      userId,
      Array.from({ length: 24 }, (_, index) => ({
        amountMinor: 100 + index,
        description: "Chat completion",
        at: new Date(Date.now() - index * 60_000),
      }))
    );
    let isFailing = true;
    await page.route(
      (url) =>
        url.pathname === "/api/v1/me/billing/transactions" &&
        url.searchParams.has("cursor"),
      async (route) => {
        if (!isFailing) {
          await route.fallback();
          return;
        }
        await route.abort();
      }
    );
    await open(page, email, "/account/spending/operations");
    const rows = page.getByTestId("account-content").locator("li");
    await expect(rows).toHaveCount(20);

    await page.getByRole("button", { name: "Показать ещё" }).click();
    await expect(
      page.getByTestId("account-content").getByRole("alert")
    ).toBeVisible();
    await expect(rows).toHaveCount(20);

    isFailing = false;
    await page.getByRole("button", { name: "Повторить" }).click();
    await expect(rows).toHaveCount(24);
  });
});
