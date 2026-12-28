/**
 * «Попробовать снова»: the request is about the question, and the new answer
 * takes the old one's place. No model is called: stubs answer for the
 * server (one stores what it would have), and one test lets the real server refuse
 * a turn of an account without money.
 */
import { randomUUID } from "node:crypto";

import { expect, type Page, type Route, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import { chat, message, user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const CHAT_API_URL = "**/api/chat";
const SEED_PASSWORD = "TestPassword123!";
const NEW_ANSWER = "Новый ответ";
/** Before the doubled answers of the old bug stop being kept, and long after. */
const STORED_AT = Date.parse("2026-12-01T10:00:00Z");

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed chats");
  }
  const client = postgres(connectionString);
  return { client, db: drizzle(client) };
};

const buildRow = (chatId: string, role: string, text: string, at: number) => ({
  id: randomUUID(),
  chatId,
  role,
  parts: [{ type: "text", text }],
  attachments: [],
  createdAt: new Date(at),
});

/** An account without money, with one question and its answers. */
async function seedChat(email: string, answers: string[]) {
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
    await db.insert(chat).values({
      id: chatId,
      title: "E2E regenerate",
      userId: account.id,
      createdAt: new Date(STORED_AT),
    });
    const question = buildRow(chatId, "user", "Вопрос", STORED_AT);
    const answerRows = answers.map((text, index) =>
      buildRow(chatId, "assistant", text, STORED_AT + index + 1)
    );
    await db.insert(message).values([question, ...answerRows]);
    return {
      chatId,
      questionId: question.id,
      answerIds: answerRows.map(({ id }) => id),
    };
  } finally {
    await client.end();
  }
}

/** What the server does with a finished regenerate. */
async function storeNewAnswer(chatId: string): Promise<void> {
  const { client, db } = openDatabase();
  try {
    await db
      .delete(message)
      .where(and(eq(message.chatId, chatId), eq(message.role, "assistant")));
    await db
      .insert(message)
      .values(buildRow(chatId, "assistant", NEW_ANSWER, Date.now()));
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

const answerWith = (route: Route): Promise<void> => {
  const chunks = [
    { type: "start" },
    { type: "start-step" },
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: NEW_ANSWER },
    { type: "text-end", id: "t" },
    { type: "finish-step" },
    { type: "finish", finishReason: "stop" },
  ];
  return route.fulfill({
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "x-vercel-ai-ui-message-stream": "v1",
    },
    body: `${chunks
      .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
      .join("")}data: [DONE]\n\n`,
  });
};

/** What the server says about a turn that has a stored answer. */
const answerAsFinished = (
  route: Route,
  { id, text }: { id: string; text: string }
): Promise<void> => {
  const parts = [{ type: "text", text }];
  const events = [
    {
      type: "data-resumeState",
      data: { state: "finished" },
      transient: true,
    },
    {
      type: "data-appendMessage",
      data: JSON.stringify({ id, role: "assistant", parts }),
      transient: true,
    },
  ];
  return route.fulfill({
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "x-vercel-ai-ui-message-stream": "v1",
    },
    body: `${events
      .map((event) => `data: ${JSON.stringify(event)}\n\n`)
      .join("")}data: [DONE]\n\n`,
  });
};

test.describe("Regenerate", () => {
  let email = "";

  test.beforeEach(async ({ page }) => {
    email = `e2e-regenerate-${randomUUID().slice(0, 8)}@example.com`;
    await page.context().clearCookies();
  });

  test.afterEach(async () => {
    await removeAccount(email);
  });

  const open = async (page: Page, answers: string[]) => {
    const seeded = await seedChat(email, answers);
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(email, SEED_PASSWORD);
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
    await page.goto(`/chat/${seeded.chatId}`);
    await expect(page.getByTestId("message-assistant")).toHaveCount(
      answers.length
    );
    return seeded;
  };

  test("leaves exactly one answer after a reload", async ({ page }) => {
    const { chatId, questionId } = await open(page, ["Старый ответ"]);
    const sentIds: string[] = [];
    await page.route(CHAT_API_URL, async (route) => {
      sentIds.push(route.request().postDataJSON().message.id);
      await storeNewAnswer(chatId);
      await answerWith(route);
    });

    await page.getByTestId("message-regenerate").click();
    await expect(page.getByText(NEW_ANSWER)).toBeVisible();
    await page.reload();

    await expect(page.getByTestId("message-assistant")).toHaveCount(1);
    await expect(page.getByTestId("message-assistant")).toContainText(
      NEW_ANSWER
    );
    expect(sentIds).toEqual([questionId]);
  });

  test("deletes nothing when a failed regenerate is retried", async ({
    page,
  }) => {
    const { questionId } = await open(page, ["Старый ответ"]);
    const sentIds: string[] = [];
    const deletes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "DELETE") {
        deletes.push(request.url());
      }
    });
    await page.route(CHAT_API_URL, (route) => {
      sentIds.push(route.request().postDataJSON().message.id);
      return sentIds.length === 1
        ? route.fulfill({
            status: 503,
            contentType: "text/html",
            body: "unavailable",
          })
        : answerWith(route);
    });

    await page.getByTestId("message-regenerate").click();
    await page.getByRole("button", { name: "Повторить" }).click();
    await expect(page.getByText(NEW_ANSWER)).toBeVisible();

    expect(sentIds).toEqual([questionId, questionId]);
    expect(deletes).toEqual([]);
    // The stubbed server saved nothing, so the old answer must still be there.
    await page.reload();
    await expect(page.getByText("Старый ответ")).toBeVisible();
  });

  test("waits for the new answer when a retry gets no response", async ({
    page,
  }) => {
    const { answerIds } = await open(page, ["Старый ответ"]);
    let posts = 0;
    let probes = 0;
    await page.route(CHAT_API_URL, (route) => {
      posts += 1;
      return posts === 1
        ? route.fulfill({
            status: 503,
            contentType: "text/html",
            body: "unavailable",
          })
        : route.abort("internetdisconnected");
    });
    // First the server still holds only the old answer, then the new one.
    await page.route("**/api/chat/*/stream*", (route) => {
      probes += 1;
      const answer =
        probes < 3
          ? { id: answerIds[0], text: "Старый ответ" }
          : { id: randomUUID(), text: NEW_ANSWER };
      return answerAsFinished(route, answer);
    });

    await page.getByTestId("message-regenerate").click();
    await page.getByRole("button", { name: "Повторить" }).click();

    await expect(page.getByText(NEW_ANSWER)).toBeVisible();
    expect(probes).toBeGreaterThanOrEqual(3);
    await expect(page.getByText("Старый ответ")).toHaveCount(0);
  });

  test("sends the question of a chat with two stored answers", async ({
    page,
  }) => {
    const { questionId } = await open(page, ["Первый ответ", "Второй ответ"]);

    const sent = page.waitForResponse(
      (posted) =>
        posted.url().endsWith("/api/chat") &&
        posted.request().method() === "POST"
    );
    await page.getByTestId("message-regenerate").click();
    const response = await sent;

    expect(response.request().postDataJSON().message.id).toBe(questionId);
    // Accepted: the request is refused for the empty balance, not as invalid.
    expect(response.status()).toBe(429);
    await page.reload();
    await expect(page.getByText("Первый ответ")).toBeVisible();
    await expect(page.getByText("Второй ответ")).toBeVisible();
  });
});
