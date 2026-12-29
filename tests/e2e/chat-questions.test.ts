/**
 * The question card of the `askUser` tool: it takes the composer's place, and
 * the answers leave as one user message. `POST /api/chat` is faked.
 */
import { expect, type Page, type Route, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import { user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const CHAT_API_URL = "**/api/chat";
const STREAM_API_URL = "**/api/chat/*/stream*";
const ACCOUNT_EMAIL = "chat-questions-e2e@example.com";
const ACCOUNT_PASSWORD = "QuestionsPassword123!";
const OWN_ANSWER_REGEX = /Атлант/;
const PHONE_VIEWPORT = { width: 375, height: 700 };

const QUESTIONS = [
  {
    question: "Какая цель у тренировок?",
    options: [
      { label: "Похудеть", description: "Больше кардио" },
      { label: "Набрать мышцы", description: "Силовые с ростом весов" },
    ],
  },
  {
    question: "Какое оборудование у вас есть?",
    options: [{ label: "Гантели" }, { label: "Турник" }],
    isMultiple: true,
  },
  { question: "Как называется ваш клуб?", options: [] },
];

const toStream = (chunks: object[]): string =>
  `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`;

const textChunks = (text: string): object[] => [
  { type: "text-start", id: "text-1" },
  { type: "text-delta", id: "text-1", delta: text },
  { type: "text-end", id: "text-1" },
];

// Without a `finishReason` the client takes the stream for a cut one.
const answerStream = (text: string, extra: object[] = []): string =>
  toStream([
    { type: "start", messageId: crypto.randomUUID() },
    { type: "start-step" },
    ...textChunks(text),
    ...extra,
    { type: "finish-step" },
    { type: "finish", finishReason: extra.length ? "tool-calls" : "stop" },
  ]);

const questionsStream = (): string =>
  answerStream("Уточню три вещи.", [
    {
      type: "tool-input-available",
      toolCallId: "call-ask",
      toolName: "askUser",
      input: { title: "План тренировок", questions: QUESTIONS },
    },
    {
      type: "tool-output-available",
      toolCallId: "call-ask",
      output: { status: "shown" },
    },
  ]);

const fulfill = (route: Route, body: string): Promise<void> =>
  route.fulfill({
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "x-vercel-ai-ui-message-stream": "v1",
    },
    body,
  });

type SentBody = { message: { parts: { type: string; text: string }[] } };

/** The first turn asks, later ones answer. `hold` keeps the first one back. */
const fakeTurns = async (
  page: Page,
  { isHeld = false }: { isHeld?: boolean } = {}
): Promise<{ bodies: SentBody[]; release: () => void }> => {
  const bodies: SentBody[] = [];
  let release = (): void => {
    // Replaced by the gate below before any request arrives.
  };
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(CHAT_API_URL, async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    bodies.push(route.request().postDataJSON());
    if (bodies.length > 1) {
      await fulfill(route, answerStream("Вот план."));
      return;
    }
    if (isHeld) {
      await gate;
    }
    await fulfill(route, questionsStream());
  });
  return { bodies, release };
};

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed the account");
  }
  const client = postgres(connectionString);
  return { client, db: drizzle(client) };
};

const seedAccount = async (): Promise<void> => {
  const { client, db } = openDatabase();
  try {
    await db.delete(user).where(eq(user.email, ACCOUNT_EMAIL));
    await db.insert(user).values({
      email: ACCOUNT_EMAIL,
      password: hashSync(ACCOUNT_PASSWORD, genSaltSync(10)),
      emailVerified: true,
    });
  } finally {
    await client.end();
  }
};

const removeAccount = async (): Promise<void> => {
  const { client, db } = openDatabase();
  try {
    await db.delete(user).where(eq(user.email, ACCOUNT_EMAIL));
  } finally {
    await client.end();
  }
};

const ask = async (page: Page): Promise<void> => {
  await page.getByTestId("multimodal-input").fill("Составь план тренировок");
  await page.getByTestId("send-button").click();
};

const sentText = (body: SentBody): string => body.message.parts[0].text;

test.describe("Question card", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeAll(seedAccount);
  test.afterAll(removeAccount);

  test.beforeEach(async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(ACCOUNT_EMAIL, ACCOUNT_PASSWORD);
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
    await expect(page.getByTestId("multimodal-input")).toBeVisible();
  });

  test("takes the composer's place and sends the answers as one message", async ({
    page,
  }) => {
    const turns = await fakeTurns(page);
    const card = page.getByTestId("question-card");
    await ask(page);

    await expect(card).toBeVisible();
    await expect(page.getByTestId("multimodal-input")).toBeHidden();
    await expect(
      card.getByRole("heading", { name: "Какая цель у тренировок?" })
    ).toBeFocused();
    const next = card.getByRole("button", { name: "Далее" });
    await expect(next).toBeDisabled();
    // The drawn radio of the first row stays put when its row is chosen.
    const firstMark = card
      .getByTestId("question-option")
      .first()
      .locator("span[aria-hidden]")
      .first();
    const unchosen = await firstMark.boundingBox();
    await card.getByText("Похудеть").click();
    expect((await firstMark.boundingBox())?.x).toBe(unchosen?.x);
    await card.getByText("Набрать мышцы").click();
    await page.screenshot({ path: "test-results/questions-desktop.png" });
    await next.click();

    await card.getByText("Гантели").click();
    await card.getByText("Турник").click();
    await card
      .getByRole("textbox", { name: "Свой вариант, текст" })
      .fill("резинка");
    await next.click();

    const field = card.getByRole("textbox", { name: "Ваш ответ" });
    await expect(field).toBeFocused();
    await expect(card.getByTestId("question-option")).toHaveCount(0);
    const send = card.getByRole("button", { name: "Отправить" });
    await expect(send).toBeDisabled();
    await field.fill("Атлант");
    await send.click();

    await expect.poll(() => turns.bodies.length).toBe(2);
    expect(sentText(turns.bodies[1])).toBe(
      "**Какая цель у тренировок?**  \nНабрать мышцы\n\n" +
        "**Какое оборудование у вас есть?**  \nГантели; Турник; резинка\n\n" +
        "**Как называется ваш клуб?**  \nАтлант"
    );
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("multimodal-input")).toBeVisible();
    await expect(page.getByTestId("questions-past")).toContainText("3 вопроса");
  });

  test("sends skipped questions as skipped", async ({ page }) => {
    const turns = await fakeTurns(page);
    const card = page.getByTestId("question-card");
    await ask(page);

    await card.getByRole("button", { name: "Следующий вопрос" }).click();
    await card.getByText("Гантели").click();
    await card.getByRole("button", { name: "Пропустить" }).click();
    await expect(card).toContainText("3 из 3");
    await card.getByRole("button", { name: "Пропустить" }).click();

    await expect.poll(() => turns.bodies.length).toBe(2);
    expect(sentText(turns.bodies[1])).toBe(
      "**Какая цель у тренировок?**  \nПропущено\n\n" +
        "**Какое оборудование у вас есть?**  \nПропущено\n\n" +
        "**Как называется ваш клуб?**  \nПропущено"
    );
  });

  test("closes to a row and opens again from it", async ({ page }) => {
    await fakeTurns(page);
    const card = page.getByTestId("question-card");
    const input = page.getByTestId("multimodal-input");
    await ask(page);

    await card.getByText("Набрать мышцы").click();
    await card.getByRole("button", { name: "Далее" }).click();
    await card.getByText("Турник").click();
    await card.getByRole("button", { name: "Закрыть вопросы" }).click();
    await expect(card).toHaveCount(0);
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    expect((await input.boundingBox())?.height).toBeGreaterThan(30);
    const row = page.getByTestId("questions-waiting");
    await expect(row).toContainText("3 вопроса ждут ответа");

    await row.getByRole("button", { name: "Ответить" }).click();
    await expect(card).toBeVisible();
    await expect(row).toHaveCount(0);
    // It continues where the user stopped.
    await expect(card).toContainText("2 из 3");
    await expect(card.getByRole("checkbox", { name: "Турник" })).toBeChecked();
    await card.getByRole("button", { name: "Предыдущий вопрос" }).click();
    await expect(
      card.getByRole("radio", { name: "Набрать мышцы" })
    ).toBeChecked();

    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(row).toBeVisible();
  });

  test("leaves a draft typed during the answer in the composer", async ({
    page,
  }) => {
    const turns = await fakeTurns(page, { isHeld: true });
    const card = page.getByTestId("question-card");
    const row = page.getByTestId("questions-waiting");
    const input = page.getByTestId("multimodal-input");
    await ask(page);
    await expect(page.getByTestId("stop-button")).toBeVisible();
    await input.fill("черновик");
    turns.release();

    await expect(row).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(input).toHaveValue("черновик");

    // Clearing the draft must not bring the card up under the user's hands.
    await input.fill("");
    await expect(row).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(input).toBeFocused();

    await input.fill("другое сообщение");
    await input.press("Enter");
    await expect(page.getByText("Вот план.")).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(input).toBeFocused();
    expect(sentText(turns.bodies[1])).toBe("другое сообщение");
  });

  test("keeps the answers in the composer when their send fails", async ({
    page,
  }) => {
    let postCount = 0;
    await page.route(CHAT_API_URL, (route) => {
      if (route.request().method() !== "POST") {
        return route.continue();
      }
      postCount += 1;
      return postCount === 1
        ? fulfill(route, questionsStream())
        : route.fulfill({ status: 400, json: { code: "bad_request:api" } });
    });
    const card = page.getByTestId("question-card");
    await ask(page);

    await card.getByRole("button", { name: "Пропустить" }).click();
    await card.getByRole("button", { name: "Пропустить" }).click();
    await card.getByRole("textbox", { name: "Ваш ответ" }).fill("Атлант");
    await card.getByRole("button", { name: "Отправить" }).click();

    await expect(page.getByTestId("multimodal-input")).toHaveValue(
      OWN_ANSWER_REGEX
    );
    await expect(card).toHaveCount(0);
    await page
      .getByTestId("questions-waiting")
      .getByRole("button", { name: "Ответить" })
      .click();
    await expect(card.getByRole("textbox", { name: "Ваш ответ" })).toHaveValue(
      "Атлант"
    );
  });

  test("cannot be opened while a file is uploading", async ({ page }) => {
    await fakeTurns(page);
    // The upload never ends: the file stays pending.
    await page.route("**/api/v1/uploads", () => {
      // Left unanswered.
    });
    const card = page.getByTestId("question-card");
    await ask(page);
    await card.getByRole("button", { name: "Закрыть вопросы" }).click();
    const answer = page
      .getByTestId("questions-waiting")
      .getByRole("button", { name: "Ответить" });
    await expect(answer).not.toHaveAttribute("aria-disabled", "true");

    await page.locator('input[type="file"]').setInputFiles({
      name: "note.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("hi"),
    });

    await expect(answer).toHaveAttribute("aria-disabled", "true");
    await answer.click({ force: true });
    await expect(card).toHaveCount(0);
  });

  test("shows the card of an answer recovered after a network error", async ({
    page,
  }) => {
    // The body of the turn breaks: the chat's status stays "error".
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
          headers: response.headers,
        });
      };
    });
    await page.reload();
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? fulfill(route, toStream([{ type: "start" }, { type: "start-step" }]))
        : route.continue()
    );
    const recovered = {
      id: crypto.randomUUID(),
      role: "assistant",
      parts: [
        {
          type: "tool-askUser",
          toolCallId: "call-ask",
          state: "output-available",
          input: { questions: QUESTIONS },
          output: { status: "shown" },
        },
      ],
      metadata: { createdAt: new Date().toISOString() },
    };
    await page.route(STREAM_API_URL, (route) =>
      fulfill(
        route,
        toStream([
          {
            type: "data-resumeState",
            data: { state: "finished" },
            transient: true,
          },
          {
            type: "data-appendMessage",
            data: JSON.stringify(recovered),
            transient: true,
          },
        ])
      )
    );

    await ask(page);

    await expect(page.getByTestId("question-card")).toBeVisible();
  });

  test("is answered from the keyboard", async ({ page }) => {
    const turns = await fakeTurns(page);
    const card = page.getByTestId("question-card");
    await ask(page);
    await expect(card.getByRole("heading")).toBeFocused();

    await page.keyboard.press("2");
    await page.keyboard.press("Enter");
    await expect(card).toContainText("2 из 3");
    await expect(card.getByRole("heading")).toBeFocused();
    await page.keyboard.press("1");
    await page.keyboard.press("2");
    await page.keyboard.press("3");
    await page.keyboard.type("коврик 2");
    await page.keyboard.press("Enter");
    await expect(
      card.getByRole("textbox", { name: "Ваш ответ" })
    ).toBeFocused();
    await page.keyboard.type("Клуб 1");
    await page.keyboard.press("Enter");

    await expect.poll(() => turns.bodies.length).toBe(2);
    expect(sentText(turns.bodies[1])).toBe(
      "**Какая цель у тренировок?**  \nНабрать мышцы\n\n" +
        "**Какое оборудование у вас есть?**  \nГантели; Турник; коврик 2\n\n" +
        "**Как называется ваш клуб?**  \nКлуб 1"
    );
  });

  test("fits a 375 px phone", async ({ page }) => {
    await page.setViewportSize(PHONE_VIEWPORT);
    await fakeTurns(page);
    const card = page.getByTestId("question-card");
    await ask(page);
    await expect(card).toBeVisible();
    // What the card is about stays in view above it.
    await expect(page.getByText("Уточню три вещи.")).toBeInViewport();
    await card.getByText("Набрать мышцы").click();
    await page.screenshot({ path: "test-results/questions-phone.png" });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const box = await card.boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(PHONE_VIEWPORT.width);

    await card.getByRole("button", { name: "Закрыть вопросы" }).click();
    await expect(page.getByTestId("multimodal-input")).toBeVisible();
    await page.screenshot({ path: "test-results/questions-phone-closed.png" });
  });
});
