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
 * the mock writes it, as `prepareChatTurn` would, before it answers. Uploads are
 * mocked at the network: an e2e run has no Blob store.
 */

const CHAT_URL_REGEX = /\/chat/;
const CHAT_PAGE_URL_REGEX = /\/chat\/[0-9a-f-]{36}$/;
const CHAT_API_URL = "**/api/chat";
const SEED_PASSWORD = "TestPassword123!";
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const PROJECT_NAME = "E2E курсовая";
const OLD_CHAT = "Старый вопрос без проекта";
const INSTRUCTIONS = "Пиши коротко и по делу.";
const FILE_NAME = "заметки.txt";
const STORE_URL = "https://e2e-store.public.blob.vercel-storage.com";

const STREAM_BODY = `${[
  { type: "start" },
  { type: "start-step" },
  { type: "text-start", id: "text-1" },
  { type: "text-delta", id: "text-1", delta: "Ответ" },
  { type: "text-end", id: "text-1" },
  { type: "finish-step" },
  { type: "finish" },
]
  .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
  .join("")}data: [DONE]\n\n`;

type TurnBody = {
  id: string;
  projectId?: string;
  message: { parts: { type: string; text?: string }[] };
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
let projectId = "";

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
    const [seeded] = await db
      .insert(project)
      .values({ userId: accountId, name: PROJECT_NAME, contextEntries: [] })
      .returning({ id: project.id });
    projectId = seeded.id;
    await db.insert(chat).values({
      userId: accountId,
      title: OLD_CHAT,
      createdAt: new Date(),
    });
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

const mockTurns = async (page: Page): Promise<TurnBody[]> => {
  const bodies: TurnBody[] = [];
  await page.route(CHAT_API_URL, async (route: Route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const body: TurnBody = route.request().postDataJSON();
    bodies.push(body);
    await withDatabase((db) =>
      db
        .insert(chat)
        .values({
          id: body.id,
          userId: accountId,
          title: "Новый чат проекта",
          createdAt: new Date(),
          lastMessageAt: new Date(),
          projectId: body.projectId ?? null,
        })
        .onConflictDoNothing()
    );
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

/** The store and the calls that need it: start, the bytes, complete, attach. */
const mockUploads = async (page: Page): Promise<void> => {
  const uploadId = randomUUID();
  const file = {
    id: randomUUID(),
    name: FILE_NAME,
    sizeBytes: 12,
    mediaType: "text/plain",
    url: `${STORE_URL}/u/e2e/${FILE_NAME}`,
    createdAt: new Date().toISOString(),
    textStatus: "ready",
    charCount: 12,
  };
  let isAttached = false;
  await page.route("**/api/v1/uploads", (route) =>
    route.fulfill({
      status: 201,
      json: {
        id: uploadId,
        upload: { method: "PUT", url: `${STORE_URL}/put`, headers: {} },
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
      },
    })
  );
  await page.route(`${STORE_URL}/put`, (route) =>
    route.fulfill({
      status: 200,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "PUT",
        "access-control-allow-headers": "*",
      },
    })
  );
  await page.route(`**/api/v1/uploads/${uploadId}/complete`, (route) =>
    route.fulfill({
      status: 200,
      json: {
        id: uploadId,
        url: file.url,
        name: file.name,
        mediaType: file.mediaType,
        sizeBytes: file.sizeBytes,
        isTruncated: false,
      },
    })
  );
  await page.route("**/api/v1/projects/*/files", async (route) => {
    if (route.request().method() === "POST") {
      isAttached = true;
      await route.fulfill({ status: 201, json: file });
      return;
    }
    await route.fulfill({
      status: 200,
      json: { items: isAttached ? [file] : [] },
    });
  });
};

const composer = (page: Page) => page.getByTestId("project-composer");
const projectChats = (page: Page) => page.getByTestId("project-chat");

test.beforeEach(async () => {
  accountEmail = `e2e-project-page-${randomUUID().slice(0, 8)}@example.com`;
  await seedAccount();
});

test.afterEach(async () => {
  await withDatabase((db) =>
    db.delete(user).where(eq(user.email, accountEmail))
  );
});

test("with the flag off the old editor is shown", async ({ page }) => {
  await signIn(page, false);

  await page.goto(`/projects/${projectId}`);

  await expect(page.getByTestId("project-composer")).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText(PROJECT_NAME);
});

const VIEWPORTS = [
  { label: "phone", size: { width: 390, height: 844 }, isWide: false },
  { label: "desktop", size: { width: 1440, height: 900 }, isWide: true },
] as const;

for (const { label, size, isWide } of VIEWPORTS) {
  test.describe(`the project page on a ${label}`, () => {
    test.use({ viewport: size });

    test("sends once, and Back returns to the chat in the list", async ({
      page,
    }) => {
      await signIn(page, true);
      const bodies = await mockTurns(page);
      await page.goto(`/projects/${projectId}`);
      const input = composer(page).getByTestId("multimodal-input");
      await expect(input).toHaveAttribute("placeholder", "Новый чат в проекте");

      await input.fill("вопрос из проекта");
      await composer(page).getByTestId("send-button").dblclick();

      await expect(page).toHaveURL(CHAT_PAGE_URL_REGEX);
      await expect.poll(() => bodies.length).toBe(1);
      expect(bodies[0].projectId).toBe(projectId);
      expect(bodies[0].message.parts.at(-1)?.text).toBe("вопрос из проекта");
      await expect(page.getByTestId("multimodal-input")).toHaveValue("");
      await page.reload();
      await page.goBack();

      await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`));
      await expect(projectChats(page)).toContainText("Новый чат проекта");
      await expect(composer(page).getByTestId("multimodal-input")).toHaveValue(
        ""
      );
      await page.goForward();
      await expect(page).toHaveURL(CHAT_PAGE_URL_REGEX);
      expect(bodies).toHaveLength(1);
    });

    test("a reload before sending keeps the text", async ({ page }) => {
      await signIn(page, true);
      await page.goto(`/projects/${projectId}`);
      const input = composer(page).getByTestId("multimodal-input");
      await input.fill("черновик");

      await page.reload();

      await expect(input).toHaveValue("черновик");
    });

    test("instructions are saved and shown again", async ({ page }) => {
      await signIn(page, true);
      await page.goto(`/projects/${projectId}`);
      const open = isWide
        ? page.getByRole("button", { name: "Изменить инструкции" })
        : page.getByTestId("instructions-tile");
      await open.click();
      const dialog = page.getByRole("dialog", { name: "Инструкции" });
      await dialog.getByRole("textbox").fill(INSTRUCTIONS);

      await dialog.getByRole("button", { name: "Сохранить" }).click();

      await expect(dialog).toHaveCount(0);
      await page.reload();
      await expect(
        isWide
          ? page.getByTestId("instructions-card")
          : page.getByTestId("instructions-tile")
      ).toContainText(isWide ? INSTRUCTIONS : "Заданы");
    });

    test("a file is added and listed with its status", async ({ page }) => {
      await signIn(page, true);
      await mockUploads(page);
      await page.goto(`/projects/${projectId}`);
      if (!isWide) {
        await page.getByTestId("files-tile").click();
      }

      await page.getByTestId("project-file-input").setInputFiles({
        name: FILE_NAME,
        mimeType: "text/plain",
        buffer: Buffer.from("hello notes!"),
      });

      const row = page
        .getByTestId("project-file")
        .filter({ hasText: FILE_NAME })
        .filter({ visible: true });
      await expect(row).toContainText("Прочитан");
    });

    test("a chat of the history is added to the project", async ({ page }) => {
      await signIn(page, true);
      await page.goto(`/projects/${projectId}`);
      await page
        .getByRole("button", { name: `Действия с проектом «${PROJECT_NAME}»` })
        .click();
      await page.getByRole("menuitem", { name: "Добавить чаты" }).click();
      const dialog = page.getByRole("dialog", { name: "Добавить чаты" });
      await dialog.getByRole("checkbox", { name: OLD_CHAT }).check();

      await dialog.getByRole("button", { name: "Добавить (1)" }).click();

      await expect(dialog).toHaveCount(0);
      await expect(projectChats(page)).toContainText(OLD_CHAT);
    });

    test("an archived project has no composer", async ({ page }) => {
      await signIn(page, true);
      await page.goto(`/projects/${projectId}`);
      await page
        .getByRole("button", { name: `Действия с проектом «${PROJECT_NAME}»` })
        .click();

      await page.getByRole("menuitem", { name: "В архив" }).click();

      await expect(composer(page)).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Вернуть из архива" })
      ).toBeVisible();
    });
  });
}
