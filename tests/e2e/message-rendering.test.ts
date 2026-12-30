import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { chat, message, user } from "@/server/db/schema";
import {
  PLAN_CODE_PREFIX,
  removeAccount,
  seedAccount,
  signIn,
  withDatabase,
} from "./helpers/billing-seed";

const POPUPS_TOKEN = /allow-popups/;
const SCRIPTS_TOKEN = /allow-scripts/;

let email = "";
let planCode = "";

test.beforeEach(() => {
  const runToken = randomUUID().slice(0, 8);
  email = `e2e-billing-render-${runToken}@example.com`;
  planCode = `${PLAN_CODE_PREFIX}${runToken}`;
});

test.afterEach(async () => {
  await removeAccount(email, planCode);
});

/** Signs in and opens a chat whose one answer is made of `parts`. */
const openAnswerParts = async (page: Page, parts: unknown[]): Promise<void> => {
  await seedAccount({ email, subscriptionPoolMinor: 0, topupPoolMinor: 100 });
  const chatId = await withDatabase(async (db) => {
    const [account] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email));
    const [created] = await db
      .insert(chat)
      .values({ createdAt: new Date(), title: "render", userId: account.id })
      .returning({ id: chat.id });
    await db.insert(message).values({
      chatId: created.id,
      role: "assistant",
      parts,
      attachments: [],
      createdAt: new Date(),
    });
    return created.id;
  });
  await signIn(page, email);
  await page.goto(`/chat/${chatId}`);
};

const openAnswer = (page: Page, text: string): Promise<void> =>
  openAnswerParts(page, [{ type: "text", text }]);

const answer = (page: Page) => page.getByTestId("message-content").last();

test.describe("Message rendering", () => {
  test("draws a diagram inside a sandboxed frame", async ({ page }) => {
    await openAnswer(page, "```mermaid\ngraph TD; A[Начало]-->B[Конец]\n```");

    const frame = page.locator('[aria-label="Mermaid chart"] iframe');
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute("sandbox", POPUPS_TOKEN);
    await expect(frame).not.toHaveAttribute("sandbox", SCRIPTS_TOKEN);
    await expect(
      frame.contentFrame().getByText("Начало", { exact: true })
    ).toBeVisible();
  });

  test("keeps the diagram's proportions on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openAnswer(
      page,
      "```mermaid\nsequenceDiagram\n  A->>B: Вопрос\n  B-->>C: Запрос\n```"
    );
    const frame = page.locator('[aria-label="Mermaid chart"] iframe');
    await expect(frame).toBeVisible();

    const measured = await frame.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const [width, height] = (element as HTMLElement).style.aspectRatio
        .split("/")
        .map(Number);
      return {
        height: rect.height,
        expected: (rect.width * height) / width,
        unscaledWidth: width,
        width: rect.width,
      };
    });

    expect(measured.width).toBeLessThan(measured.unscaledWidth);
    expect(Math.abs(measured.height - measured.expected)).toBeLessThan(1);
  });

  test("keeps a formula inside its own box", async ({ page }) => {
    const box = "\\phantom{\\rule{20em}{10em}}";
    await openAnswer(
      page,
      [
        "первая строка",
        "вторая строка",
        `[$$x\\smash{\\raisebox{6em}{${box}}}$$](https://example.com)`,
        `[$$y \\\\[-12em] ${box}$$](https://example.com)`,
      ].join("\n\n")
    );
    await expect(answer(page).locator(".katex").first()).toBeVisible();

    const isCovered = await page
      .getByText("первая строка")
      .evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const found = document.elementFromPoint(
          rect.left + 5,
          rect.top + rect.height / 2
        );
        return found !== element;
      });

    expect(isCovered).toBe(false);
  });

  test("hides reasoning written as text", async ({ page }) => {
    await openAnswer(
      page,
      "<think>\nпервая мысль\n\nвторая мысль\n</think>\n\nготовый ответ"
    );

    await expect(answer(page)).toContainText("готовый ответ");
    await expect(answer(page)).not.toContainText("мысль");
  });

  test("does not repeat a drawn picture under its card", async ({ page }) => {
    const imageUrl = "https://example.public.blob.vercel-storage.com/cat.png";
    await openAnswerParts(page, [
      {
        type: "tool-generateImage",
        toolCallId: "call-1",
        state: "output-available",
        input: { prompt: "кот", modelId: "model" },
        output: { id: randomUUID(), imageUrl, content: "done" },
      },
      { type: "text", text: `готовый ответ\n\n![кот](${imageUrl})` },
    ]);

    await expect(answer(page)).toContainText("готовый ответ");
    await expect(answer(page).locator("img")).toHaveCount(0);
    await expect(answer(page)).not.toContainText("кот");
  });
});
