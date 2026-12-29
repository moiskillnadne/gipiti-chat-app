import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { analyticsEventSchemas } from "@/core/analytics/events";
import { user } from "@/server/db/schema";
import { TEST_URLS, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const CHAT_API_URL = "**/api/chat";
const INPUT_TEST_ID = "multimodal-input";
const ANALYTICS_STORAGE_KEY = "__gipitiAnalyticsE2e";
const SIGNUP_CTA_SELECTOR = 'a[href="/register"]';

const REGISTERED_EMAIL = `analytics-${Date.now()}@example.com`;
const REGISTERED_PASSWORD = "TestPassword123!";

type LoggedEntry = {
  type: "track" | "page" | "identify";
  name?: string;
  props?: unknown;
  path?: string;
};

/**
 * The debug sink pushes into `window.__gipitiAnalytics`, which a full page
 * load empties. The array is rebuilt from `sessionStorage` on every load and
 * written back on each push, so the log of the whole scenario survives.
 */
const installAnalyticsLog = async (page: Page): Promise<void> => {
  await page.addInitScript((storageKey: string) => {
    const log: unknown[] = JSON.parse(
      window.sessionStorage.getItem(storageKey) ?? "[]"
    );
    const push = log.push.bind(log);
    log.push = (...entries: unknown[]): number => {
      const length = push(...entries);
      window.sessionStorage.setItem(storageKey, JSON.stringify(log));
      return length;
    };
    (window as unknown as { __gipitiAnalytics: unknown[] }).__gipitiAnalytics =
      log;
  }, ANALYTICS_STORAGE_KEY);
};

const readAnalyticsLog = (page: Page): Promise<LoggedEntry[]> =>
  page.evaluate(
    (storageKey: string) =>
      JSON.parse(window.sessionStorage.getItem(storageKey) ?? "[]"),
    ANALYTICS_STORAGE_KEY
  );

// Not steps of the funnel: how pages were read depends on timing, and the
// home page's exposure belongs to the A/B test.
const PASSIVE_EVENTS = new Set([
  "experiment_viewed",
  "page_engaged",
  "section_viewed",
]);

const getFunnelEntries = (log: LoggedEntry[]): LoggedEntry[] =>
  log.filter(
    (entry) => entry.type === "track" && !PASSIVE_EVENTS.has(entry.name ?? "")
  );

const getTrackNames = (log: LoggedEntry[]): string[] =>
  getFunnelEntries(log).map((entry) => entry.name ?? "");

const buildAnswerBody = (): string => {
  const chunks = [
    { type: "start" },
    { type: "start-step" },
    { type: "text-start", id: "text-1" },
    { type: "text-delta", id: "text-1", delta: "ok" },
    { type: "text-end", id: "text-1" },
    { type: "finish-step" },
    { type: "finish" },
  ];
  const events = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`);
  return `${events.join("")}data: [DONE]\n\n`;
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

test.describe("Funnel analytics", () => {
  test.afterAll(deleteRegisteredUser);

  test("reports CTA click, sign-up and first message in order", async ({
    page,
  }) => {
    await installAnalyticsLog(page);
    // The answer of the model does not matter: `message_sent` fires first.
    await page.route(CHAT_API_URL, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 200,
            headers: {
              "content-type": "text/event-stream",
              "x-vercel-ai-ui-message-stream": "v1",
            },
            body: buildAnswerBody(),
          })
        : route.continue()
    );

    await page.goto("/");
    await page.locator(SIGNUP_CTA_SELECTOR).first().click();
    await page.waitForURL(`**${TEST_URLS.register}`, {
      timeout: TIMEOUTS.navigation,
    });

    const registerPage = new LoginPage(page);
    await registerPage.waitForPageLoad();
    await registerPage.fillEmail(REGISTERED_EMAIL);
    await registerPage.fillPassword(REGISTERED_PASSWORD);
    // Not a click: the list of password requirements opens at this moment and
    // moves the button from under the pointer.
    await page.locator("#password-display").press("Enter");
    await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });

    const input = page.getByTestId(INPUT_TEST_ID);
    await expect(input).toBeVisible();
    await input.fill("Привет");
    await page.getByTestId("send-button").click();
    await expect
      .poll(async () => getTrackNames(await readAnalyticsLog(page)))
      .toContain("message_sent");

    const log = await readAnalyticsLog(page);
    const trackedEntries = getFunnelEntries(log);

    expect(getTrackNames(log)).toEqual([
      "signup_cta_clicked",
      "signup_started",
      "signup_completed",
      "message_sent",
    ]);
    for (const entry of trackedEntries) {
      const schema =
        analyticsEventSchemas[entry.name as keyof typeof analyticsEventSchemas];
      expect(schema.safeParse(entry.props).success).toBe(true);
    }
    expect(trackedEntries[3].props).toMatchObject({
      isFirstInChat: true,
      hasAttachments: false,
    });

    const pagePaths = log
      .filter((entry) => entry.type === "page")
      .map((entry) => entry.path);
    expect(pagePaths).toContain("/register");
    expect(pagePaths).toContain("/chat");
  });
});
