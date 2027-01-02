import { expect, type Page, test } from "@playwright/test";
import messages from "@/messages/ru.json" with { type: "json" };
import { createLinkToken } from "@/server/modules/email-preferences/link-token";
import { LoginPage } from "../pages/auth";
import { SEED_PASSWORD, signIn } from "./helpers/billing-seed";
import {
  giveConsent,
  readConsent,
  removeReader,
  seedReader,
  shoot,
} from "./helpers/email-seed";

const { page: texts } = messages.emailPreferences;
const LINK_ROUTE = "**/api/email/link";
const UNSUBSCRIBE_URL = /\/email\/unsubscribe$/;
const SUBSCRIBE_URL = /\/email\/subscribe$/;
const LOGIN_URL = /\/login\?callbackUrl=/;
const ADDRESS_QUERY = /model=|prefill=/;
const SUBSCRIBE_NAME = /Присылать на/;
const NOINDEX = /noindex/;
const INPUT_TEST_ID = "multimodal-input";
const TRIGGER_TEST_ID = "model-selector-trigger";
const PROMPT = "Переведи это письмо";
const PICKED_MODEL = messages.modelList.gpt6Luna.name;

let userId = "";

test.afterEach(async () => {
  if (userId) {
    await removeReader(userId);
    userId = "";
  }
});

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name });

const seedSubscriber = async (): Promise<string> => {
  const reader = await seedReader();
  userId = reader.userId;
  await giveConsent(reader);

  return createLinkToken({ userId, purpose: "unsubscribe" });
};

test.describe("the unsubscribe link", () => {
  test("unsubscribes without a sign-in and can be taken back", async ({
    page,
  }) => {
    const token = await seedSubscriber();

    await page.goto(`/email/open?token=${token}`);

    await expect(page).toHaveURL(UNSUBSCRIBE_URL);
    await expect(heading(page, texts.unsubscribed.title)).toBeVisible();
    await expect(page.getByText("e•••@example.com")).toBeVisible();
    expect(await readConsent(userId)).toEqual({
      isGranted: false,
      source: "email_link",
    });
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute(
      "content",
      "no-referrer"
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      NOINDEX
    );
    expect(await page.content()).not.toContain(token);
    await shoot(page, "unsubscribed");

    await page.getByRole("button", { name: texts.unsubscribed.action }).click();
    await expect(heading(page, texts.resubscribed.title)).toBeVisible();
    await shoot(page, "resubscribed");

    // A reload must not unsubscribe again.
    await page.reload();
    await expect(heading(page, texts.resubscribed.title)).toBeVisible();
    expect(await readConsent(userId)).toEqual({
      isGranted: true,
      source: "email_link",
    });

    // Opening the link again does, and a repeat is fine.
    await page.goto(`/email/open?token=${token}`);
    await expect(heading(page, texts.unsubscribed.title)).toBeVisible();
  });

  test("says when it could not unsubscribe, and repeats", async ({ page }) => {
    const token = await seedSubscriber();
    await page.route(LINK_ROUTE, (route) =>
      route.fulfill({ status: 500, json: { kind: "failed" } })
    );

    await page.goto(`/email/open?token=${token}`);

    await expect(heading(page, texts.failed.title)).toBeVisible();
    await shoot(page, "unsubscribe-failed");
    await page.unroute(LINK_ROUTE);
    await page.getByRole("button", { name: texts.failed.action }).click();
    await expect(heading(page, texts.unsubscribed.title)).toBeVisible();
  });

  test("shows a bad link for a token we did not make", async ({ page }) => {
    await page.goto("/email/open?token=not-a-token");

    await expect(heading(page, texts.badLink.title)).toBeVisible();
    await shoot(page, "bad-link");
  });

  test("works by a button without JavaScript", async ({ browser, baseURL }) => {
    const token = await seedSubscriber();
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
    });
    const page = await context.newPage();

    await page.goto(`/email/open?token=${token}`);
    await expect(heading(page, texts.unsubscribing.title)).toBeHidden();
    await shoot(page, "no-script");
    await page.getByRole("button", { name: texts.noScriptAction }).click();

    await expect(heading(page, texts.unsubscribed.title)).toBeVisible();
    expect(await readConsent(userId)).toEqual({
      isGranted: false,
      source: "email_link",
    });
    await context.close();
  });

  test("takes a mail program's one-click POST", async ({ request }) => {
    const token = await seedSubscriber();

    const response = await request.post(
      `/api/email/unsubscribe?token=${token}`,
      { form: { "List-Unsubscribe": "One-Click" }, maxRedirects: 0 }
    );

    expect(response.status()).toBe(200);
    expect(await readConsent(userId)).toEqual({
      isGranted: false,
      source: "one_click",
    });
  });
});

test("does not offer to take back an old unsubscribe", async ({ page }) => {
  const reader = await seedReader();
  userId = reader.userId;

  await page.goto(
    `/email/open?token=${createLinkToken({ userId, purpose: "unsubscribe" })}`
  );

  await expect(heading(page, texts.unsubscribed.title)).toBeVisible();
  await expect(
    page.getByRole("button", { name: texts.unsubscribed.action })
  ).toHaveCount(0);
  await shoot(page, "unsubscribed-no-return");
});

test("the welcome letter's link subscribes only by the button", async ({
  page,
}) => {
  const reader = await seedReader();
  userId = reader.userId;
  const token = createLinkToken({ userId, purpose: "subscribe" });

  await page.goto(`/email/open?token=${token}`);

  await expect(page).toHaveURL(SUBSCRIBE_URL);
  await expect(heading(page, texts.question.title)).toBeVisible();
  expect(await readConsent(userId)).toBeNull();
  await shoot(page, "subscribe-question");
  await page.getByRole("button", { name: SUBSCRIBE_NAME }).click();
  await expect(heading(page, texts.subscribed.title)).toBeVisible();
  await shoot(page, "subscribed");
  expect(await readConsent(userId)).toEqual({
    isGranted: true,
    source: "email_link",
  });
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
