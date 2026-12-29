import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { user } from "@/server/db/schema";
import { TEST_URLS, TEST_USER, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";
import {
  installAnalyticsLog,
  type LoggedEntry,
  readAnalyticsLog,
} from "./helpers/analytics-log";

const CHAT_URL_REGEX = /\/chat/;
const DEFAULT_PROMPT_REGEX = /туман над водой$/;
const FILE_PROMPT_REGEX = /нет ли здесь лишнего$/;
const NEW_HEADING = "Все нейросети";
const PICKED_MODEL_REGEX = /sonnet 5\.6/i;
const OWN_PROMPT = "Сверь мою смету на ванную с рыночными ценами";
const SHOW_SIDEBAR_LABEL = "Показать боковую панель";
const REGISTER_PASSWORD = "TestPassword123!";
const registeredEmails: string[] = [];

const newEmail = (variant: string): string => {
  const email = `landing-${variant}-${Date.now()}@example.com`;
  registeredEmails.push(email);
  return email;
};

const register = async (page: Page, email: string): Promise<void> => {
  await page.waitForURL(`**${TEST_URLS.register}`, {
    timeout: TIMEOUTS.navigation,
  });
  const registerPage = new LoginPage(page);
  await registerPage.waitForPageLoad();
  await registerPage.fillEmail(email);
  await registerPage.fillPassword(REGISTER_PASSWORD);
  // Not a click: the list of password requirements moves the button.
  await page.locator("#password-display").press("Enter");
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
};

const trackedAs = (log: LoggedEntry[], name: string): LoggedEntry[] =>
  log.filter((entry) => entry.type === "track" && entry.name === name);

const isNewPage = async (page: Page): Promise<boolean> => {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const heading = await page.getByRole("heading", { level: 1 }).textContent();
  return (heading ?? "").includes(NEW_HEADING);
};

test.describe("Public site experiment", () => {
  test.afterAll(async () => {
    const connectionString = process.env.POSTGRES_URL;
    if (!connectionString) {
      return;
    }
    const client = postgres(connectionString);
    try {
      for (const email of registeredEmails) {
        await drizzle(client).delete(user).where(eq(user.email, email));
      }
    } finally {
      await client.end();
    }
  });

  test("new page: the typed prompt reaches the chat, with its events", async ({
    page,
  }) => {
    await installAnalyticsLog(page);
    await page.goto("/?landing=new&utm_source=e2e");
    await expect(page).toHaveURL("/?utm_source=e2e");
    const field = page.getByLabel("Ваш запрос");
    // The typing effect ends before anything is typed over it.
    await expect(field).toHaveValue(DEFAULT_PROMPT_REGEX);

    // A chosen task carries its model, whatever is typed afterwards.
    await page.getByRole("tab", { name: "Файл" }).click();
    await expect(field).toHaveValue(FILE_PROMPT_REGEX);
    await field.fill(OWN_PROMPT);
    await page.getByLabel("Ролики").press("End");
    await page.getByText("Чем можно платить?").click();
    await page.getByRole("link", { name: "Попробовать бесплатно" }).click();
    await register(page, newEmail("new"));

    await expect(page.getByTestId("multimodal-input")).toHaveValue(OWN_PROMPT);
    await expect(page.getByTestId("model-selector-trigger")).toContainText(
      PICKED_MODEL_REGEX
    );

    const log = await readAnalyticsLog(page);
    // Once for the one view of the home page, whichever layout mounts it.
    const homeViews = trackedAs(log, "experiment_viewed").filter(
      (event) => event.path === "/"
    );
    expect(homeViews).toHaveLength(1);
    expect(homeViews[0]?.props).toEqual({
      experiment: "site_v2",
      variant: "new",
      isForced: true,
      isFallback: false,
    });
    expect(trackedAs(log, "landing_prompt_submitted")[0]?.props).toEqual({
      task: "file",
      isEdited: true,
    });
    expect(trackedAs(log, "landing_example_used")[0]?.props).toEqual({
      example: "tab_file",
    });
    expect(trackedAs(log, "landing_calculator_used")).toHaveLength(1);
    expect(trackedAs(log, "faq_opened")[0]?.props).toEqual({
      page: "home_v2",
      question: "payment",
    });
    expect(trackedAs(log, "signup_completed")[0]?.context?.experiments).toEqual(
      { site_v2: "new" }
    );
    // Sent when the visitor left the home page for sign-up.
    const [speed] = trackedAs(log, "page_speed_measured");
    expect(speed?.props).toMatchObject({ lcpMs: expect.any(Number) });
    expect(speed?.context?.experiments).toEqual({ site_v2: "new" });
    expect(JSON.stringify(log)).not.toContain(OWN_PROMPT);
  });

  test("old page: unchanged, previewed and recorded as old", async ({
    page,
  }) => {
    await installAnalyticsLog(page);
    await page.goto("/?landing=old");
    await expect(page).toHaveURL("/");
    expect(await isNewPage(page)).toBe(false);

    await page
      .getByRole("button", { name: "Какие платежные средства" })
      .click();
    await page.locator('a[href="/register"]').first().click();
    await register(page, newEmail("old"));

    const log = await readAnalyticsLog(page);
    // Once for the one view of the home page, whichever layout mounts it.
    const homeViews = trackedAs(log, "experiment_viewed").filter(
      (event) => event.path === "/"
    );
    expect(homeViews).toHaveLength(1);
    expect(homeViews[0]?.props).toEqual({
      experiment: "site_v2",
      variant: "old",
      isForced: true,
      isFallback: false,
    });
    expect(trackedAs(log, "faq_opened")[0]?.props).toEqual({
      page: "home",
      question: "payment",
    });
    const [speed] = trackedAs(log, "page_speed_measured");
    expect(speed?.context?.experiments).toEqual({ site_v2: "old" });
    await expect(page.getByTestId("multimodal-input")).toHaveValue("");
  });

  test("redirects the new pages' own addresses and ends a preview", async ({
    page,
    context,
  }) => {
    await page.goto("/site-v2/legal/offer?utm_source=e2e");
    await expect(page).toHaveURL("/legal/offer?utm_source=e2e");
    await page.goto("/site-v2?utm_source=e2e");
    await expect(page).toHaveURL("/?utm_source=e2e");
    // A headless browser counts as a crawler: the old page without a preview.
    expect(await isNewPage(page)).toBe(false);

    await page.goto("/?landing=new");
    expect(await isNewPage(page)).toBe(true);
    await page.goto("/?landing=auto");

    expect(await isNewPage(page)).toBe(false);
    // The fallback mark may stay: the flag is not asked for a headless browser.
    const names = (await context.cookies()).map((cookie) => cookie.name);
    expect(names).not.toContain("gipiti_landing");
    expect(names).not.toContain("gipiti_landing_forced");
  });

  test("shows a signed-in user the preview, otherwise the chat", async ({
    page,
  }) => {
    await page.goto(TEST_URLS.login);
    const loginPage = new LoginPage(page);
    await loginPage.waitForPageLoad();
    await loginPage.login(TEST_USER.email, TEST_USER.password);
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });

    await page.goto("/?landing=new");
    await expect(page).toHaveURL("/");
    expect(await isNewPage(page)).toBe(true);

    // The app's own way to `/` still ends in a new chat.
    await page.goto("/?landing=new");
    await page.goto(TEST_URLS.chat);
    const toggle = page.getByTestId("sidebar-toggle-button").first();
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute("aria-label")) === SHOW_SIDEBAR_LABEL) {
      await toggle.click();
    }
    await page.getByRole("button", { name: "Новый чат" }).first().click();
    await expect(page.getByTestId("multimodal-input")).toBeVisible();
    await expect(page).toHaveURL(CHAT_URL_REGEX);

    await page.goto("/?landing=auto");
    await expect(page).toHaveURL(CHAT_URL_REGEX);
  });
});
