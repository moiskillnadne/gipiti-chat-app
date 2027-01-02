import { expect, type Page, test } from "@playwright/test";
import messages from "@/messages/ru.json" with { type: "json" };
import { createLinkToken } from "@/server/modules/email-preferences/link-token";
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
const SUBSCRIBE_NAME = /Присылать на/;
const NOINDEX = /noindex/;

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
    await expect(heading(page, texts.resubscribed.title)).toBeFocused();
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

  test("keeps the focus on a button that failed", async ({ page }) => {
    const token = await seedSubscriber();
    await page.goto(`/email/open?token=${token}`);
    const takeBack = page.getByRole("button", {
      name: texts.unsubscribed.action,
    });
    await expect(takeBack).toBeVisible();
    await page.route(LINK_ROUTE, (route) =>
      route.fulfill({ status: 500, json: { kind: "failed" } })
    );

    await takeBack.click();

    await expect(page.getByText(texts.saveFailed)).toBeVisible();
    await expect(takeBack).toBeFocused();
  });

  test("does not unsubscribe again on «Back»", async ({ page }) => {
    const token = await seedSubscriber();
    await page.goto(`/email/open?token=${token}`);
    await page.getByRole("button", { name: texts.unsubscribed.action }).click();
    await page.getByRole("link", { name: texts.resubscribed.action }).click();
    await expect(page).toHaveURL(LOGIN_URL);

    await page.goBack();

    await expect(heading(page, texts.resubscribed.title)).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await readConsent(userId)).toEqual({
      isGranted: true,
      source: "email_link",
    });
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

  test("sends no address to anybody", async ({ request }) => {
    for (const path of [
      "/email/open?token=x",
      "/email/unsubscribe",
      "/api/email/unsubscribe?token=x",
    ]) {
      const response = await request.get(path, { maxRedirects: 0 });

      expect(response.headers()["referrer-policy"]).toBe("no-referrer");
    }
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

test("does not act for a link opened after the page was", async ({
  context,
  page,
}) => {
  const first = await seedReader();
  const second = await seedReader();
  userId = first.userId;
  const otherTab = await context.newPage();
  try {
    await page.goto(
      `/email/open?token=${createLinkToken({ userId, purpose: "subscribe" })}`
    );
    await otherTab.goto(
      `/email/open?token=${createLinkToken({ userId: second.userId, purpose: "subscribe" })}`
    );
    await expect(heading(otherTab, texts.question.title)).toBeVisible();

    await page.getByRole("button", { name: SUBSCRIBE_NAME }).click();

    await expect(page.getByText(texts.saveFailed)).toBeVisible();
    expect(await readConsent(first.userId)).toBeNull();
    expect(await readConsent(second.userId)).toBeNull();
  } finally {
    await removeReader(second.userId);
  }
});
