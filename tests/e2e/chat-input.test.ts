import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import { chat, user } from "@/server/db/schema";
import { TEST_URLS, TEST_USER, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const INPUT_TEST_ID = "multimodal-input";

/** A 4 by 3 pixel WebP picture. */
const WEBP_PICTURE = Buffer.from(
  "UklGRjgAAABXRUJQVlA4ICwAAADwAQCdASoEAAMAAUAmJaACdLoB+AAETAAA/tom/+Uq8FjdzP/z8zu3F/OYAA==",
  "base64"
);

/** What `POST /uploads` is told about a file. */
type UploadStartBody = {
  filename: string;
  mediaType?: string;
};

const attachFile = (
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer }
): Promise<void> => page.locator('input[type="file"]').setInputFiles(file);

/**
 * Longer than React's nested-update limit (50) twice over, so an input that
 * triggers extra synchronous re-renders per keystroke hits it at least once.
 */
const BURST_LENGTH = 120;

const SERVER_ROUND_TRIP_MS = 3000;

/**
 * Inserts `count` characters with one `input` event each, all inside a single
 * task — the way dictation, text expanders and automation tools type. Manual
 * typing gives every keystroke its own task and never stresses this path.
 */
async function insertCharactersInOneTask(
  page: Page,
  count: number
): Promise<void> {
  await page.getByTestId(INPUT_TEST_ID).evaluate((element, total) => {
    const textarea = element as HTMLTextAreaElement;
    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    )?.set;
    for (let index = 0; index < total; index++) {
      setNativeValue?.call(textarea, `${textarea.value}x`);
      textarea.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          data: "x",
          inputType: "insertText",
        })
      );
    }
  }, count);
}

/**
 * Creates an empty chat owned by the test user. Drafts are keyed by chat id,
 * and `/chat` mints a new id on every load, so a draft can only survive a
 * reload on an existing chat. The chats go away with the user in teardown.
 */
async function createTestUserChat(title: string): Promise<string> {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to create a test chat");
  }

  const client = postgres(connectionString);
  try {
    const db = drizzle(client);
    const [testUser] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, TEST_USER.email));
    if (!testUser) {
      throw new Error(`Test user ${TEST_USER.email} is missing`);
    }

    const [createdChat] = await db
      .insert(chat)
      .values({ createdAt: new Date(), title, userId: testUser.id })
      .returning({ id: chat.id });
    return createdChat.id;
  } finally {
    await client.end();
  }
}

test.describe("Chat input", () => {
  test.beforeEach(async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(TEST_USER.email, TEST_USER.password);
    await page.waitForURL(CHAT_URL_REGEX, {
      timeout: TIMEOUTS.formSubmission,
    });
    await page.goto(TEST_URLS.chat);
    await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
  });

  test("keeps every character of a burst of input events", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await insertCharactersInOneTask(page, BURST_LENGTH);

    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(
      "x".repeat(BURST_LENGTH)
    );
    expect(pageErrors).toEqual([]);
  });

  for (const name of ["query", "prefill"]) {
    test(`fills the composer from ?${name}= and sends nothing`, async ({
      page,
    }) => {
      const sentTurns: string[] = [];
      page.on("request", (request) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/api/chat"
        ) {
          sentTurns.push(request.url());
        }
      });

      await page.goto(`/chat?${name}=${encodeURIComponent("текст из ссылки")}`);

      await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(
        "текст из ссылки"
      );
      await page.waitForTimeout(SERVER_ROUND_TRIP_MS);
      expect(sentTurns).toEqual([]);
    });
  }

  test("restores the unsent draft after a reload", async ({ page }) => {
    const chatId = await createTestUserChat("Draft after reload");
    const draft = "черновик, который нельзя потерять";
    await page.goto(`/chat/${chatId}`);

    await page.getByTestId(INPUT_TEST_ID).fill(draft);
    await page.reload();

    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(draft);
  });

  test("keeps a separate draft for each chat", async ({ page }) => {
    const firstChatId = await createTestUserChat("First draft chat");
    const secondChatId = await createTestUserChat("Second draft chat");
    const draft = "черновик первого чата";

    await page.goto(`/chat/${firstChatId}`);
    await page.getByTestId(INPUT_TEST_ID).fill(draft);
    await page.goto(`/chat/${secondChatId}`);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue("");
    await page.goto(`/chat/${firstChatId}`);

    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(draft);
  });

  test("turns a WebP picture into a JPEG before the upload", async ({
    page,
  }) => {
    // The body is all this test needs, so the upload itself is cut short.
    await page.route("**/api/v1/uploads", (route) => route.abort());
    const startRequest = page.waitForRequest("**/api/v1/uploads");

    await attachFile(page, {
      name: "picture.webp",
      mimeType: "image/webp",
      buffer: WEBP_PICTURE,
    });

    const body = (await startRequest).postDataJSON() as UploadStartBody;
    expect(body).toMatchObject({
      filename: "picture.jpg",
      mediaType: "image/jpeg",
    });
  });

  test("names the file and the way out when the browser cannot read HEIC", async ({
    page,
  }) => {
    const startResponse = page.waitForResponse("**/api/v1/uploads");

    await attachFile(page, {
      name: "IMG_0001.HEIC",
      mimeType: "image/heic",
      buffer: Buffer.from("not decodable in Chromium"),
    });

    expect((await startResponse).status()).toBe(415);
    await expect(
      page.getByText("Не удалось открыть «IMG_0001.HEIC» в этом браузере")
    ).toBeVisible();
  });

  test("keeps the typed text and the chat when search is toggled", async ({
    page,
  }) => {
    const draft = "текст, который переживает переключение поиска";
    const input = page.getByTestId(INPUT_TEST_ID);
    const searchToggle = page.getByRole("switch", {
      name: "Поиск в интернете",
    });
    await input.fill(draft);
    await page.getByTestId("add-menu-button").click();
    await expect(searchToggle).toHaveAttribute("aria-checked", "true");
    // A remount of the composer would replace this node and lose the mark.
    await input.evaluate((element) =>
      element.setAttribute("data-mark", "same")
    );
    const serverActions: string[] = [];
    page.on("request", (request) => {
      if (request.headers()["next-action"]) {
        serverActions.push(request.url());
      }
    });

    await searchToggle.click();

    await expect(searchToggle).toHaveAttribute("aria-checked", "false");
    // Long enough for a server action to answer and re-render the route.
    await page.waitForTimeout(SERVER_ROUND_TRIP_MS);
    await expect(input).toHaveAttribute("data-mark", "same");
    await expect(input).toHaveValue(draft);
    expect(serverActions).toEqual([]);

    await page.reload();
    await page.getByTestId("add-menu-button").click();
    await expect(searchToggle).toHaveAttribute("aria-checked", "false");
  });
});
