import { expect, type Page, type Route, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { SEND_GRACE_AFTER_STOP_MS } from "@/components/composer/send-grace";
import { chat, message, user } from "@/server/db/schema";
import { TEST_URLS, TEST_USER, TIMEOUTS } from "../fixtures";
import { expectIdleComposer } from "../helpers";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const CHAT_API_URL = "**/api/chat";
const STREAM_API_URL = "**/api/chat/*/stream*";
const INPUT_TEST_ID = "multimodal-input";
const ERROR_ROW_TEST_ID = "chat-error-row";
const NOTICE_TEST_ID = "chat-reconnect-notice";
const PARTIAL_TEXT = "Начало ответа";
const FULL_TEXT = "Начало ответа и его продолжение";
const NO_ANSWER_TEXT = "Ответ на это сообщение не получен.";
const OUTDATED_TEXT = "В этом чате появились новые сообщения";
const RETRY_TEST_ID = "chat-error-retry";
const NETWORK_TOAST_TEXT = "нет связи с сервером";
const FIXED_MESSAGE_ID = "fixed-assistant-message";
const SSE_HEADERS = {
  "content-type": "text/event-stream",
  "cache-control": "no-cache",
  "x-vercel-ai-ui-message-stream": "v1",
};

type Chunk = Record<string, unknown>;

const toSse = (chunks: Chunk[], isDone: boolean): string =>
  `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}${
    isDone ? "data: [DONE]\n\n" : ""
  }`;

const textChunks = (messageId: string, text: string): Chunk[] => [
  { type: "start", messageId },
  { type: "start-step" },
  { type: "text-start", id: "text-1" },
  { type: "text-delta", id: "text-1", delta: text },
];

const finishChunks: Chunk[] = [
  { type: "text-end", id: "text-1" },
  { type: "finish-step" },
  { type: "finish", finishReason: "stop" },
];

/** A body that just ends after the partial answer: the connection was cut. */
const fulfillWithCutStream = (route: Route): Promise<void> =>
  route.fulfill({
    status: 200,
    headers: SSE_HEADERS,
    body: toSse(textChunks(crypto.randomUUID(), PARTIAL_TEXT), false),
  });

const fulfillWithTurnState = (
  route: Route,
  state: "not_stored" | "pending" | "finished" | "abandoned" | "outdated"
): Promise<void> => {
  const chunks: Chunk[] = [
    { type: "data-resumeState", data: { state }, transient: true },
  ];
  if (state === "finished") {
    chunks.push({
      type: "data-appendMessage",
      data: JSON.stringify({
        id: crypto.randomUUID(),
        role: "assistant",
        parts: [{ type: "text", text: FULL_TEXT }],
        metadata: { createdAt: new Date().toISOString() },
      }),
      transient: true,
    });
  }
  return route.fulfill({
    status: 200,
    headers: SSE_HEADERS,
    body: toSse(chunks, true),
  });
};

type TurnRecorder = {
  userMessageIds: string[];
  turnIds: string[];
  afterMessageIds: (string | null)[];
};

/** Records the user message of each POST and the `afterMessageId` of each GET. */
const recordTurn = async (
  page: Page,
  handlers: {
    post: (route: Route, postCount: number) => Promise<void>;
    get: (route: Route, getCount: number) => Promise<void>;
  }
): Promise<TurnRecorder> => {
  const recorder: TurnRecorder = {
    userMessageIds: [],
    turnIds: [],
    afterMessageIds: [],
  };
  await page.route(CHAT_API_URL, (route) => {
    if (route.request().method() !== "POST") {
      return route.continue();
    }
    const body = route.request().postDataJSON() as {
      message: { id: string };
      turnId: string;
    };
    recorder.userMessageIds.push(body.message.id);
    recorder.turnIds.push(body.turnId);
    return handlers.post(route, recorder.userMessageIds.length);
  });
  await page.route(STREAM_API_URL, (route) => {
    const url = new URL(route.request().url());
    recorder.afterMessageIds.push(url.searchParams.get("afterMessageId"));
    return handlers.get(route, recorder.afterMessageIds.length);
  });
  return recorder;
};

const sendMessage = async (page: Page, text: string): Promise<void> => {
  await page.getByTestId(INPUT_TEST_ID).fill(text);
  await page.getByTestId("send-button").click();
};

const FULL_ANSWER_STREAM = (messageId: string): string =>
  toSse([...textChunks(messageId, FULL_TEXT), ...finishChunks], true);

const fulfillWithFullAnswer = (route: Route): Promise<void> =>
  route.fulfill({
    status: 200,
    headers: SSE_HEADERS,
    body: FULL_ANSWER_STREAM(crypto.randomUUID()),
  });

const neverAnswer = (): Promise<void> =>
  new Promise<void>(() => {
    // A request the server never answers.
  });

/** A chat of the test user whose last message is the user's, with no answer. */
const seedUnansweredChat = async (): Promise<string> => {
  const client = postgres(process.env.POSTGRES_URL ?? "");
  const db = drizzle(client);
  try {
    const [owner] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, TEST_USER.email));
    const chatId = crypto.randomUUID();
    await db.insert(chat).values({
      id: chatId,
      createdAt: new Date(),
      title: "Чат без ответа",
      userId: owner.id,
    });
    await db.insert(message).values({
      id: crypto.randomUUID(),
      chatId,
      role: "user",
      parts: [{ type: "text", text: "вопрос без ответа" }],
      attachments: [],
      createdAt: new Date(),
    });
    return chatId;
  } finally {
    await client.end();
  }
};

/**
 * Runs in the page: clicks Stop and then, as soon as Send takes its slot, clicks
 * Send, the way the second click of a double-click lands. Nothing but the app's
 * own render sits between the two clicks. False when Send never appeared.
 */
const clickStopThenSendAtOnce = async (): Promise<boolean> => {
  const SEND_WAIT_MS = 5000;
  document
    .querySelector<HTMLButtonElement>('[data-testid="stop-button"]')
    ?.click();
  const deadlineMs = performance.now() + SEND_WAIT_MS;
  while (performance.now() < deadlineMs) {
    const sendButton = document.querySelector<HTMLButtonElement>(
      '[data-testid="send-button"]'
    );
    if (sendButton) {
      sendButton.click();
      return true;
    }
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
  return false;
};

/**
 * Runs in the page: clicks Stop and then, as soon as it is gone, the microphone
 * that took its slot, the way the second click of a double-click lands. False
 * when Stop never went away.
 */
const clickStopThenMicAtOnce = async (): Promise<boolean> => {
  const STOP_WAIT_MS = 5000;
  // Never answers, so a dictation that did start stays on screen.
  navigator.mediaDevices.getUserMedia = () =>
    new Promise<MediaStream>(() => {
      // Left pending.
    });
  document
    .querySelector<HTMLButtonElement>('[data-testid="stop-button"]')
    ?.click();
  const deadlineMs = performance.now() + STOP_WAIT_MS;
  while (performance.now() < deadlineMs) {
    if (!document.querySelector('[data-testid="stop-button"]')) {
      document
        .querySelector<HTMLButtonElement>('[data-testid="voice-button"]')
        ?.click();
      return true;
    }
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
  return false;
};

const login = async (page: Page): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(TEST_USER.email, TEST_USER.password);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
};

const expectAnswerShownOnce = async (page: Page): Promise<void> => {
  await expect(page.getByText(FULL_TEXT, { exact: true })).toHaveCount(1);
  // FULL_TEXT starts with PARTIAL_TEXT: a doubled or leftover partial shows here.
  await expect(page.getByText(PARTIAL_TEXT, { exact: true })).toHaveCount(0);
};

test.describe("Reconnecting to a turn", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await page.goto(TEST_URLS.chat);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
  });

  test("shows the finished answer the server reports, once, without a reload", async ({
    page,
  }) => {
    const recorder = await recordTurn(page, {
      post: fulfillWithCutStream,
      get: (route) => fulfillWithTurnState(route, "finished"),
    });
    await page.evaluate(() => {
      (window as unknown as { __noReload: boolean }).__noReload = true;
    });

    await sendMessage(page, "вопрос");

    await expect(page.getByText(PARTIAL_TEXT)).toBeVisible();
    await expect(page.getByTestId(NOTICE_TEST_ID)).toBeVisible();
    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
    await expectAnswerShownOnce(page);
    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toHaveCount(0);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    expect(recorder.afterMessageIds).toEqual([recorder.userMessageIds[0]]);
    expect(
      await page.evaluate(
        () => (window as unknown as { __noReload?: boolean }).__noReload
      )
    ).toBe(true);
  });

  test("keeps asking while the turn is pending, busy and without a retry, then shows the answer", async ({
    page,
  }) => {
    const recorder = await recordTurn(page, {
      post: fulfillWithCutStream,
      get: (route, count) =>
        fulfillWithTurnState(route, count < 3 ? "pending" : "finished"),
    });

    await sendMessage(page, "вопрос");

    await expect(page.getByTestId(NOTICE_TEST_ID)).toBeVisible();
    await expect(page.getByTestId("stop-button")).toBeVisible();
    await expect.poll(() => recorder.afterMessageIds.length).toBeGreaterThan(1);
    // Still asking: busy, no row, no retry, and the partial answer stays put.
    await expect(page.getByTestId("stop-button")).toBeVisible();
    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toHaveCount(0);
    await expect(page.getByTestId(RETRY_TEST_ID)).toHaveCount(0);
    await expect(page.getByText(PARTIAL_TEXT, { exact: true })).toBeVisible();

    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
    await expectAnswerShownOnce(page);
    await expect(page.getByTestId(RETRY_TEST_ID)).toHaveCount(0);
    expect(recorder.afterMessageIds).toHaveLength(3);
    expect(new Set(recorder.afterMessageIds)).toEqual(
      new Set([recorder.userMessageIds[0]])
    );
  });

  test("offers the retry only when the server says the turn was abandoned", async ({
    page,
  }) => {
    await recordTurn(page, {
      post: fulfillWithCutStream,
      get: (route) => fulfillWithTurnState(route, "abandoned"),
    });

    await sendMessage(page, "вопрос");

    const row = page.getByTestId(ERROR_ROW_TEST_ID);
    await expect(row).toContainText(NO_ANSWER_TEXT);
    await expect(row.getByTestId(RETRY_TEST_ID)).toBeVisible();
    await expect(page.getByText(PARTIAL_TEXT, { exact: true })).toBeVisible();
    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
  });

  test("says the chat moved on, without a retry, when the anchor is outdated", async ({
    page,
  }) => {
    await recordTurn(page, {
      post: fulfillWithCutStream,
      get: (route) => fulfillWithTurnState(route, "outdated"),
    });

    await sendMessage(page, "вопрос");

    const row = page.getByTestId(ERROR_ROW_TEST_ID);
    await expect(row).toContainText(OUTDATED_TEXT);
    await expect(page.getByTestId(RETRY_TEST_ID)).toHaveCount(0);
    await expectIdleComposer(page);
    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
  });

  test("probes first and drops the partial answer only for a live replay", async ({
    page,
  }) => {
    const recorder = await recordTurn(page, {
      post: fulfillWithCutStream,
      get: fulfillWithFullAnswer,
    });

    await sendMessage(page, "вопрос");

    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
    await expectAnswerShownOnce(page);
    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toHaveCount(0);
    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
    // The probe, then the resumed read: both name the user's message.
    expect(recorder.afterMessageIds).toEqual([
      recorder.userMessageIds[0],
      recorder.userMessageIds[0],
    ]);
  });

  test("a body cut by a network error, then a live replay with the same message id, shows the answer once", async ({
    page,
  }) => {
    // The Chrome path: the SDK treats this error as a disconnect and remembers
    // the partial answer for its own resume.
    await page.addInitScript(() => {
      const realFetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const request = new Request(input, init);
        const isChatPost =
          request.method === "POST" &&
          new URL(request.url).pathname === "/api/chat";
        if (!isChatPost) {
          return realFetch(input, init);
        }
        const response = await realFetch(input, init);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const brokenBody = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes);
            controller.error(new TypeError("network error"));
          },
        });
        return new Response(brokenBody, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      };
    });
    await page.goto(TEST_URLS.chat);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
    const recorder = await recordTurn(page, {
      post: (route) =>
        route.fulfill({
          status: 200,
          headers: SSE_HEADERS,
          body: toSse(textChunks(FIXED_MESSAGE_ID, PARTIAL_TEXT), false),
        }),
      get: (route) =>
        route.fulfill({
          status: 200,
          headers: SSE_HEADERS,
          body: FULL_ANSWER_STREAM(FIXED_MESSAGE_ID),
        }),
    });

    await sendMessage(page, "вопрос");

    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
    await expectAnswerShownOnce(page);
    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toHaveCount(0);
    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
    // The probe, then the replay: both name the user's message.
    expect(recorder.afterMessageIds).toEqual([
      recorder.userMessageIds[0],
      recorder.userMessageIds[0],
    ]);
  });

  test("Stop cancels the loop at once, tells the server which turn, and asks no more", async ({
    page,
  }) => {
    const stopBodies: { turnId: string }[] = [];
    await page.route("**/api/chat/*/stop", (route) => {
      stopBodies.push(route.request().postDataJSON() as { turnId: string });
      return route.fulfill({ status: 200, json: {} });
    });
    const recorder = await recordTurn(page, {
      post: fulfillWithCutStream,
      get: neverAnswer,
    });

    await sendMessage(page, "вопрос");
    await expect(page.getByTestId(NOTICE_TEST_ID)).toBeVisible();
    await expect.poll(() => recorder.afterMessageIds.length).toBe(1);

    await page.getByTestId("stop-button").click();

    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
    await expectIdleComposer(page);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeEnabled();
    // The positive condition: the server was told, then nothing else happens.
    await expect.poll(() => stopBodies.length).toBe(1);
    expect(stopBodies[0].turnId).toBe(recorder.turnIds[0]);
    expect(recorder.afterMessageIds).toHaveLength(1);
    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toHaveCount(0);
    await expect(page.getByText(PARTIAL_TEXT)).toBeVisible();
  });

  test("a double-click on Stop with an empty field does not start a dictation", async ({
    page,
  }) => {
    await page.route("**/api/chat/*/stop", (route) =>
      route.fulfill({ status: 200, json: {} })
    );
    await recordTurn(page, { post: fulfillWithCutStream, get: neverAnswer });
    await sendMessage(page, "вопрос");
    await expect(page.getByTestId(NOTICE_TEST_ID)).toBeVisible();
    const mic = page.getByTestId("voice-button");

    const hasClickedMic = await page.evaluate(clickStopThenMicAtOnce);

    expect(hasClickedMic).toBe(true);
    await page.waitForTimeout(SEND_GRACE_AFTER_STOP_MS + 100);
    await expect(page.getByTestId("voice-recording-bar")).toHaveCount(0);

    // The grace has passed: the same button starts a dictation.
    await mic.click();
    await expect(page.getByTestId("voice-recording-bar")).toBeVisible();
  });

  test("a click on Send right after Stop does not send the draft, a later one does", async ({
    page,
  }) => {
    await page.route("**/api/chat/*/stop", (route) =>
      route.fulfill({ status: 200, json: {} })
    );
    const recorder = await recordTurn(page, {
      post: (route, postCount) =>
        postCount === 1
          ? fulfillWithCutStream(route)
          : fulfillWithFullAnswer(route),
      get: neverAnswer,
    });
    const draft = "черновик следующего вопроса";

    await sendMessage(page, "вопрос");
    await expect(page.getByTestId(NOTICE_TEST_ID)).toBeVisible();
    await page.getByTestId(INPUT_TEST_ID).fill(draft);

    const hasClickedSend = await page.evaluate(clickStopThenSendAtOnce);

    expect(hasClickedSend).toBe(true);
    await page.waitForTimeout(SEND_GRACE_AFTER_STOP_MS + 100);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(draft);
    expect(recorder.userMessageIds).toHaveLength(1);

    // The grace has passed: the same button sends.
    await page.getByTestId("send-button").click();

    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
    expect(recorder.userMessageIds).toHaveLength(2);
  });

  test("a probe answered 401 ends the loop with the session row and asks no more", async ({
    page,
  }) => {
    const recorder = await recordTurn(page, {
      post: fulfillWithCutStream,
      get: (route) =>
        route.fulfill({
          status: 401,
          json: { code: "unauthorized:chat", message: "You need to sign in" },
        }),
    });

    await sendMessage(page, "вопрос");

    const row = page.getByTestId(ERROR_ROW_TEST_ID);
    await expect(row).toContainText("Сессия закончилась");
    await expect(page.getByTestId(RETRY_TEST_ID)).toHaveCount(0);
    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
    await expectIdleComposer(page);
    expect(recorder.afterMessageIds).toHaveLength(1);
  });

  test("during the loop nothing can re-run the turn, and everything is back after it", async ({
    page,
  }) => {
    const recorder = await recordTurn(page, {
      post: (route, postCount) =>
        postCount === 1
          ? fulfillWithFullAnswer(route)
          : fulfillWithCutStream(route),
      get: (route, count) =>
        fulfillWithTurnState(route, count < 3 ? "pending" : "finished"),
    });

    await sendMessage(page, "первый вопрос");
    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
    // Before the loop the previous answer can be regenerated and the question edited.
    await expect(page.getByTestId("message-regenerate")).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Редактировать" })
    ).toHaveCount(1);

    await sendMessage(page, "второй вопрос");
    await expect(page.getByTestId(NOTICE_TEST_ID)).toBeVisible();
    await expect(page.getByTestId("message-regenerate")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Редактировать" })
    ).toHaveCount(0);
    // Still asking after the first answer: the controls stay away.
    await expect.poll(() => recorder.afterMessageIds.length).toBeGreaterThan(1);
    await expect(page.getByTestId("message-regenerate")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Редактировать" })
    ).toHaveCount(0);

    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
    await expect(page.getByTestId("message-regenerate")).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Редактировать" })
    ).toHaveCount(2);
  });

  test("renders a stream with keep-alive parts between the deltas", async ({
    page,
  }) => {
    const recorder = await recordTurn(page, {
      post: (route) =>
        route.fulfill({
          status: 200,
          headers: SSE_HEADERS,
          body: toSse(
            [
              { type: "start", messageId: crypto.randomUUID() },
              { type: "start-step" },
              { type: "data-keepalive", data: Date.now(), transient: true },
              { type: "text-start", id: "text-1" },
              { type: "text-delta", id: "text-1", delta: "Один " },
              { type: "data-keepalive", data: Date.now(), transient: true },
              { type: "text-delta", id: "text-1", delta: "ответ" },
              { type: "data-keepalive", data: Date.now(), transient: true },
              ...finishChunks,
            ],
            true
          ),
        }),
      get: (route) => route.abort(),
    });

    await sendMessage(page, "вопрос");

    await expect(page.getByText("Один ответ")).toBeVisible();
    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toHaveCount(0);
    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
    expect(recorder.afterMessageIds).toHaveLength(0);
  });
});

test.describe("A send that got no response", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await page.goto(TEST_URLS.chat);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
  });

  test("takes it back only after the grace period, when the server never saw it", async ({
    page,
  }) => {
    const recorder = await recordTurn(page, {
      post: (route) => route.abort("internetdisconnected"),
      get: (route) => fulfillWithTurnState(route, "not_stored"),
    });

    const text = "сообщение, которое не дошло";
    const sentAt = Date.now();
    await sendMessage(page, text);

    await expect(page.getByTestId(NOTICE_TEST_ID)).toBeVisible();
    await expect(page.getByText(NETWORK_TOAST_TEXT)).toBeVisible();
    // `not_stored` is no proof in the first 20 s: it was asked again until then.
    expect(Date.now() - sentAt).toBeGreaterThanOrEqual(20_000);
    expect(recorder.afterMessageIds.length).toBeGreaterThan(2);
    expect(new Set(recorder.afterMessageIds)).toEqual(
      new Set([recorder.userMessageIds[0]])
    );
    await expect(page.getByTestId("message-content")).toHaveCount(0);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(text);
    await expect(page.getByTestId(NOTICE_TEST_ID)).toHaveCount(0);
  });

  test("keeps it and shows the answer when the server has it (pending, then finished)", async ({
    page,
  }) => {
    const recorder = await recordTurn(page, {
      post: (route) => route.abort("internetdisconnected"),
      get: (route, count) =>
        fulfillWithTurnState(route, count < 2 ? "pending" : "finished"),
    });

    await sendMessage(page, "сообщение, которое дошло");

    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
    await expect(page.getByTestId("message-content")).toHaveCount(2);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue("");
    await expect(page.getByText(NETWORK_TOAST_TEXT)).toHaveCount(0);
    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toHaveCount(0);
    expect(recorder.afterMessageIds).toHaveLength(2);
  });

  test("shows the retry row, and keeps the stored message, for a re-send the server never saw", async ({
    page,
  }) => {
    const recorder = await recordTurn(page, {
      post: (route, postCount) =>
        postCount === 1
          ? fulfillWithFullAnswer(route)
          : route.abort("internetdisconnected"),
      get: (route) => fulfillWithTurnState(route, "not_stored"),
    });
    await page.route("**/api/v1/chats/*/messages*", (route) =>
      route.fulfill({ status: 204 })
    );

    await sendMessage(page, "вопрос");
    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();

    await page.getByTestId("message-content").first().hover();
    await page.getByRole("button", { name: "Редактировать" }).click();
    await page.getByTestId("message-editor").fill("исправленный вопрос");
    await page.getByTestId("message-editor-send-button").click();

    const row = page.getByTestId(ERROR_ROW_TEST_ID);
    await expect(row).toContainText(NETWORK_TOAST_TEXT);
    await expect(row.getByTestId(RETRY_TEST_ID)).toBeVisible();
    // The edited message is still in the list: nothing was undone.
    await expect(page.getByText("исправленный вопрос")).toBeVisible();
    expect(recorder.userMessageIds).toHaveLength(2);
  });
});

test.describe("A chat opened on a message with no answer", () => {
  const openSeededChat = async (page: Page): Promise<string> => {
    await login(page);
    const chatId = await seedUnansweredChat();
    return chatId;
  };

  test("shows the answer the server has", async ({ page }) => {
    const chatId = await openSeededChat(page);
    await page.route(STREAM_API_URL, (route) =>
      fulfillWithTurnState(route, "finished")
    );

    await page.goto(`/chat/${chatId}`);

    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
    await expect(page.getByTestId(ERROR_ROW_TEST_ID)).toHaveCount(0);
  });

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 375, height: 780 },
  ]) {
    test(`shows one block for a live answer at ${viewport.width} px`, async ({
      page,
    }) => {
      const chatId = await openSeededChat(page);
      await page.setViewportSize(viewport);
      // The order of the real stream: the model comes before `start`.
      await page.route(STREAM_API_URL, (route) =>
        route.fulfill({
          status: 200,
          headers: SSE_HEADERS,
          body: toSse(
            [
              { type: "data-modelId", data: "deepseek-v4.1-flash-1214" },
              {
                type: "data-turnId",
                data: crypto.randomUUID(),
                transient: true,
              },
              ...textChunks(crypto.randomUUID(), FULL_TEXT),
              ...finishChunks,
            ],
            true
          ),
        })
      );

      await page.goto(`/chat/${chatId}`);

      await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
      await expect(page.getByTestId("message-assistant")).toHaveCount(1);
    });
  }

  test("waits while the turn is pending, then shows the answer", async ({
    page,
  }) => {
    const chatId = await openSeededChat(page);
    let getCount = 0;
    await page.route(STREAM_API_URL, (route) => {
      getCount += 1;
      return fulfillWithTurnState(route, getCount < 3 ? "pending" : "finished");
    });

    await page.goto(`/chat/${chatId}`);

    await expect(page.getByTestId(NOTICE_TEST_ID)).toContainText(
      "Ответ ещё готовится"
    );
    await expect(page.getByTestId(RETRY_TEST_ID)).toHaveCount(0);
    await expect(page.getByText(FULL_TEXT, { exact: true })).toBeVisible();
    expect(getCount).toBe(3);
  });

  test("Stop with no turn id ends the loop with the connection row, not silence", async ({
    page,
  }) => {
    const chatId = await openSeededChat(page);
    let stopRequests = 0;
    await page.route("**/api/chat/*/stop", (route) => {
      stopRequests += 1;
      return route.fulfill({ status: 200, json: {} });
    });
    await page.route(STREAM_API_URL, (route) =>
      fulfillWithTurnState(route, "pending")
    );

    await page.goto(`/chat/${chatId}`);
    await expect(page.getByTestId(NOTICE_TEST_ID)).toBeVisible();
    await page.getByTestId("stop-button").click();

    const row = page.getByTestId(ERROR_ROW_TEST_ID);
    await expect(row).toContainText("Связь прервалась во время ответа");
    await expect(page.getByTestId(RETRY_TEST_ID)).toHaveCount(0);
    await expectIdleComposer(page);
    expect(stopRequests).toBe(0);
  });

  test("offers the retry once the server says the turn was abandoned", async ({
    page,
  }) => {
    const chatId = await openSeededChat(page);
    await page.route(STREAM_API_URL, (route) =>
      fulfillWithTurnState(route, "abandoned")
    );

    await page.goto(`/chat/${chatId}`);

    const row = page.getByTestId(ERROR_ROW_TEST_ID);
    await expect(row).toContainText(NO_ANSWER_TEXT);
    await expect(row.getByTestId(RETRY_TEST_ID)).toBeVisible();
  });
});
