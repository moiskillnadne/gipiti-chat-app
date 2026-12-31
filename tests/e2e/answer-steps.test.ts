/**
 * The compact line of thoughts and steps and its window «Ход ответа», behind
 * the `isAnswerStepsEnabled` flag. The answer stream is faked in the page
 * (`fetch` of `POST /api/chat`) and fed chunk by chunk from the test.
 */
import { randomUUID } from "node:crypto";

import { expect, type Locator, type Page, test } from "@playwright/test";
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
const WARNING_CLASS_REGEX = /text-warn-ink/;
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

type SeedOptions = {
  /** Turns before the one with the search, to fill the screen. */
  fillerTurns?: number;
  /** Parts before the search of the last answer. */
  extraParts?: object[];
  /** The text of the last answer. */
  answer?: string;
};

/** An account of its own with one chat whose answer used a search. */
const seedAccountWithChat = (accountEmail: string): Promise<string> =>
  withDatabase(async (db) => {
    const [account] = await db
      .insert(user)
      .values({
        email: accountEmail,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });
    return account.id;
  });

const seedChat = (
  ownerId: string,
  { fillerTurns = 0, extraParts = [], answer = ANSWER }: SeedOptions = {}
): Promise<string> =>
  withDatabase(async (db) => {
    const chatId = randomUUID();
    const startTime = Date.now() - 600_000;
    await db.insert(chat).values({
      id: chatId,
      title: "E2E answer steps",
      userId: ownerId,
      createdAt: new Date(startTime),
    });
    const filler = Array.from({ length: fillerTurns }, (_, index) => [
      { role: "user", parts: [{ type: "text", text: `Вопрос ${index}` }] },
      { role: "assistant", parts: [{ type: "text", text: `Ответ ${index}` }] },
    ]).flat();
    const turns = [
      ...filler,
      { role: "user", parts: [{ type: "text", text: "Какой курс?" }] },
      {
        role: "assistant",
        parts: [...extraParts, searchPart, { type: "text", text: answer }],
      },
    ];
    await db.insert(message).values(
      turns.map(({ role, parts }, index) => ({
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
let userId = "";
let chatId = "";

test.beforeEach(async ({ page }) => {
  email = `e2e-answer-steps-${randomUUID().slice(0, 8)}@example.com`;
  userId = await seedAccountWithChat(email);
  chatId = await seedChat(userId);
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(email, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
  await page.addInitScript(installFakeStream);
});

test.afterEach(async () => {
  await withDatabase((db) => db.delete(user).where(eq(user.email, email)));
});

/**
 * The server draws the whole chat, so what is on screen proves no hydration and
 * a click could be lost. The votes are asked for by the browser only.
 */
const openChat = async (page: Page): Promise<void> => {
  const votesRead = page.waitForResponse((response) =>
    response.url().includes(`/chats/${chatId}/votes`)
  );
  await page.goto(`/chat/${chatId}`);
  await votesRead;
  await expect(page.getByTestId("message-upvote").last()).toBeVisible();
};

/**
 * The answer to the message just sent, once it is there: until then `last()`
 * is the old one of the seeded chat.
 */
const newAnswer = async (page: Page): Promise<Locator> => {
  const answers = page.getByTestId("message-assistant");
  await expect(answers).toHaveCount(2);
  return answers.nth(1);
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

test("the old card names no time for a stored answer", async ({ page }) => {
  await openChat(page);

  const answer = page.getByTestId("message-assistant");
  await expect(answer).toContainText("2 источника");
  // The votes are read after mount, so the card's timer has run by now.
  await expect(answer).not.toContainText("0 с");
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
    // A tap outside counts once the popover is there.
    await expect(stepsWindow).toBeVisible();
    await page.mouse.click(5, 300);
    await expect(stepsWindow).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await stepsWindow.getByRole("button", { name: "Закрыть" }).click();
    await expect(stepsWindow).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await expect(stepsWindow).toBeVisible();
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
      ...textChunks("first", "Сейчас поищу.")
    );
    const answer = await newAnswer(page);
    const written = answer.getByTestId("message-content");
    await expect(written).toContainText("Сейчас поищу.");
    await expect(loading).toHaveCount(0);
    const textTop = async (): Promise<number> => {
      const messageBox = await answer.boundingBox();
      const textBox = await written.boundingBox();
      return Math.round((textBox?.y ?? 0) - (messageBox?.y ?? 0));
    };
    const textTopBefore = await textTop();

    await push(page, searchInput("call-1", "курс евро"));
    const line = answer.getByTestId("answer-steps-line");
    await expect(line).toContainText("Ищу: курс евро");
    // The text stays where it is: the line appears under it.
    expect(await textTop()).toBe(textTopBefore);

    const offset = async (): Promise<number> => {
      const lineBox = await line.boundingBox();
      const textBox = await written.boundingBox();
      return Math.round((lineBox?.y ?? 0) - (textBox?.y ?? 0));
    };
    const offsetBefore = await offset();
    expect(offsetBefore).toBeGreaterThan(0);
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

    const answer = await newAnswer(page);
    await expect(answer).toContainText("Здравствуйте.");
    await expect(answer.getByTestId("answer-steps")).toHaveCount(0);
  });

  const startAnswer = async (
    page: Page,
    ...chunks: object[]
  ): Promise<Locator> => {
    await send(page, "Ещё раз");
    await push(
      page,
      { type: "start", messageId: randomUUID() },
      { type: "start-step" },
      ...chunks
    );
    return newAnswer(page);
  };

  const endStream = (page: Page): Promise<void> =>
    page.evaluate(() => (globalThis as unknown as StreamWindow).endStream?.());

  test("keeps the line and its window above the text that follows", async ({
    page,
  }) => {
    await openChat(page);
    const answer = await startAnswer(page, searchInput("call-1", "курс евро"));
    const line = answer.getByTestId("answer-steps-line");
    await answer.getByTestId("answer-steps-trigger").click();
    const stepsWindow = page.getByTestId("answer-steps-window");
    await expect(stepsWindow).toBeVisible();

    await push(page, searchOutput("call-1"), ...textChunks("last", ANSWER));
    await expect(stepsWindow).toContainText("Пишу ответ…");

    const lineBox = await line.boundingBox();
    const textBox = await answer.getByTestId("message-content").boundingBox();
    expect(lineBox?.y).toBeLessThan(textBox?.y ?? 0);
  });

  test("leads back to the current step after a scroll up", async ({ page }) => {
    await openChat(page);
    const answer = await startAnswer(
      page,
      { type: "reasoning-start", id: "r" },
      {
        type: "reasoning-delta",
        id: "r",
        delta: "Нужно сравнить несколько источников. ".repeat(80),
      },
      { type: "reasoning-end", id: "r" },
      searchInput("call-1", "курс евро")
    );
    await answer.getByTestId("answer-steps-trigger").click();
    const stepsWindow = page.getByTestId("answer-steps-window");
    const toCurrent = stepsWindow.getByRole("button", {
      name: "К текущему шагу",
    });
    await stepsWindow
      .getByRole("button", { name: "Показать всю мысль" })
      .click();

    // The window grows with the thought; scroll once it has stopped.
    const scroller = stepsWindow.getByTestId("answer-steps-scroll");
    const readHeight = (): Promise<number> =>
      scroller.evaluate((element) => element.scrollHeight);
    let height = 0;
    await expect
      .poll(
        async () => {
          const previous = height;
          height = await readHeight();
          return height - previous;
        },
        { intervals: [500] }
      )
      .toBe(0);
    // Set rather than wheeled: the browser animates a wheel scroll past the
    // top, and that would override the button's own scroll.
    await scroller.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect(toCurrent).toBeVisible();
    await toCurrent.click();

    await expect(toCurrent).toHaveCount(0);
    await expect(stepsWindow.getByText("Ищу: курс евро")).toBeInViewport();
  });

  /** Scrolls the list so that the line has `room` px under its top. */
  const placeLine = async (page: Page, room: number): Promise<void> => {
    const line = page.getByTestId("answer-steps-line");
    await expect(async () => {
      await line.evaluate((element, space) => {
        const list = element.closest(".overflow-y-scroll") as HTMLElement;
        const offset =
          list.getBoundingClientRect().bottom -
          element.getBoundingClientRect().top;
        list.scrollTop += space - offset;
      }, room);
      const lineBox = await line.boundingBox();
      const composerTop = await readComposerTop(page);
      expect(Math.abs(composerTop - (lineBox?.y ?? 0) - room)).toBeLessThan(8);
    }).toPass();
  };

  const readComposerTop = async (page: Page): Promise<number> => {
    const box = await page
      .locator("form")
      .filter({ has: page.getByTestId("multimodal-input") })
      .boundingBox();
    return box?.y ?? 0;
  };

  /** The edges of the open popover against the line and the composer. */
  const readEdges = async (page: Page) => {
    const windowBox = await page
      .getByTestId("answer-steps-window")
      .boundingBox();
    const lineBox = await page.getByTestId("answer-steps-line").boundingBox();
    return {
      top: (windowBox?.y ?? 0) - (lineBox?.y ?? 0),
      underComposer:
        (windowBox?.y ?? 0) +
        (windowBox?.height ?? 0) -
        (await readComposerTop(page)),
    };
  };

  const LONG_ANSWER = "Длинный ответ о курсе валют. ".repeat(200);

  test("opens upward from a line near the composer", async ({ page }) => {
    chatId = await seedChat(userId, { fillerTurns: 8, answer: LONG_ANSWER });
    await openChat(page);
    await placeLine(page, 60);

    await page.getByTestId("answer-steps-trigger").click();

    await expect(page.getByTestId("answer-steps-window")).toBeVisible();
    await expect.poll(async () => (await readEdges(page)).top).toBeLessThan(0);
    expect((await readEdges(page)).underComposer).toBeLessThanOrEqual(0);
  });

  test("keeps a tall window under the line above the composer", async ({
    page,
  }) => {
    const searches = Array.from({ length: 7 }, (_, index) => ({
      ...searchPart,
      toolCallId: `seed-extra-${index}`,
      input: { query: `запрос ${index}` },
    }));
    chatId = await seedChat(userId, {
      fillerTurns: 8,
      extraParts: searches,
      answer: LONG_ANSWER,
    });
    await openChat(page);
    await placeLine(page, 380);

    await page.getByTestId("answer-steps-trigger").click();

    await expect(page.getByTestId("answer-steps-window")).toBeVisible();
    await expect
      .poll(async () => (await readEdges(page)).top)
      .toBeGreaterThan(0);
    await expect
      .poll(async () => (await readEdges(page)).underComposer)
      .toBeLessThanOrEqual(0);
  });

  test("warns of a search that did not work", async ({ page }) => {
    await openChat(page);
    const answer = await startAnswer(page, searchInput("call-1", "курс евро"), {
      type: "tool-output-available",
      toolCallId: "call-1",
      output: { error: "search failed" },
    });
    await push(page, ...textChunks("last", ANSWER));
    await endStream(page);

    const line = answer.getByTestId("answer-steps-line");
    await expect(line).toContainText("Не удалось поискать в интернете");
    await expect(line).toHaveClass(WARNING_CLASS_REGEX);
  });

  test("does not call a failed answer ready", async ({ page }) => {
    await openChat(page);
    const answer = await startAnswer(page, searchInput("call-1", "курс евро"));
    await answer.getByTestId("answer-steps-trigger").click();
    const stepsWindow = page.getByTestId("answer-steps-window");
    await expect(stepsWindow).toBeVisible();

    await push(page, { type: "error", errorText: "boom" });

    await expect(page.getByTestId("stop-button")).toHaveCount(0);
    await expect(stepsWindow).toBeVisible();
    await expect(stepsWindow).not.toContainText("Ответ готов");
    await expect(page.getByTestId("answer-status")).not.toContainText(
      "Ответ готов"
    );
  });

  test("keeps the button of a window until the focus has left it", async ({
    page,
  }) => {
    await openChat(page);
    const answer = await startAnswer(page, {
      type: "tool-input-available",
      toolCallId: "call-calc",
      toolName: "calculator",
      input: { expression: "2+2" },
    });
    const trigger = answer.getByTestId("answer-steps-trigger");
    await trigger.click();
    await push(page, {
      type: "tool-output-available",
      toolCallId: "call-calc",
      output: { result: 4 },
    });
    await endStream(page);
    await expect(answer.getByTestId("answer-steps-line")).toContainText(
      "Посчитал: 4"
    );

    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();

    await page.getByTestId("multimodal-input").click();
    await expect(trigger).toHaveCount(0);
  });

  test("asks for no site icon in a chat with integration data", async ({
    page,
  }) => {
    const iconRequests: string[] = [];
    await page.route("**/s2/favicons**", (route) => {
      iconRequests.push(route.request().url());
      return route.fulfill({ status: 204 });
    });
    await openChat(page);
    await page.getByTestId("answer-steps-trigger").click();
    await expect(
      page
        .getByTestId("answer-steps-window")
        .getByRole("link", { name: "example.com" })
    ).toBeVisible();
    // Without that data the icons are asked for.
    await expect.poll(() => iconRequests.length).toBeGreaterThan(0);

    chatId = await seedChat(userId, {
      extraParts: [
        {
          type: "tool-callIntegrationTool",
          toolCallId: "seed-service",
          state: "output-available",
          input: { service: "linear", tool: "list_issues" },
          output: { result: "[]" },
        },
      ],
    });
    iconRequests.length = 0;
    await openChat(page);
    await page.getByTestId("answer-steps-trigger").click();
    await expect(
      page
        .getByTestId("answer-steps-window")
        .getByRole("link", { name: "example.com" })
    ).toBeVisible();
    await page.waitForLoadState("networkidle");

    expect(iconRequests).toEqual([]);
  });
});
