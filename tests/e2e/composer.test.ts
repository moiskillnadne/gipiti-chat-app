import { randomUUID } from "node:crypto";
import {
  expect,
  type Locator,
  type Page,
  type Route,
  test,
} from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { encryptOverrides } from "flags";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import { chat, message, project, user } from "@/server/db/schema";
import { TIMEOUTS } from "../fixtures";
import { expectIdleComposer } from "../helpers";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const CHAT_API_URL = "**/api/chat";
const ACCOUNT_EMAIL = "composer-e2e@example.com";
const ACCOUNT_PASSWORD = "ComposerPassword123!";
const PROJECT_NAME = "Маркетинг";
const PHONE_VIEWPORT = { width: 390, height: 844 };
/** Long enough for a turn to reach the route, had one been sent. */
const NOTHING_SENT_WAIT_MS = 1500;
const PHOTO_ACCEPT_START = /^image\/jpeg/;
const PDF_ACCEPT = /application\/pdf/;
const STORE_URL = "https://abc.public.blob.vercel-storage.com/u/note.txt";
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
/** The resting field: one row of 44 px buttons. */
const RESTING_HEIGHT_PX = { min: 56, max: 64 };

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

const openDatabase = (): {
  client: ReturnType<typeof postgres>;
  db: ReturnType<typeof drizzle>;
} => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed the composer account");
  }
  const client = postgres(connectionString);
  return { client, db: drizzle(client) };
};

/** A verified account with one project; the projects go with it (cascade). */
const seedAccount = async (): Promise<void> => {
  const { client, db } = openDatabase();
  try {
    await db.delete(user).where(eq(user.email, ACCOUNT_EMAIL));
    const [account] = await db
      .insert(user)
      .values({
        email: ACCOUNT_EMAIL,
        password: hashSync(ACCOUNT_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });
    await db
      .insert(project)
      .values({ userId: account.id, name: PROJECT_NAME, contextEntries: [] });
  } finally {
    await client.end();
  }
};

/** A chat of the account with a question and an answer of forty paragraphs. */
const seedLongChat = async (): Promise<string> => {
  const { client, db } = openDatabase();
  try {
    const [account] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, ACCOUNT_EMAIL));
    const chatId = randomUUID();
    await db.insert(chat).values({
      id: chatId,
      createdAt: new Date(),
      title: "Длинный чат",
      userId: account.id,
    });
    const answer = Array.from(
      { length: 40 },
      (_, index) => `Абзац ${index + 1}`
    ).join("\n\n");
    await db.insert(message).values(
      ["вопрос", answer].map((text, index) => ({
        id: randomUUID(),
        chatId,
        role: index === 0 ? "user" : "assistant",
        parts: [{ type: "text", text }],
        attachments: [],
        createdAt: new Date(Date.now() - 60_000 + index * 1000),
      }))
    );
    return chatId;
  } finally {
    await client.end();
  }
};

/** Puts a draft where the chat keeps it and reloads the page. */
const reloadWithDraft = async (
  page: Page,
  chatId: string,
  draft: string
): Promise<void> => {
  await page.evaluate(
    ([key, value]) => window.sessionStorage.setItem(key, value),
    [`input-${chatId}`, JSON.stringify(draft)]
  );
  await page.reload();
};

const THREE_LINE_DRAFT = "первая строка\nвторая строка\nтретья строка";

/** Nothing of the draft is scrolled out of the field. */
const expectDraftFullyVisible = async (page: Page): Promise<void> => {
  const input = page.getByTestId("multimodal-input");
  await expect(input).toHaveValue(THREE_LINE_DRAFT);
  await expect
    .poll(() =>
      input.evaluate(
        (element) =>
          element.scrollHeight <= element.clientHeight + 1 &&
          element.clientHeight > 60
      )
    )
    .toBe(true);
};

const removeAccount = async (): Promise<void> => {
  const { client, db } = openDatabase();
  try {
    await db.delete(user).where(eq(user.email, ACCOUNT_EMAIL));
  } finally {
    await client.end();
  }
};

const signIn = async (page: Page): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(ACCOUNT_EMAIL, ACCOUNT_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
  await expect(page.getByTestId("multimodal-input")).toBeVisible();
};

/**
 * The dev server's own badge floats in a corner of the screen and can take a
 * click meant for the button under it.
 */
const hideDevBadge = async (page: Page): Promise<void> => {
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
};

const fulfillWithStream = (route: Route): Promise<void> =>
  route.fulfill({
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "x-vercel-ai-ui-message-stream": "v1",
    },
    body: STREAM_BODY,
  });

/** Holds every turn until `release` is called, then answers it. */
const holdTurns = async (
  page: Page
): Promise<{ bodies: Record<string, unknown>[]; release: () => void }> => {
  const bodies: Record<string, unknown>[] = [];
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
    await gate;
    await fulfillWithStream(route);
  });
  return { bodies, release };
};

test.describe("Composer", () => {
  // One account: the tests share its project.
  test.describe.configure({ mode: "serial" });
  test.beforeAll(seedAccount);
  test.afterAll(removeAccount);

  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test("turns search off through «+» and back on with the globe", async ({
    page,
  }) => {
    const turns = await holdTurns(page);
    const globe = page.getByTestId("search-off-button");
    const searchSwitch = page.getByRole("switch", {
      name: "Поиск в интернете",
    });
    await expect(globe).toHaveCount(0);

    await page.getByTestId("add-menu-button").click();
    await searchSwitch.click();
    await expect(searchSwitch).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Escape");
    await expect(globe).toBeVisible();

    await page.getByTestId("multimodal-input").fill("без поиска");
    await page.getByTestId("send-button").click();
    await expect.poll(() => turns.bodies.length).toBe(1);
    expect(turns.bodies[0].webSearchEnabled).toBe(false);
    turns.release();

    await globe.click();
    await expect(globe).toHaveCount(0);
    await page.getByTestId("add-menu-button").click();
    await expect(searchSwitch).toHaveAttribute("aria-checked", "true");
  });

  test("keeps the text when a project is chosen, and shows its chip", async ({
    page,
  }) => {
    const draft = "текст, который переживает выбор проекта";
    const input = page.getByTestId("multimodal-input");
    const chip = page.getByTestId("project-chip");
    await input.fill(draft);
    await input.evaluate((element) =>
      element.setAttribute("data-mark", "same")
    );
    const serverActions: string[] = [];
    page.on("request", (request) => {
      if (request.headers()["next-action"]) {
        serverActions.push(request.url());
      }
    });
    await expect(chip).toHaveCount(0);

    await page.getByTestId("add-menu-button").click();
    await page.getByRole("button", { name: "Проект Нет" }).click();
    await page.getByRole("radio", { name: PROJECT_NAME }).click();

    // Back on the first level, with the menu still open.
    await expect(
      page.getByRole("button", { name: `Проект ${PROJECT_NAME}` })
    ).toBeVisible();
    await expect(chip).toContainText(PROJECT_NAME);
    await expect(input).toHaveAttribute("data-mark", "same");
    await expect(input).toHaveValue(draft);
    expect(serverActions).toEqual([]);

    await page.reload();
    await expect(chip).toContainText(PROJECT_NAME);

    await chip.click();
    await page.getByRole("button", { name: "Без проекта" }).click();
    await expect(chip).toHaveCount(0);
  });

  test("swaps ↑ for stop while the answer runs, and opens a new chat", async ({
    page,
  }) => {
    const turns = await holdTurns(page);
    const newChat = page.getByTestId("header-new-chat-button");
    const input = page.getByTestId("multimodal-input");
    await expect(newChat).toHaveAttribute("aria-disabled", "true");
    await expectIdleComposer(page);

    await input.fill("первое сообщение");
    await page.getByTestId("send-button").click();

    await expect(page.getByTestId("stop-button")).toBeVisible();
    await expect(page.getByTestId("send-button")).toHaveCount(0);
    await expect(newChat).not.toHaveAttribute("aria-disabled");

    turns.release();
    await expect(page.getByTestId("stop-button")).toHaveCount(0);
    await expectIdleComposer(page);

    await hideDevBadge(page);
    await newChat.click();
    await expect(page.getByTestId("message-content")).toHaveCount(0);
    await expect(newChat).toHaveAttribute("aria-disabled", "true");
  });

  test("Enter sends neither blank text nor a message with a file on its way", async ({
    page,
  }) => {
    const turns = await holdTurns(page);
    // The upload never starts: the file stays pending.
    await page.route("**/api/v1/uploads", () => {
      // Left unanswered.
    });
    const input = page.getByTestId("multimodal-input");

    await input.fill("   ");
    await input.press("Enter");
    await page.waitForTimeout(NOTHING_SENT_WAIT_MS);
    expect(turns.bodies).toHaveLength(0);

    await page.locator('input[type="file"]').setInputFiles({
      name: "note.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("hi"),
    });
    await expect(page.getByTestId("attachment-uploading")).toBeVisible();
    await input.fill("сообщение с файлом");
    await input.press("Enter");

    await expect(
      page.getByText("Дождитесь загрузки файла", { exact: false })
    ).toBeVisible();
    await page.waitForTimeout(NOTHING_SENT_WAIT_MS);
    expect(turns.bodies).toHaveLength(0);
    await expect(input).toHaveValue("сообщение с файлом");
  });

  test("shows the whole of a stored draft after a reload", async ({ page }) => {
    const chatId = await seedLongChat();
    await page.goto(`/chat/${chatId}`);
    await reloadWithDraft(page, chatId, THREE_LINE_DRAFT);
    await expectDraftFullyVisible(page);
  });

  test.describe("on a phone", () => {
    test.use({ viewport: PHONE_VIEWPORT, hasTouch: true, isMobile: true });

    test("sets up the one file input anew for camera, photo and files", async ({
      page,
    }) => {
      await hideDevBadge(page);
      const fileInput = page.locator('input[type="file"]');
      const pick = async (tile: string): Promise<void> => {
        await page.getByTestId("add-menu-button").click();
        const chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name: tile }).click();
        await chooser;
        await expect(page.getByRole("dialog")).toHaveCount(0);
      };

      await pick("Камера");
      await expect(fileInput).toHaveAttribute("accept", "image/*");
      await expect(fileInput).toHaveAttribute("capture", "environment");
      await expect(fileInput).toHaveJSProperty("multiple", false);

      await pick("Фото");
      await expect(fileInput).toHaveAttribute("accept", PHOTO_ACCEPT_START);
      await expect(fileInput).not.toHaveAttribute("capture");
      await expect(fileInput).toHaveJSProperty("multiple", true);

      await pick("Камера");
      await pick("Файлы");
      await expect(fileInput).toHaveAttribute("accept", PDF_ACCEPT);
      await expect(fileInput).not.toHaveAttribute("capture");
      await expect(fileInput).toHaveJSProperty("multiple", true);
    });

    test("opens the «+» sheet, its project level, and comes back", async ({
      page,
    }) => {
      await hideDevBadge(page);
      await page.getByTestId("add-menu-button").click();
      const sheet = page.getByRole("dialog", { name: "Добавить в чат" });
      await expect(sheet.getByRole("button", { name: "Камера" })).toBeVisible();

      await sheet.getByRole("button", { name: "Добавить в проект" }).click();
      await expect(
        sheet.getByRole("radio", { name: PROJECT_NAME })
      ).toBeVisible();

      await sheet.getByRole("button", { name: "Назад" }).click();
      await expect(sheet.getByRole("button", { name: "Фото" })).toBeVisible();

      await sheet.getByRole("button", { name: "Закрыть" }).click();
      await expect(sheet).toHaveCount(0);
    });

    const composerForm = (page: Page): Locator =>
      page
        .locator("form")
        .filter({ has: page.getByTestId("multimodal-input") });

    const expectExpanded = async (
      page: Page,
      isExpanded: boolean
    ): Promise<void> => {
      await expect(composerForm(page)).toHaveAttribute(
        "data-expanded",
        String(isExpanded)
      );
    };

    /** A tap on the messages, away from the composer and the header. */
    const tapOutside = async (page: Page): Promise<void> => {
      await page.touchscreen.tap(PHONE_VIEWPORT.width / 2, 200);
    };

    test("rests in one row, expands on focus and rests again", async ({
      page,
    }) => {
      await hideDevBadge(page);
      const input = page.getByTestId("multimodal-input");
      const model = page.getByTestId("model-selector-trigger");

      await expectExpanded(page, false);
      await expect(input).not.toBeFocused();
      await expect(model).toBeHidden();
      const resting = await composerForm(page).boundingBox();
      expect(resting?.height).toBeGreaterThanOrEqual(RESTING_HEIGHT_PX.min);
      expect(resting?.height).toBeLessThanOrEqual(RESTING_HEIGHT_PX.max);

      await input.tap();
      await expectExpanded(page, true);
      await expect(model).toBeVisible();

      await tapOutside(page);
      await expectExpanded(page, false);
      await expect(model).toBeHidden();
    });

    test("opens a stored draft expanded", async ({ page }) => {
      await hideDevBadge(page);
      // A new chat gets a new id on every load: every draft key answers.
      await page.addInitScript(() => {
        const read = Storage.prototype.getItem;
        Storage.prototype.getItem = function getDraft(key: string) {
          return key.startsWith("input-")
            ? JSON.stringify("черновик")
            : read.call(this, key);
        };
      });
      await page.reload();
      await hideDevBadge(page);
      const input = page.getByTestId("multimodal-input");

      await expect(input).toHaveValue("черновик");
      await expect(input).not.toBeFocused();
      await expectExpanded(page, true);

      await input.tap();
      await input.fill("");
      await tapOutside(page);
      await expectExpanded(page, false);
    });

    test("stays at rest for «+», and returns the focus to it", async ({
      page,
    }) => {
      await hideDevBadge(page);
      const add = page.getByTestId("add-menu-button");
      const sheet = page.getByRole("dialog", { name: "Добавить в чат" });

      await add.tap();
      await expect(sheet).toBeVisible();
      await expectExpanded(page, false);

      await sheet.getByRole("button", { name: "Закрыть" }).tap();
      await expect(sheet).toHaveCount(0);
      await expect(add).toBeFocused();
      await expectExpanded(page, false);
    });

    test("stays expanded under a sheet opened from the focused field", async ({
      page,
    }) => {
      await hideDevBadge(page);
      const input = page.getByTestId("multimodal-input");
      const add = page.getByTestId("add-menu-button");
      const sheet = page.getByRole("dialog", { name: "Добавить в чат" });

      await input.tap();
      await add.tap();
      await expect(sheet).toBeVisible();
      await expectExpanded(page, true);

      await sheet.getByRole("button", { name: "Закрыть" }).tap();
      await expect(sheet).toHaveCount(0);
      await expect(add).toBeFocused();
      await expectExpanded(page, true);

      await tapOutside(page);
      await expectExpanded(page, false);
    });

    test("opens the model sheet on the first tap from the focused field", async ({
      page,
    }) => {
      await hideDevBadge(page);
      const input = page.getByTestId("multimodal-input");
      const model = page.getByTestId("model-selector-trigger");

      await input.tap();
      await model.tap();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expectExpanded(page, true);

      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(model).toBeFocused();
      await expectExpanded(page, true);
    });

    /** A stored chat scrolled away from its end, and its «down» button. */
    const openScrolledUpChat = async (page: Page): Promise<Locator> => {
      await page.goto(`/chat/${await seedLongChat()}`);
      await expect(page.getByText("Абзац 40", { exact: true })).toBeVisible();
      await hideDevBadge(page);
      await page
        .getByText("Абзац 40", { exact: true })
        .evaluate((element) => element.scrollIntoView({ block: "end" }));
      await page.mouse.move(PHONE_VIEWPORT.width / 2, 300);
      await page.mouse.wheel(0, -600);
      const down = page.getByRole("button", { name: "Scroll to bottom" });
      await expect(down).toBeVisible();
      return down;
    };

    test("takes one tap above a focused empty field", async ({
      page,
      context,
    }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const down = await openScrolledUpChat(page);
      const input = page.getByTestId("multimodal-input");

      await input.tap();
      await expectExpanded(page, true);
      await down.tap();
      await expect(down).toHaveCount(0);
      await expectExpanded(page, false);

      await input.tap();
      await expectExpanded(page, true);
      await page.getByRole("button", { name: "Копировать" }).last().tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toContain("Абзац 40");
      await expectExpanded(page, false);
    });

    test("takes one tap above a field a sheet's button holds open", async ({
      page,
    }) => {
      const down = await openScrolledUpChat(page);
      const sheet = page.getByRole("dialog", { name: "Добавить в чат" });

      await page.getByTestId("multimodal-input").tap();
      await page.getByTestId("add-menu-button").tap();
      await sheet.getByRole("button", { name: "Закрыть" }).tap();
      await expect(page.getByTestId("add-menu-button")).toBeFocused();
      await expectExpanded(page, true);

      await down.tap();
      await expect(down).toHaveCount(0);
      await expectExpanded(page, false);
    });

    test("holds the field until a click that comes late after the tap", async ({
      page,
    }) => {
      const down = await openScrolledUpChat(page);
      const sheet = page.getByRole("dialog", { name: "Добавить в чат" });
      await page.getByTestId("multimodal-input").tap();
      await page.getByTestId("add-menu-button").tap();
      await sheet.getByRole("button", { name: "Закрыть" }).tap();
      await expect(page.getByTestId("add-menu-button")).toBeFocused();

      // What a slow phone does: the finger is up, its click is still to come.
      const wasExpanded = await down.evaluate(async (button) => {
        for (const type of ["pointerdown", "pointerup"]) {
          button.dispatchEvent(new PointerEvent(type, { bubbles: true }));
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
        const isExpanded = document.querySelector('form[data-expanded="true"]');
        (button as HTMLButtonElement).click();
        return Boolean(isExpanded);
      });

      expect(wasExpanded).toBe(true);
      await expect(down).toHaveCount(0);
      await expectExpanded(page, false);
    });

    test("closes the field after ↑, and keeps the focus on a refused send", async ({
      page,
    }) => {
      await hideDevBadge(page);
      const turns = await holdTurns(page);
      const input = page.getByTestId("multimodal-input");

      await input.tap();
      await input.fill("первое");
      await page.getByTestId("send-button").tap();
      await expect.poll(() => turns.bodies.length).toBe(1);
      await expect(input).not.toBeFocused();
      await expectExpanded(page, false);

      // The answer still runs: there is no ↑, so the send is a form submit.
      await input.tap();
      await input.fill("второе");
      await input.evaluate((element) =>
        element.closest("form")?.requestSubmit()
      );
      await expect(input).toBeFocused();
      await expect(input).toHaveValue("второе");
      turns.release();
    });

    test("closes again when the last file is removed", async ({ page }) => {
      await hideDevBadge(page);
      await page.route("**/api/v1/uploads", async (route) => {
        const request = route.request().postDataJSON();
        await route.fulfill({
          status: 200,
          json: {
            id: randomUUID(),
            filename: request.filename,
            status: "pending",
            mediaType: "text/plain",
            maxSizeBytes: 1000,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            upload: { method: "PUT", url: STORE_URL, headers: {} },
          },
        });
      });
      await page.route(STORE_URL, (route) =>
        route.fulfill({
          status: 200,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-headers": "*",
            "access-control-allow-methods": "*",
          },
          body: "",
        })
      );
      await page.route("**/api/v1/uploads/*/complete", (route) =>
        route.fulfill({
          status: 200,
          json: {
            id: randomUUID(),
            status: "ready",
            url: STORE_URL,
            name: "note.txt",
            mediaType: "text/plain",
            sizeBytes: 2,
            isTruncated: false,
          },
        })
      );

      await page.locator('input[type="file"]').setInputFiles({
        name: "note.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("hi"),
      });
      const remove = page.getByRole("button", { name: "Удалить", exact: true });
      await expectExpanded(page, true);
      await remove.tap();
      await expect(remove).toHaveCount(0);
      await expectExpanded(page, false);
    });

    test("shows the whole of a stored draft after a reload", async ({
      page,
    }) => {
      const chatId = await seedLongChat();
      await page.goto(`/chat/${chatId}`);
      await reloadWithDraft(page, chatId, THREE_LINE_DRAFT);
      await expectDraftFullyVisible(page);
    });

    test("expands for a file on its way, and for a dictation", async ({
      page,
    }) => {
      await hideDevBadge(page);
      // Neither the upload nor the microphone ever answers.
      await page.route("**/api/v1/uploads", () => {
        // Left unanswered.
      });
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () =>
          new Promise<MediaStream>(() => {
            // Left pending.
          });
      });
      await page.context().addCookies([
        {
          name: FLAG_COOKIE_NAME,
          value: await encryptOverrides(
            { isVoiceInputEnabled: true },
            process.env.FLAGS_SECRET
          ),
          url: page.url(),
        },
      ]);
      await page.reload();
      await hideDevBadge(page);
      await expectExpanded(page, false);

      await page.locator('input[type="file"]').setInputFiles({
        name: "note.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("hi"),
      });
      await expect(page.getByTestId("attachment-uploading")).toBeVisible();
      await expectExpanded(page, true);

      await page.reload();
      await hideDevBadge(page);
      await expectExpanded(page, false);
      await page.getByTestId("voice-button").tap();
      await expect(page.getByTestId("voice-recording-bar")).toBeVisible();
      await expectExpanded(page, true);

      await page.getByTestId("voice-cancel-button").tap();
      await expectExpanded(page, false);
    });
  });
});
