/**
 * What the public site test records: one exposure for a view of each page of
 * both versions, the sections and questions under the page's id, nothing on a
 * page that does not exist, and never what a visitor typed.
 */
import { expect, type Page, test } from "@playwright/test";
import { READY_SITE_PAGES } from "@/lib/experiments/ready-site-pages";
import {
  installAnalyticsLog,
  type LoggedEntry,
  readAnalyticsLog,
} from "./helpers/analytics-log";

type Version = "old" | "new";

const TYPED = "мой секретный запрос 42";
const TYPED_EMAIL = "typed-only@example.com";
const TYPED_PASSWORD = "Typed-Only-Password-1!";
// A section has to be on screen for a second.
const SECTION_DWELL_MS = 1500;

const PATHS = [
  "/",
  "/models",
  "/models/text",
  "/models/kling-4-5",
  "/blog",
  "/blog/neiroset-dlya-referatov-i-kursovyh-kak-napisat-rabotu-na-otlichno-i-proiti-antip",
  "/developers",
  "/developers/docs",
  "/legal/offer",
  "/legal/privacy",
  "/legal/requisites",
  "/legal/support",
  "/login",
  "/login/confirm",
  "/login/email",
  "/register",
  "/forgot-password",
  "/reset-password",
];

const EXPOSURE_SETTLE_MS = 300;

/** Pages with marked blocks, and a block that is on the first screen. */
const SECTION_PAGES = [
  ["/models", "models", "hero"],
  ["/models/kling-4-5", "model", "hero"],
  ["/blog", "blog", "hero"],
  ["/developers", "developers", "hero"],
] as const;

const tracked = (log: LoggedEntry[], name: string): LoggedEntry[] =>
  log.filter((entry) => entry.type === "track" && entry.name === name);

const open = async (
  page: Page,
  path: string,
  version: Version
): Promise<void> => {
  await page.goto(`${path}?landing=${version}`);
  await expect(page.locator('[data-site="v2"]')).toHaveCount(
    version === "new" ? 1 : 0
  );
  await page.waitForLoadState("networkidle");
};

test.beforeEach(async ({ page }) => {
  await installAnalyticsLog(page);
});

test("every ready page is visited", () => {
  expect(PATHS.length).toBeGreaterThanOrEqual(READY_SITE_PAGES.length);
});

for (const version of ["old", "new"] as const) {
  const suffix = version === "new" ? "_v2" : "";

  test.describe(`Events of the ${version} site`, () => {
    for (const path of PATHS) {
      test(`${path} is one exposure`, async ({ page }) => {
        await open(page, path, version);
        const exposures = async (): Promise<unknown[]> =>
          tracked(await readAnalyticsLog(page), "experiment_viewed").map(
            (entry) => entry.props
          );

        // The page's scripts may still be starting on a slow server. A second
        // exposure, if there were one, would follow at once.
        await expect.poll(exposures).not.toHaveLength(0);
        await page.waitForTimeout(EXPOSURE_SETTLE_MS);

        expect(await exposures()).toEqual([
          {
            experiment: "site_v2",
            variant: version,
            isForced: true,
            isFallback: false,
          },
        ]);
      });
    }

    for (const [path, pageId, section] of SECTION_PAGES) {
      test(`${path} reports its sections`, async ({ page }) => {
        await open(page, path, version);

        await expect
          .poll(async () =>
            tracked(await readAnalyticsLog(page), "section_viewed").map(
              (entry) => entry.props
            )
          )
          .toContainEqual({ page: `${pageId}${suffix}`, section });
      });
    }

    test("a question is reported under its page", async ({ page }) => {
      for (const [path, pageId] of [
        ["/models/kling-4-5", "model"],
        ["/developers", "developers"],
      ]) {
        await open(page, path, version);
        // The second question: the old model page opens its first by itself.
        const faq = page.locator('[data-section="faq"]');
        await faq.scrollIntoViewIfNeeded();
        await faq.locator("summary, button").nth(1).click();

        await expect
          .poll(async () =>
            tracked(await readAnalyticsLog(page), "faq_opened").map(
              (entry) => entry.props
            )
          )
          .toContainEqual({ page: `${pageId}${suffix}`, question: "q2" });
      }
    });

    for (const path of ["/models/none", "/blog/none"]) {
      test(`${path} records nothing of the test`, async ({ page }) => {
        const response = await page.goto(`${path}?landing=${version}`);
        expect(response?.status()).toBe(404);
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => {
          window.dispatchEvent(new ErrorEvent("error", { message: "x" }));
        });
        await page.waitForTimeout(SECTION_DWELL_MS);

        const log = await readAnalyticsLog(page);
        for (const name of [
          "experiment_viewed",
          "section_viewed",
          "page_speed_measured",
          "page_error_occurred",
        ]) {
          expect(tracked(log, name)).toEqual([]);
        }
      });
    }

    test("nothing typed reaches an event", async ({ page }) => {
      await open(page, "/models", version);
      if (version === "new") {
        await page.getByRole("searchbox").fill(TYPED);
      }
      await open(page, "/register", version);
      await page.locator("#email-display").fill(TYPED_EMAIL);
      await page.locator("#password-display").fill(TYPED_PASSWORD);
      await open(page, "/forgot-password", version);
      await page.locator("#email").fill(TYPED_EMAIL);
      await page.waitForTimeout(SECTION_DWELL_MS);

      const log = JSON.stringify(await readAnalyticsLog(page));
      for (const text of [TYPED, TYPED_EMAIL, TYPED_PASSWORD]) {
        expect(log).not.toContain(text);
      }
    });
  });
}
