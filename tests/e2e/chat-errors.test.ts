import { expect, type Page, type Route, test } from "@playwright/test";
import { TEST_URLS, TEST_USER, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const CHAT_API_URL = "**/api/chat";
const INPUT_TEST_ID = "multimodal-input";
const ASSISTANT_TEXT = "Ответ после ошибки";
const WAIT_FOR_RESPONSE_TEXT = "дождитесь завершения ответа";
const NETWORK_TOAST_TEXT = "нет связи с сервером";
const HTTP_TOAST_TEXT = "Сервер не смог обработать запрос";

/** UI message stream chunks, in the wire format of `JsonToSseTransformStream`. */
const buildSuccessfulStreamBody = (text: string): string => {
  const chunks = [
    { type: "start" },
    { type: "start-step" },
    { type: "text-start", id: "text-1" },
    { type: "text-delta", id: "text-1", delta: text },
    { type: "text-end", id: "text-1" },
    { type: "finish-step" },
    { type: "finish" },
  ];
  const events = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`);
  return `${events.join("")}data: [DONE]\n\n`;
};

const ERROR_CHUNK_TEXT = "provider secret text";
const INTERRUPTED_TOAST_TEXT = "Ответ прервался из-за ошибки";

const buildErrorStreamBody = (): string => {
  const chunks = [
    { type: "start" },
    { type: "error", errorText: ERROR_CHUNK_TEXT },
  ];
  const events = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`);
  return `${events.join("")}data: [DONE]\n\n`;
};

/** The server never saw the message: what the check after a no-response send gets. */
const stubMessageNotStored = (page: Page): Promise<unknown> =>
  page.route("**/api/chat/*/stream*", (route) =>
    route.fulfill({
      status: 200,
      headers: {
        "content-type": "text/event-stream",
        "x-vercel-ai-ui-message-stream": "v1",
      },
      body: `data: ${JSON.stringify({
        type: "data-resumeState",
        data: { state: "not_stored" },
        transient: true,
      })}\n\ndata: [DONE]\n\n`,
    })
  );

const fulfillWithStream = (route: Route): Promise<void> =>
  route.fulfill({
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "x-vercel-ai-ui-message-stream": "v1",
    },
    body: buildSuccessfulStreamBody(ASSISTANT_TEXT),
  });

type FailingTurn = {
  title: string;
  failFirstRequest: (route: Route) => Promise<void>;
  toastText: string;
};

const failingTurns: FailingTurn[] = [
  {
    title: "a dropped connection",
    failFirstRequest: (route) => route.abort("internetdisconnected"),
    toastText: NETWORK_TOAST_TEXT,
  },
  {
    title: "a 503 page with an HTML body",
    failFirstRequest: (route) =>
      route.fulfill({
        status: 503,
        contentType: "text/html",
        body: "<html><body>Service Unavailable</body></html>",
      }),
    toastText: HTTP_TOAST_TEXT,
  },
  {
    title: "an error chunk in the stream",
    failFirstRequest: (route) =>
      route.fulfill({
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "x-vercel-ai-ui-message-stream": "v1",
        },
        body: buildErrorStreamBody(),
      }),
    toastText: INTERRUPTED_TOAST_TEXT,
  },
];

test.describe("Chat errors", () => {
  test.beforeEach(async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(TEST_USER.email, TEST_USER.password);
    await page.waitForURL(CHAT_URL_REGEX, {
      timeout: TIMEOUTS.formSubmission,
    });
    await stubMessageNotStored(page);
    await page.goto(TEST_URLS.chat);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
  });

  for (const failingTurn of failingTurns) {
    test(`lets the user send again after ${failingTurn.title}`, async ({
      page,
    }) => {
      let requestCount = 0;
      await page.route(CHAT_API_URL, (route) => {
        if (route.request().method() !== "POST") {
          return route.continue();
        }
        requestCount += 1;
        return requestCount === 1
          ? failingTurn.failFirstRequest(route)
          : fulfillWithStream(route);
      });

      const input = page.getByTestId(INPUT_TEST_ID);
      await input.fill("первое сообщение");
      await page.getByTestId("send-button").click();

      await expect(page.getByText(failingTurn.toastText)).toBeVisible();

      await input.fill("второе сообщение");
      await page.getByTestId("send-button").click();
      // The wait toast, if the gate still blocked the submit, appears at once.
      await expect(page.getByText(WAIT_FOR_RESPONSE_TEXT)).not.toBeVisible();

      await expect(page.getByText(ASSISTANT_TEXT)).toBeVisible();
      expect(requestCount).toBe(2);
      await expect(page.getByText(ERROR_CHUNK_TEXT)).toHaveCount(0);
    });
  }
});

const NEW_CHAT_URL_REGEX = /\/chat\/[0-9a-f-]{36}$/;
const NOT_FOUND_TEXT = "Страница не найдена";

test.describe("A first send that the server never accepted", () => {
  test.beforeEach(async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(TEST_USER.email, TEST_USER.password);
    await page.waitForURL(CHAT_URL_REGEX, {
      timeout: TIMEOUTS.formSubmission,
    });
    await stubMessageNotStored(page);
  });

  test("takes the message back, survives a reload and sends again", async ({
    page,
  }) => {
    await page.goto(TEST_URLS.chat);
    const input = page.getByTestId(INPUT_TEST_ID);
    await expect(input).toBeVisible();

    let requestCount = 0;
    await page.route(CHAT_API_URL, (route) => {
      if (route.request().method() !== "POST") {
        return route.continue();
      }
      requestCount += 1;
      return requestCount === 1
        ? route.abort("internetdisconnected")
        : fulfillWithStream(route);
    });

    const text = "сообщение, которое не дошло";
    await input.fill(text);
    await page.getByTestId("send-button").click();

    await expect(page.getByText(NETWORK_TOAST_TEXT)).toBeVisible();
    await expect(page.getByTestId("message-content")).toHaveCount(0);
    await expect(input).toHaveValue(text);
    await expect(page).toHaveURL(NEW_CHAT_URL_REGEX);

    await page.reload();

    await expect(page.getByText(NOT_FOUND_TEXT)).toHaveCount(0);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(text);

    await page.getByTestId("send-button").click();

    await expect(page.getByText(ASSISTANT_TEXT)).toBeVisible();
    expect(requestCount).toBe(2);
  });

  test("a model switch after the failed first send does not 404", async ({
    page,
  }) => {
    await page.goto(TEST_URLS.chat);
    const input = page.getByTestId(INPUT_TEST_ID);
    await expect(input).toBeVisible();
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? route.abort("internetdisconnected")
        : route.continue()
    );

    const text = "текст перед сменой модели";
    await input.fill(text);
    await page.getByTestId("send-button").click();
    await expect(page.getByText(NETWORK_TOAST_TEXT)).toBeVisible();
    await expect(input).toHaveValue(text);

    await page.getByTestId("model-selector-trigger").click();
    await page
      .locator('[role="option"][aria-selected="false"]')
      .first()
      .click();

    await expect(page.getByText(NOT_FOUND_TEXT)).toHaveCount(0);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(text);
  });

  test("takes the message back when the server answers 429", async ({
    page,
  }) => {
    await page.goto(TEST_URLS.chat);
    const input = page.getByTestId(INPUT_TEST_ID);
    await expect(input).toBeVisible();
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 429,
            json: { code: "rate_limit:chat", message: "Слишком часто" },
          })
        : route.continue()
    );

    const text = "сообщение под лимитом";
    await input.fill(text);
    await page.getByTestId("send-button").click();

    await expect(page.getByText("Слишком часто")).toBeVisible();
    await expect(page.getByTestId("message-content")).toHaveCount(0);
    await expect(input).toHaveValue(text);
  });

  test("keeps the message when the server answers 503 after the save", async ({
    page,
  }) => {
    await page.goto(TEST_URLS.chat);
    const input = page.getByTestId(INPUT_TEST_ID);
    await expect(input).toBeVisible();
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 503,
            json: { code: "offline:chat", message: "offline" },
          })
        : route.continue()
    );

    await input.fill("сообщение, которое могло сохраниться");
    await page.getByTestId("send-button").click();

    await expect(page.getByText(NETWORK_TOAST_TEXT)).toBeVisible();
    await expect(page.getByTestId("message-content")).toHaveCount(1);
    await expect(input).toHaveValue("");

    await page.reload();

    await expect(page.getByText(NOT_FOUND_TEXT)).toHaveCount(0);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
    // The resume on mount finds nothing: no row, no toast, composer usable.
    await expect(page.getByTestId("chat-error-row")).toHaveCount(0);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    await page.getByTestId(INPUT_TEST_ID).fill("после перезагрузки");
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(
      "после перезагрузки"
    );
  });

  test("shows an empty chat for a valid id with no chat row", async ({
    page,
  }) => {
    await page.goto(`/chat/${crypto.randomUUID()}`);

    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
    await expect(page.getByText(NOT_FOUND_TEXT)).toHaveCount(0);
  });

  test("still shows the 404 page for an id that is not a UUID", async ({
    page,
  }) => {
    await page.goto("/chat/not-a-uuid");

    await expect(page.getByText(NOT_FOUND_TEXT)).toBeVisible();
  });
});

const ERROR_ROW_TEST_ID = "chat-error-row";
const RETRY_NAME = "Повторить";
const RATE_LIMITED_TEXT = "Модель сейчас перегружена запросами";
const GENERIC_STREAM_TEXT = "Ответ прервался из-за ошибки";
const RAW_PROVIDER_TEXT = "raw provider text with secrets";
const SERVER_RUSSIAN_TEXT =
  "Не удалось обработать запрос из-за ошибки на сервере. Попробуйте ещё раз через минуту.";
const ENGLISH_SERVER_TEXT =
  "You need to sign in to view this chat. Please sign in and try again.";
const UNAUTHORIZED_TEXT = "Сессия закончилась";
const PARTIAL_TEXT = "частичный ответ до сбоя";
const DELETE_URL = "**/api/v1/chats/*/messages*";
const TOO_LONG_TEXT = /Сообщение слишком длинное: 50\s001 из 50\s000 символов/;

/** `start` with a message id and a partial answer, then the error chunk. */
const fulfillWithErrorChunk = (
  route: Route,
  errorText: string
): Promise<void> =>
  route.fulfill({
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "x-vercel-ai-ui-message-stream": "v1",
    },
    body: `${[
      { type: "start", messageId: crypto.randomUUID() },
      { type: "start-step" },
      { type: "text-start", id: "text-1" },
      { type: "text-delta", id: "text-1", delta: PARTIAL_TEXT },
      { type: "error", errorText },
    ]
      .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
      .join("")}data: [DONE]\n\n`,
  });

test.describe("A failed turn in the transcript", () => {
  test.beforeEach(async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(TEST_USER.email, TEST_USER.password);
    await page.waitForURL(CHAT_URL_REGEX, {
      timeout: TIMEOUTS.formSubmission,
    });
    await page.goto(TEST_URLS.chat);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
  });

  test("shows a stream error code inline and retries it", async ({ page }) => {
    const events: string[] = [];
    let userMessageId = "";
    let deletedFromId: string | null = null;
    await page.route(CHAT_API_URL, (route) => {
      if (route.request().method() !== "POST") {
        return route.continue();
      }
      const body = route.request().postDataJSON() as {
        message: { id: string };
      };
      userMessageId = body.message.id;
      events.push("post");
      return events.filter((event) => event === "post").length === 1
        ? fulfillWithErrorChunk(route, "chat_stream:rate_limited")
        : fulfillWithStream(route);
    });
    await page.route(DELETE_URL, (route) => {
      events.push("delete");
      deletedFromId = new URL(route.request().url()).searchParams.get(
        "fromMessageId"
      );
      return route.fulfill({ status: 204 });
    });

    await page.getByTestId(INPUT_TEST_ID).fill("сообщение для повтора");
    await page.getByTestId("send-button").click();

    const row = page.getByTestId(ERROR_ROW_TEST_ID);
    await expect(row).toContainText(RATE_LIMITED_TEXT);
    await expect(row).toHaveAttribute("role", "alert");
    // One place only: the row, not a toast as well.
    await expect(page.getByText(RATE_LIMITED_TEXT)).toHaveCount(1);
    await expect(page.getByText(PARTIAL_TEXT)).toBeVisible();

    await row.getByRole("button", { name: RETRY_NAME }).click();

    await expect(page.getByText(ASSISTANT_TEXT)).toBeVisible();
    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toHaveCount(0);
    await expect(page.getByText(PARTIAL_TEXT)).toHaveCount(0);
    expect(events).toEqual(["post", "delete", "post"]);
    expect(deletedFromId).toBe(userMessageId);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeFocused();
  });

  test("never shows raw provider text from a stream error", async ({
    page,
  }) => {
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? fulfillWithErrorChunk(route, RAW_PROVIDER_TEXT)
        : route.continue()
    );

    await page.getByTestId(INPUT_TEST_ID).fill("сообщение");
    await page.getByTestId("send-button").click();

    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toContainText(
      GENERIC_STREAM_TEXT
    );
    await expect(page.getByText(RAW_PROVIDER_TEXT)).toHaveCount(0);
  });

  test("shows the Russian message of a 500 inline and keeps the message", async ({
    page,
  }) => {
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 500,
            json: { code: "internal:chat", message: SERVER_RUSSIAN_TEXT },
          })
        : route.continue()
    );

    await page.getByTestId(INPUT_TEST_ID).fill("сообщение при сбое сервера");
    await page.getByTestId("send-button").click();

    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toContainText(
      SERVER_RUSSIAN_TEXT
    );
    await expect(page.getByTestId("message-content")).toHaveCount(1);
  });

  test("replaces English server text of a 401 with a Russian message", async ({
    page,
  }) => {
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 401,
            json: { code: "unauthorized:chat", message: ENGLISH_SERVER_TEXT },
          })
        : route.continue()
    );

    const text = "сообщение без сессии";
    await page.getByTestId(INPUT_TEST_ID).fill(text);
    await page.getByTestId("send-button").click();

    await expect(page.getByText(UNAUTHORIZED_TEXT)).toBeVisible();
    await expect(page.getByText("You need to sign in")).toHaveCount(0);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(text);
  });

  test("stops a message over 50,000 characters before sending it", async ({
    page,
  }) => {
    let requestCount = 0;
    await page.route(CHAT_API_URL, (route) => {
      if (route.request().method() === "POST") {
        requestCount += 1;
      }
      return route.continue();
    });

    const input = page.getByTestId(INPUT_TEST_ID);
    const text = "а".repeat(50_001);
    await input.fill(text);
    await page.getByTestId("send-button").click();

    await expect(page.getByText(TOO_LONG_TEXT)).toBeVisible();
    await expect(input).toHaveValue(text);
    expect(requestCount).toBe(0);
  });
});
