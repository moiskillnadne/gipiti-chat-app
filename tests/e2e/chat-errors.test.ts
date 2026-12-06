import { expect, type Route, test } from "@playwright/test";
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
