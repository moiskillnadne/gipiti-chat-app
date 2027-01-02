import { randomUUID } from "node:crypto";

import {
  expect,
  type Page,
  type Request,
  type Response,
  type Route,
  test,
} from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { and, eq, like, lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import {
  balance,
  currency,
  paymentIntent,
  subscription,
  subscriptionPrice,
  user,
  userSubscription,
} from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const ACCOUNT_URL_REGEX = /\/account$/;
const SEED_PASSWORD = "TestPassword123!";
const STALE_AFTER_MS = 60 * 60 * 1000;
const PAY_BUTTON_REGEX = /Перейти к оплате/;
const NBSP_REGEX = / /g;
const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9_-]{16,128}$/;
const CHECKOUT_URL_REGEX = /^\/api\/v1\/payment-intents\/([^/]+)$/;

const V1_INTENTS_PATH = "/api/v1/payment-intents";
const WIDGET_SCRIPT_URL =
  "https://widget.cloudpayments.ru/bundles/cloudpayments.js";

/** The catalogue plan a regular user is offered; created here when the database lacks it. */
const CATALOG_PLAN_CODE = "basic_monthly";
const CATALOG_PLAN_PRICE_MINOR = 99_900;

const SUBSCRIPTION_POOL_MINOR = 150_050;
const TOPUP_POOL_MINOR = 25_075;
const TOPUP_AMOUNT_MAJOR = 750;
const TOPUP_AMOUNT_MINOR = 75_000;

const BUY_BUTTON_NAME = "Купить";
const ALREADY_SUBSCRIBED_TEXT = "У вас уже есть подписка";
const TOO_MANY_ATTEMPTS_TEXT = "Слишком много попыток оплаты";
const TOPUP_SUCCESS_TITLE = "Баланс пополнен";
const UNCONFIRMED_TITLE = "Оплата ещё не подтверждена";
const RECHECK_BUTTON_NAME = "Проверить оплату";
const STILL_PENDING_TEXT = "Подтверждения пока нет";
const DECLINED_TITLE = "Платёж не прошёл";
const CREATE_FAILED_TITLE = "Не удалось начать оплату";
const SUBSCRIPTION_ERROR_TEXT = "Не удалось активировать подписку";
const RETRY_BUTTON_NAME = "Попробовать снова";
/** What the real widget hands `onFail` when it is closed without paying. */
const WIDGET_CANCEL_REASON = "User has cancelled";
/** The follow after a reload gives up after 30 s. */
const UNCONFIRMED_TIMEOUT_MS = 60_000;
/** Long enough for a toast to be drawn, when there is one. */
const TOAST_SETTLE_MS = 1000;

type SeededAccount = { userId: string; email: string };

type RecordedWidgetCall = {
  scheme: string;
  options: Record<string, unknown>;
  constructorOptions: Record<string, unknown>;
};

/** What the fake widget script leaves on `window` for the test to read and drive. */
type FakeWidgetWindow = Window & {
  __widgetCalls: RecordedWidgetCall[];
  __widgetOptions: Record<string, unknown> | null;
  __widgetCallbacks: {
    onSuccess?: (options: unknown) => void;
    onFail?: (reason: string, options: unknown) => void;
    onComplete?: (result: { success: boolean }, options: unknown) => void;
  } | null;
};

type WidgetOutcome = "success" | "fail" | "close" | "cancel";

/**
 * Stands in for the CloudPayments script. `pay` records its arguments and
 * keeps the callbacks; nothing is charged and no outside host is reached.
 */
const FAKE_WIDGET_SCRIPT = `
window.__widgetCalls = [];
window.__widgetOptions = null;
window.__widgetCallbacks = null;
window.cp = {
  CloudPayments: function (constructorOptions) {
    this.pay = function (scheme, options, callbacks) {
      window.__widgetCalls.push({
        scheme: scheme,
        options: JSON.parse(JSON.stringify(options)),
        constructorOptions: JSON.parse(JSON.stringify(constructorOptions || {})),
      });
      window.__widgetOptions = options;
      window.__widgetCallbacks = callbacks;
    };
  },
};
`;

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed payment data");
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

/** What a killed run left behind: accounts of this spec over an hour old. */
async function sweepStaleLeftovers(): Promise<void> {
  await withDatabase(async (db) => {
    await db
      .delete(user)
      .where(
        and(
          like(user.email, "e2e-payments-%"),
          lt(user.createdAt, new Date(Date.now() - STALE_AFTER_MS))
        )
      );
  });
}

/** A verified account of its own with a RUB balance of the given pools. */
async function seedAccount(email: string): Promise<SeededAccount> {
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
        emailVerified: true,
      })
      .returning({ id: user.id });
    await db.insert(balance).values({
      userId: account.id,
      currencyCode: "RUB",
      subscriptionAmount: SUBSCRIPTION_POOL_MINOR,
      topupAmount: TOPUP_POOL_MINOR,
    });

    return { userId: account.id, email };
  });
}

/**
 * The plan the page offers a regular user. It is left in the catalogue when
 * the database had none: it is the plan the seed script creates too.
 */
async function ensureCatalogPlan(): Promise<string> {
  return await withDatabase(async (db) => {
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
    const [existingPrice] = await db
      .select({ id: subscriptionPrice.id })
      .from(subscriptionPrice)
      .where(
        and(
          eq(subscriptionPrice.subscriptionId, plan.id),
          eq(subscriptionPrice.currencyCode, "RUB")
        )
      );
    if (!existingPrice) {
      await db.insert(subscriptionPrice).values({
        subscriptionId: plan.id,
        currencyCode: "RUB",
        price: CATALOG_PLAN_PRICE_MINOR,
      });
    }

    return plan.id;
  });
}

/** The account is subscribed: an `active` subscription with paid time left. */
async function seedActiveSubscription(
  userId: string,
  planId: string
): Promise<void> {
  await withDatabase(async (db) => {
    const periodEnd = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
    await db.insert(userSubscription).values({
      userId,
      subscriptionId: planId,
      currencyCode: "RUB",
      status: "active",
      cancelAtPeriodEnd: false,
      currentPeriodStart: new Date(),
      currentPeriodEnd: periodEnd,
      nextBillingDate: periodEnd,
      cardMask: "Visa ****4242",
    });
  });
}

/** The webhook's part: the payment is reported paid. */
async function markIntentSucceeded(intentId: string): Promise<void> {
  await withDatabase(async (db) => {
    await db
      .update(paymentIntent)
      .set({ status: "succeeded", externalTransactionId: "e2e-transaction" })
      .where(eq(paymentIntent.id, intentId));
  });
}

/** The account goes with its balance, subscription and intents (cascade). */
async function removeAccount(email: string): Promise<void> {
  await withDatabase(async (db) => {
    await db.delete(user).where(eq(user.email, email));
  });
}

const signIn = async (page: Page, email: string): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(email, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
};

/** Serves the fake widget script in place of CloudPayments' own. */
const installFakeWidget = async (page: Page): Promise<void> => {
  await page.route(WIDGET_SCRIPT_URL, (route: Route) =>
    route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: FAKE_WIDGET_SCRIPT,
    })
  );
};

const readWidgetCalls = (page: Page): Promise<RecordedWidgetCall[]> =>
  page.evaluate(
    () => (window as unknown as FakeWidgetWindow).__widgetCalls ?? []
  );

/** Plays what the widget does after `pay`: reports a payment, a failure, or being closed. */
const settleWidget = async (
  page: Page,
  outcome: WidgetOutcome
): Promise<void> => {
  const script = { nextOutcome: outcome, cancelReason: WIDGET_CANCEL_REASON };
  await page.evaluate(({ nextOutcome, cancelReason }) => {
    const widgetWindow = window as unknown as FakeWidgetWindow;
    const { __widgetCallbacks: callbacks, __widgetOptions: options } =
      widgetWindow;
    if (!callbacks) {
      throw new Error("The widget was never opened");
    }
    if (nextOutcome === "success") {
      callbacks.onSuccess?.(options);
    } else if (nextOutcome === "fail") {
      callbacks.onFail?.("declined", options);
    } else if (nextOutcome === "cancel") {
      callbacks.onFail?.(cancelReason, options);
      callbacks.onComplete?.({ success: false }, options);
    } else {
      callbacks.onComplete?.({ success: false }, options);
    }
  }, script);
};

const isCreateRequest = (request: Request): boolean =>
  request.method() === "POST" &&
  new URL(request.url()).pathname === V1_INTENTS_PATH;

const isCreateResponse = (response: Response): boolean =>
  isCreateRequest(response.request());

/** The widget's options as the server built them, without its `scheme` (which is the first argument). */
const withoutScheme = (cloudpayments: Record<string, unknown>) => {
  const { scheme, ...options } = cloudpayments;
  return { scheme: scheme as string, options };
};

/** What the widget received minus `jsonData`, the one thing the client adds. */
const withoutJsonData = (options: Record<string, unknown>) => {
  const { jsonData, ...rest } = options;
  return { rest, jsonData: jsonData as { returnUrl?: string } | undefined };
};

type StartedIntent = {
  request: Request;
  response: Response;
  body: {
    id: string;
    cloudpayments: Record<string, unknown>;
  };
};

/** Clicks "Купить" and returns the create request, its 201 answer and the parsed intent. */
const clickBuy = async (page: Page): Promise<StartedIntent> => {
  const requestPromise = page.waitForRequest(isCreateRequest);
  const responsePromise = page.waitForResponse(isCreateResponse);
  await page.getByRole("button", { name: BUY_BUTTON_NAME }).click();
  const [request, response] = await Promise.all([
    requestPromise,
    responsePromise,
  ]);
  const body = response.status() === 201 ? await response.json() : null;

  return { request, response, body };
};

/** Fills the dialog's amount, presses "Перейти к оплате" and returns the create request. */
const submitTopup = async (
  page: Page,
  amountMajor: number
): Promise<Request> => {
  await page.getByRole("button", { name: "Пополнить", exact: true }).click();
  await page.getByPlaceholder("Сумма").fill(String(amountMajor));
  const requestPromise = page.waitForRequest(isCreateRequest);
  await page.getByRole("button", { name: PAY_BUTTON_REGEX }).click();

  return await requestPromise;
};

/** The top-up intent an intercepted create answers with, shaped as the contract says. */
const fakeTopupIntent = (intentId: string) => ({
  id: intentId,
  kind: "topup",
  status: "pending",
  amount: { amountMinor: TOPUP_AMOUNT_MINOR, currencyCode: "RUB" },
  planCode: null,
  expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  provider: "cloudpayments",
  cloudpayments: {
    publicId: "pk_e2e_fake",
    scheme: "charge",
    accountId: "e2e-account",
    email: "e2e@example.com",
    description: "Пополнить баланс",
    amount: TOPUP_AMOUNT_MAJOR,
    currency: "RUB",
    skin: "classic",
    data: {
      kind: "topup",
      sessionId: `tu_${randomUUID().replaceAll("-", "")}`,
      futureField: { nested: [1, 2, 3] },
    },
  },
});

/** What `GET /payment-intents/{id}` answers for a subscription intent in `status`. */
const subscriptionStatusBody = (intentId: string, status: string) => ({
  id: intentId,
  kind: "subscription",
  status,
  amount: { amountMinor: CATALOG_PLAN_PRICE_MINOR, currencyCode: "RUB" },
  expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  failureCode: null,
  subscription: null,
  balance: null,
});

/** Answers every status read of `intentId` with `status`. */
const answerIntentStatus = async (
  page: Page,
  intentId: string,
  status: string
): Promise<void> => {
  await page.route(`**${V1_INTENTS_PATH}/*`, (route: Route) => {
    const matched = CHECKOUT_URL_REGEX.exec(
      new URL(route.request().url()).pathname
    );
    if (route.request().method() !== "GET" || matched?.[1] !== intentId) {
      return route.fallback();
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(subscriptionStatusBody(intentId, status)),
    });
  });
};

/** What a tab that opened the widget left in localStorage (the page must be on this origin). */
const storeOpenedPayment = (page: Page, intentId: string): Promise<void> =>
  page.evaluate(
    ({ id, expiresAt }) => {
      localStorage.setItem("payment_intent_id", id);
      localStorage.setItem("payment_intent_expires_at", expiresAt);
      localStorage.setItem("payment_widget_opened", new Date().toISOString());
    },
    {
      id: intentId,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    }
  );

const readStoredIntentId = (page: Page): Promise<string | null> =>
  page.evaluate(() => localStorage.getItem("payment_intent_id"));

/** Answers the create of a top-up and every status read of it, so no real intent is made. */
const answerTopupIntent = async (page: Page, status: string): Promise<void> => {
  const intent = fakeTopupIntent(randomUUID());
  await page.route(`**${V1_INTENTS_PATH}`, (route: Route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify(intent),
        })
      : route.fallback()
  );
  await answerIntentStatus(page, intent.id, status);
};

/** Answers every create with the 429 of the rate limit. */
const refuseCreate = async (page: Page): Promise<void> => {
  await page.route(`**${V1_INTENTS_PATH}`, (route: Route) => {
    if (route.request().method() !== "POST") {
      return route.fallback();
    }

    return route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({
        defined: true,
        code: "TOO_MANY_REQUESTS",
        status: 429,
        message: "Too many requests. Try again later.",
        data: { retryAfterSeconds: 60 },
      }),
    });
  });
};

/**
 * Counted once, after a toast had time to appear: a retrying assertion would
 * pass as soon as the toast fades out.
 */
const expectNoToast = async (page: Page): Promise<void> => {
  await page.waitForTimeout(TOAST_SETTLE_MS);
  expect(await page.getByTestId("toast").count()).toBe(0);
};

const formattedTotal = (totalMinor: number): string =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
    .format(totalMinor / 100)
    .replace(NBSP_REGEX, " ");

test.describe("Payments on /api/v1/payment-intents", () => {
  let email = "";
  let account: SeededAccount;
  let planId = "";

  test.beforeAll(async () => {
    await sweepStaleLeftovers();
    planId = await ensureCatalogPlan();
  });

  test.beforeEach(() => {
    email = `e2e-payments-${randomUUID().slice(0, 8)}@example.com`;
  });

  test.afterEach(async () => {
    await removeAccount(email);
  });

  test("a subscription purchase opens the widget with what the server built and shows the success", async ({
    page,
  }) => {
    account = await seedAccount(email);
    await installFakeWidget(page);
    await signIn(page, email);
    await page.goto("/manage-subscription");

    const { request, response, body } = await clickBuy(page);

    expect(response.status()).toBe(201);
    expect(request.headers()["idempotency-key"]).toMatch(IDEMPOTENCY_KEY_REGEX);
    expect(request.postDataJSON()).toEqual({
      kind: "subscription",
      planCode: CATALOG_PLAN_CODE,
    });

    await expect.poll(async () => (await readWidgetCalls(page)).length).toBe(1);
    const [call] = await readWidgetCalls(page);
    const expected = withoutScheme(body.cloudpayments);
    const received = withoutJsonData(call.options);
    // Byte for byte: same keys, same order, same values as the 201 answer.
    expect(call.scheme).toBe(expected.scheme);
    expect(JSON.stringify(received.rest)).toBe(
      JSON.stringify(expected.options)
    );
    // The only thing added is where a redirect-based method returns to.
    expect(received.jsonData?.returnUrl).toContain(
      `/manage-subscription?intentId=${body.id}`
    );
    expect(call.options.accountId).toBe(account.userId);
    // The terminal id is whatever the server answered with, not a literal.
    expect(call.options.publicId).toBe(body.cloudpayments.publicId);
    expect(typeof body.cloudpayments.publicId).toBe("string");

    // The webhook reports the payment; the widget reports success; the page polls.
    await markIntentSucceeded(body.id);
    await settleWidget(page, "success");

    await page.waitForURL(ACCOUNT_URL_REGEX);
  });

  test("a payment with no confirmation stays unconfirmed and is kept after the close", async ({
    page,
  }) => {
    await seedAccount(email);
    await installFakeWidget(page);
    await signIn(page, email);
    await page.goto("/manage-subscription");

    const { body } = await clickBuy(page);
    await expect.poll(async () => (await readWidgetCalls(page)).length).toBe(1);
    // The widget reports a payment the server has already given up on.
    await answerIntentStatus(page, body.id, "expired");
    await settleWidget(page, "success");

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: UNCONFIRMED_TITLE })
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: BUY_BUTTON_NAME })
    ).toHaveCount(0);

    await dialog.getByRole("button", { name: RECHECK_BUTTON_NAME }).click();
    await expect(dialog.getByText(STILL_PENDING_TEXT)).toBeVisible();
    // The check leaves the keyboard where it was.
    await expect(
      dialog.getByRole("button", { name: RECHECK_BUTTON_NAME })
    ).toBeFocused();

    await dialog.getByRole("button", { name: "Закрыть" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await readStoredIntentId(page)).toBe(body.id);
  });

  test("every click sends its own idempotency key", async ({ page }) => {
    await seedAccount(email);
    await installFakeWidget(page);
    await signIn(page, email);
    await page.goto("/manage-subscription");

    const first = await clickBuy(page);
    await expect.poll(async () => (await readWidgetCalls(page)).length).toBe(1);
    // The user closes the widget without paying, then clicks again.
    await settleWidget(page, "close");
    await expect(
      page.getByRole("button", { name: BUY_BUTTON_NAME })
    ).toBeEnabled();
    const second = await clickBuy(page);

    const firstKey = first.request.headers()["idempotency-key"];
    const secondKey = second.request.headers()["idempotency-key"];
    expect(firstKey).toMatch(IDEMPOTENCY_KEY_REGEX);
    expect(secondKey).toMatch(IDEMPOTENCY_KEY_REGEX);
    expect(secondKey).not.toBe(firstKey);
    expect(second.response.status()).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
  });

  test("an account that is already subscribed gets the explanation and no widget", async ({
    page,
  }) => {
    account = await seedAccount(email);
    await seedActiveSubscription(account.userId, planId);
    await installFakeWidget(page);
    await signIn(page, email);
    await page.goto("/manage-subscription");

    const { response } = await clickBuy(page);

    expect(response.status()).toBe(409);
    await expect(page.getByText(ALREADY_SUBSCRIBED_TEXT).first()).toBeVisible();
    expect(await readWidgetCalls(page)).toHaveLength(0);
  });

  test("a 429 on create says there were too many attempts and opens no widget", async ({
    page,
  }) => {
    await seedAccount(email);
    await installFakeWidget(page);
    await page.route(`**${V1_INTENTS_PATH}`, (route: Route) => {
      if (route.request().method() !== "POST") {
        return route.fallback();
      }

      return route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({
          defined: true,
          code: "TOO_MANY_REQUESTS",
          status: 429,
          message: "Too many requests. Try again later.",
          data: { retryAfterSeconds: 60 },
        }),
      });
    });
    await signIn(page, email);
    await page.goto("/manage-subscription");

    const { response } = await clickBuy(page);

    expect(response.status()).toBe(429);
    await expect(page.getByText(TOO_MANY_ATTEMPTS_TEXT).first()).toBeVisible();
    expect(await readWidgetCalls(page)).toHaveLength(0);
  });

  test("a top-up sends minor units, opens the widget with the answer and shows the credited balance", async ({
    page,
  }) => {
    // The create and status calls are answered here, so no real intent is made.
    account = await seedAccount(email);
    await seedActiveSubscription(account.userId, planId);
    await installFakeWidget(page);
    const intent = fakeTopupIntent(randomUUID());
    const creditedTotalMinor =
      SUBSCRIPTION_POOL_MINOR + TOPUP_POOL_MINOR + TOPUP_AMOUNT_MINOR;
    await page.route(`**${V1_INTENTS_PATH}`, (route: Route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 201,
            contentType: "application/json",
            body: JSON.stringify(intent),
          })
        : route.fallback()
    );
    await page.route(`**${V1_INTENTS_PATH}/*`, (route: Route) => {
      const matched = CHECKOUT_URL_REGEX.exec(
        new URL(route.request().url()).pathname
      );
      if (route.request().method() !== "GET" || matched?.[1] !== intent.id) {
        return route.fallback();
      }

      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: intent.id,
          kind: "topup",
          status: "succeeded",
          amount: intent.amount,
          expiresAt: intent.expiresAt,
          failureCode: null,
          subscription: null,
          balance: {
            subscription: {
              amountMinor: SUBSCRIPTION_POOL_MINOR,
              currencyCode: "RUB",
            },
            topup: {
              amountMinor: TOPUP_POOL_MINOR + TOPUP_AMOUNT_MINOR,
              currencyCode: "RUB",
            },
            total: { amountMinor: creditedTotalMinor, currencyCode: "RUB" },
          },
        }),
      });
    });
    await signIn(page, email);
    await page.goto("/account");

    const request = await submitTopup(page, TOPUP_AMOUNT_MAJOR);

    // The dialog's 750 rubles are 75000 kopecks on the wire, under a fresh key.
    expect(request.headers()["idempotency-key"]).toMatch(IDEMPOTENCY_KEY_REGEX);
    expect(request.postDataJSON()).toEqual({
      kind: "topup",
      amountMinor: TOPUP_AMOUNT_MINOR,
    });
    await expect.poll(async () => (await readWidgetCalls(page)).length).toBe(1);
    const [call] = await readWidgetCalls(page);
    const expected = withoutScheme(intent.cloudpayments);
    expect(call.scheme).toBe(expected.scheme);
    // A top-up has no redirect recovery: the options are the answer, untouched.
    expect(JSON.stringify(call.options)).toBe(JSON.stringify(expected.options));

    await settleWidget(page, "success");

    const dialog = page.getByRole("dialog");
    // The dialog has a screen-reader h2 with the same words; the visible title is the h4.
    await expect(
      dialog.getByRole("heading", { name: TOPUP_SUCCESS_TITLE, level: 4 })
    ).toBeVisible();
    await expect(dialog).toContainText(formattedTotal(creditedTotalMinor));
  });

  test("a page opened for a stored payment that was paid follows it to the redirect", async ({
    page,
  }) => {
    await seedAccount(email);
    const intentId = randomUUID();
    await answerIntentStatus(page, intentId, "succeeded");
    await signIn(page, email);
    await storeOpenedPayment(page, intentId);

    await page.goto(`/manage-subscription?intentId=${intentId}`);

    await page.waitForURL(ACCOUNT_URL_REGEX);
    expect(await readStoredIntentId(page)).toBeNull();
  });

  test("a stored payment that is still pending shows nothing and keeps its entry", async ({
    page,
  }) => {
    await seedAccount(email);
    const intentId = randomUUID();
    await answerIntentStatus(page, intentId, "pending");
    await signIn(page, email);
    await storeOpenedPayment(page, intentId);

    const statusRead = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === `${V1_INTENTS_PATH}/${intentId}`
    );
    await page.goto(`/manage-subscription?intentId=${intentId}`);
    await statusRead;

    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await readStoredIntentId(page)).toBe(intentId);
  });
  /** A subscribed account on `/account` with the top-up widget open. */
  const openTopupWidget = async (page: Page): Promise<void> => {
    account = await seedAccount(email);
    await seedActiveSubscription(account.userId, planId);
    await installFakeWidget(page);
    await answerTopupIntent(page, "pending");
    await signIn(page, email);
    await page.goto("/account");
    await submitTopup(page, TOPUP_AMOUNT_MAJOR);
    await expect.poll(async () => (await readWidgetCalls(page)).length).toBe(1);
  };

  /** An account on `/manage-subscription` with the subscription widget open. */
  const openSubscriptionWidget = async (page: Page): Promise<StartedIntent> => {
    await seedAccount(email);
    await installFakeWidget(page);
    await signIn(page, email);
    await page.goto("/manage-subscription");
    const started = await clickBuy(page);
    await expect.poll(async () => (await readWidgetCalls(page)).length).toBe(1);

    return started;
  };

  test("a top-up whose widget is only closed returns to the amount form", async ({
    page,
  }) => {
    await openTopupWidget(page);

    await settleWidget(page, "cancel");

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByPlaceholder("Сумма")).toBeVisible({
      timeout: TIMEOUTS.formSubmission,
    });
    await expect(dialog.getByText(DECLINED_TITLE)).toHaveCount(0);
  });

  test("a declined top-up says so and offers to try again", async ({
    page,
  }) => {
    await openTopupWidget(page);

    await settleWidget(page, "fail");

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: DECLINED_TITLE, level: 4 })
    ).toBeVisible({ timeout: TIMEOUTS.formSubmission });
    await dialog.getByRole("button", { name: RETRY_BUTTON_NAME }).click();
    await expect(dialog.getByPlaceholder("Сумма")).toBeVisible();
  });

  test("a top-up reported as paid is never shown as declined", async ({
    page,
  }) => {
    await openTopupWidget(page);

    await settleWidget(page, "success");
    await settleWidget(page, "fail");

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Не ждать" })).toBeVisible({
      timeout: TIMEOUTS.formSubmission,
    });
    await expect(dialog.getByText(DECLINED_TITLE)).toHaveCount(0);
  });

  test("a subscription widget that is only closed leaves the page as it was", async ({
    page,
  }) => {
    await openSubscriptionWidget(page);

    await settleWidget(page, "cancel");

    await expect(
      page.getByRole("button", { name: BUY_BUTTON_NAME })
    ).toBeEnabled({ timeout: TIMEOUTS.formSubmission });
    await expectNoToast(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a declined subscription payment stays on screen until it is retried", async ({
    page,
  }) => {
    await openSubscriptionWidget(page);

    await settleWidget(page, "fail");

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(DECLINED_TITLE)).toBeVisible({
      timeout: TIMEOUTS.formSubmission,
    });
    await expect(dialog.getByText(SUBSCRIPTION_ERROR_TEXT)).toBeVisible();
    await expectNoToast(page);

    await dialog.getByRole("button", { name: RETRY_BUTTON_NAME }).click();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: BUY_BUTTON_NAME })
    ).toBeEnabled();
  });

  test("a subscription payment that cannot be started says why in the dialog", async ({
    page,
  }) => {
    await seedAccount(email);
    await installFakeWidget(page);
    await refuseCreate(page);
    await signIn(page, email);
    await page.goto("/manage-subscription");

    await clickBuy(page);

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(CREATE_FAILED_TITLE)).toBeVisible({
      timeout: TIMEOUTS.formSubmission,
    });
    await expect(dialog.getByText(TOO_MANY_ATTEMPTS_TEXT)).toBeVisible();
    await expect(dialog.getByText(DECLINED_TITLE)).toHaveCount(0);
    await expectNoToast(page);
    await dialog.getByRole("button", { name: RETRY_BUTTON_NAME }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a paid subscription stays unconfirmed after a reload, never declined", async ({
    page,
  }) => {
    const { body } = await openSubscriptionWidget(page);
    // A late or out-of-order `fail` notification: the server reads `failed`.
    await answerIntentStatus(page, body.id, "failed");
    await settleWidget(page, "success");

    await page.reload();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: UNCONFIRMED_TITLE })
    ).toBeVisible({ timeout: UNCONFIRMED_TIMEOUT_MS });
    await expect(dialog.getByText(DECLINED_TITLE)).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: BUY_BUTTON_NAME })
    ).toHaveCount(0);
  });

  /** A reloaded page that reports the decline of a stored payment. */
  const openStoredDecline = async (page: Page): Promise<string> => {
    await seedAccount(email);
    const intentId = randomUUID();
    await answerIntentStatus(page, intentId, "failed");
    await signIn(page, email);
    await storeOpenedPayment(page, intentId);
    await page.goto("/manage-subscription");
    await expect(
      page.getByRole("dialog").getByText(DECLINED_TITLE)
    ).toBeVisible({ timeout: TIMEOUTS.formSubmission });

    return intentId;
  };

  test("a decline is taken down when another tab has since paid", async ({
    page,
  }) => {
    const intentId = await openStoredDecline(page);

    // What the other tab leaves, then the return to this one.
    await page.evaluate((id) => {
      localStorage.setItem("payment_paid_intent_id", id);
      document.dispatchEvent(new Event("visibilitychange"));
    }, intentId);

    await expect(page.getByRole("dialog")).toContainText("Проверка платежа");
    await expect(page.getByText(DECLINED_TITLE)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: RETRY_BUTTON_NAME })
    ).toHaveCount(0);
  });

  test("a dismissed decline does not come back after a reload", async ({
    page,
  }) => {
    const intentId = await openStoredDecline(page);
    await page.getByRole("button", { name: RETRY_BUTTON_NAME }).click();

    const statusRead = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `${V1_INTENTS_PATH}/${intentId}`
    );
    await page.reload();
    await statusRead;
    await page.waitForTimeout(TOAST_SETTLE_MS);

    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(await readStoredIntentId(page)).toBe(intentId);
  });
});
