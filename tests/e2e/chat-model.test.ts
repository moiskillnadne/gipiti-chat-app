import { randomUUID } from "node:crypto";

import { expect, type Page, type Route, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { isOldModelVersion } from "@/lib/ai/model-lineage";
import {
  type ChatModel,
  DEFAULT_CHAT_MODEL,
  isImageGenerationModel,
  isVideoGenerationModel,
} from "@/lib/ai/models";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import { getModelKind } from "@/lib/model-picker/picker-rows";
import { chat, message, prompt, user } from "@/server/db/schema";
import ruErrors from "../../messages/ru.errors.json" with { type: "json" };
import ru from "../../messages/ru.json" with { type: "json" };
import { TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const CHAT_API_URL = "**/api/chat";
const STREAM_API_URL = "**/api/chat/*/stream*";
const INPUT_TEST_ID = "multimodal-input";
const TRIGGER_TEST_ID = "model-selector-trigger";
const HINT_TEST_ID = "model-locked-hint";
const SEED_PASSWORD = "TestPassword123!";
const ANSWER_TEXT = "Ответ модели";
const STORED_ANSWER_TEXT = "assistant 1";
const RETIRED_MODEL_ID = "gpt-5";
const NEW_CHAT_URL_REGEX = /\/chat\/[0-9a-f-]{36}$/;
const SSE_HEADERS = {
  "content-type": "text/event-stream",
  "cache-control": "no-cache",
  "x-vercel-ai-ui-message-stream": "v1",
};

const isTextModel = (model: ChatModel): boolean =>
  !(isImageGenerationModel(model.id) || isVideoGenerationModel(model.id));

// Picked from the registry, so a retired id never breaks the test.
const textModels = pickableChatModels.filter(isTextModel);
// Old versions are not in the picker's main list, so the scenarios use current models.
const currentTextModels = textModels.filter(
  (model) => !isOldModelVersion(model.id)
);
const FIRST_MODEL = textModels.find((model) => model.id === DEFAULT_CHAT_MODEL);
const SECOND_MODEL = currentTextModels.find(
  (model) => model.id !== DEFAULT_CHAT_MODEL
);
const THIRD_MODEL = currentTextModels.find(
  (model) => model.id !== DEFAULT_CHAT_MODEL && model.id !== SECOND_MODEL?.id
);
const IMAGE_MODEL = pickableChatModels.find((model) =>
  isImageGenerationModel(model.id)
);

const requireModel = (model: ChatModel | undefined): ChatModel => {
  if (!model) {
    throw new Error("The registry has no model for this scenario");
  }
  return model;
};

/** The name the trigger shows: `modelList` of the Russian bundle. */
const displayNameOf = (model: ChatModel): string => {
  const [group, field] = model.name.split(".");
  const entries = ru.modelList as unknown as Record<
    string,
    Record<string, string>
  >;
  return entries[group][field];
};

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed chats");
  }
  const client = postgres(connectionString);
  return { client, db: drizzle(client) };
};

type SeededRow = { role: "user" | "assistant"; modelId: string | null };

/** A user question followed by an answer from each given model. */
const answeredBy = (modelIds: (string | null)[]): SeededRow[] =>
  modelIds.flatMap((modelId) => [
    { role: "user" as const, modelId: null },
    { role: "assistant" as const, modelId },
  ]);

const UNANSWERED_QUESTION: SeededRow[] = [{ role: "user", modelId: null }];

/** A verified account of its own, so chats and prompts never touch other tests. */
const seedAccount = async (email: string): Promise<string> => {
  const { client, db } = openDatabase();
  try {
    const [account] = await db
      .insert(user)
      .values({
        email,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: true,
      })
      .returning({ id: user.id });
    return account.id;
  } finally {
    await client.end();
  }
};

type SeedOptions = {
  chatId?: string;
  title?: string;
  /** The model the chat row is bound to; null leaves the chat unpinned. */
  modelId?: string | null;
};

/** A stored chat with the given messages, oldest first. */
const seedChat = async (
  userId: string,
  rows: SeededRow[],
  { chatId = randomUUID(), title = "Чат", modelId = null }: SeedOptions = {}
): Promise<string> => {
  const { client, db } = openDatabase();
  try {
    await db
      .insert(chat)
      .values({ id: chatId, createdAt: new Date(), title, userId, modelId });
    const startTime = Date.now() - 60_000;
    await db.insert(message).values(
      rows.map((row, index) => ({
        id: randomUUID(),
        chatId,
        role: row.role,
        parts: [{ type: "text", text: `${row.role} ${index}` }],
        attachments: [],
        createdAt: new Date(startTime + index * 1000),
        modelId: row.modelId,
      }))
    );
    return chatId;
  } finally {
    await client.end();
  }
};

const removeAccount = async (email: string): Promise<void> => {
  const { client, db } = openDatabase();
  try {
    await db.delete(user).where(eq(user.email, email));
  } finally {
    await client.end();
  }
};

const login = async (page: Page, email: string): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(email, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
};

/** The server never saw the message: what the check after a failed send gets. */
const stubMessageNotStored = (page: Page): Promise<unknown> =>
  page.route(STREAM_API_URL, (route) =>
    route.fulfill({
      status: 200,
      headers: SSE_HEADERS,
      body: `data: ${JSON.stringify({
        type: "data-resumeState",
        data: { state: "not_stored" },
        transient: true,
      })}\n\ndata: [DONE]\n\n`,
    })
  );

type RecordedTurns = {
  selectedChatModels: string[];
  thinkingSettings: unknown[];
  imageGenSettings: unknown[];
};

/** Answers each POST like the server does: the model it was asked for, then a text. */
const fakeChatApi = async (page: Page): Promise<RecordedTurns> => {
  const recorded: RecordedTurns = {
    selectedChatModels: [],
    thinkingSettings: [],
    imageGenSettings: [],
  };
  await page.route(CHAT_API_URL, (route: Route) => {
    if (route.request().method() !== "POST") {
      return route.continue();
    }
    const body = route.request().postDataJSON() as {
      selectedChatModel: string;
      thinkingSetting?: unknown;
      imageGenSetting?: unknown;
    };
    recorded.selectedChatModels.push(body.selectedChatModel);
    recorded.thinkingSettings.push(body.thinkingSetting);
    recorded.imageGenSettings.push(body.imageGenSetting);
    const chunks = [
      { type: "start" },
      { type: "data-modelId", data: body.selectedChatModel },
      { type: "start-step" },
      { type: "text-start", id: "text-1" },
      { type: "text-delta", id: "text-1", delta: ANSWER_TEXT },
      { type: "text-end", id: "text-1" },
      { type: "finish-step" },
      { type: "finish", finishReason: "stop" },
    ];
    return route.fulfill({
      status: 200,
      headers: SSE_HEADERS,
      body: `${chunks
        .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
        .join("")}data: [DONE]\n\n`,
    });
  });
  return recorded;
};

const sendMessage = async (page: Page, text: string): Promise<void> => {
  await page.getByTestId(INPUT_TEST_ID).fill(text);
  await page.getByTestId("send-button").click();
};

const openSelector = async (page: Page): Promise<void> => {
  await page.getByTestId(TRIGGER_TEST_ID).click();
  await expect(page.getByRole("option").first()).toBeVisible();
};

const TAB_NAMES = { image: "Картинки", video: "Видео" } as const;
const OLD_ENTRY_NAME = "Старые версии";
const ALL_MODELS_NAME = "Все модели";
const BACK_NAME = "Назад";

const viewOf = (page: Page, view: string) =>
  page.locator(`[data-picker-view="${view}"]`);

/** From the first screen to the full list, once the first one is gone. */
const openAllModels = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: ALL_MODELS_NAME }).click();
  await expect(viewOf(page, "home")).toHaveCount(0);
};

const pickModel = async (page: Page, model: ChatModel): Promise<void> => {
  await openSelector(page);
  const kind = getModelKind(model.id);
  if (kind !== "text") {
    await page.getByRole("tab", { name: TAB_NAMES[kind] }).click();
  }
  await openAllModels(page);
  if (isOldModelVersion(model.id)) {
    await page.getByRole("button", { name: OLD_ENTRY_NAME }).click();
  }
  await page.getByTestId(`model-option-${model.id}`).click();
};

/** The trigger names exactly this model (not just a text that contains its name). */
const expectTriggerModel = (page: Page, model: ChatModel) =>
  expect(page.getByTestId(TRIGGER_TEST_ID).locator("span.truncate")).toHaveText(
    displayNameOf(model)
  );

const SIDEBAR_TOGGLE_TEST_ID = "sidebar-toggle-button";
const SHOW_SIDEBAR_LABEL = "Показать боковую панель";
const UPLOAD_PENDING_TEXT = "Дождитесь загрузки файла, затем выберите модель";
const STORE_ORIGIN = "https://blob.example.test";
const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "PUT, OPTIONS",
  "access-control-allow-headers": "*",
};

type UploadStub = { openStart: () => void };

/**
 * Fakes the three calls of an upload: `POST /uploads`, the `PUT` to the store
 * and `POST /uploads/{id}/complete`. With `isStartHeld` the first call waits
 * for `openStart`, so the file stays "uploading".
 */
const stubUploads = async (
  page: Page,
  { isStartHeld }: { isStartHeld: boolean }
): Promise<UploadStub> => {
  const gate = Promise.withResolvers<void>();
  if (!isStartHeld) {
    gate.resolve();
  }
  const uploadId = randomUUID();
  const fileUrl = `${STORE_ORIGIN}/u/${uploadId}/note.txt`;
  await page.route("**/api/v1/uploads", async (route) => {
    await gate.promise;
    const input = route.request().postDataJSON() as { filename: string };
    await route.fulfill({
      status: 200,
      json: {
        id: uploadId,
        status: "pending",
        mediaType: "text/plain",
        maxSizeBytes: 10_000_000,
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        upload: { method: "PUT", url: fileUrl, headers: {} },
        filename: input.filename,
      },
    });
  });
  await page.route(`${STORE_ORIGIN}/**`, (route) =>
    route.fulfill({ status: 200, headers: CORS_HEADERS, body: "" })
  );
  await page.route("**/api/v1/uploads/*/complete", (route) =>
    route.fulfill({
      status: 200,
      json: {
        id: uploadId,
        status: "ready",
        url: fileUrl,
        name: "note.txt",
        mediaType: "text/plain",
        sizeBytes: 2,
        isTruncated: false,
      },
    })
  );
  return { openStart: () => gate.resolve() };
};

const attachNote = (page: Page): Promise<void> =>
  page.locator('input[type="file"]').setInputFiles({
    name: "note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hi"),
  });

/** The sidebar starts closed on a desktop window. */
const openSidebar = async (page: Page): Promise<void> => {
  const toggle = page.getByTestId(SIDEBAR_TOGGLE_TEST_ID).first();
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-label")) === SHOW_SIDEBAR_LABEL) {
    await toggle.click();
  }
};

/** What the server would have stored for a chat that a faked turn answered. */
const storeAnsweredTurn = (
  userId: string,
  chatUrl: string,
  modelId: string
): Promise<string> =>
  seedChat(userId, answeredBy([modelId]), {
    chatId: chatUrl.split("/").at(-1),
  });

const openChat = async (page: Page, path: string): Promise<void> => {
  await page.goto(path);
  await expect(page.getByTestId(INPUT_TEST_ID)).toBeVisible();
};

test.describe("The model of a chat", () => {
  let email = "";
  let userId = "";

  test.beforeEach(async ({ page }) => {
    email = `e2e-chat-model-${randomUUID().slice(0, 8)}@example.com`;
    userId = await seedAccount(email);
    await login(page, email);
  });

  test.afterEach(async () => {
    await removeAccount(email);
  });

  test("the first screen lists five models with the current one selected", async ({
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    await openChat(page, "/chat");

    await openSelector(page);

    await expect(page.getByRole("option")).toHaveCount(5);
    await expect(
      page.getByTestId(`model-option-${firstModel.id}`)
    ).toHaveAttribute("aria-selected", "true");
  });

  test("a raised thinking level keeps the menu open, goes with the request and stays", async ({
    page,
  }) => {
    const recorded = await fakeChatApi(page);
    await openChat(page, "/chat");
    await openSelector(page);

    const extended = page.getByRole("radio", {
      name: ru.chat.input.thinkExtended,
    });
    await extended.click();

    await expect(extended).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("option").first()).toBeVisible();
    await expect(page.getByTestId(TRIGGER_TEST_ID)).toContainText(
      ru.chat.input.thinkExtended
    );
    await page.keyboard.press("Escape");
    await sendMessage(page, "вопрос с размышлением");
    await expect(page.getByText(ANSWER_TEXT)).toBeVisible();
    expect(recorded.thinkingSettings).toEqual([
      { type: "effort", value: "high" },
    ]);

    await openChat(page, "/chat");
    await expect(page.getByTestId(TRIGGER_TEST_ID)).toContainText(
      ru.chat.input.thinkExtended
    );
  });

  test("Ctrl+K opens the full list with the search focused", async ({
    page,
  }) => {
    await openChat(page, "/chat");

    await page.keyboard.press("Control+k");

    await expect(page.getByLabel("Найти модель")).toBeFocused();
    await expect(viewOf(page, "all")).toBeVisible();
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("option")).toHaveCount(0);
  });

  test("Ctrl+K leads from the first screen to the full list, then closes", async ({
    page,
  }) => {
    await openChat(page, "/chat");
    await openSelector(page);

    await page.keyboard.press("Control+k");

    await expect(page.getByLabel("Найти модель")).toBeFocused();
    await expect(viewOf(page, "home")).toHaveCount(0);
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("option")).toHaveCount(0);
  });

  test("a double click on the way to all models picks nothing", async ({
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    await openChat(page, "/chat");
    await openSelector(page);

    await page.getByRole("button", { name: ALL_MODELS_NAME }).dblclick();

    await expect(viewOf(page, "home")).toHaveCount(0);
    await expect(viewOf(page, "all")).toBeVisible();
    await expectTriggerModel(page, firstModel);
  });

  test("an image model's quality and format are both sent and both stay", async ({
    page,
  }) => {
    const imageModel = requireModel(
      pickableChatModels.find((model) => model.id === "nano-banana-3")
    );
    const recorded = await fakeChatApi(page);
    await openChat(page, "/chat");
    await pickModel(page, imageModel);
    await openSelector(page);
    const quality = page.getByRole("button", {
      name: ru.imageGenSetting.ultra,
    });
    const format = page.getByRole("button", {
      name: ru.imageGenSetting.landscape169,
    });

    await quality.click();
    await format.click();

    await expect(quality).toHaveAttribute("aria-pressed", "true");
    await expect(format).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await sendMessage(page, "кот в скафандре");
    await expect(page.getByText(ANSWER_TEXT)).toBeVisible();
    expect(recorded.imageGenSettings).toEqual([
      { quality: "4K", aspectRatio: "16:9" },
    ]);

    await openChat(page, "/chat");
    await expect(page.getByTestId(TRIGGER_TEST_ID)).toContainText("16:9 · 4K");
  });

  test("on a phone the menu is a sheet with screens and a way back", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openChat(page, "/chat");
    // At rest a phone's composer shows no model button.
    await page.getByTestId("multimodal-input").click();
    await openSelector(page);
    const sheet = page.getByRole("dialog");
    const thinkingRow = sheet.getByRole("button", {
      name: ru.chat.input.think,
    });

    await thinkingRow.click();

    await expect(viewOf(page, "thinking")).toBeVisible();
    await expect(
      sheet.getByRole("radio", { name: ru.chat.input.thinkAuto })
    ).toHaveAttribute("aria-checked", "true");
    await sheet.getByRole("button", { name: BACK_NAME }).click();
    await expect(thinkingRow).toBeFocused();
    await thinkingRow.click();
    await sheet
      .getByRole("radio", { name: ru.chat.input.thinkExtended })
      .click();
    await expect(viewOf(page, "home")).toBeVisible();
    await expect(page.getByTestId(TRIGGER_TEST_ID)).toContainText(
      ru.chat.input.thinkExtended
    );
    await sheet.getByRole("tab", { name: TAB_NAMES.image }).click();
    await expect(thinkingRow).toHaveCount(0);
    await sheet.getByRole("tab", { name: "Текст" }).click();

    await openAllModels(page);
    const oldEntry = sheet.getByRole("button", { name: OLD_ENTRY_NAME });
    await oldEntry.click();
    await expect(viewOf(page, "all")).toHaveCount(0);
    await sheet.getByRole("button", { name: BACK_NAME }).click();
    await expect(oldEntry).toBeFocused();
    await sheet.getByRole("button", { name: BACK_NAME }).click();
    await expect(viewOf(page, "home")).toBeVisible();
    await expect(
      sheet.getByRole("button", { name: ALL_MODELS_NAME })
    ).toBeFocused();
  });

  test("each chat shows its own model, also after a reload", async ({
    context,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    const secondModel = requireModel(SECOND_MODEL);
    const firstChatId = await seedChat(userId, answeredBy([firstModel.id]));
    const secondChatId = await seedChat(userId, answeredBy([secondModel.id]));
    const firstPage = await context.newPage();
    const secondPage = await context.newPage();

    await openChat(firstPage, `/chat/${firstChatId}`);
    await openChat(secondPage, `/chat/${secondChatId}`);

    await expectTriggerModel(firstPage, firstModel);
    await expectTriggerModel(secondPage, secondModel);

    await firstPage.reload();
    await secondPage.reload();

    await expectTriggerModel(firstPage, firstModel);
    await expectTriggerModel(secondPage, secondModel);
  });

  test("picking another model in a stored chat opens a new chat with the text", async ({
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, answeredBy([firstModel.id]));
    const unsentText = "текст, который ещё не отправлен";
    await openChat(page, `/chat/${chatId}`);
    await page.getByTestId(INPUT_TEST_ID).fill(unsentText);

    await openSelector(page);
    await expect(page.getByTestId(HINT_TEST_ID)).toHaveText(
      "Выбор другой модели откроет новый чат"
    );
    await openAllModels(page);
    await page.getByTestId(`model-option-${secondModel.id}`).click();

    await expect(page).not.toHaveURL(new RegExp(chatId));
    await expect(page).toHaveURL(NEW_CHAT_URL_REGEX);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(unsentText);
    await expectTriggerModel(page, secondModel);
    await openSelector(page);
    await expect(page.getByTestId(HINT_TEST_ID)).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.goBack();

    await expect(page).toHaveURL(new RegExp(chatId));
    await expectTriggerModel(page, firstModel);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue("");
  });

  test("a chat opened by a model switch takes no home page draft", async ({
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, answeredBy([firstModel.id]));
    await openChat(page, `/chat/${chatId}`);
    // A draft left over from the home page, for a video model.
    await page.evaluate(() => {
      window.sessionStorage.setItem(
        "landing-draft",
        JSON.stringify({
          text: "черновик с главной",
          modelId: "kling-4.5",
          savedAt: Date.now(),
        })
      );
    });

    await openSelector(page);
    await openAllModels(page);
    await page.getByTestId(`model-option-${secondModel.id}`).click();

    await expect(page).toHaveURL(NEW_CHAT_URL_REGEX);
    await expect(page).not.toHaveURL(new RegExp(chatId));
    await expectTriggerModel(page, secondModel);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue("");
  });

  test("a model picked in another tab does not change a chat that has its own", async ({
    context,
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    const imageModel = requireModel(IMAGE_MODEL);
    const chatId = await seedChat(userId, answeredBy([firstModel.id]));
    const recorded = await fakeChatApi(page);
    await openChat(page, `/chat/${chatId}`);
    const otherPage = await context.newPage();
    await openChat(otherPage, "/chat");
    await pickModel(otherPage, imageModel);
    await expectTriggerModel(otherPage, imageModel);
    // Without the binding, the reloaded chat would open on the cookie's model.
    await page.reload();
    await expectTriggerModel(page, firstModel);

    await sendMessage(page, "вопрос в старом чате");

    await expect(page.getByText(ANSWER_TEXT)).toBeVisible();
    expect(recorded.selectedChatModels).toEqual([firstModel.id]);
  });

  test("a chat pinned to a model opens on it even when another model answered last", async ({
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, answeredBy([secondModel.id]), {
      modelId: firstModel.id,
    });

    await openChat(page, `/chat/${chatId}`);

    await expectTriggerModel(page, firstModel);
    await openSelector(page);
    await expect(page.getByTestId(HINT_TEST_ID)).toHaveText(
      "Выбор другой модели откроет новый чат"
    );
  });

  test("a pinned chat with only a user message opens locked on its model", async ({
    page,
  }) => {
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, UNANSWERED_QUESTION, {
      modelId: secondModel.id,
    });

    await openChat(page, `/chat/${chatId}`);

    await expectTriggerModel(page, secondModel);
    await openSelector(page);
    await expect(page.getByTestId(HINT_TEST_ID)).toBeVisible();
  });

  test("shows the model mismatch text without a retry when the server answers 409", async ({
    page,
  }) => {
    await openChat(page, "/chat");
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 409,
            json: {
              code: "conflict:chat",
              message: "This chat is bound to another model.",
            },
          })
        : route.continue()
    );

    await sendMessage(page, "вопрос чату с другой моделью");

    await expect(
      page.getByText(ruErrors.chat.modelMismatch).first()
    ).toBeVisible();
    await expect(page.getByText("This chat is bound")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Повторить" })).toHaveCount(
      0
    );
  });

  test("a chat whose model is retired starts free on the model of a new chat", async ({
    page,
  }) => {
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, answeredBy([RETIRED_MODEL_ID]));
    await openChat(page, `/chat/${chatId}`);

    await expectTriggerModel(page, requireModel(FIRST_MODEL));
    await openSelector(page);
    await expect(page.getByTestId(HINT_TEST_ID)).toHaveCount(0);
    await openAllModels(page);
    await page.getByTestId(`model-option-${secondModel.id}`).click();

    await expect(page).toHaveURL(new RegExp(chatId));
    await expectTriggerModel(page, secondModel);
  });

  test("a prompt opens a new chat on the prompt's model", async ({ page }) => {
    const secondModel = requireModel(SECOND_MODEL);
    const promptKey = `e2e-chat-model-${randomUUID().slice(0, 8)}`;
    const promptBody = `Body of ${promptKey}`;
    const { client, db } = openDatabase();
    try {
      await db.insert(prompt).values({
        key: promptKey,
        title: promptKey,
        category: "text",
        modelId: secondModel.id,
        body: promptBody,
        tags: ["e2e"],
      });
      await page.goto("/prompts");
      await page.getByRole("button", { name: promptKey }).first().click();
      await page
        .getByRole("button", { name: "Использовать в новом чате" })
        .click();

      await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(promptBody);
      await expectTriggerModel(page, secondModel);

      await page.reload();

      await expectTriggerModel(page, secondModel);
    } finally {
      await db.delete(prompt).where(inArray(prompt.key, [promptKey]));
      await client.end();
    }
  });

  test("in an empty chat picking a model keeps the URL and shows no hint", async ({
    page,
  }) => {
    const secondModel = requireModel(SECOND_MODEL);
    await openChat(page, "/chat");
    const urlBefore = page.url();

    await openSelector(page);
    await expect(page.getByTestId(HINT_TEST_ID)).toHaveCount(0);
    await openAllModels(page);
    await page.getByTestId(`model-option-${secondModel.id}`).click();

    await expectTriggerModel(page, secondModel);
    expect(page.url()).toBe(urlBefore);
  });

  test("an old model is picked from the old versions and stays out of the main list", async ({
    page,
  }) => {
    const oldModel = requireModel(
      pickableChatModels.find((model) => model.id === "opus-5")
    );
    await openChat(page, "/chat");

    await pickModel(page, oldModel);
    await expectTriggerModel(page, oldModel);

    await openSelector(page);
    await openAllModels(page);
    await expect(
      page.getByRole("button", { name: OLD_ENTRY_NAME })
    ).toContainText(
      ru.modelList.picker.oldEntry.selected.replace(
        "{name}",
        displayNameOf(oldModel)
      )
    );
    await expect(page.getByTestId(`model-option-${oldModel.id}`)).toHaveCount(
      0
    );
  });

  test("a first send that was taken back leaves the chat free", async ({
    page,
  }) => {
    const secondModel = requireModel(SECOND_MODEL);
    await stubMessageNotStored(page);
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? route.abort("internetdisconnected")
        : route.continue()
    );
    await openChat(page, "/chat");
    await sendMessage(page, "сообщение, которое не дошло");
    await expect(page.getByText("нет связи с сервером")).toBeVisible();
    await expect(page).toHaveURL(NEW_CHAT_URL_REGEX);
    const urlBefore = page.url();

    await pickModel(page, secondModel);

    await expectTriggerModel(page, secondModel);
    expect(page.url()).toBe(urlBefore);
  });

  test("after a first send the chat has its model without a reload", async ({
    page,
  }) => {
    const secondModel = requireModel(SECOND_MODEL);
    const thirdModel = requireModel(THIRD_MODEL);
    const recorded = await fakeChatApi(page);
    await openChat(page, "/chat");
    await pickModel(page, secondModel);

    await sendMessage(page, "первый вопрос");
    await expect(page.getByText(ANSWER_TEXT)).toBeVisible();
    expect(recorded.selectedChatModels).toEqual([secondModel.id]);
    const chatUrl = page.url();

    await openSelector(page);
    await expect(page.getByTestId(HINT_TEST_ID)).toBeVisible();
    await openAllModels(page);
    await page.getByTestId(`model-option-${thirdModel.id}`).click();

    await expect(page).not.toHaveURL(chatUrl);
    await expectTriggerModel(page, thirdModel);
  });

  test("the first request from a chat opened by a switch carries the new model", async ({
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, answeredBy([firstModel.id]));
    const recorded = await fakeChatApi(page);
    await openChat(page, `/chat/${chatId}`);
    await pickModel(page, secondModel);
    await expect(page).not.toHaveURL(new RegExp(chatId));

    await sendMessage(page, "вопрос в новом чате");

    await expect(page.getByText(ANSWER_TEXT)).toBeVisible();
    expect(recorded.selectedChatModels).toEqual([secondModel.id]);
  });

  test("regenerating in a bound chat sends the model of the chat", async ({
    context,
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, answeredBy([firstModel.id]));
    const otherPage = await context.newPage();
    await openChat(otherPage, "/chat");
    await pickModel(otherPage, secondModel);
    const recorded = await fakeChatApi(page);
    await openChat(page, `/chat/${chatId}`);

    await page.getByTestId("message-regenerate").click({ force: true });

    await expect(page.getByText(ANSWER_TEXT)).toBeVisible();
    expect(recorded.selectedChatModels).toEqual([firstModel.id]);
  });

  test("an answer recovered from the database locks the chat", async ({
    page,
  }) => {
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, UNANSWERED_QUESTION);
    await page.route(STREAM_API_URL, (route) => {
      const chunks = [
        {
          type: "data-resumeState",
          data: { state: "finished" },
          transient: true,
        },
        {
          type: "data-appendMessage",
          data: JSON.stringify({
            id: randomUUID(),
            role: "assistant",
            parts: [{ type: "text", text: ANSWER_TEXT }],
            metadata: {
              createdAt: new Date().toISOString(),
              modelId: secondModel.id,
            },
          }),
          transient: true,
        },
      ];
      return route.fulfill({
        status: 200,
        headers: SSE_HEADERS,
        body: `${chunks
          .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
          .join("")}data: [DONE]\n\n`,
      });
    });

    await page.goto(`/chat/${chatId}`);

    await expect(page.getByText(ANSWER_TEXT)).toBeVisible();
    await expectTriggerModel(page, secondModel);
    await openSelector(page);
    await expect(page.getByTestId(HINT_TEST_ID)).toBeVisible();
  });

  for (const startsWithSwitch of [true, false]) {
    test(`going back to a chat started ${
      startsWithSwitch ? "by a model switch" : "on /chat"
    } shows its answer and its lock`, async ({ page }) => {
      const firstModel = requireModel(FIRST_MODEL);
      const secondModel = requireModel(SECOND_MODEL);
      const answerModel = startsWithSwitch ? secondModel : firstModel;
      const sourceChatId = await seedChat(userId, answeredBy([firstModel.id]), {
        title: "Исходный чат",
      });
      await seedChat(userId, answeredBy([firstModel.id]), {
        title: "Другой чат",
      });
      await fakeChatApi(page);
      await openChat(
        page,
        startsWithSwitch ? `/chat/${sourceChatId}` : "/chat"
      );
      if (startsWithSwitch) {
        await pickModel(page, secondModel);
        await expect(page).not.toHaveURL(new RegExp(sourceChatId));
      }
      await sendMessage(page, "вопрос, на который есть ответ");
      await expect(page.getByText(ANSWER_TEXT)).toBeVisible();
      await expect(page).toHaveURL(NEW_CHAT_URL_REGEX);
      // The faked server stored nothing: store what the real one would have.
      await storeAnsweredTurn(userId, page.url(), answerModel.id);

      const answeredChatUrl = page.url();
      await openSidebar(page);
      await page.getByRole("link", { name: "Другой чат", exact: true }).click();
      await expect(page).not.toHaveURL(answeredChatUrl);
      await page.goBack();
      await expect(page).toHaveURL(answeredChatUrl);

      // The text of the second seeded message, the answer the server stored.
      await expect(page.getByText(STORED_ANSWER_TEXT)).toBeVisible();
      await openSelector(page);
      await expect(page.getByTestId(HINT_TEST_ID)).toBeVisible();
    });
  }

  test("a model switch waits for a file that is still uploading", async ({
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, answeredBy([firstModel.id]));
    const uploads = await stubUploads(page, { isStartHeld: true });
    await openChat(page, `/chat/${chatId}`);
    await attachNote(page);
    await expect(page.getByTestId("attachment-uploading")).toBeVisible();

    await pickModel(page, secondModel);

    await expect(page.getByText(UPLOAD_PENDING_TEXT)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(chatId));
    await expectTriggerModel(page, firstModel);

    uploads.openStart();
    await expect(page.getByTestId("attachment-uploading")).toHaveCount(0);
    await pickModel(page, secondModel);

    await expect(page).not.toHaveURL(new RegExp(chatId));
  });

  test("a finished upload moves to the chat a model switch opens", async ({
    page,
  }) => {
    const firstModel = requireModel(FIRST_MODEL);
    const secondModel = requireModel(SECOND_MODEL);
    const chatId = await seedChat(userId, answeredBy([firstModel.id]));
    await stubUploads(page, { isStartHeld: false });
    await openChat(page, `/chat/${chatId}`);
    await attachNote(page);
    await expect(page.getByText("note.txt")).toBeVisible();
    await expect(page.getByTestId("attachment-uploading")).toHaveCount(0);

    await pickModel(page, secondModel);

    await expect(page).not.toHaveURL(new RegExp(chatId));
    await expect(page.getByText("note.txt")).toBeVisible();
  });
});
