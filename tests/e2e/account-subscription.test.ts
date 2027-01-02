import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import {
  currency,
  subscription,
  subscriptionDiscount,
  subscriptionPrice,
  transaction,
  userSubscription,
} from "@/server/db/schema";
import {
  NEXT_BILLING_DATE,
  PLAN_CODE_PREFIX,
  removeAccount,
  SECOND_CURRENCY_CODE,
  seedAccount,
  seedSubscription,
  signIn,
  sweepStaleLeftovers,
  textOf,
  withDatabase,
} from "./helpers/billing-seed";
import { setFlags } from "./helpers/external-sign-in";

const PAGE_PATH = "/account/subscription";
const PAYMENTS_PATH = "/api/v1/me/billing/payments";
const PURCHASE_URL_REGEX = /\/manage-subscription$/;
const CATALOG_PLAN_CODE = "basic_monthly";
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1280, height: 860 };
const CANCEL_ROW = "Отменить подписку";
const DISCOUNT_PATH = "/api/v1/me/subscription/discount";
const CANCEL_PATH = "/api/subscription";
/** 70% of the e2e plan's 990 ₽, floored to a whole rouble. */
const DISCOUNTED_MINOR = 69_300;

const openPage = async (page: Page, email: string): Promise<void> => {
  await signIn(page, email);
  await page.goto(PAGE_PATH);
  await expect(
    page.getByRole("heading", { name: "Подписка", level: 1 })
  ).toBeVisible();
  // The loading screen has the same heading; every state has the payments.
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Платежи" })
  ).toBeVisible();
};

const content = (page: Page): Promise<string> =>
  textOf(page, '[data-testid="account-content"]');

const paymentRows = (page: Page) => page.getByTestId("payments").locator("li");

const cancelRow = (page: Page) =>
  page.getByRole("button", { name: CANCEL_ROW });

/** The plan the page offers, when the database has none. */
const ensureCatalogPlan = async (): Promise<void> => {
  await withDatabase(async (db) => {
    // The dictionary row may not exist in a fresh database.
    await db
      .insert(currency)
      .values({ code: "RUB", name: "Russian ruble", symbol: "₽" })
      .onConflictDoNothing();
    await db
      .insert(subscription)
      .values({
        code: CATALOG_PLAN_CODE,
        displayName: "Standard",
        billingPeriod: "monthly",
        isActive: true,
      })
      .onConflictDoNothing();
    const [plan] = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(eq(subscription.code, CATALOG_PLAN_CODE));
    const [price] = await db
      .select({ id: subscriptionPrice.id })
      .from(subscriptionPrice)
      .where(
        and(
          eq(subscriptionPrice.subscriptionId, plan.id),
          eq(subscriptionPrice.currencyCode, "RUB")
        )
      );
    if (!price) {
      // Another worker may have added it just now.
      await db
        .insert(subscriptionPrice)
        .values({
          subscriptionId: plan.id,
          currencyCode: "RUB",
          price: 99_900,
        })
        .onConflictDoNothing();
    }
  });
};

/** Top-ups of 101,00 ₽, 102,00 ₽, … , the first one the newest. */
const seedTopups = async (userId: string, count: number): Promise<void> => {
  await withDatabase(async (db) => {
    const newest = Date.now();
    await db.insert(transaction).values(
      Array.from({ length: count }, (_, index) => ({
        userId,
        type: "topup_purchase" as const,
        currencyCode: "RUB",
        pool: "topup" as const,
        amount: 10_100 + index * 100,
        subscriptionBalanceAfter: 0,
        topupBalanceAfter: 0,
        // Only a credit made for a payment intent is a card charge.
        referenceType: "payment_intent",
        referenceId: randomUUID(),
        createdAt: new Date(newest - index * 60_000),
      }))
    );
  });
};

const patchSubscription = async (
  userId: string,
  values: Partial<typeof userSubscription.$inferInsert>
): Promise<void> => {
  await withDatabase(async (db) => {
    await db
      .update(userSubscription)
      .set(values)
      .where(eq(userSubscription.userId, userId));
  });
};

test.describe("Account subscription", () => {
  let email = "";
  let planCode = "";

  test.beforeAll(async () => {
    await sweepStaleLeftovers();
    await ensureCatalogPlan();
  });

  test.beforeEach(async ({ page }) => {
    const runToken = randomUUID().slice(0, 8);
    email = `e2e-billing-asub-${runToken}@example.com`;
    planCode = `${PLAN_CODE_PREFIX}${runToken}`;
    await page.setViewportSize(PHONE);
  });

  test.afterEach(async () => {
    await removeAccount(email, planCode);
  });

  const seedPaid = async (
    options: Parameters<typeof seedSubscription>[2] = {},
    currencyCode = "RUB"
  ): Promise<string> => {
    const { userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 52_880,
      topupPoolMinor: 90_989,
      currencyCode,
    });
    await seedSubscription(userId, planCode, { ...options, currencyCode });

    return userId;
  };

  test("an active subscription: the next charge, the card, the rest", async ({
    page,
  }) => {
    await seedPaid();
    await openPage(page, email);

    const body = await content(page);
    expect(body).toContain("Продлится 15 марта");
    expect(body).toContain(
      "В этот день в 12:30 МСК спишется 990,00 ₽, и столько же придёт на баланс."
    );
    expect(body).toContain("E2E План");
    expect(body).toContain("990,00 ₽/мес");
    expect(body).toContain("Visa ****4242");
    expect(body).toContain("528,80 ₽");
    expect(body).toContain("Сгорит 15 марта");
    expect(body).toContain("Платежей с карты пока нет");
    expect(body).toContain("Деньги за оплаченный период не возвращаются.");
    await expect(cancelRow(page)).toBeVisible();
  });

  test("a subscription without a card announces no charge", async ({
    page,
  }) => {
    const userId = await seedPaid();
    await patchSubscription(userId, { cardMask: null });
    await openPage(page, email);

    const body = await content(page);
    expect(body).not.toContain("спишется");
    expect(body).toContain("Следующий период стоит 990,00 ₽");
    expect(body).toContain("не указана");
  });

  test("a late renewal names no date in the past as the next one", async ({
    page,
  }) => {
    const userId = await seedPaid();
    const past = new Date("2026-01-10T09:00:00.000Z");
    await patchSubscription(userId, {
      currentPeriodStart: new Date("2025-12-10T09:00:00.000Z"),
      currentPeriodEnd: past,
      nextBillingDate: past,
    });
    await openPage(page, email);

    const body = await content(page);
    expect(body).toContain("Ждём продления");
    expect(body).toContain("Сгорит при продлении");
    expect(body).not.toContain("Продлится");
    expect(body).not.toContain("спишется");
  });

  test("cancelling a late renewal promises no access and no resume", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const userId = await seedPaid();
    const past = new Date("2026-01-10T09:00:00.000Z");
    await patchSubscription(userId, {
      currentPeriodStart: new Date("2025-12-10T09:00:00.000Z"),
      currentPeriodEnd: past,
      nextBillingDate: past,
    });
    await openPage(page, email);
    const column = page.getByRole("navigation");
    await expect(column.getByRole("link", { name: "Подписка" })).toContainText(
      "ждём продления"
    );
    expect(await textOf(page, "body")).not.toContain("сгорит 10 января");

    await cancelRow(page).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Оплаченный период закончился");
    await expect(dialog).not.toContainText("сохранится");
    await expect(dialog).not.toContainText("возобновить");
    await dialog.getByRole("button", { name: "Отменить", exact: true }).click();
    await dialog.getByRole("button", { name: "Пропустить" }).click();
    await expect(dialog).toContainText("новых списаний не будет");
    await expect(dialog).not.toContainText("Доступ");
    await expect(dialog).not.toContainText("Возобновить");
    await dialog.getByRole("button", { name: "Понятно" }).click();

    await expect(
      page.getByRole("heading", { name: "Подписка не подключена" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Подписка", level: 1 })
    ).toBeFocused();
  });

  test("Back after a cancel leaves no stale column on a phone", async ({
    page,
  }) => {
    await seedPaid();
    await openPage(page, email);
    await page.goto("/account");
    const row = page
      .getByRole("navigation")
      .getByRole("link", { name: "Подписка" });
    await row.click();

    await cancelRow(page).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Отменить", exact: true }).click();
    await expect(dialog).toContainText("Почему решили отменить?");
    await page.goBack();

    await expect(row).toContainText("доступ до 15 марта");
  });

  test("cancelling and resuming change the page and the column", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await seedPaid();
    await openPage(page, email);
    const column = page
      .getByRole("navigation")
      .getByRole("link", { name: "Подписка" });
    await expect(column).toContainText("15 марта");

    // Escape closes the dialog and the focus returns to the row.
    await cancelRow(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toContainText("Отменить подписку?");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(cancelRow(page)).toBeFocused();

    await cancelRow(page).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Отменить", exact: true }).click();
    await dialog.getByRole("button", { name: "Пропустить" }).click();
    await dialog.getByRole("button", { name: "Понятно" }).click();

    await expect(
      page.getByRole("heading", { name: "Доступ до 15 марта", exact: true })
    ).toBeVisible();
    await expect(column).toContainText("доступ до 15 марта");
    await expect(cancelRow(page)).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Подписка", level: 1 })
    ).toBeFocused();
    await expect(page.getByText("Подписка отменена · доступ до")).toHaveCount(
      0
    );
    const body = await content(page);
    expect(body).toContain("Остаток подписки 528,80 ₽ сгорит в эту дату.");
    expect(body).toContain("Дополнительные 909,89 ₽ останутся на балансе.");
    expect(body).not.toContain("спишется");

    await page.getByRole("button", { name: "Возобновить" }).click();
    await dialog.getByRole("button", { name: "Возобновить" }).click();
    await dialog.getByRole("button", { name: "Готово" }).click();

    await expect(
      page.getByRole("heading", { name: "Продлится 15 марта", exact: true })
    ).toBeVisible();
    await expect(column).not.toContainText("доступ до");
  });

  test("a failed payment can be paid with another card or cancelled", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await seedPaid({ status: "past_due" });
    await openPage(page, email);
    await expect(
      page.getByRole("region", { name: "Платёж не прошёл" })
    ).toHaveCount(1);

    const block = page
      .getByTestId("account-content")
      .getByRole("region", { name: "Платёж не прошёл" });
    await expect(block).toContainText("Не удалось списать 990");
    await expect(block).toContainText("Карта заканчивается на 4242.");
    await expect(block).toContainText("Повторим 15 марта.");
    await expect(cancelRow(page)).toBeVisible();

    await cancelRow(page).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Отменить", exact: true }).click();
    await dialog.getByRole("button", { name: "Пропустить" }).click();
    await dialog.getByRole("button", { name: "Понятно" }).click();
    await expect(
      page.getByRole("heading", { name: "Доступ до 15 марта", exact: true })
    ).toBeVisible();
  });

  test("a free user sees the offer and their top-up", async ({ page }) => {
    const { userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 10_100,
    });
    await seedTopups(userId, 1);
    await openPage(page, email);

    const body = await content(page);
    expect(body).toContain("Подписка не подключена");
    expect(body).toContain("₽ в месяц");
    await expect(paymentRows(page)).toHaveCount(1);
    await expect(paymentRows(page)).toContainText("Пополнение");
    await expect(paymentRows(page)).toContainText("101,00");
    await expect(cancelRow(page)).toHaveCount(0);
    await page.getByRole("link", { name: "Оформить подписку" }).click();
    await expect(page).toHaveURL(PURCHASE_URL_REGEX);
  });

  test("only real card charges are listed among the payments", async ({
    page,
  }) => {
    const userId = await seedPaid();
    await withDatabase(async (db) => {
      const base = {
        userId,
        currencyCode: "RUB",
        pool: "subscription" as const,
        subscriptionBalanceAfter: 99_000,
        topupBalanceAfter: 0,
      };
      await db.insert(transaction).values([
        {
          ...base,
          type: "subscription_purchase",
          amount: 99_000,
          metadata: { subscriptionCode: planCode },
        },
        // A tester's renewal: at the plan price, with no card behind it.
        { ...base, type: "subscription_renewal", amount: 99_000 },
        // A renewal at zero, as a subscription ending writes it.
        {
          ...base,
          type: "subscription_renewal",
          amount: 0,
          subscriptionBalanceAfter: 0,
        },
      ]);
    });
    await seedTopups(userId, 1);
    await openPage(page, email);

    await expect(paymentRows(page)).toHaveCount(2);
    await expect(
      paymentRows(page).filter({ hasText: "Пополнение" })
    ).toHaveCount(1);
    await expect(paymentRows(page).filter({ hasText: "Подписка" })).toHaveCount(
      1
    );
  });

  test("an ended subscription reads as none", async ({ page }) => {
    const userId = await seedPaid({ cancelAtPeriodEnd: true });
    await patchSubscription(userId, {
      currentPeriodEnd: new Date("2026-01-10T09:00:00.000Z"),
    });
    await openPage(page, email);

    expect(await content(page)).toContain("Подписка не подключена");
  });

  test("further payments load by cursor, and a failure can be retried", async ({
    page,
  }) => {
    const { userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 0,
    });
    await seedTopups(userId, 23);
    let isFailing = true;
    await page.route(
      (url) => url.pathname === PAYMENTS_PATH,
      async (route) => {
        if (!isFailing) {
          await route.fallback();
          return;
        }
        await route.abort();
      }
    );
    await openPage(page, email);
    await expect(paymentRows(page)).toHaveCount(10);

    await page.getByRole("button", { name: "Показать ещё" }).click();
    await expect(
      page.getByTestId("account-content").getByRole("alert")
    ).toBeVisible();
    await expect(paymentRows(page)).toHaveCount(10);

    isFailing = false;
    await page.getByRole("button", { name: "Повторить" }).click();
    await expect(paymentRows(page)).toHaveCount(20);
    await page.getByRole("button", { name: "Показать ещё" }).click();
    await expect(paymentRows(page)).toHaveCount(23);
    await expect(
      page.getByRole("button", { name: "Показать ещё" })
    ).toHaveCount(0);
    await expect(paymentRows(page).nth(20)).toBeFocused();
    const amounts = await paymentRows(page).allInnerTexts();
    expect(new Set(amounts).size).toBe(23);
  });

  test.describe("the retention offer", () => {
    const take = (page: Page) =>
      page.getByRole("button", { name: "Взять скидку" });

    /** A subscriber with a recurrent, which is what gives the right. */
    const seedWithRecurrent = async (): Promise<string> => {
      const userId = await seedPaid();
      await patchSubscription(userId, {
        externalSubscriptionId: `sc_e2e_${userId}`,
      });

      return userId;
    };

    const seedDiscount = async (
      userId: string,
      status: "pending" | "active"
    ): Promise<void> => {
      await withDatabase(async (db) => {
        const [row] = await db
          .select({ id: userSubscription.id })
          .from(userSubscription)
          .where(eq(userSubscription.userId, userId));
        await db.insert(subscriptionDiscount).values({
          userId,
          userSubscriptionId: row.id,
          discountedPriceMinor: DISCOUNTED_MINOR,
          totalCharges: 3,
          status,
        });
      });
    };

    const openOffer = async (
      page: Page,
      baseURL: string | undefined,
      isFlagOn = true
    ): Promise<void> => {
      await setFlags(
        page.context(),
        { isRetentionDiscountEnabled: isFlagOn },
        baseURL ?? ""
      );
      await openPage(page, email);
      await cancelRow(page).click();
    };

    test("with the right the window has two cards, the cancel first", async ({
      page,
      baseURL,
    }) => {
      await seedWithRecurrent();
      await openOffer(page, baseURL);

      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { level: 3 })).toHaveText([
        "Отменить",
        "Остаться со скидкой 30%",
      ]);
      await expect(dialog).toContainText("вместо 990 ₽");
      await expect(dialog).toContainText("Скидка даётся один раз на аккаунт");
      await expect(take(page)).toBeInViewport();

      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(cancelRow(page)).toBeFocused();
    });

    for (const [reason, isFlagOn, hasRecurrent] of [
      ["the flag off", false, true],
      ["no right", true, false],
    ] as const) {
      test(`with ${reason} the window is the usual one`, async ({
        page,
        baseURL,
      }) => {
        await (hasRecurrent ? seedWithRecurrent() : seedPaid());
        await openOffer(page, baseURL, isFlagOn);

        const dialog = page.getByRole("dialog");
        await expect(
          dialog.getByRole("button", { name: "Оставить подписку" })
        ).toBeVisible();
        await expect(take(page)).toHaveCount(0);
      });
    }

    test("a refusal names the next charge as the server knows it", async ({
      page,
      baseURL,
    }) => {
      await seedWithRecurrent();
      await page.route(
        (url) => url.pathname === DISCOUNT_PATH,
        (route) =>
          route.fulfill({
            json: {
              outcome: "declined",
              subscription: {
                discount: null,
                nextPayment: {
                  date: NEXT_BILLING_DATE.toISOString(),
                  amount: { amountMinor: 99_000, currencyCode: "RUB" },
                },
              },
            },
          })
      );
      await openOffer(page, baseURL);

      await take(page).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(
        "Не удалось включить скидку. Ничего не изменилось: 15 марта спишется 990 ₽."
      );
      await dialog.getByRole("button", { name: "Понятно" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("cancelled in another tab, the refusal promises no charge", async ({
      page,
      baseURL,
    }) => {
      const userId = await seedWithRecurrent();
      await openOffer(page, baseURL);
      await expect(take(page)).toBeVisible();
      await patchSubscription(userId, {
        cancelAtPeriodEnd: true,
        cancelledAt: new Date(),
      });

      await take(page).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(
        "Закройте окно: страница покажет, что с подпиской сейчас."
      );
      await expect(dialog).not.toContainText("спишется");
      await dialog.getByRole("button", { name: "Понятно" }).click();
      await expect(
        page.getByRole("heading", { name: "Доступ до 15 марта", exact: true })
      ).toBeVisible();
    });

    test("with no answer the request can be repeated", async ({
      page,
      baseURL,
    }) => {
      await seedWithRecurrent();
      let isAnswering = false;
      await page.route(
        (url) => url.pathname === DISCOUNT_PATH,
        async (route) => {
          if (!isAnswering) {
            await route.abort();
            return;
          }
          await route.fulfill({
            json: { outcome: "accepted", subscription: null },
          });
        }
      );
      await openOffer(page, baseURL);

      await take(page).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Повторить безопасно");

      isAnswering = true;
      await dialog.getByRole("button", { name: "Повторить" }).click();
      await expect(dialog).toContainText("Так же будет");
      await expect(dialog).toContainText("693 ₽ вместо 990 ₽");
    });

    test("the window cannot be left while the discount is switched on", async ({
      page,
      baseURL,
    }) => {
      await seedWithRecurrent();
      let release = (): void => {
        // Replaced by the promise below.
      };
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        (url) => url.pathname === DISCOUNT_PATH,
        async (route) => {
          await held;
          await route.fulfill({
            json: { outcome: "declined", subscription: null },
          });
        }
      );
      await openOffer(page, baseURL);

      await take(page).click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("button", { name: "Включаем скидку…" })
      ).toBeDisabled();
      await expect(
        dialog.getByRole("button", { name: "Отменить подписку" })
      ).toBeDisabled();
      await expect(
        dialog.getByRole("button", { name: "Закрыть" })
      ).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(dialog).toContainText("Включаем скидку…");

      release();
      await expect(dialog).toContainText("Не удалось включить скидку.");
    });

    /** Tabs around and says whether the focus was ever outside the window. */
    const tabAround = async (page: Page): Promise<void> => {
      for (let press = 0; press < 6; press += 1) {
        await page.keyboard.press("Tab");
        expect(await hasFocusInDialog(page)).toBe(true);
      }
    };

    const hasFocusInDialog = (page: Page): Promise<boolean> =>
      page.evaluate(() =>
        Boolean(document.activeElement?.closest('[role="dialog"]'))
      );

    /** Holds the requests to `path` until the returned function is called. */
    const holdAnswer = async (
      page: Page,
      path: string,
      answer: { status?: number; json: object }
    ): Promise<() => void> => {
      let release = (): void => {
        // Replaced by the promise below.
      };
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        (url) => url.pathname === path,
        async (route) => {
          await held;
          await route.fulfill(answer);
        }
      );

      return () => release();
    };

    test("the focus stays in the window while and after taking", async ({
      page,
      baseURL,
    }) => {
      await page.setViewportSize(DESKTOP);
      await seedWithRecurrent();
      const release = await holdAnswer(page, DISCOUNT_PATH, {
        json: { outcome: "accepted", subscription: null },
      });
      const sent: string[] = [];
      page.on("request", (request) => {
        const { pathname } = new URL(request.url());
        if (pathname === DISCOUNT_PATH || pathname === CANCEL_PATH) {
          sent.push(pathname);
        }
      });
      await openOffer(page, baseURL);

      await take(page).focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      const waiting = dialog.getByRole("button", { name: "Включаем скидку…" });
      await expect(waiting).toBeFocused();
      // The buttons can still be pressed while they wait: nothing more is sent.
      await page.keyboard.press("Enter");
      await dialog
        .getByRole("button", { name: "Отменить подписку" })
        // Playwright itself would wait for an `aria-disabled` button.
        .click({ force: true });
      await waiting.focus();
      await tabAround(page);

      release();
      await expect(dialog).toContainText("Так же будет");
      expect(sent).toEqual([DISCOUNT_PATH]);
      expect(await hasFocusInDialog(page)).toBe(true);
      await tabAround(page);
    });

    test("the focus stays in the window while and after cancelling", async ({
      page,
      baseURL,
    }) => {
      await seedWithRecurrent();
      const fail = await holdAnswer(page, CANCEL_PATH, {
        status: 502,
        json: { error: "refused" },
      });
      await openOffer(page, baseURL);
      const dialog = page.getByRole("dialog");
      const cancel = dialog.getByRole("button", { name: "Отменить подписку" });

      await cancel.focus();
      await page.keyboard.press("Enter");
      await expect(
        dialog.getByRole("button", { name: "Отменяем…" })
      ).toBeFocused();
      await tabAround(page);
      fail();
      await expect(dialog.getByRole("alert")).toBeVisible();
      await expect(cancel).toBeFocused();

      await page.unrouteAll();
      const succeed = await holdAnswer(page, CANCEL_PATH, {
        json: { outcome: "scheduled" },
      });
      await page.keyboard.press("Enter");
      await tabAround(page);
      succeed();
      await expect(dialog).toContainText("Почему решили отменить?");
      expect(await hasFocusInDialog(page)).toBe(true);
    });

    test("cancelling from the window goes on to the survey", async ({
      page,
      baseURL,
    }) => {
      await seedWithRecurrent();
      await page.route(
        (url) => url.pathname === CANCEL_PATH,
        (route) => route.fulfill({ json: { outcome: "scheduled" } })
      );
      await openOffer(page, baseURL);

      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Отменить подписку" }).click();
      await expect(dialog).toContainText("Почему решили отменить?");
      await dialog.getByRole("button", { name: "Пропустить" }).click();
      await expect(dialog).toContainText("Возобновить можно в любой момент");
      await dialog.getByRole("button", { name: "Понятно" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("a discount not yet confirmed names both prices", async ({ page }) => {
      await seedDiscount(await seedWithRecurrent(), "pending");
      await openPage(page, email);

      const body = await content(page);
      expect(body).toContain("спишется 693 или 990 ₽");
      expect(body).toContain("проверяем…");
    });

    test("a discount is on the page and in the cancel window", async ({
      page,
    }) => {
      await seedDiscount(await seedWithRecurrent(), "active");
      await openPage(page, email);

      const body = await content(page);
      expect(body).toContain("спишется 693 ₽ вместо 990 ₽");
      expect(body).toContain("Скидка 30%");
      expect(body).toContain("3 списания");

      await cancelRow(page).click();
      await expect(page.getByRole("dialog")).toContainText(
        "Скидка: осталось 3 списания по 693 ₽."
      );
      await expect(take(page)).toHaveCount(0);
    });
  });

  test("a balance not in RUB has no button to buy", async ({ page }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 5000,
      currencyCode: SECOND_CURRENCY_CODE,
    });
    await openPage(page, email);

    expect(await content(page)).toContain(
      "Для баланса в этой валюте подписка недоступна."
    );
    await expect(
      page.getByRole("link", { name: "Оформить подписку" })
    ).toHaveCount(0);
  });
});
