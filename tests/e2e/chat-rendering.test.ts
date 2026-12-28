/**
 * A long chat: a message renders again only when something of its own changed,
 * and what did change still reaches the screen. The answer stream is faked in
 * the page (`fetch` of `POST /api/chat`), and renders are counted through the
 * hook React offers to its developer tools.
 */
import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import { chat, message, user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const SEED_PASSWORD = "TestPassword123!";
const TURN_COUNT = 25;
const STREAMED_WORDS = 40;
const LAST_WORD = `слово${STREAMED_WORDS - 1}`;
/** A message may follow a change of a flag it is given, never the stream. */
const MAX_OLD_MESSAGE_RENDERS = 4;

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed chats");
  }
  const client = postgres(connectionString);
  return { client, db: drizzle(client) };
};

/** An account of its own with one chat of 50 messages. */
async function seedLongChat(email: string): Promise<string> {
  const { client, db } = openDatabase();
  try {
    const [account] = await db
      .insert(user)
      .values({
        email,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });
    const chatId = randomUUID();
    const startTime = Date.now() - 600_000;
    await db.insert(chat).values({
      id: chatId,
      title: "E2E rendering",
      userId: account.id,
      createdAt: new Date(startTime),
    });
    await db.insert(message).values(
      Array.from({ length: TURN_COUNT * 2 }, (_, index) => {
        const role = index % 2 === 0 ? "user" : "assistant";
        const number = Math.floor(index / 2) + 1;
        return {
          id: randomUUID(),
          chatId,
          role,
          parts: [
            {
              type: "text",
              text:
                role === "user"
                  ? `Question ${number}`
                  : `Answer **${number}**\n\n\`\`\`js\nconst n = ${number};\n\`\`\``,
            },
          ],
          attachments: [],
          createdAt: new Date(startTime + (index + 1) * 1000),
        };
      })
    );
    return chatId;
  } finally {
    await client.end();
  }
}

async function removeAccount(email: string): Promise<void> {
  const { client, db } = openDatabase();
  try {
    await db.delete(user).where(eq(user.email, email));
  } finally {
    await client.end();
  }
}

type RenderWindow = Window & {
  renders: Record<string, number>;
  streamedWords: number;
};

/** Counts message renders and answers `POST /api/chat` with a slow stream. */
const installPageHooks = (words: number): void => {
  type Fiber = {
    type?: { name?: string };
    flags: number;
    alternate: Fiber | null;
    child: Fiber | null;
    sibling: Fiber | null;
    memoizedProps: { message?: { id: string } };
  };
  const target = window as unknown as RenderWindow & Record<string, unknown>;
  target.renders = {};
  target.streamedWords = words;

  const walk = (fiber: Fiber): void => {
    const hasRendered = fiber.flags % 2 === 1 || !fiber.alternate;
    const id = fiber.memoizedProps?.message?.id;
    if (fiber.type?.name === "PurePreviewMessage" && hasRendered && id) {
      target.renders[id] = (target.renders[id] ?? 0) + 1;
    }
    if (fiber.alternate && fiber.alternate.child === fiber.child) {
      return;
    }
    for (let child = fiber.child; child; child = child.sibling) {
      walk(child);
    }
  };

  const ignore = (): void => {
    // The counter needs commits only.
  };
  target.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE: ignore,
    onCommitFiberUnmount: ignore,
    onPostCommitFiberRoot: ignore,
    onScheduleFiberRoot: ignore,
    onCommitFiberRoot: (_id: number, root: { current: Fiber }) =>
      walk(root.current),
  };

  const realFetch = window.fetch;
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!(url.endsWith("/api/chat") && init?.method === "POST")) {
      return realFetch(input, init);
    }
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      async start(controller) {
        const send = (value: unknown) => {
          if (!init.signal?.aborted) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(value)}\n\n`)
            );
          }
        };
        init.signal?.addEventListener("abort", () =>
          controller.error(new DOMException("aborted", "AbortError"))
        );
        send({ type: "start", messageId: crypto.randomUUID() });
        send({ type: "start-step" });
        send({ type: "text-start", id: "t" });
        for (let index = 0; index < target.streamedWords; index += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          send({ type: "text-delta", id: "t", delta: `слово${index} ` });
        }
        if (init.signal?.aborted) {
          return;
        }
        send({ type: "text-end", id: "t" });
        send({ type: "finish-step" });
        send({ type: "finish" });
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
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

const readRenders = (page: Page): Promise<Record<string, number>> =>
  page.evaluate(() => ({ ...(window as unknown as RenderWindow).renders }));

/** Renders since `before` of the messages that were already there. */
const rendersSince = (
  before: Record<string, number>,
  after: Record<string, number>
): number[] => Object.keys(before).map((id) => (after[id] ?? 0) - before[id]);

const sendText = async (page: Page, text: string): Promise<void> => {
  await page.getByTestId("multimodal-input").fill(text);
  await page.getByTestId("send-button").click();
};

test.describe("A long chat", () => {
  let email = "";
  let chatId = "";

  test.beforeEach(async ({ page }) => {
    email = `e2e-chat-rendering-${randomUUID().slice(0, 8)}@example.com`;
    chatId = await seedLongChat(email);
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(email, SEED_PASSWORD);
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
    await page.addInitScript(installPageHooks, STREAMED_WORDS);
    await page.goto(`/chat/${chatId}`);
    await expect(page.getByTestId("message-assistant")).toHaveCount(TURN_COUNT);
    await expect(page.getByTestId("message-upvote").last()).toBeVisible();
  });

  test.afterEach(async () => {
    await removeAccount(email);
  });

  test("does not render old messages while typing or while an answer streams", async ({
    page,
  }) => {
    await page.waitForTimeout(2000);
    const loaded = await readRenders(page);
    expect(Object.keys(loaded)).toHaveLength(TURN_COUNT * 2);

    await page.getByTestId("multimodal-input").pressSequentially("Привет");
    expect(rendersSince(loaded, await readRenders(page))).toEqual(
      Object.keys(loaded).map(() => 0)
    );

    await page.getByTestId("send-button").click();
    await expect(page.getByTestId("message-assistant").last()).toContainText(
      LAST_WORD
    );

    // The answer before this one stops being the last one, so it renders once
    // more for that; none renders with the words of the stream.
    expect(
      Math.max(...rendersSince(loaded, await readRenders(page)))
    ).toBeLessThanOrEqual(MAX_OLD_MESSAGE_RENDERS);
  });

  test("shows a regenerated answer in place of the old one", async ({
    page,
  }) => {
    await page.getByTestId("message-regenerate").click();

    const last = page.getByTestId("message-assistant").last();
    await expect(last).toContainText(LAST_WORD);
    await expect(last).not.toContainText(`Answer ${TURN_COUNT}`);
    await expect(page.getByTestId("message-assistant")).toHaveCount(TURN_COUNT);
    await expect(page.getByTestId("message-regenerate")).toHaveCount(1);
  });

  test("shows an edited message and drops what followed it", async ({
    page,
  }) => {
    const edited = page.getByTestId("message-user").nth(TURN_COUNT - 2);
    await edited.hover();
    await edited.getByRole("button", { name: "Редактировать" }).click();
    await page.getByTestId("message-editor").fill("Edited question");
    await page.getByTestId("message-editor-send-button").click();

    await expect(page.getByTestId("message-user")).toHaveCount(TURN_COUNT - 1);
    await expect(page.getByTestId("message-user").last()).toContainText(
      "Edited question"
    );
    await expect(page.getByTestId("message-assistant").last()).toContainText(
      LAST_WORD
    );
  });

  test("keeps the words of a stopped answer and offers the actions again", async ({
    page,
  }) => {
    await page.evaluate(() => {
      (window as unknown as RenderWindow).streamedWords = 600;
    });
    await sendText(page, "Долгий ответ");
    const last = page.getByTestId("message-assistant").last();
    await expect(last).toContainText("слово5");

    await page.getByTestId("stop-button").click();

    await expect(page.getByTestId("stop-button")).toHaveCount(0);
    await expect(last).toContainText("слово5");
    await expect(last.getByTestId("message-upvote")).toBeVisible();
  });
});
