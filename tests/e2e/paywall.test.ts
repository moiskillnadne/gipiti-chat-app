import { randomUUID } from "node:crypto";

import { expect, type Page, type Route, test } from "@playwright/test";
import { eq, like } from "drizzle-orm";
import messages from "@/messages/ru.json" with { type: "json" };
import { user } from "@/server/db/schema";
import { installAnalyticsLog, readAnalyticsLog } from "./helpers/analytics-log";
import {
  NBSP_REGEX,
  seedAccount,
  signIn,
  withDatabase,
} from "./helpers/billing-seed";
import {
  answerIntentStatus,
  creditCardTopup,
  ensureCatalogPlan,
  installFakeWidget,
  seedActiveSubscription,
  seedSpender,
  setBalanceLeft,
  setPaywallFlag,
  settleWidget,
  waitForHeldPayment,
  waitForWidget,
} from "./helpers/paywall-seed";

const EMAIL_PREFIX = "e2e-paywall-";
const INPUT_TEST_ID = "multimodal-input";
const QUESTION = "Напиши короткое письмо";
const ANSWER = "Вот письмо";
const ANSWER_DELAY_MS = 1500;
const CUT_NOTICE = messages.chat.errors.answerCutByBalanceAssistant;

const SUBSCRIBE_BUTTON = /Оформить за 999\s₽ в месяц/;
const BANNER_LINK = /^Подписка 999\s₽ в месяц$/;
const TOPUP_BUTTON = /Пополнить один раз, от 500\s₽/;
const PAY_BUTTON = /Перейти к оплате · 500\s₽/;
const EMPTY_BANNER_LINK = /^Подписка .* или пополнение$/;
const ANY_PAY_BUTTON = /Оформить за|Пополнить один раз|Перейти к оплате/;
const PAYWALL_PATH = "/api/v1/me/paywall";
const INTENTS_PATH = "/api/v1/payment-intents";
const ACCOUNT_LINK = /Открыть личный кабинет/;
const ACCOUNT_PAY_BUTTON = /Перейти к оплате/;
const SCRIPT_URL = /\/_next\/static\/.*\.js/;
const WINDOW_MODULE =
  '"[project]/components/paywall/paywall-root.tsx [app-client] (ecmascript)", ((__turbopack_context__';
const APPROVED_TEXT =
  "Каждый месяц с карты спишется 999 ₽. Отменить можно в любой момент. Остаток подписки не переносится на следующий месяц. Бонусы не сгорят. Оформляя подписку, вы принимаете оферту и соглашаетесь на эти списания до отмены. Карты банков РФ, оплата через CloudPayments. Политика конфиденциальности, реквизиты.";

let email = "";
let planId = "";

test.beforeAll(async () => {
  await withDatabase(async (db) => {
    await db.delete(user).where(like(user.email, `${EMAIL_PREFIX}old-%`));
  });
  planId = await ensureCatalogPlan();
});

test.beforeEach(async ({ page, baseURL }) => {
  email = `${EMAIL_PREFIX}${randomUUID().slice(0, 8)}@example.com`;
  await setPaywallFlag(page, true, baseURL as string);
  await installFakeWidget(page);
});

test.afterEach(async () => {
  await withDatabase(async (db) => {
    await db.delete(user).where(eq(user.email, email));
  });
});

const paywall = (page: Page) => page.getByRole("dialog");

const closeWindow = async (page: Page): Promise<void> => {
  await paywall(page).getByRole("button", { name: "Закрыть" }).first().click();
  await expect(paywall(page)).toHaveCount(0);
};

const send = async (page: Page): Promise<void> => {
  await page.getByTestId(INPUT_TEST_ID).fill(QUESTION);
  await page.getByTestId(INPUT_TEST_ID).press("Enter");
};

/** An answer of the model, without the model. */
const fulfillWithAnswer = (route: Route, ...texts: string[]): Promise<void> => {
  const chunks = [
    { type: "start" },
    { type: "start-step" },
    ...(texts.length > 0 ? texts : [ANSWER]).flatMap((delta, index) => [
      { type: "text-start", id: `text-${index}` },
      { type: "text-delta", id: `text-${index}`, delta },
      { type: "text-end", id: `text-${index}` },
    ]),
    { type: "finish-step" },
    // Without a reason the client takes the stream for cut and reconnects.
    { type: "finish", finishReason: "stop" },
  ];

  return route.fulfill({
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "x-vercel-ai-ui-message-stream": "v1",
    },
    body: `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`,
  });
};

/** Resolves once the account has learnt whether it may see the window. */
const waitForEligibility = (page: Page): Promise<unknown> =>
  page.waitForResponse((response) => response.url().includes(PAYWALL_PATH));

/** The events of the window itself: the banner reports showings of its own. */
const countWindowEvents = async (
  page: Page
): Promise<{ shown: number; dismissed: number }> => {
  const log = await readAnalyticsLog(page);

  return {
    shown: log.filter(
      (entry) =>
        entry.name === "paywall_shown" &&
        (entry.props as { surface?: string }).surface === "window"
    ).length,
    dismissed: log.filter((entry) => entry.name === "paywall_dismissed").length,
  };
};

/** Signs in with an empty balance and gets the refusal's window. */
const openByRefusal = async (page: Page): Promise<void> => {
  await seedSpender(email, 0);
  await signIn(page, email);
  // The visit's own window comes first.
  await expect(paywall(page)).toBeVisible();
  await closeWindow(page);
  await send(page);
  await expect(
    paywall(page).getByText("Ваш вопрос сохранён в чате")
  ).toBeVisible();
};

test("shows the window once, then the banner whose link opens it again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await seedSpender(email, 4000);
  await signIn(page, email);

  await expect(
    paywall(page).getByText("Больше половины уже потрачено")
  ).toBeVisible();
  const legal = paywall(page).getByTestId("paywall-legal");
  await expect(legal).toBeInViewport({ ratio: 1 });
  await expect(
    paywall(page).getByRole("button", { name: SUBSCRIBE_BUTTON })
  ).toBeInViewport({ ratio: 1 });
  const paragraphs = await legal.locator("p").allInnerTexts();
  expect(paragraphs.join(" ").replace(NBSP_REGEX, " ")).toBe(APPROVED_TEXT);

  await closeWindow(page);
  await expect(page.getByText("баланса израсходовано")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: BANNER_LINK })).toBeVisible();
  // Longer than the delay of a visit's window.
  await page.waitForTimeout(3000);
  await expect(paywall(page)).toHaveCount(0);

  await page.getByRole("button", { name: BANNER_LINK }).click();
  await expect(
    paywall(page).getByText("Потрачено 60% баланса").first()
  ).toBeVisible();
  await expect(page.getByText("баланса израсходовано")).toHaveCount(0);
});

test("an answer that passes a threshold shows it after a moment", async ({
  page,
}) => {
  const account = await seedSpender(email, 10_000);
  const eligibility = waitForEligibility(page);
  await signIn(page, email);
  await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
  await eligibility;
  // The answer's charge, which the stubbed model does not make.
  await setBalanceLeft(account.userId, 2000);
  // A model takes a while.
  await page.route("**/api/chat", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ANSWER_DELAY_MS));
    await fulfillWithAnswer(route);
  });

  await send(page);

  await expect(page.getByText(ANSWER)).toBeVisible();
  await expect(
    paywall(page).getByText("Потрачено 80% баланса").first()
  ).toBeVisible();
});

test("an answer that comes at once after Enter shows it too", async ({
  page,
}) => {
  const account = await seedSpender(email, 10_000);
  const eligibility = waitForEligibility(page);
  await signIn(page, email);
  await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
  await eligibility;
  await setBalanceLeft(account.userId, 2000);
  await page.route("**/api/chat", (route) => fulfillWithAnswer(route));

  await send(page);

  await expect(
    paywall(page).getByText("Потрачено 80% баланса").first()
  ).toBeVisible();
});

test("an answer that ends before eligibility is known still counts", async ({
  page,
}) => {
  const account = await seedSpender(email, 10_000);
  let releaseEligibility = (): void => {
    // Set by the promise below.
  };
  const isReleased = new Promise<void>((resolve) => {
    releaseEligibility = resolve;
  });
  await page.route(`**${PAYWALL_PATH}`, async (route) => {
    await isReleased;
    await route.continue();
  });
  await page.route("**/api/chat", (route) => fulfillWithAnswer(route));
  await signIn(page, email);
  await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
  await setBalanceLeft(account.userId, 2000);

  await send(page);
  await expect(page.getByText(ANSWER)).toBeVisible();
  // Longer than the chat waits before it reports the end of an answer.
  await page.waitForTimeout(1000);
  releaseEligibility();

  // The threshold's heading, not the one of a visit's window.
  await expect(
    paywall(page).getByText("Потрачено 80% баланса").first()
  ).toBeVisible();
});

test("editing a sent message holds the window off", async ({ page }) => {
  const account = await seedSpender(email, 10_000);
  const eligibility = waitForEligibility(page);
  await signIn(page, email);
  await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
  await eligibility;
  await setBalanceLeft(account.userId, 2000);
  await page.route("**/api/chat", (route) => fulfillWithAnswer(route));

  await send(page);
  await expect(page.getByText(ANSWER)).toBeVisible();
  // Before the window's delay is over, and with no key pressed.
  const question = page.getByTestId("message-user");
  await question.hover();
  await question.getByRole("button", { name: "Редактировать" }).click();
  await expect(page.getByTestId("message-editor")).toBeVisible();

  // Longer than the delay and the pause after a key.
  await page.waitForTimeout(5000);
  await expect(paywall(page)).toHaveCount(0);
});

test("a banner on screen stays there while an answer ends", async ({
  page,
}) => {
  await seedSpender(email, 4000);
  await signIn(page, email);
  await closeWindow(page);
  await expect(page.getByRole("button", { name: BANNER_LINK })).toBeVisible();
  // A window could still be due: none this visit, and 75% not shown yet.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("gipiti:paywall:")) {
        const memory = JSON.parse(localStorage.getItem(key) as string);
        localStorage.setItem(
          key,
          JSON.stringify({ ...memory, lastShownVisit: null })
        );
      }
    }
  });
  // Notes every moment the banner is gone from the page.
  await page.evaluate((linkStart) => {
    const watched = window as unknown as { __isBannerLost: boolean };
    watched.__isBannerLost = false;
    new MutationObserver(() => {
      const isThere = [...document.querySelectorAll("button")].some((button) =>
        button.textContent?.startsWith(linkStart)
      );
      watched.__isBannerLost ||= !isThere;
    }).observe(document.body, { childList: true, subtree: true });
  }, "Подписка");
  await page.route("**/api/chat", (route) => fulfillWithAnswer(route));

  await send(page);
  await expect(page.getByText(ANSWER)).toBeVisible();
  // Longer than the wait for the last parts and the balance.
  await page.waitForTimeout(1500);

  expect(
    await page.evaluate(
      () => (window as unknown as { __isBannerLost: boolean }).__isBannerLost
    )
  ).toBe(false);
});

test("an answer the balance cut opens it", async ({ page }) => {
  await seedSpender(email, 4000);
  await signIn(page, email);
  await closeWindow(page);
  await page.route("**/api/chat", (route) =>
    fulfillWithAnswer(route, ANSWER, CUT_NOTICE)
  );

  await send(page);

  await expect(
    paywall(page).getByText("Не хватает на этот запрос").first()
  ).toBeVisible();
});

test("a tester who has paid sees the state asked for in the address", async ({
  page,
}) => {
  const account = await seedSpender(email, 4000);
  await seedActiveSubscription(account.userId, planId);
  await withDatabase(async (db) => {
    await db
      .update(user)
      .set({ isTester: true })
      .where(eq(user.id, account.userId));
  });
  await signIn(page, email);

  await page.goto("/chat?paywall=75");
  await expect(
    paywall(page).getByText("Потрачено 75% баланса").first()
  ).toBeVisible();
  await closeWindow(page);

  await page.goto("/chat?paywall=empty");
  await expect(
    paywall(page).getByText("Баланс закончился").first()
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("gipiti:paywall:")
      )
    )
  ).toEqual([]);
});

test("a refused request opens it, and the paid question is sent again", async ({
  page,
}) => {
  await openByRefusal(page);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await answerIntentStatus(page, "subscription", "succeeded", 99_900);
  await paywall(page).getByRole("button", { name: SUBSCRIBE_BUTTON }).click();
  await waitForWidget(page);
  await settleWidget(page, "success");

  await expect(paywall(page).getByText("Подписка оформлена")).toBeVisible();
  await page.route("**/api/chat", (route) => fulfillWithAnswer(route));
  await paywall(page).getByRole("button", { name: "Получить ответ" }).click();

  await expect(paywall(page)).toHaveCount(0);
  await expect(page.getByText(ANSWER)).toBeVisible();
});

test("a top-up is the second level, and a closed widget returns to it", async ({
  page,
}) => {
  await openByRefusal(page);
  await paywall(page).getByRole("button", { name: TOPUP_BUTTON }).click();

  await paywall(page).getByRole("button", { name: PAY_BUTTON }).click();
  await waitForWidget(page);
  await settleWidget(page, "cancel");
  await expect(
    paywall(page).getByRole("button", { name: PAY_BUTTON })
  ).toBeEnabled();
  await expect(paywall(page).getByText("Платёж не прошёл")).toHaveCount(0);

  await answerIntentStatus(page, "topup", "succeeded", 50_000);
  await page.evaluate(() => {
    (window as unknown as { __widgetCallbacks: null }).__widgetCallbacks = null;
  });
  await paywall(page).getByRole("button", { name: PAY_BUTTON }).click();
  await waitForWidget(page);
  await settleWidget(page, "success");

  await expect(paywall(page).getByText("Баланс пополнен")).toBeVisible();
  await expect(
    paywall(page).getByRole("button", { name: "Получить ответ" })
  ).toBeVisible();
});

/** Counts the intents made by every tab of the test. */
const countIntents = (page: Page): (() => number) => {
  let made = 0;
  page.context().on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === INTENTS_PATH
    ) {
      made += 1;
    }
  });

  return () => made;
};

/** Presses the pay button of one of the two payments and waits for the widget. */
const startPayment = async (
  page: Page,
  kind: "subscription" | "topup"
): Promise<void> => {
  if (kind === "topup") {
    await paywall(page).getByRole("button", { name: TOPUP_BUTTON }).click();
  }
  await paywall(page)
    .getByRole("button", {
      name: kind === "topup" ? PAY_BUTTON : SUBSCRIBE_BUTTON,
    })
    .click();
  await waitForWidget(page);
};

/** The window says «not confirmed» and has nothing to pay with. */
const expectUnconfirmed = async (page: Page): Promise<void> => {
  await expect(
    paywall(page).getByText("Оплата ещё не подтверждена")
  ).toBeVisible();
  await expect(
    paywall(page).getByRole("button", { name: ANY_PAY_BUTTON })
  ).toHaveCount(0);
};

const openByBanner = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: EMPTY_BANNER_LINK }).click();
};

for (const kind of ["subscription", "topup"] as const) {
  test(`an unconfirmed ${kind} is never offered to be paid again`, async ({
    page,
  }) => {
    const made = countIntents(page);
    await installAnalyticsLog(page);
    await openByRefusal(page);
    // The visit's window and the refusal's.
    const events = await countWindowEvents(page);
    expect(events.shown).toBe(2);
    // A tab that was there before the payment.
    const other = await page.context().newPage();
    await other.goto("/chat");
    await expect(paywall(other)).toBeHidden();
    await answerIntentStatus(
      page.context(),
      kind,
      kind === "topup" ? "pending" : "expired",
      50_000
    );

    await startPayment(page, kind);
    await settleWidget(page, "success");
    await waitForHeldPayment(page);
    if (kind === "topup") {
      await paywall(page).getByRole("button", { name: "Не ждать" }).click();
    }
    await expectUnconfirmed(page);

    // By the banner's link.
    await closeWindow(page);
    await openByBanner(page);
    await expectUnconfirmed(page);

    // By a new reason to open: a refused request.
    await closeWindow(page);
    await send(page);
    await expectUnconfirmed(page);

    // After a reload.
    await closeWindow(page);
    await page.reload();
    await openByBanner(page);
    await expectUnconfirmed(page);
    await paywall(page)
      .getByRole("button", { name: "Проверить оплату" })
      .click();
    await expect(
      paywall(page).getByText("Подтверждения пока нет")
    ).toBeVisible();
    await closeWindow(page);
    // None of the openings on the held payment showed a price.
    expect(await countWindowEvents(page)).toEqual(events);

    // In the tab that was open before.
    if (await paywall(other).isVisible()) {
      await closeWindow(other);
    }
    await openByBanner(other);
    await expectUnconfirmed(other);

    expect(made()).toBe(1);
  });

  test(`a reload while a ${kind} is being confirmed holds it`, async ({
    page,
  }) => {
    const made = countIntents(page);
    await openByRefusal(page);
    await answerIntentStatus(page, kind, "pending", 50_000);

    await startPayment(page, kind);
    await settleWidget(page, "success");
    await waitForHeldPayment(page);
    await page.reload();

    // A payment still being confirmed does not bring the window up by itself.
    await expect(
      page.getByRole("button", { name: EMPTY_BANNER_LINK })
    ).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(paywall(page)).toHaveCount(0);

    await openByBanner(page);
    await expectUnconfirmed(page);
    expect(made()).toBe(1);
  });

  test(`a ${kind} widget closed without paying blocks nothing`, async ({
    page,
  }) => {
    const made = countIntents(page);
    await openByRefusal(page);

    await startPayment(page, kind);
    await settleWidget(page, "cancel");
    await expect(
      paywall(page).getByRole("button", { name: ANY_PAY_BUTTON }).first()
    ).toBeEnabled();
    await page.reload();

    await openByBanner(page);
    await startPayment(page, kind);
    expect(made()).toBe(2);
  });
}

for (const [kind, title] of [
  ["subscription", "Подписка оформлена"],
  ["topup", "Баланс пополнен"],
] as const) {
  test(`a ${kind} paid before a reload shows its result in the window`, async ({
    page,
  }) => {
    await openByRefusal(page);
    if (kind === "topup") {
      await paywall(page).getByRole("button", { name: TOPUP_BUTTON }).click();
    }
    await paywall(page)
      .getByRole("button", {
        name: kind === "topup" ? PAY_BUTTON : SUBSCRIBE_BUTTON,
      })
      .click();
    await waitForWidget(page);
    await answerIntentStatus(page, kind, "succeeded", 50_000);

    await page.reload();

    // The tab comes to the front, as after a bank app. A development build runs
    // the first effect twice, and `usePayment` then drops its check on mount.
    await expect(async () => {
      await page.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange"))
      );
      await expect(paywall(page).getByText(title)).toBeVisible({
        timeout: 2000,
      });
    }).toPass();
    await expect(
      paywall(page).getByRole("button", { name: "Вернуться к чату" })
    ).toBeVisible();
  });
}

for (const button of ["Закрыть", "Попробовать снова"]) {
  test(`a decline left by «${button}» does not come back after a reload`, async ({
    page,
  }) => {
    await openByRefusal(page);
    await answerIntentStatus(page, "subscription", "failed", 99_900);
    await startPayment(page, "subscription");
    await settleWidget(page, "decline");
    await expect(paywall(page).getByText("Банк отклонил оплату")).toBeVisible();

    await paywall(page).getByRole("button", { name: button }).last().click();
    if (button === "Попробовать снова") {
      await expect(
        paywall(page).getByRole("button", { name: SUBSCRIBE_BUTTON })
      ).toBeVisible();
    }
    // What `usePayment` reads after a reload not to report it again.
    const [dismissed, intent] = await page.evaluate(() => [
      localStorage.getItem("payment_dismissed_intent_id"),
      localStorage.getItem("payment_intent_id"),
    ]);
    expect(intent).not.toBeNull();
    expect(dismissed).toBe(intent);
    await page.reload();

    await expect(
      page.getByRole("button", { name: EMPTY_BANNER_LINK })
    ).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(paywall(page)).toHaveCount(0);
    await openByBanner(page);
    await expect(
      paywall(page).getByRole("button", { name: SUBSCRIBE_BUTTON })
    ).toBeVisible();
    await expect(paywall(page).getByText("Банк отклонил оплату")).toHaveCount(
      0
    );
  });
}

const DECLINED_TEXT = /Банк отклонил оплату|Платёж не прошёл/;

/** Tab `other` is left with a declined payment of its own on screen. */
const openDeclinedTab = async (
  page: Page,
  kind: "subscription" | "topup"
): Promise<Page> => {
  const other = await page.context().newPage();
  await installFakeWidget(other);
  await other.goto("/chat");
  await openByBanner(other);
  await startPayment(other, kind);
  await settleWidget(other, "decline");
  await expect(paywall(other).getByText(DECLINED_TEXT).first()).toBeVisible();

  return other;
};

const waitForNoMarker = (page: Page): Promise<unknown> =>
  page.waitForFunction(
    () =>
      !Object.keys(localStorage).some((key) =>
        key.startsWith("gipiti:paywall-payment:")
      )
  );

for (const declined of ["subscription", "topup"] as const) {
  for (const paid of ["subscription", "topup"] as const) {
    for (const isClosed of [true, false]) {
      const state = isClosed ? "closed" : "left open";
      test(`a ${declined} decline overtaken by a ${paid} payment stays gone, window ${state}`, async ({
        page,
      }) => {
        await openByRefusal(page);
        const other = await openDeclinedTab(page, declined);

        // Both tabs: the other one asks about the payment once its hold goes.
        await answerIntentStatus(page.context(), paid, "pending", 50_000);
        await startPayment(page, paid);
        await settleWidget(page, "success");
        await waitForHeldPayment(page);
        await expectUnconfirmed(other);
        if (isClosed) {
          await closeWindow(other);
        }

        await answerIntentStatus(page.context(), paid, "succeeded", 50_000);
        await waitForNoMarker(other);

        // Longer than the wait before a shut window asks to open again.
        await other.waitForTimeout(4000);
        await expect(other.getByText(DECLINED_TEXT)).toHaveCount(0);
        if (isClosed) {
          await expect(paywall(other)).toHaveCount(0);
        } else {
          await expect(
            paywall(other).getByText(
              paid === "topup" ? "Баланс пополнен" : "Подписка оформлена"
            )
          ).toBeVisible();
          await expect(
            paywall(other).getByRole("button", { name: ANY_PAY_BUTTON })
          ).toHaveCount(0);
        }
      });
    }
  }

  test(`a ${declined} decline does not return when the other payment's hold ends unpaid`, async ({
    page,
  }) => {
    await openByRefusal(page);
    const other = await openDeclinedTab(page, declined);

    await answerIntentStatus(page, "topup", "pending", 50_000);
    await startPayment(page, "topup");
    await settleWidget(page, "success");
    await waitForHeldPayment(page);
    await expectUnconfirmed(other);
    // The hold runs out, as after its 45 minutes.
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("gipiti:paywall-payment:")) {
          localStorage.removeItem(key);
        }
      }
    });

    await expect(
      paywall(other).getByRole("button", { name: SUBSCRIBE_BUTTON })
    ).toBeVisible();
    await expect(other.getByText(DECLINED_TEXT)).toHaveCount(0);
  });
}

test("a hold that goes while its status cannot be read stays unconfirmed", async ({
  page,
}) => {
  await openByRefusal(page);
  const other = await openDeclinedTab(page, "topup");
  await answerIntentStatus(page, "topup", "pending", 50_000);
  await other.route("**/api/v1/payment-intents/*", (route) => route.abort());
  await startPayment(page, "topup");
  await settleWidget(page, "success");
  await waitForHeldPayment(page);
  await expectUnconfirmed(other);

  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("gipiti:paywall-payment:")) {
        localStorage.removeItem(key);
      }
    }
  });

  await expect(
    paywall(other).getByText("Подтверждения пока нет")
  ).toBeVisible();
  await expectUnconfirmed(other);
});

/** This account's marker key, and a value that holds a reported payment. */
const buildHold = (
  page: Page,
  kind: "subscription" | "topup"
): Promise<{ key: string; value: string }> =>
  page.evaluate((paidKind) => {
    const memoryKey = Object.keys(localStorage).find((key) =>
      key.startsWith("gipiti:paywall:")
    ) as string;

    return {
      key: memoryKey.replace("gipiti:paywall:", "gipiti:paywall-payment:"),
      value: JSON.stringify({
        kind: paidKind,
        intentId: crypto.randomUUID(),
        expiresAt: Date.now() + 60_000,
      }),
    };
  }, kind);

test("a hold that ran out is asked about before the window offers to pay", async ({
  page,
}) => {
  await openByRefusal(page);
  await closeWindow(page);
  const hold = await buildHold(page, "topup");
  const other = await page.context().newPage();
  await other.goto("/chat");
  await expect(
    other.getByRole("button", { name: EMPTY_BANNER_LINK })
  ).toBeVisible();
  await page.evaluate(
    ({ key, value }) => localStorage.setItem(key, value),
    hold
  );
  await openByBanner(other);
  await expectUnconfirmed(other);
  await closeWindow(other);

  // Its 45 minutes pass: written by the tab itself, so no event tells it.
  await other.evaluate(({ key, value }) => {
    localStorage.setItem(
      key,
      JSON.stringify({ ...JSON.parse(value), expiresAt: Date.now() - 1 })
    );
  }, hold);
  await answerIntentStatus(other, "topup", "succeeded", 50_000);
  await openByBanner(other);

  await expect(paywall(other).getByText("Баланс пополнен")).toBeVisible();
});

test("a hold that came and went before a render is still asked about", async ({
  page,
}) => {
  await openByRefusal(page);
  const hold = await buildHold(page, "topup");
  await answerIntentStatus(page, "topup", "succeeded", 50_000);

  // Both events at once, as a tab back from the background gets them.
  await page.evaluate(({ key, value }) => {
    for (const [oldValue, newValue] of [
      [null, value],
      [value, null],
    ]) {
      window.dispatchEvent(
        new StorageEvent("storage", { key, oldValue, newValue })
      );
    }
  }, hold);

  await expect(paywall(page).getByText("Баланс пополнен")).toBeVisible();
});

for (const kind of ["subscription", "topup"] as const) {
  test(`a payment held elsewhere stops the ${kind} this tab is creating`, async ({
    page,
  }) => {
    await openByRefusal(page);
    const other = await page.context().newPage();
    await other.goto("/chat");
    let releaseIntent = (): void => {
      // Set by the promise below.
    };
    const isReleased = new Promise<void>((resolve) => {
      releaseIntent = resolve;
    });
    await page.route(`**${INTENTS_PATH}`, async (route) => {
      await isReleased;
      await route.continue();
    });
    if (kind === "topup") {
      await paywall(page).getByRole("button", { name: TOPUP_BUTTON }).click();
    }
    const intent = page.waitForRequest(
      (request) =>
        request.method() === "POST" && request.url().endsWith(INTENTS_PATH)
    );
    await paywall(page)
      .getByRole("button", {
        name: kind === "topup" ? PAY_BUTTON : SUBSCRIBE_BUTTON,
      })
      .click();
    await intent;

    const hold = await buildHold(page, "topup");
    await other.evaluate(
      ({ key, value }) => localStorage.setItem(key, value),
      hold
    );
    await expectUnconfirmed(page);
    const answered = page.waitForResponse((response) =>
      response.url().endsWith(INTENTS_PATH)
    );
    releaseIntent();
    await answered;
    // The widget would open right after the intent.
    await page.waitForTimeout(1000);

    expect(
      await page.evaluate(
        () => (window as { __widgetCallbacks?: unknown }).__widgetCallbacks
      )
    ).toBeFalsy();
  });
}

test("a payment reported after its widget was closed is held too", async ({
  page,
}) => {
  const made = countIntents(page);
  await openByRefusal(page);
  await answerIntentStatus(page, "topup", "pending", 50_000);

  await startPayment(page, "topup");
  await settleWidget(page, "cancel");
  await settleWidget(page, "success");
  await waitForHeldPayment(page);
  await page.reload();

  await openByBanner(page);
  await expectUnconfirmed(page);
  expect(made()).toBe(1);
});

test("nothing switches levels while a payment is being created", async ({
  page,
}) => {
  await openByRefusal(page);
  await page.route(`**${INTENTS_PATH}`, () => {
    // Left unanswered: the payment stays «being created».
  });
  const topup = paywall(page).getByRole("button", { name: TOPUP_BUTTON });

  await paywall(page).getByRole("button", { name: SUBSCRIBE_BUTTON }).click();
  await expect(topup).toBeDisabled();

  await closeWindow(page);
  await openByBanner(page);
  await topup.click();
  await paywall(page).getByRole("button", { name: PAY_BUTTON }).click();
  await expect(
    paywall(page).getByRole("button", { name: "Назад" })
  ).toBeDisabled();
});

test("a subscriber sees the banner as it was", async ({ page }) => {
  const account = await seedSpender(email, 4000);
  await seedActiveSubscription(account.userId, planId);
  await signIn(page, email);

  await expect(
    page.getByRole("link", { name: "Проверить баланс" })
  ).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(paywall(page)).toHaveCount(0);
});

test("a top-up made in the account ends the window for the chat behind it", async ({
  page,
}) => {
  const account = await seedSpender(email, 4000);
  await signIn(page, email);
  await closeWindow(page);
  await expect(page.getByRole("button", { name: BANNER_LINK })).toBeVisible();

  // By links, without a page load: what the chat read is still in the cache.
  await page.getByRole("button", { name: "Показать боковую панель" }).click();
  await page.getByRole("link", { name: ACCOUNT_LINK }).click();
  await page.getByRole("button", { name: "Пополнить", exact: true }).click();
  await answerIntentStatus(page, "topup", "succeeded", 75_000);
  await page.getByRole("button", { name: ACCOUNT_PAY_BUTTON }).click();
  await waitForWidget(page);
  await creditCardTopup(account.userId, 75_000);
  await settleWidget(page, "success");
  await page.getByRole("button", { name: "Готово" }).click();
  await page.getByRole("link", { name: "В чат", exact: true }).click();
  await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();

  // The money is spent: a refusal opens the window of whoever is eligible.
  await setBalanceLeft(account.userId, 0);
  await send(page);

  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(paywall(page)).toHaveCount(0);
});

test("a window whose code does not load leaves the chat as it was", async ({
  page,
}) => {
  // The chunk is told by the module it defines: its name says nothing.
  let isBlocked = false;
  await page.route(SCRIPT_URL, async (route: Route) => {
    const response = await route.fetch();
    if ((await response.text()).includes(WINDOW_MODULE)) {
      isBlocked = true;
      return route.abort();
    }

    return route.fulfill({ response });
  });
  await seedAccount({ email, subscriptionPoolMinor: 0, topupPoolMinor: 0 });
  await signIn(page, email);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await send(page);
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Закрыть" }).click();
    await expect(dialog).toHaveCount(0);
  }
  await expect(paywall(page)).toHaveCount(0);
  expect(isBlocked).toBe(true);
});

test("with the flag off a refused request opens the dialog of today", async ({
  page,
  baseURL,
}) => {
  await setPaywallFlag(page, false, baseURL as string);
  await seedSpender(email, 0);
  await signIn(page, email);
  await send(page);

  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(paywall(page)).toHaveCount(0);
});
