import { randomUUID } from "node:crypto";

import { expect, type Page, type Route, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { encryptOverrides } from "flags";
import postgres from "postgres";
import { chat, project, user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

/*
 * The model answer is mocked, so the chat row is never made by `POST /api/chat`:
 * the mock writes it, as `prepareChatTurn` would, before it answers.
 */

const CHAT_URL_REGEX = /\/chat/;
const CHAT_API_URL = "**/api/chat";
const SEED_PASSWORD = "TestPassword123!";
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const FIRST_PROJECT = "E2E курсовая";
const SECOND_PROJECT = "E2E договоры";
const OLD_CHAT = "План второй главы";

const STREAM_BODY = `${[
  { type: "start" },
  { type: "start-step" },
  { type: "text-start", id: "text-1" },
  { type: "text-delta", id: "text-1", delta: "Ответ" },
  { type: "text-end", id: "text-1" },
  { type: "finish-step" },
  { type: "finish", finishReason: "stop" },
]
  .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
  .join("")}data: [DONE]\n\n`;

type TurnBody = {
  id: string;
  projectId?: string;
  selectedProjectId?: string;
};

const withDatabase = async <TResult>(
  work: (db: ReturnType<typeof drizzle>) => Promise<TResult>
): Promise<TResult> => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed projects");
  }
  const client = postgres(connectionString);
  try {
    return await work(drizzle(client));
  } finally {
    await client.end();
  }
};

let accountEmail = "";
let accountId = "";
let firstProjectId = "";
let secondProjectId = "";

const seedAccount = (): Promise<void> =>
  withDatabase(async (db) => {
    const [account] = await db
      .insert(user)
      .values({
        email: accountEmail,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });
    accountId = account.id;
    const seeded = await db
      .insert(project)
      .values([
        { userId: accountId, name: FIRST_PROJECT, contextEntries: [] },
        { userId: accountId, name: SECOND_PROJECT, contextEntries: [] },
      ])
      .returning({ id: project.id });
    [firstProjectId, secondProjectId] = seeded.map(({ id }) => id);
    await db.insert(chat).values({
      userId: accountId,
      title: OLD_CHAT,
      createdAt: new Date(),
      lastMessageAt: new Date(),
      projectId: firstProjectId,
    });
  });

/** As the server does: an archived project is not given to a new chat. */
const storeChat = (body: TurnBody): Promise<unknown> =>
  withDatabase(async (db) => {
    const [requested] = body.projectId
      ? await db.select().from(project).where(eq(project.id, body.projectId))
      : [];
    await db
      .insert(chat)
      .values({
        id: body.id,
        userId: accountId,
        title: "Новый чат проекта",
        createdAt: new Date(),
        lastMessageAt: new Date(),
        projectId: requested && !requested.archivedAt ? requested.id : null,
      })
      .onConflictDoNothing();
  });

const signIn = async (
  page: Page,
  isRedesignEnabled: boolean
): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(accountEmail, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
  const value = await encryptOverrides(
    { isProjectsRedesignEnabled: isRedesignEnabled },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    .addCookies([{ name: FLAG_COOKIE_NAME, value, url: page.url() }]);
};

/** Answers every turn; `isFailing` refuses it before the chat is made. */
const mockTurns = async (
  page: Page,
  { isFailing = false }: { isFailing?: boolean } = {}
): Promise<TurnBody[]> => {
  const bodies: TurnBody[] = [];
  await page.route(CHAT_API_URL, async (route: Route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const body: TurnBody = route.request().postDataJSON();
    bodies.push(body);
    if (isFailing) {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: "offline:chat", message: "failed" }),
      });
      return;
    }
    await storeChat(body);
    await route.fulfill({
      status: 200,
      headers: {
        "content-type": "text/event-stream",
        "x-vercel-ai-ui-message-stream": "v1",
      },
      body: STREAM_BODY,
    });
  });

  return bodies;
};

const readProjectOfChat = async (
  page: Page,
  chatId: string
): Promise<string | null> => {
  const response = await page.request.get(`/api/v1/chats/${chatId}`);
  const body: { projectId: string | null } = await response.json();

  return body.projectId;
};

const send = async (page: Page, text: string): Promise<void> => {
  await page.getByTestId("multimodal-input").fill(text);
  await page.getByTestId("send-button").click();
};

const pickProject = async (page: Page, name: string): Promise<void> => {
  await page.getByTestId("project-chip").click();
  await page.getByRole("radio", { name }).click();
};

/**
 * Opens a page and waits until it runs: the projects are read only by the
 * browser, so their request proves hydration.
 */
const gotoHydrated = async (page: Page, path: string): Promise<void> => {
  const projectsRead = page.waitForResponse((response) =>
    response.url().includes("/api/v1/projects")
  );
  await page.goto(path);
  await projectsRead;
};

/** The menu is shut on a phone, and collapsed on a desktop until asked for. */
const openSidebar = async (page: Page): Promise<void> => {
  await page.getByTestId("sidebar-toggle-button").first().click();
};

test.beforeEach(async () => {
  accountEmail = `e2e-chats-in-projects-${randomUUID().slice(0, 8)}@example.com`;
  await seedAccount();
});

test.afterEach(async () => {
  await withDatabase((db) =>
    db.delete(user).where(eq(user.email, accountEmail))
  );
});

test("with the flag off a turn sends selectedProjectId", async ({ page }) => {
  await signIn(page, false);
  const bodies = await mockTurns(page);
  await page.goto("/chat");
  await page.getByTestId("add-menu-button").click();
  await page.getByRole("button", { name: "Проект Нет" }).click();
  await page.getByRole("radio", { name: FIRST_PROJECT }).click();
  await page.keyboard.press("Escape");

  await send(page, "вопрос");

  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0].selectedProjectId).toBe(firstProjectId);
  expect(bodies[0].projectId).toBeUndefined();
});

const VIEWPORTS = [
  { label: "phone", size: { width: 390, height: 844 } },
  { label: "desktop", size: { width: 1440, height: 900 } },
] as const;

for (const { label, size } of VIEWPORTS) {
  test.describe(`chats in projects on a ${label}`, () => {
    test.use({ viewport: size });

    test("a chat started with ?project= is bound, moved and listed", async ({
      page,
    }) => {
      await signIn(page, true);
      const bodies = await mockTurns(page);
      await page.goto(`/chat?project=${firstProjectId}`);
      const chip = page.getByTestId("project-chip");
      await expect(chip).toContainText(FIRST_PROJECT);

      await send(page, "вопрос");

      await expect.poll(() => bodies.length).toBe(1);
      const [{ id: chatId, projectId, selectedProjectId }] = bodies;
      expect(projectId).toBe(firstProjectId);
      expect(selectedProjectId).toBeUndefined();
      await expect(page).toHaveURL(new RegExp(`/chat/${chatId}$`));
      await expect
        .poll(() => readProjectOfChat(page, chatId))
        .toBe(firstProjectId);

      await pickProject(page, SECOND_PROJECT);
      await expect(chip).toContainText(SECOND_PROJECT);
      await expect
        .poll(() => readProjectOfChat(page, chatId))
        .toBe(secondProjectId);
      await page.reload();
      await expect(chip).toContainText(SECOND_PROJECT);

      await openSidebar(page);
      const section = page.getByTestId("sidebar-projects");
      await expect(
        section.getByRole("link", { name: SECOND_PROJECT })
      ).toBeVisible();
      await expect(
        section.getByRole("link", { name: "Новый чат проекта" })
      ).toHaveAttribute("aria-current", "page");
      await expect(page.getByTestId("chat-project-mark")).toHaveCount(2);
    });

    test("a chat of the history moves to a project from its menu", async ({
      page,
    }) => {
      await signIn(page, true);
      await gotoHydrated(page, "/chat");
      await openSidebar(page);
      const item = page
        .locator('[data-sidebar="menu-item"]')
        .filter({ hasText: OLD_CHAT })
        .first();
      await item.hover();
      await item.getByRole("button", { name: "More" }).click();
      await page.getByRole("menuitem", { name: "Перенести в проект" }).click();

      const dialog = page.getByRole("dialog", { name: "Проект для чата" });
      await dialog.getByRole("radio", { name: SECOND_PROJECT }).click();

      await expect
        .poll(() =>
          withDatabase(async (db) => {
            const [moved] = await db
              .select({ projectId: chat.projectId })
              .from(chat)
              .where(eq(chat.title, OLD_CHAT));
            return moved.projectId;
          })
        )
        .toBe(secondProjectId);
    });

    test("a project archived before the first send leaves the chip", async ({
      page,
    }) => {
      await signIn(page, true);
      const bodies = await mockTurns(page);
      await gotoHydrated(page, `/chat?project=${firstProjectId}`);
      const chip = page.getByTestId("project-chip");
      await expect(chip).toContainText(FIRST_PROJECT);
      const archived = await page.request.patch(
        `/api/v1/projects/${firstProjectId}`,
        {
          data: { isArchived: true },
          headers: { origin: new URL(page.url()).origin },
        }
      );
      expect(archived.ok()).toBe(true);

      await send(page, "вопрос");

      await expect.poll(() => bodies.length).toBe(1);
      expect(bodies[0].projectId).toBe(firstProjectId);
      await expect(chip).toHaveCount(0);
    });

    test("a failed first send keeps the project after a reload", async ({
      page,
    }) => {
      await signIn(page, true);
      const bodies = await mockTurns(page, { isFailing: true });
      await page.goto(`/chat?project=${firstProjectId}`);
      await expect(page.getByTestId("project-chip")).toBeVisible();

      await send(page, "вопрос");

      await expect.poll(() => bodies.length).toBe(1);
      await expect(page).toHaveURL(
        new RegExp(`/chat/${bodies[0].id}\\?project=${firstProjectId}$`)
      );
      await page.reload();
      await expect(page.getByTestId("project-chip")).toContainText(
        FIRST_PROJECT
      );
    });
  });
}
