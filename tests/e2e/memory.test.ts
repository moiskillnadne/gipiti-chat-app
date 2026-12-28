import { randomUUID } from "node:crypto";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { chat, memory, memoryFact, project, user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const SEED_PASSWORD = "TestPassword123!";
const PROJECT_NAME = "E2E курсовая";
const PROJECT_LINK_REGEX = /E2E курсовая/;
const PROJECTS_ROW_REGEX = /Память проектов/;
const SHORT_ANSWERS = "Отвечать коротко";
const COURSE = "Третий курс, маркетинг";
const ADDED = "Английский B1";
const EDITED = "Английский B2";
const CHAT_TITLE = "План второй главы";
const PROJECT_FACT = "Оформление по ГОСТу";
/** The toast lasts six seconds; the delete leaves after it. */
const FORGET_WAIT_MS = 20_000;
/** Longer than the toast: a delete that was going to leave has left. */
const PAST_THE_TOAST_MS = 7500;

const withDatabase = async <TResult>(
  work: (db: ReturnType<typeof drizzle>) => Promise<TResult>
): Promise<TResult> => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed memory data");
  }
  const client = postgres(connectionString);
  try {
    return await work(drizzle(client));
  } finally {
    await client.end();
  }
};

type Seeded = { email: string; userId: string; projectId: string };

/** An account with two facts in its own memory and an empty project. */
const seedAccount = (): Promise<Seeded> =>
  withDatabase(async (db) => {
    const email = `e2e-memory-${randomUUID().slice(0, 8)}@example.com`;
    const [account] = await db
      .insert(user)
      .values({
        email,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });
    const [seededProject] = await db
      .insert(project)
      .values({ userId: account.id, name: PROJECT_NAME, contextEntries: [] })
      .returning({ id: project.id });
    const [accountMemory] = await db
      .insert(memory)
      .values({ userId: account.id })
      .returning({ id: memory.id });
    await db.insert(memoryFact).values(
      [COURSE, SHORT_ANSWERS].map((text, index) => ({
        memoryId: accountMemory.id,
        text,
        kind: "fact" as const,
        origin: "user" as const,
        createdAt: new Date(Date.now() - (2 - index) * 60_000),
      }))
    );

    return { email, userId: account.id, projectId: seededProject.id };
  });

/** Gives the seeded project a memory of its own, older than what follows. */
const seedProjectFact = ({ userId, projectId }: Seeded): Promise<void> =>
  withDatabase(async (db) => {
    const [projectMemory] = await db
      .insert(memory)
      .values({ userId, projectId })
      .returning({ id: memory.id });
    await db.insert(memoryFact).values({
      memoryId: projectMemory.id,
      text: PROJECT_FACT,
      kind: "fact",
      origin: "user",
      createdAt: new Date(Date.now() - 5 * 60_000),
    });
  });

/** The stored texts of one memory, oldest first. */
const readFacts = (
  userId: string,
  projectId: string | null = null
): Promise<string[]> =>
  withDatabase(async (db) => {
    const rows = await db
      .select({ text: memoryFact.text, projectId: memory.projectId })
      .from(memoryFact)
      .innerJoin(memory, eq(memory.id, memoryFact.memoryId))
      .where(and(eq(memory.userId, userId)))
      .orderBy(memoryFact.createdAt);

    return rows
      .filter((row) => row.projectId === projectId)
      .map((row) => row.text);
  });

const signIn = async (page: Page, email: string): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(email, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
  await page
    .context()
    .addCookies([{ name: "sidebar_state", value: "true", url: page.url() }]);
};

/** The section itself, without the account's column or the sidebar. */
const content = (page: Page): Locator => page.getByTestId("account-content");

/** The column's row; a phone keeps it mounted but hidden on a section. */
const columnRow = (page: Page): Locator =>
  page.locator('main nav a[href="/account/memory"]');

const factButton = (page: Page, text: string): Locator =>
  content(page).getByRole("button", { name: new RegExp(`^${text}`) });

const addFact = async (page: Page, text: string): Promise<void> => {
  const field = content(page).getByRole("textbox", { name: "Добавить факт" });
  await field.fill(text);
  await field.press("Enter");
  await expect(factButton(page, text)).toBeVisible();
  await expect(field).toHaveValue("");
};

const forget = (page: Page, text: string): Promise<void> =>
  content(page)
    .getByRole("button", { name: `Забыть: ${text}` })
    .click();

const undo = (page: Page): Locator =>
  page.getByRole("button", { name: "Вернуть", exact: true });

const editor = (page: Page): Locator =>
  page.getByRole("textbox", { name: "Текст факта" });

const save = (page: Page): Promise<void> =>
  page.getByRole("button", { name: "Сохранить", exact: true }).click();

let seeded: Seeded;

/** Deletes the course fact behind the screen's back. */
const deleteCourseFact = (): Promise<void> =>
  withDatabase(async (db) => {
    // Only this account's fact: other tests run beside with the same texts.
    const [own] = await db
      .select({ id: memory.id })
      .from(memory)
      .where(eq(memory.userId, seeded.userId));
    await db
      .delete(memoryFact)
      .where(and(eq(memoryFact.memoryId, own.id), eq(memoryFact.text, COURSE)));
  });

test.beforeEach(async () => {
  seeded = await seedAccount();
});

test.afterEach(async () => {
  await withDatabase((db) => db.delete(user).where(eq(user.id, seeded.userId)));
});

const SCREENS = [
  { name: "desktop", viewport: { width: 1440, height: 900 } },
  { name: "phone", viewport: { width: 390, height: 844 } },
] as const;

for (const screen of SCREENS) {
  const isPhone = screen.name === "phone";

  test.describe(`Memory screen, ${screen.name}`, () => {
    test.use({ viewport: screen.viewport });

    test("adds, edits, moves, forgets, clears and switches", async ({
      page,
    }) => {
      const { email, userId, projectId } = seeded;
      await seedProjectFact(seeded);
      await signIn(page, email);
      await page.goto("/account/memory");

      // The account memory opens at once.
      await expect(factButton(page, COURSE)).toBeVisible();
      await expect(
        content(page).getByRole("link", { name: PROJECTS_ROW_REGEX })
      ).toContainText("1 проект");
      await expect(columnRow(page)).toContainText("3 факта");

      await addFact(page, ADDED);
      expect(await readFacts(userId)).toEqual([COURSE, SHORT_ANSWERS, ADDED]);
      await expect(columnRow(page)).toContainText("4 факта");

      // Edit.
      await factButton(page, ADDED).click();
      await editor(page).fill(EDITED);
      await save(page);
      await expect(factButton(page, EDITED)).toBeVisible();
      expect(await readFacts(userId)).toContain(EDITED);

      // Move into the project, and back with "undo".
      await factButton(page, EDITED).click();
      await page.getByRole("radio", { name: "Только в проекте" }).check();
      await save(page);
      await expect(page.getByText("Перенесено в проект")).toBeVisible();
      await expect(factButton(page, EDITED)).toBeHidden();
      expect(await readFacts(userId, projectId)).toEqual([
        PROJECT_FACT,
        EDITED,
      ]);
      await undo(page).click();
      await expect(factButton(page, EDITED)).toBeVisible();
      expect(await readFacts(userId, projectId)).toEqual([PROJECT_FACT]);

      const deletes: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "DELETE") {
          deletes.push(new URL(request.url()).pathname);
        }
      });

      // Forget and take it back: nothing is sent, also after the toast's time.
      await forget(page, EDITED);
      await expect(factButton(page, EDITED)).toBeHidden();
      await undo(page).click();
      await expect(factButton(page, EDITED)).toBeVisible();
      await page.waitForTimeout(PAST_THE_TOAST_MS);
      expect(deletes).toEqual([]);
      expect(await readFacts(userId)).toContain(EDITED);

      // Forget for real: one request, once the toast goes.
      await forget(page, EDITED);
      await expect(page.getByText("Факт забыт")).toBeVisible();
      await expect(undo(page)).toBeHidden({ timeout: FORGET_WAIT_MS });
      await expect
        .poll(() => readFacts(userId))
        .toEqual([COURSE, SHORT_ANSWERS]);
      expect(deletes).toHaveLength(1);
      await expect(columnRow(page)).toContainText("3 факта");

      // Leaving the memory sends a waiting forget at once.
      await forget(page, SHORT_ANSWERS);
      await content(page)
        .getByRole("link", { name: PROJECTS_ROW_REGEX })
        .click();
      await expect.poll(() => readFacts(userId)).toEqual([COURSE]);
      expect(deletes).toHaveLength(2);
      await expect(columnRow(page)).toContainText("2 факта");

      // The list, a project's memory and the way back.
      await expect(page).toHaveURL("/account/memory?view=projects");
      await content(page)
        .getByRole("link", { name: PROJECT_LINK_REGEX })
        .click();
      await expect(page).toHaveURL(`/account/memory?project=${projectId}`);
      await expect(
        content(page).getByRole("heading", { name: PROJECT_NAME })
      ).toBeVisible();
      await expect(
        content(page).getByRole("link", { name: "Плюс общая память: 1 факт" })
      ).toBeVisible();
      if (isPhone) {
        await content(page)
          .getByRole("link", { name: "К памяти проектов" })
          .click();
        await expect(page).toHaveURL("/account/memory?view=projects");
        await content(page)
          .getByRole("link", { name: "К общей памяти" })
          .click();
        await expect(page).toHaveURL("/account/memory");
      }

      // Clear.
      await page.goto("/account/memory");
      await content(page)
        .getByRole("button", { name: "Очистить память" })
        .click();
      await page.getByRole("button", { name: "Очистить", exact: true }).click();
      await expect(
        content(page).getByText("Общайтесь как обычно", { exact: false })
      ).toBeVisible();
      expect(await readFacts(userId)).toEqual([]);

      // The switch, which stays after a reload.
      const toggle = content(page).getByRole("switch", {
        name: "Запоминать из чатов",
      });
      await expect(toggle).toBeChecked();
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await expect(
        content(page).getByText("Новое не запоминается")
      ).toBeVisible();
      await page.reload();
      await expect(toggle).not.toBeChecked();
    });

    test("offers the projects' memories only when one has something", async ({
      page,
    }) => {
      const { email } = seeded;
      await signIn(page, email);
      await page.goto("/account/memory");
      await expect(factButton(page, COURSE)).toBeVisible();
      await expect(
        content(page).getByRole("link", { name: PROJECTS_ROW_REGEX })
      ).toHaveCount(0);

      await page.goto("/account/memory?view=projects");
      await expect(
        content(page).getByText("Пока ни у одного проекта нет своей памяти.")
      ).toBeVisible();
    });

    test("sends a project's forget when the account memory is opened", async ({
      page,
    }) => {
      const { email, userId, projectId } = seeded;
      await seedProjectFact(seeded);
      await signIn(page, email);
      await page.goto(`/account/memory?project=${projectId}`);
      const deletes: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "DELETE") {
          deletes.push(new URL(request.url()).pathname);
        }
      });

      await forget(page, PROJECT_FACT);
      await content(page)
        .getByRole("link", { name: "Плюс общая память: 2 факта" })
        .click();

      await expect(page).toHaveURL("/account/memory");
      await expect(factButton(page, COURSE)).toBeVisible();
      await expect.poll(() => readFacts(userId, projectId)).toEqual([]);
      // Past the toast's time: nothing is sent a second time.
      await page.waitForTimeout(PAST_THE_TOAST_MS);
      expect(deletes).toHaveLength(1);
    });

    test("keeps a long word inside the page", async ({ page }) => {
      const { email } = seeded;
      await signIn(page, email);
      await page.goto("/account/memory");

      await addFact(page, "Ы".repeat(200));

      const overflow = await content(page).evaluate((main) =>
        Math.max(
          ...[main, ...main.querySelectorAll("*")].map(
            (element) =>
              element.getBoundingClientRect().right -
              main.getBoundingClientRect().right
          )
        )
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });

    test("a closed page still forgets", async ({ page }) => {
      const { email, userId } = seeded;
      await signIn(page, email);
      await page.goto("/account/memory");

      await forget(page, COURSE);
      await page.goto("about:blank");

      await expect.poll(() => readFacts(userId)).toEqual([SHORT_ANSWERS]);
    });

    test("has a way in from the project page, none from the sidebar", async ({
      page,
    }) => {
      const { email, projectId } = seeded;
      await signIn(page, email);
      await page.goto(`/projects/${projectId}`);

      await page.getByTestId(isPhone ? "memory-tile" : "memory-card").click();
      await expect(page).toHaveURL(`/account/memory?project=${projectId}`);
      await expect(
        content(page).getByText("Из чатов этого проекта", { exact: false })
      ).toBeVisible();

      await page.goto("/chat");
      await page.getByTestId("sidebar-toggle-button").first().click();
      if (isPhone) {
        await expect(page.getByTestId("user-nav-button")).toBeInViewport();
      }
      await expect(
        page.getByRole("link", { name: "Память", exact: true })
      ).toHaveCount(0);
    });

    test("says that the facts stay when a project's chat is deleted", async ({
      page,
    }) => {
      const { email, userId, projectId } = seeded;
      await withDatabase((db) =>
        db.insert(chat).values({
          userId,
          projectId,
          title: CHAT_TITLE,
          createdAt: new Date(),
          lastMessageAt: new Date(),
        })
      );
      await signIn(page, email);
      await page.goto("/chat");
      // The desktop sidebar starts open here.
      if (isPhone) {
        await page.getByTestId("sidebar-toggle-button").first().click();
      }
      const item = page
        .locator('[data-sidebar="menu-item"]')
        .filter({ hasText: CHAT_TITLE });
      await item.hover();
      await item.getByRole("button", { name: "More" }).click();
      await page.getByRole("menuitem", { name: "Удалить" }).click();

      await expect(page.getByRole("alertdialog")).toContainText(
        "Факты, записанные в память проекта, останутся."
      );
    });

    test("moves the focus to what is left after forget, undo and save", async ({
      page,
    }) => {
      const { email } = seeded;
      await signIn(page, email);
      await page.goto("/account/memory");
      const forgetButton = content(page).getByRole("button", {
        name: `Забыть: ${COURSE}`,
      });

      // By keyboard the focus goes to "undo", and undo gives it to the fact.
      await forgetButton.press("Enter");
      await expect(undo(page)).toBeFocused();
      await undo(page).press("Enter");
      await expect(factButton(page, COURSE)).toBeFocused();

      // By pointer it goes to the neighbour.
      await forgetButton.click();
      await expect(factButton(page, SHORT_ANSWERS)).toBeFocused();

      // With nothing left, a phone must not get its keyboard raised.
      await forget(page, SHORT_ANSWERS);
      const field = content(page).getByRole("textbox", {
        name: "Добавить факт",
      });
      if (isPhone) {
        // The focus moves two frames later.
        await expect(page.locator("[data-memory-panel]")).toBeFocused();
      } else {
        await expect(field).toBeFocused();
      }

      await addFact(page, ADDED);
      await factButton(page, ADDED).click();
      await editor(page).fill(EDITED);
      await save(page);
      await expect(factButton(page, EDITED)).toBeFocused();
    });
  });
}

const FACT_PATH_REGEX = /\/api\/v1\/memory\/facts\/[0-9a-f-]{36}$/;
const MEMORY_PATH_REGEX = /\/api\/v1\/memory(\?.*)?$/;

const failWith = (status: number, code: string) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify({ defined: false, code, status, message: code }),
});

test.describe("Memory screen, what can go wrong", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await signIn(page, seeded.email);
    // The screen reads the memory again on mount. A test that deletes rows
    // behind its back must not race that read.
    const mountRead = page.waitForResponse(MEMORY_PATH_REGEX);
    await page.goto("/account/memory");
    await mountRead;
    await expect(factButton(page, COURSE)).toBeVisible();
  });

  test("brings a fact back when the delete fails", async ({ page }) => {
    await page.route(FACT_PATH_REGEX, (route) =>
      route.fulfill(failWith(500, "INTERNAL_SERVER_ERROR"))
    );

    await forget(page, COURSE);
    await expect(factButton(page, COURSE)).toBeHidden();

    await expect(factButton(page, COURSE)).toBeVisible({
      timeout: FORGET_WAIT_MS,
    });
    await expect(
      page.getByText("На нашей стороне что-то пошло не так", { exact: false })
    ).toBeVisible();
  });

  test("takes a 404 of the delete as done", async ({ page }) => {
    await page.route(FACT_PATH_REGEX, (route) =>
      route.fulfill(failWith(404, "NOT_FOUND"))
    );
    const answered = page.waitForResponse(FACT_PATH_REGEX, {
      timeout: FORGET_WAIT_MS,
    });

    await forget(page, COURSE);
    await answered;
    await page.waitForTimeout(1000);

    await expect(factButton(page, COURSE)).toBeHidden();
    await expect(page.getByTestId("toast")).toHaveCount(0);
  });

  test("ignores a second press of the switch and rolls a failure back", async ({
    page,
  }) => {
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let patches = 0;
    await page.route(MEMORY_PATH_REGEX, async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.continue();
        return;
      }
      patches += 1;
      await held;
      await route.fulfill(failWith(500, "INTERNAL_SERVER_ERROR"));
    });
    const toggle = content(page).getByRole("switch", {
      name: "Запоминать из чатов",
    });

    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toHaveAttribute("aria-disabled", "true");
    // `force`: Playwright waits for an aria-disabled control otherwise.
    await toggle.click({ force: true });
    await expect(toggle).toBeFocused();
    release?.();

    await expect(toggle).toBeChecked();
    await expect(toggle).toHaveAttribute("aria-disabled", "false");
    expect(patches).toBe(1);
  });

  test("keeps the page and a draft when a write fails offline", async ({
    context,
    page,
  }) => {
    const draft = content(page).getByRole("textbox", {
      name: "Добавить факт",
    });
    const toggle = content(page).getByRole("switch", {
      name: "Запоминать из чатов",
    });
    await draft.fill(ADDED);
    // Survives only while the document does.
    await page.evaluate(() => {
      document.body.dataset.isSameDocument = "true";
    });

    await context.setOffline(true);
    await toggle.click();

    await expect(page.getByTestId("toast")).toBeVisible();
    await expect(toggle).toBeChecked();
    // A reload would have come by now.
    await page.waitForTimeout(3000);
    await expect(page.locator("body")).toHaveAttribute(
      "data-is-same-document",
      "true"
    );
    await expect(draft).toHaveValue(ADDED);
    await context.setOffline(false);
  });

  test("goes up from a project's memory by the links above the title", async ({
    page,
  }) => {
    await seedProjectFact(seeded);
    await page.goto(`/account/memory?project=${seeded.projectId}`);

    await content(page)
      .getByRole("link", { name: "Память проектов", exact: true })
      .click();
    await expect(page).toHaveURL("/account/memory?view=projects");
    await content(page)
      .getByRole("link", { name: "Память", exact: true })
      .click();

    await expect(page).toHaveURL("/account/memory");
    await expect(factButton(page, COURSE)).toBeVisible();
  });

  test("keeps the typed text of a fact that is gone", async ({ page }) => {
    await factButton(page, COURSE).click();
    await editor(page).fill(EDITED);
    await deleteCourseFact();

    await save(page);

    await expect(
      page.getByText("Этого факта уже нет в памяти", { exact: false })
    ).toBeVisible();
    await expect(editor(page)).toHaveValue(EDITED);
    await save(page);
    await expect(factButton(page, EDITED)).toBeVisible();
    await expect(editor(page)).toBeHidden();
    expect(await readFacts(seeded.userId)).toEqual([SHORT_ANSWERS, EDITED]);
  });

  test("keeps the typed text when the memory is read again without the fact", async ({
    page,
  }) => {
    await factButton(page, COURSE).click();
    await editor(page).fill(EDITED);
    await deleteCourseFact();

    // The switch writes and then reads the memory again, with the editor open.
    const readAgain = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        MEMORY_PATH_REGEX.test(response.url())
    );
    await content(page).getByRole("switch").click();
    await readAgain;

    await expect(
      page.getByText("Этого факта уже нет в памяти", { exact: false })
    ).toBeVisible();
    await expect(editor(page)).toHaveValue(EDITED);
    await save(page);
    await expect(factButton(page, EDITED)).toBeVisible();
    await expect(editor(page)).toBeHidden();
    expect(await readFacts(seeded.userId)).toEqual([SHORT_ANSWERS, EDITED]);
  });

  test("keeps an open draft while another fact is forgotten", async ({
    page,
  }) => {
    await factButton(page, COURSE).click();
    await editor(page).fill(EDITED);

    await forget(page, SHORT_ANSWERS);

    await expect(editor(page)).toHaveValue(EDITED);
  });

  test("forgets when the tab is hidden and stays so on coming back", async ({
    page,
  }) => {
    // Playwright cannot put a page into the back/forward cache, so the events
    // a restored page would see are sent by hand.
    const answered = page.waitForResponse(FACT_PATH_REGEX);
    await forget(page, COURSE);

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await answered;
    await page.evaluate(() => {
      window.dispatchEvent(
        new PageTransitionEvent("pagehide", { persisted: true })
      );
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true })
      );
    });

    await expect(undo(page)).toBeHidden();
    await expect(factButton(page, COURSE)).toBeHidden();
    expect(await readFacts(seeded.userId)).toEqual([SHORT_ANSWERS]);
  });

  test("forgets before signing out", async ({ page }) => {
    await forget(page, COURSE);

    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Вход и данные" })
      .click();
    // Until the page has read the session, a press only asks to try again.
    await expect(async () => {
      await page.getByRole("button", { name: "Выйти", exact: true }).click();
      await page.waitForURL("**/login**", { timeout: 5000 });
    }).toPass({ timeout: FORGET_WAIT_MS });

    expect(await readFacts(seeded.userId)).toEqual([SHORT_ANSWERS]);
  });
});
