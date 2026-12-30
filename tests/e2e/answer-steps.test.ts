/**
 * The compact line of thoughts and steps and its window «Ход ответа», behind
 * the `isAnswerStepsEnabled` flag. The answer stream is faked in the page
 * (`fetch` of `POST /api/chat`) and fed chunk by chunk from the test.
 */
import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { encryptOverrides } from "flags";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import { chat, message, user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const SEED_PASSWORD = "TestPassword123!";
const PHONE_VIEWPORT = { width: 375, height: 700 };
const OUTCOME = "Искал в интернете · 2 сайта";
const ANSWER = "Курс сегодня такой.";

const searchPart = {
  type: "tool-webSearch",
  toolCallId: "seed-search",
  state: "output-available",
  input: { query: "курс доллара" },
  output: {
    results: [
      { url: "https://example.com/rates", title: "A", content: "a" },
      { url: "https://example.org/usd", title: "B", content: "b" },
    ],
  },
};

const withDatabase = async <Result>(
  run: (db: ReturnType<typeof drizzle>) => Promise<Result>
): Promise<Result> => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed chats");
  }
  const client = postgres(connectionString);
  try {
    return await run(drizzle(client));
  } finally {
    await client.end();
  }
};

/** An account of its own with one chat whose answer used a search. */
const seedChat = (accountEmail: string): Promise<string> =>
  withDatabase(async (db) => {
    const [account] = await db
      .insert(user)
      .values({
        email: accountEmail,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });
    const chatId = randomUUID();
    const startTime = Date.now() - 600_000;
    await db.insert(chat).values({
      id: chatId,
      title: "E2E answer steps",
      userId: account.id,
      createdAt: new Date(startTime),
    });
    const turn = [
      { role: "user", parts: [{ type: "text", text: "Какой курс?" }] },
      {
        role: "assistant",
        parts: [searchPart, { type: "text", text: ANSWER }],
      },
    ];
    await db.insert(message).values(
      turn.map(({ role, parts }, index) => ({
        id: randomUUID(),
        chatId,
        role,
        parts,
        attachments: [],
        createdAt: new Date(startTime + (index + 1) * 1000),
      }))
    );
    return chatId;
  });

type StreamWindow = Window & {
  pushChunks?: (chunks: object[]) => void;
  endStream?: () => void;
};

/** Answers `POST /api/chat` with a stream the test writes into. */
const installFakeStream = (): void => {
  const target = window as StreamWindow;
  const realFetch = window.fetch;
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!(url.endsWith("/api/chat") && init?.method === "POST")) {
      return realFetch(input, init);
    }
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        target.pushChunks = (chunks) => {
          for (const chunk of chunks) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`)
            );
          }
        };
        target.endStream = () => {
          target.pushChunks?.([
            { type: "finish-step" },
            { type: "finish", finishReason: "stop" },
          ]);
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        };
      },
    });
    return Promise.resolve(
      new Response(body, {
        headers: {
          "content-type": "text/event-stream",
          "x-vercel-ai-ui-message-stream": "v1",
        },
      })
    );
  };
};

const push = async (page: Page, ...chunks: object[]): Promise<void> => {
  await page.waitForFunction(() =>
    Boolean((window as StreamWindow).pushChunks)
  );
  await page.evaluate(
    (sent) => (window as StreamWindow).pushChunks?.(sent),
    chunks
  );
};

const searchInput = (toolCallId: string, query: string): object => ({
  type: "tool-input-available",
  toolCallId,
  toolName: "webSearch",
  input: { query },
});

const searchOutput = (toolCallId: string): object => ({
  type: "tool-output-available",
  toolCallId,
  output: searchPart.output,
});

const textChunks = (id: string, delta: string): object[] => [
  { type: "text-start", id },
  { type: "text-delta", id, delta },
  { type: "text-end", id },
];

const setFlag = async (page: Page, baseUrl: string): Promise<void> => {
  const value = await encryptOverrides(
    { isAnswerStepsEnabled: true },
    process.env.FLAGS_SECRET
  );
  await page.context().addCookies([
    {
      name: "vercel-flag-overrides",
      value,
      url: new URL("/", baseUrl).href,
    },
  ]);
};

let email = "";
let chatId = "";

test.beforeEach(async ({ page }) => {
  email = `e2e-answer-steps-${randomUUID().slice(0, 8)}@example.com`;
  chatId = await seedChat(email);
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(email, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
  await page.addInitScript(installFakeStream);
});

test.afterEach(async () => {
  await withDatabase((db) => db.delete(user).where(eq(user.email, email)));
});

const openChat = async (page: Page): Promise<void> => {
  await page.goto(`/chat/${chatId}`);
  await expect(page.getByTestId("message-upvote").last()).toBeVisible();
};

const send = async (page: Page, text: string): Promise<void> => {
  await page.getByTestId("multimodal-input").fill(text);
  await page.getByTestId("send-button").click();
};

test("shows the old card while the flag is off", async ({ page }) => {
  await openChat(page);

  await expect(page.getByTestId("message-assistant")).toContainText(
    "курс доллара"
  );
  await expect(page.getByTestId("answer-steps")).toHaveCount(0);
});

test.describe("with the flag on", () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await setFlag(page, baseURL ?? "");
  });

  test("shows the outcome and opens a popover that gives the focus back", async ({
    page,
  }) => {
    await openChat(page);
    const line = page.getByTestId("answer-steps-line");
    const trigger = page.getByTestId("answer-steps-trigger");
    const stepsWindow = page.getByTestId("answer-steps-window");

    await expect(line).toContainText(OUTCOME);
    await expect(page.getByTestId("answer-status")).toBeEmpty();
    await expect(stepsWindow).toHaveCount(0);

    await trigger.click();
    await expect(stepsWindow).toContainText("Искал «курс доллара»");
    // A popover under the line, not a sheet over the screen.
    const lineBox = await line.boundingBox();
    await expect
      .poll(async () => (await stepsWindow.boundingBox())?.y ?? 0)
      .toBeGreaterThan((lineBox?.y ?? 0) + (lineBox?.height ?? 0));
    await expect(
      stepsWindow.getByRole("link", { name: "example.com" })
    ).toHaveAttribute("rel", "noopener noreferrer");
    // Nothing of the watched-while-working row on a finished answer.
    await expect(stepsWindow).not.toContainText("Ответ готов");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");

    await page.keyboard.press("Escape");
    await expect(stepsWindow).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await page.mouse.click(5, 300);
    await expect(stepsWindow).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await stepsWindow.getByRole("button", { name: "Закрыть" }).click();
    await expect(stepsWindow).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await trigger.click();
    await expect(stepsWindow).toHaveCount(0);
  });

  test("opens a bottom sheet on a phone", async ({ page }) => {
    await page.setViewportSize(PHONE_VIEWPORT);
    await openChat(page);
    const trigger = page.getByTestId("answer-steps-trigger");
    const sheet = page.getByRole("dialog", { name: "Ход ответа" });

    await trigger.click();
    await expect(sheet).toContainText("Искал «курс доллара»");
    // The sheet lies along the bottom edge of the screen.
    await expect
      .poll(async () => {
        const box = await sheet.boundingBox();
        return box && [box.x, box.width, Math.round(box.y + box.height)];
      })
      .toEqual([0, PHONE_VIEWPORT.width, PHONE_VIEWPORT.height]);

    await sheet.getByRole("button", { name: "Закрыть" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test("follows an answer in one line that does not move it", async ({
    page,
  }) => {
    await openChat(page);
    await send(page, "Ещё раз");
    const answer = page.getByTestId("message-assistant").last();
    const loading = page.getByTestId("message-assistant-loading");

    await expect(loading.getByTestId("answer-steps-line")).toContainText(
      "Думаю…"
    );
    await expect(page.getByTestId("answer-status")).toContainText(
      "Модель готовит ответ"
    );

    await push(
      page,
      { type: "start", messageId: randomUUID() },
      { type: "start-step" },
      ...textChunks("first", "Сейчас поищу."),
      searchInput("call-1", "курс евро")
    );
    await expect(loading).toHaveCount(0);
    const line = answer.getByTestId("answer-steps-line");
    await expect(line).toContainText("Ищу: курс евро");

    const offset = async (): Promise<number> => {
      const lineBox = await line.boundingBox();
      const textBox = await answer.getByTestId("message-content").boundingBox();
      return Math.round((textBox?.y ?? 0) - (lineBox?.y ?? 0));
    };
    const offsetBefore = await offset();
    await push(
      page,
      searchOutput("call-1"),
      searchInput("call-2", "курс юаня")
    );
    await expect(line).toContainText("Уточняю: курс юаня");
    expect(await offset()).toBe(offsetBefore);

    const trigger = answer.getByTestId("answer-steps-trigger");
    const stepsWindow = page.getByTestId("answer-steps-window");
    await trigger.click();
    await expect(stepsWindow).toContainText("Уточняю: курс юаня");

    await push(page, searchOutput("call-2"), ...textChunks("last", ANSWER));
    await expect(stepsWindow).toContainText("Пишу ответ…");

    await page.evaluate(() =>
      (globalThis as unknown as StreamWindow).endStream?.()
    );
    await expect(stepsWindow).toContainText("Ответ готов");
    await expect(line).toContainText(OUTCOME);
    await expect(page.getByTestId("answer-status")).toContainText(
      "Ответ готов"
    );

    await stepsWindow.getByRole("button", { name: "Показать" }).click();
    await expect(stepsWindow).toHaveCount(0);
    await expect(line).toBeInViewport();

    await trigger.click();
    await expect(stepsWindow).toContainText("Искал «курс юаня»");
    await expect(stepsWindow).not.toContainText("Ответ готов");
  });

  test("drops the line of an answer without a thought or a step", async ({
    page,
  }) => {
    await openChat(page);
    await send(page, "Привет");

    await push(
      page,
      { type: "start", messageId: randomUUID() },
      { type: "start-step" },
      ...textChunks("only", "Здравствуйте.")
    );

    const answer = page.getByTestId("message-assistant").last();
    await expect(answer).toContainText("Здравствуйте.");
    await expect(answer.getByTestId("answer-steps")).toHaveCount(0);
  });
});
