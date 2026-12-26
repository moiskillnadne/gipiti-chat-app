import { randomUUID } from "node:crypto";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { encryptOverrides } from "flags";
import postgres from "postgres";
import { memory, memoryFact, project, user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const SEED_PASSWORD = "TestPassword123!";
const PROJECT_NAME = "E2E курсовая";
const PROJECT_LINK_REGEX = /E2E курсовая/;
const ACCOUNT_LINK_REGEX = /Общая память/;
const SHORT_ANSWERS = "Отвечать коротко";
const COURSE = "Третий курс, маркетинг";
const ADDED = "Английский B1";
const EDITED = "Английский B2";
/** The toast lasts six seconds; the delete leaves after it. */
const FORGET_WAIT_MS = 20_000;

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

const signIn = async (
  page: Page,
  email: string,
  { isMemoryEnabled }: { isMemoryEnabled: boolean }
): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(email, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
  const override = await encryptOverrides(
    { isMemoryEnabled },
    process.env.FLAGS_SECRET
  );
  await page.context().addCookies([
    { name: FLAG_COOKIE_NAME, value: override, url: page.url() },
    { name: "sidebar_state", value: "true", url: page.url() },
  ]);
};

/** The page itself, without the sidebar. */
const content = (page: Page): Locator => page.getByRole("main");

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
      await signIn(page, email, { isMemoryEnabled: true });
      await page.goto("/memory");

      // The list and the way into a memory.
      if (isPhone) {
        await expect(factButton(page, COURSE)).toBeHidden();
        await content(page)
          .getByRole("link", { name: ACCOUNT_LINK_REGEX })
          .click();
      }
      await expect(factButton(page, COURSE)).toBeVisible();

      await addFact(page, ADDED);
      expect(await readFacts(userId)).toEqual([COURSE, SHORT_ANSWERS, ADDED]);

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
      expect(await readFacts(userId, projectId)).toEqual([EDITED]);
      await undo(page).click();
      await expect(factButton(page, EDITED)).toBeVisible();
      expect(await readFacts(userId, projectId)).toEqual([]);

      // Forget and take it back: nothing was sent.
      await forget(page, EDITED);
      await expect(factButton(page, EDITED)).toBeHidden();
      await undo(page).click();
      await expect(factButton(page, EDITED)).toBeVisible();
      expect(await readFacts(userId)).toContain(EDITED);

      // Forget for real: one request, once the toast goes.
      const deletes: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "DELETE") {
          deletes.push(new URL(request.url()).pathname);
        }
      });
      await forget(page, EDITED);
      await expect(page.getByText("Факт забыт")).toBeVisible();
      await expect(undo(page)).toBeHidden({ timeout: FORGET_WAIT_MS });
      await expect
        .poll(() => readFacts(userId))
        .toEqual([COURSE, SHORT_ANSWERS]);
      expect(deletes).toHaveLength(1);

      // Leaving the memory sends a waiting forget at once.
      await forget(page, SHORT_ANSWERS);
      if (isPhone) {
        await content(page)
          .getByRole("link", { name: "К списку памяти" })
          .click();
      } else {
        await content(page)
          .getByRole("link", { name: PROJECT_LINK_REGEX })
          .click();
      }
      await expect.poll(() => readFacts(userId)).toEqual([COURSE]);
      expect(deletes).toHaveLength(2);

      // Clear.
      await page.goto("/memory?scope=account");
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

    test("keeps a long word inside the page", async ({ page }) => {
      const { email } = seeded;
      await signIn(page, email, { isMemoryEnabled: true });
      await page.goto("/memory?scope=account");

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
      await signIn(page, email, { isMemoryEnabled: true });
      await page.goto("/memory?scope=account");

      await forget(page, COURSE);
      await page.goto("about:blank");

      await expect.poll(() => readFacts(userId)).toEqual([SHORT_ANSWERS]);
    });

    test("has a way in from the sidebar and the project page", async ({
      page,
    }) => {
      const { email, projectId } = seeded;
      await signIn(page, email, { isMemoryEnabled: true });
      await page.goto(`/projects/${projectId}`);

      await page.getByTestId(isPhone ? "memory-tile" : "memory-card").click();
      await expect(page).toHaveURL(`/memory?project=${projectId}`);
      await expect(
        content(page).getByText("Из чатов этого проекта", { exact: false })
      ).toBeVisible();

      await page.goto("/memory");
      if (isPhone) {
        await content(page)
          .getByRole("button", { name: "Открыть меню" })
          .click();
      }
      await expect(
        page.getByRole("link", { name: "Память", exact: true })
      ).toBeVisible();
    });

    test("is not there while the flag is off", async ({ page }) => {
      const { email, projectId } = seeded;
      await signIn(page, email, { isMemoryEnabled: false });

      const response = await page.goto("/memory");
      expect(response?.status()).toBe(404);

      await page.goto(`/projects/${projectId}`);
      await expect(page.getByTestId("files-tile")).toBeAttached();
      await expect(page.getByTestId("memory-tile")).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Память", exact: true })
      ).toHaveCount(0);
    });
  });
}
