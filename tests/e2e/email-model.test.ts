import { expect, type Page, test } from "@playwright/test";
import messages from "@/messages/ru.json" with { type: "json" };
import { LoginPage } from "../pages/auth";
import { SEED_PASSWORD, signIn } from "./helpers/billing-seed";
import { removeReader, seedReader } from "./helpers/email-seed";

const INPUT_TEST_ID = "multimodal-input";
const TRIGGER_TEST_ID = "model-selector-trigger";
const PROMPT = "Переведи это письмо";
const PICKED_MODEL = messages.modelList.gpt6Luna.name;
const LOGIN_URL = /\/login\?callbackUrl=/;
const ADDRESS_QUERY = /model=|prefill=/;

let userId = "";

test.afterEach(async () => {
  if (userId) {
    await removeReader(userId);
    userId = "";
  }
});

test.describe("?model= of a letter's link", () => {
  const openChat = async (page: Page): Promise<void> => {
    const reader = await seedReader({ hasState: false });
    userId = reader.userId;
    await signIn(page, reader.email);
  };

  const readModelCookie = async (page: Page): Promise<string | undefined> => {
    const cookies = await page.context().cookies();

    return cookies.find((cookie) => cookie.name === "chat-model")?.value;
  };

  test("picks the model with the text, saving nothing", async ({ page }) => {
    await openChat(page);

    await page.goto(
      `/chat?model=gpt-6-luna&prefill=${encodeURIComponent(PROMPT)}`
    );

    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(PROMPT);
    await expect(page.getByTestId(TRIGGER_TEST_ID)).toContainText(PICKED_MODEL);
    await expect(page).not.toHaveURL(ADDRESS_QUERY);
    expect(await readModelCookie(page)).toBeUndefined();
  });

  test("works without a text", async ({ page }) => {
    await openChat(page);

    await page.goto("/chat?model=gpt-6-luna");

    await expect(page.getByTestId(TRIGGER_TEST_ID)).toContainText(PICKED_MODEL);
    await expect(page).not.toHaveURL(ADDRESS_QUERY);
  });

  test("skips a model it does not offer", async ({ page }) => {
    await openChat(page);
    const initial = await page.getByTestId(TRIGGER_TEST_ID).innerText();

    await page.goto(
      `/chat?model=no-such-model&prefill=${encodeURIComponent(PROMPT)}`
    );

    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(PROMPT);
    await expect(page.getByTestId(TRIGGER_TEST_ID)).toHaveText(initial, {
      useInnerText: true,
    });
  });

  test("keeps the text and the model through the sign-in", async ({ page }) => {
    const reader = await seedReader({ hasState: false });
    userId = reader.userId;

    await page.goto(
      `/chat?model=gpt-6-luna&prefill=${encodeURIComponent(PROMPT)}&utm_source=email&utm_campaign=models`
    );
    await expect(page).toHaveURL(LOGIN_URL);
    await new LoginPage(page).login(reader.email, SEED_PASSWORD);

    await expect(page.getByTestId(INPUT_TEST_ID)).toHaveValue(PROMPT);
    await expect(page.getByTestId(TRIGGER_TEST_ID)).toContainText(PICKED_MODEL);
  });
});
