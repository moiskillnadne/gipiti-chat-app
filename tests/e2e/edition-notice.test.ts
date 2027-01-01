import { expect, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import {
  EDITION_NOTICE_COOKIE,
  isEditionNoticeDue,
} from "@/lib/legal/edition-notice";
import { user } from "@/server/db/schema";

import { LoginPage } from "../pages/auth";

const ACCOUNT_EMAIL = "edition-notice-e2e@example.com";
const ACCOUNT_PASSWORD = "EditionNotice123!";
const PHONE_VIEWPORT = { width: 393, height: 700 };
const CHAT_URL_REGEX = /\/chat/;

const seedAccount = async (): Promise<void> => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed the notice account");
  }
  const client = postgres(connectionString);
  const db = drizzle(client);

  try {
    await db.delete(user).where(eq(user.email, ACCOUNT_EMAIL));
    await db.insert(user).values({
      email: ACCOUNT_EMAIL,
      password: hashSync(ACCOUNT_PASSWORD, genSaltSync(10)),
      emailVerified: true,
    });
  } finally {
    await client.end();
  }
};

/*
 * The run starts with the notice closed (`playwright.config.ts`), so that it
 * takes no room in other specs. This one opens it again.
 */
test.describe("notice about a new edition of the legal texts", () => {
  test.skip(
    !isEditionNoticeDue(undefined, new Date()),
    "the notice of this edition is over"
  );

  test("leaves the composer on a phone's screen and stays closed", async ({
    context,
    page,
  }) => {
    await seedAccount();
    await context.clearCookies({ name: EDITION_NOTICE_COOKIE });
    await page.setViewportSize(PHONE_VIEWPORT);
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(ACCOUNT_EMAIL, ACCOUNT_PASSWORD);
    await page.waitForURL(CHAT_URL_REGEX);

    const closeButton = page.getByRole("button", {
      name: "Закрыть уведомление",
    });
    await expect(closeButton).toBeVisible();
    await expect(page.getByTestId("multimodal-input")).toBeInViewport({
      ratio: 1,
    });

    await closeButton.click();
    await expect(closeButton).toBeHidden();
    await page.reload();
    await expect(page.getByTestId("multimodal-input")).toBeVisible();
    await expect(closeButton).toBeHidden();
  });
});
