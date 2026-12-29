import { type BrowserContext, expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { user } from "@/server/db/schema";
import { TEST_URLS, TEST_USER, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

// The page's own address redirects to `/`; a preview serves it there.
const LANDING_URL = "/?landing=new";
const CHAT_URL_REGEX = /\/chat/;
const DEFAULT_PROMPT_REGEX = /туман над водой$/;
const FILE_PROMPT_REGEX = /нет ли здесь лишнего$/;
const CONTRACT_PROMPT_REGEX = /я могу потерять деньги$/;
const INPUT_TEST_ID = "multimodal-input";
const MODEL_TRIGGER_TEST_ID = "model-selector-trigger";
const PICTURE_MODEL = "Nano Banana 3";
/** The chat's picker names it «Gemini Nano banana 3». */
const PICKER_PICTURE_MODEL_REGEX = /nano banana 3/i;
const PROMPT = "Придумай меню на неделю для семьи из трёх человек";
const REGISTERED_EMAIL = `landing-v2-${Date.now()}@example.com`;
const REGISTERED_PASSWORD = "TestPassword123!";

const readModelCookie = async (
  context: BrowserContext
): Promise<string | undefined> => {
  const cookies = await context.cookies();
  return cookies.find((cookie) => cookie.name === "chat-model")?.value;
};

const deleteRegisteredUser = async (): Promise<void> => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    return;
  }
  const client = postgres(connectionString);
  try {
    await drizzle(client).delete(user).where(eq(user.email, REGISTERED_EMAIL));
  } finally {
    await client.end();
  }
};

test.describe("Landing v2", () => {
  test.afterAll(deleteRegisteredUser);

  test("renders the first screen and switches task tabs", async ({ page }) => {
    await page.goto(LANDING_URL);

    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Все нейросети"
    );
    const field = page.getByLabel("Ваш запрос");
    // The typing effect ends with the whole prompt of the default tab.
    await expect(field).toHaveValue(DEFAULT_PROMPT_REGEX);

    await page.getByRole("tab", { name: "Файл" }).click();

    await expect(page.getByRole("tab", { name: "Файл" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(field).toHaveValue(FILE_PROMPT_REGEX);
    await expect(page.getByRole("tabpanel", { name: "Файл" })).toContainText(
      "Строка 7."
    );

    await page.getByRole("tab", { name: "Файл" }).press("ArrowRight");

    await expect(page.getByRole("tab", { name: "Текст" })).toBeFocused();
    await expect(page.getByRole("tabpanel", { name: "Текст" })).toContainText(
      "Дни 1–3."
    );
  });

  test("puts an example's prompt into the field at the top", async ({
    page,
  }) => {
    await page.goto(LANDING_URL);
    const field = page.getByLabel("Ваш запрос");
    await expect(field).toHaveValue(DEFAULT_PROMPT_REGEX);

    await page.getByRole("button", { name: "Сделать так же" }).first().click();

    await expect(field).toHaveValue(CONTRACT_PROMPT_REGEX);
    await expect(field).toBeInViewport();
  });

  test("changes the calculator's sum with a slider", async ({ page }) => {
    await page.goto(LANDING_URL);
    const total = page.getByTestId("calculator-total");
    const before = await total.textContent();

    // Retried until the page is hydrated and the slider is live.
    await expect(async () => {
      await page.getByLabel("Ролики").press("Home");
      await expect(total).not.toHaveText(before ?? "", { timeout: 1000 });
    }).toPass();
  });

  test("carries the typed prompt through sign-up into the chat", async ({
    page,
    context,
  }) => {
    await page.goto(LANDING_URL);
    const field = page.getByLabel("Ваш запрос");
    await expect(field).toHaveValue(DEFAULT_PROMPT_REGEX);
    await field.fill(PROMPT);

    await page.getByRole("link", { name: "Попробовать бесплатно" }).click();
    await page.waitForURL(`**${TEST_URLS.register}`, {
      timeout: TIMEOUTS.navigation,
    });
    const registerPage = new LoginPage(page);
    await registerPage.waitForPageLoad();
    await registerPage.fillEmail(REGISTERED_EMAIL);
    await registerPage.fillPassword(REGISTERED_PASSWORD);
    // Not a click: the list of password requirements moves the button.
    await page.locator("#password-display").press("Enter");
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });

    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(PROMPT);
    expect(page.url()).not.toContain("prefill");
    // Their own question, typed under the picture tab: no image model, and the
    // page wrote no cookie of its own.
    await expect(page.getByTestId(MODEL_TRIGGER_TEST_ID)).not.toContainText(
      PICKER_PICTURE_MODEL_REGEX
    );
    expect(await readModelCookie(context)).toBeUndefined();

    // Leaving before the first send loses nothing.
    await page.goto(TEST_URLS.chat);
    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(PROMPT);

    // Clearing the field leaves nothing behind.
    const composer = page.getByTestId(INPUT_TEST_ID);
    await composer.fill("");
    await page.goto(TEST_URLS.chat);
    await expect(composer).toBeVisible();
    await expect(composer).toHaveValue("");

    const setDraft = (): Promise<void> =>
      page.evaluate(() => {
        window.sessionStorage.setItem(
          "landing-draft",
          JSON.stringify({
            text: "черновик",
            modelId: null,
            savedAt: Date.now(),
          })
        );
      });

    // A `prefill` in the address wins over a pending draft.
    await setDraft();
    await page.goto(`${TEST_URLS.chat}?prefill=${encodeURIComponent(PROMPT)}`);
    await expect(composer).toHaveValue(PROMPT);
    await page.waitForURL((url) => !url.search, {
      timeout: TIMEOUTS.navigation,
    });
    await expect(composer).toHaveValue(PROMPT);

    // A new chat of a project leaves the draft alone.
    await setDraft();
    await page.goto(`${TEST_URLS.chat}?project=${crypto.randomUUID()}`);
    await expect(composer).toBeVisible();
    await expect(composer).toHaveValue("");
    await page.goto(TEST_URLS.chat);
    await expect(composer).toHaveValue("черновик");

    // The first send ends the draft: no later chat gets it.
    await page.route("**/api/chat", (route) => route.abort());
    await composer.press("Enter");
    await expect
      .poll(() =>
        page.evaluate(() => window.sessionStorage.getItem("landing-draft"))
      )
      .toBeNull();
  });

  test("gives the chat the task's model, saved nowhere else", async ({
    page,
    context,
  }) => {
    await page.goto(LANDING_URL);
    const field = page.getByLabel("Ваш запрос");
    await expect(field).toHaveValue(DEFAULT_PROMPT_REGEX);
    await page.getByRole("link", { name: "Попробовать бесплатно" }).click();
    await page.waitForURL(`**${TEST_URLS.register}`, {
      timeout: TIMEOUTS.navigation,
    });
    await page.goto(TEST_URLS.login);
    const loginPage = new LoginPage(page);
    await loginPage.waitForPageLoad();
    await loginPage.login(TEST_USER.email, TEST_USER.password);
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });

    await expect(page.getByTestId(MODEL_TRIGGER_TEST_ID)).toContainText(
      PICKER_PICTURE_MODEL_REGEX
    );
    expect(await readModelCookie(context)).toBeUndefined();
  });

  test("keeps the visitor's own text across the task tabs", async ({
    page,
  }) => {
    await page.goto(LANDING_URL);
    const field = page.getByLabel("Ваш запрос");
    const chip = page.locator("#start").getByText(PICTURE_MODEL);
    await expect(field).toHaveValue(DEFAULT_PROMPT_REGEX);
    await expect(chip).toBeVisible();

    await field.fill(PROMPT);
    // The field claims no model it will not use.
    await expect(chip).toBeHidden();

    await page.getByRole("tab", { name: "Видео" }).click();

    await expect(field).toHaveValue(PROMPT);
    await expect(page.locator("#start")).toContainText("Kling 4.5");
  });

  test("carries typed text to a visitor who signs in instead", async ({
    page,
  }) => {
    await page.goto(LANDING_URL);
    const field = page.getByLabel("Ваш запрос");
    await expect(field).toHaveValue(DEFAULT_PROMPT_REGEX);
    await field.fill(PROMPT);

    // Not through «Попробовать бесплатно»: straight to the header's link.
    await page.getByRole("link", { name: "Войти" }).click();
    await page.waitForURL(`**${TEST_URLS.login}`, {
      timeout: TIMEOUTS.navigation,
    });
    const loginPage = new LoginPage(page);
    await loginPage.waitForPageLoad();
    await loginPage.login(TEST_USER.email, TEST_USER.password);
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });

    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(PROMPT);
  });
});
