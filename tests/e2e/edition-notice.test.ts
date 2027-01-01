import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import {
  EDITION_NOTICE_COOKIE,
  isEditionNoticeDue,
} from "@/lib/legal/edition-notice";
import { project, prompt, user } from "@/server/db/schema";

import { LoginPage } from "../pages/auth";

const ACCOUNT_EMAIL = "edition-notice-e2e@example.com";
const ACCOUNT_PASSWORD = "EditionNotice123!";
const PHONE_VIEWPORT = { width: 393, height: 700 };
const CHAT_URL_REGEX = /\/chat/;

/** One more than a page of the library holds, and then some. */
const SEEDED_PROMPT_COUNT = 35;
const PROMPT_KEYS = Array.from(
  { length: SEEDED_PROMPT_COUNT },
  () => `e2e-notice-${randomUUID()}`
);

const withDatabase = async <TResult>(
  work: (db: ReturnType<typeof drizzle>) => Promise<TResult>
): Promise<TResult> => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed the notice account");
  }
  const client = postgres(connectionString);

  try {
    return await work(drizzle(client));
  } finally {
    await client.end();
  }
};

/** A verified account with a project, and a library of more than one page. */
const seed = (): Promise<string> =>
  withDatabase(async (db) => {
    await db.delete(user).where(eq(user.email, ACCOUNT_EMAIL));
    const [account] = await db
      .insert(user)
      .values({
        email: ACCOUNT_EMAIL,
        password: hashSync(ACCOUNT_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });
    const [seededProject] = await db
      .insert(project)
      .values({ userId: account.id, name: "Уведомление", contextEntries: [] })
      .returning({ id: project.id });
    await db.insert(prompt).values(
      PROMPT_KEYS.map((key, index) => ({
        key,
        title: `Notice prompt ${index}`,
        category: "text",
        modelId: "grok-4.5",
        body: "Body",
        tags: ["e2e"],
      }))
    );

    return seededProject.id;
  });

const removeSeededPrompts = (): Promise<void> =>
  withDatabase(async (db) => {
    await db.delete(prompt).where(inArray(prompt.key, PROMPT_KEYS));
  });

/*
 * The run starts with the notice closed (`playwright.config.ts`), so that it
 * takes no room in other specs. This one opens it again.
 */
test.describe("notice about a new edition of the legal texts", () => {
  test.skip(
    !isEditionNoticeDue(undefined, new Date()),
    "the notice of this edition is over"
  );

  test.afterEach(removeSeededPrompts);

  test("leaves the composer on a phone's screen and stays closed", async ({
    context,
    page,
  }) => {
    const projectId = await seed();
    await context.clearCookies({ name: EDITION_NOTICE_COOKIE });
    await page.setViewportSize(PHONE_VIEWPORT);
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(ACCOUNT_EMAIL, ACCOUNT_PASSWORD);
    await page.waitForURL(CHAT_URL_REGEX);

    const closeButton = page.getByRole("button", {
      name: "Закрыть уведомление",
    });
    await expect(closeButton).toBeVisible();
    await expect(page.getByTestId("multimodal-input")).toBeInViewport({
      ratio: 1,
    });

    await page.goto(`/projects/${projectId}`);
    await expect(closeButton).toBeVisible();
    await expect(page.getByTestId("multimodal-input")).toBeInViewport({
      ratio: 1,
    });

    // The library scrolls under the notice, not in the window.
    await page.goto("/prompts");
    await expect(closeButton).toBeVisible();
    const grid = page.locator("[data-prompt-grid]");
    await page.getByRole("button", { name: "2", exact: true }).click();
    await expect
      .poll(async () => {
        const box = await grid.boundingBox();
        return box !== null && box.y >= 0 && box.y < PHONE_VIEWPORT.height / 2;
      })
      .toBe(true);

    // Closing keeps the reader's place: the window takes the scrolling over,
    // so the page only moves up by the notice's height. The smooth scroll has
    // to end first.
    await expect(async () => {
      const first = await grid.boundingBox();
      await page.waitForTimeout(200);
      expect(await grid.boundingBox()).toEqual(first);
    }).toPass();
    const gridBefore = await grid.boundingBox();
    const noticeBox = await page
      .locator("aside[aria-labelledby]")
      .boundingBox();

    await closeButton.click();
    await expect(closeButton).toBeHidden();
    const expectedTop = (gridBefore?.y ?? 0) - (noticeBox?.height ?? 0);
    await expect
      .poll(async () =>
        Math.abs(((await grid.boundingBox())?.y ?? 0) - expectedTop)
      )
      .toBeLessThan(2);

    await page.goto("/chat");
    await page.reload();
    await expect(page.getByTestId("multimodal-input")).toBeVisible();
    await expect(closeButton).toBeHidden();
  });
});
