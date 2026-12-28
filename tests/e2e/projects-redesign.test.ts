import { randomUUID } from "node:crypto";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { chat, project, user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const PROJECT_CHAT_URL_REGEX = /\/chat\/[0-9a-f-]{36}$/;
const PROJECT_URL_REGEX = /\/projects\/[0-9a-f-]{36}$/;
const ARCHIVE_URL_REGEX = /\/projects\?view=archive$/;
const SEED_PASSWORD = "TestPassword123!";
const PROJECT_NAME = "E2E ремонт";
const RENAMED = "E2E ремонт на Садовой";
const CHAT_TITLE = "Что проверить в договоре с бригадой";
const CHAT_LINK_REGEX = /Что проверить в договоре с бригадой/;
const COURSEWORK_REGEX = /Курсовая работа/;
const SWATCH_REGEX = /^sw[1-6]$/;
const V1_PROJECTS_PATH = "/api/v1/projects";
const LEGACY_PATH_REGEX = /^\/api\/(projects(\/|$)|files\/upload$)/;

type RecordedRequest = {
  method: string;
  pathname: string;
  body: string | null;
};

const recordRequests = (page: Page): RecordedRequest[] => {
  const recorded: RecordedRequest[] = [];
  page.on("request", (request) => {
    recorded.push({
      method: request.method(),
      pathname: new URL(request.url()).pathname,
      body: request.postData(),
    });
  });

  return recorded;
};

const readBodies = (
  requests: RecordedRequest[],
  method: string,
  pathname: string
): unknown[] =>
  requests
    .filter(
      (request) => request.method === method && request.pathname === pathname
    )
    .map(({ body }) => JSON.parse(body ?? "{}"));

const legacyRequests = (requests: RecordedRequest[]): RecordedRequest[] =>
  requests.filter(({ pathname }) => LEGACY_PATH_REGEX.test(pathname));

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed projects");
  }
  const client = postgres(connectionString);
  return { client, db: drizzle(client) };
};

type Database = ReturnType<typeof openDatabase>["db"];

const withDatabase = async <TResult>(
  work: (db: Database) => Promise<TResult>
): Promise<TResult> => {
  const { client, db } = openDatabase();
  try {
    return await work(db);
  } finally {
    await client.end();
  }
};

/** A verified account of its own, so projects of other specs stay out of the list. */
const seedAccount = (email: string): Promise<string> =>
  withDatabase(async (db) => {
    const [account] = await db
      .insert(user)
      .values({
        email,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });

    return account.id;
  });

/** A project with one chat in it. */
const seedProject = (userId: string): Promise<string> =>
  withDatabase(async (db) => {
    const [seeded] = await db
      .insert(project)
      .values({ userId, name: PROJECT_NAME, contextEntries: [] })
      .returning({ id: project.id });
    await db.insert(chat).values({
      userId,
      title: CHAT_TITLE,
      createdAt: new Date(),
      lastMessageAt: new Date(),
      projectId: seeded.id,
    });

    return seeded.id;
  });

const readProjects = (userId: string) =>
  withDatabase((db) =>
    db.select().from(project).where(eq(project.userId, userId))
  );

const removeAccount = (email: string): Promise<unknown> =>
  withDatabase((db) => db.delete(user).where(eq(user.email, email)));

const signIn = async (page: Page, email: string): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(email, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
};

/**
 * The page itself. The sidebar lists the same chats and, collapsed on a desktop,
 * is only moved off screen, so a locator on the whole page would find it too.
 */
const content = (page: Page): Locator => page.getByRole("main");

const openRowMenu = async (page: Page, name: string): Promise<void> => {
  await content(page)
    .getByRole("button", { name: `Действия с проектом «${name}»` })
    .click();
};

let accountEmail = "";
let accountId = "";

test.beforeEach(async () => {
  accountEmail = `e2e-projects-new-${randomUUID().slice(0, 8)}@example.com`;
  accountId = await seedAccount(accountEmail);
});

test.afterEach(async () => {
  await removeAccount(accountEmail);
});

test.describe("projects on a touch tablet", () => {
  // Without hover the date stays beside the row's buttons.
  test.use({
    viewport: { width: 1024, height: 768 },
    hasTouch: true,
    isMobile: true,
  });

  test("a click on the date opens the project", async ({ page }) => {
    await seedProject(accountId);
    await signIn(page, accountEmail);
    await page.goto("/projects");
    const date = content(page).getByTestId("project-date");
    await expect(date).toBeVisible();
    const box = await date.boundingBox();
    if (!box) {
      throw new Error("The date has no box");
    }

    // By position: the date lets the click through to the row's link.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    await expect(page).toHaveURL(PROJECT_URL_REGEX);
  });
});

const VIEWPORTS = [
  { label: "phone", isPhone: true, size: { width: 390, height: 844 } },
  { label: "desktop", isPhone: false, size: { width: 1440, height: 900 } },
] as const;

for (const { label, isPhone, size } of VIEWPORTS) {
  test.describe(`projects on a ${label}`, () => {
    test.use({ viewport: size });

    const openArchive = async (page: Page): Promise<void> => {
      if (isPhone) {
        // Not clicks: the "archived" toast can cover the button, and a pointer
        // resting on a toast keeps it open.
        await content(page)
          .getByRole("button", { name: "Сортировка и архив" })
          .press("Enter");
        await page.getByRole("menuitem", { name: "Архив" }).press("Enter");
      } else {
        await content(page).getByRole("link", { name: "Архив" }).click();
      }
      await expect(page).toHaveURL(ARCHIVE_URL_REGEX);
    };

    test("the empty screen creates a project from a template", async ({
      page,
    }) => {
      await signIn(page, accountEmail);
      const requests = recordRequests(page);
      await page.goto("/projects");
      await expect(content(page).getByText("Объясните один раз")).toBeVisible();

      await content(page)
        .getByRole("button", { name: COURSEWORK_REGEX })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("radio", { name: COURSEWORK_REGEX })
      ).toBeChecked();
      await dialog.getByLabel("Название", { exact: true }).fill(PROJECT_NAME);
      await dialog.getByRole("button", { name: "Создать проект" }).click();

      await expect(page).toHaveURL(PROJECT_URL_REGEX);
      const [created] = await readProjects(accountId);
      expect(created.name).toBe(PROJECT_NAME);
      expect(created.contextEntries[0]).toContain("ГОСТ");
      expect(readBodies(requests, "POST", V1_PROJECTS_PATH)).toEqual([
        {
          name: PROJECT_NAME,
          swatch: "sw1",
          instructions: expect.stringContaining("ГОСТ"),
        },
      ]);
      expect(legacyRequests(requests)).toEqual([]);
    });

    test("a project is pinned, renamed, archived, returned and deleted", async ({
      page,
    }) => {
      const projectId = await seedProject(accountId);
      const projectPath = `${V1_PROJECTS_PATH}/${projectId}`;
      await signIn(page, accountEmail);
      const requests = recordRequests(page);
      await page.goto("/projects");

      await openRowMenu(page, PROJECT_NAME);
      await page.getByRole("menuitem", { name: "Закрепить" }).click();
      await expect(
        content(page).getByRole("heading", { name: "Закреплённые" })
      ).toBeVisible();
      await expect
        .poll(async () => (await readProjects(accountId))[0].pinned)
        .toBe(true);

      await openRowMenu(page, PROJECT_NAME);
      await page.getByRole("menuitem", { name: "Название и цвет" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Название", { exact: true }).fill(RENAMED);
      await dialog.getByRole("button", { name: "Сохранить" }).click();
      await expect(
        content(page).getByRole("link", { name: RENAMED })
      ).toBeVisible();
      await expect
        .poll(async () => (await readProjects(accountId))[0].name)
        .toBe(RENAMED);

      await openRowMenu(page, RENAMED);
      await page.getByRole("menuitem", { name: "В архив" }).click();
      // The only project left the list, so the empty screen keeps a way in.
      await expect(content(page).getByText("Объясните один раз")).toBeVisible();
      // The row had the focus: the page hands it to the heading, which would
      // close a menu opened before that.
      await expect(
        content(page).getByRole("heading", { name: "Проекты", level: 1 })
      ).toBeFocused();
      await openArchive(page);
      await content(page)
        .getByRole("button", { name: `Вернуть проект «${RENAMED}»` })
        .click();
      await expect(content(page).getByText("В архиве пусто")).toBeVisible();
      await content(page)
        .getByRole("link", { name: "Назад к проектам" })
        .click();
      await expect(
        content(page).getByRole("link", { name: RENAMED })
      ).toBeVisible();

      await openRowMenu(page, RENAMED);
      await page.getByRole("menuitem", { name: "Удалить" }).click();
      const confirmation = page.getByRole("alertdialog");
      await expect(
        confirmation.getByText("Чаты останутся в истории без проекта")
      ).toBeVisible();
      await confirmation.getByRole("button", { name: "Удалить" }).click();
      await expect(content(page).getByText("Объясните один раз")).toBeVisible();
      await expect
        .poll(async () => (await readProjects(accountId)).length)
        .toBe(0);
      expect(readBodies(requests, "PATCH", projectPath)).toEqual([
        { pinned: true },
        {
          name: RENAMED,
          description: null,
          swatch: expect.stringMatching(SWATCH_REGEX),
        },
        { isArchived: true },
        { isArchived: false },
      ]);
      expect(readBodies(requests, "DELETE", projectPath)).toHaveLength(1);
      expect(legacyRequests(requests)).toEqual([]);
    });

    test("the search finds a project and a chat", async ({ page }) => {
      await seedProject(accountId);
      await signIn(page, accountEmail);
      await page.goto("/projects");
      await expect(
        content(page).getByRole("link", { name: PROJECT_NAME, exact: true })
      ).toBeVisible();

      if (isPhone) {
        await content(page).getByRole("button", { name: "Поиск" }).click();
      }
      const field = content(page).getByRole("searchbox", {
        name: "Найти проект или чат",
      });
      await field.fill("ДОГОВОР");
      const chatLink = content(page).getByRole("link", {
        name: CHAT_LINK_REGEX,
      });
      await expect(chatLink).toBeVisible();
      await field.fill("ремонт");
      await expect(
        content(page).getByRole("link", { name: PROJECT_NAME, exact: true })
      ).toBeVisible();
      await field.fill("нет такого");
      await expect(content(page).getByText("Ничего не найдено")).toBeVisible();

      await field.fill("договор");
      await chatLink.click();
      await expect(page).toHaveURL(PROJECT_CHAT_URL_REGEX);
    });
  });
}
