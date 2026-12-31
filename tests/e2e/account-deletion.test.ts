import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { encryptOverrides } from "flags";
import { balance, subscription, user } from "@/server/db/schema";
import {
  PLAN_CODE_PREFIX,
  SEED_PASSWORD,
  seedAccount,
  signIn,
  sweepStaleLeftovers,
  textOf,
  withDatabase,
} from "./helpers/billing-seed";

const SECURITY_PATH = "/account/security";
const LOGIN_URL_REGEX = /\/login/;
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const DIALOG = "[role=dialog]";
const PHONE = { width: 390, height: 844 };

const openSecurity = async (
  page: Page,
  email: string,
  isEnabled = true
): Promise<void> => {
  await signIn(page, email);
  const value = await encryptOverrides(
    { isAccountDeletionEnabled: isEnabled },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    .addCookies([{ name: FLAG_COOKIE_NAME, value, url: page.url() }]);
  await page.goto(SECURITY_PATH);
  await expect(
    page.getByRole("heading", { name: "Вход и данные" })
  ).toBeVisible();
};

const openDialog = async (page: Page) => {
  await page.getByRole("button", { name: "Удалить аккаунт" }).click();
  const dialog = page.getByRole("dialog", { name: "Удалить аккаунт?" });
  await expect(dialog).toBeVisible();

  return dialog;
};

const submit = async (page: Page): Promise<void> => {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Удалить аккаунт", exact: true })
    .click();
};

test.describe("Account deletion", () => {
  let email = "";
  let userId = "";

  test.beforeAll(async () => {
    await sweepStaleLeftovers();
  });

  test.beforeEach(async ({ page }) => {
    email = `e2e-billing-del-${randomUUID().slice(0, 8)}@example.com`;
    await page.setViewportSize(PHONE);
  });

  // By id: a deleted account no longer has its address.
  test.afterEach(async () => {
    await withDatabase(async (db) => {
      await db.delete(user).where(eq(user.id, userId));
      await db
        .delete(subscription)
        .where(eq(subscription.code, `${PLAN_CODE_PREFIX}${userId}`));
    });
  });

  const seed = async (topupPoolMinor = 12_345): Promise<void> => {
    ({ userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor,
    }));
  };

  const readDeletedAt = async (): Promise<Date | null> => {
    const [row] = await withDatabase(
      async (db) =>
        await db
          .select({ deletedAt: user.deletedAt })
          .from(user)
          .where(eq(user.id, userId))
    );

    return row.deletedAt;
  };

  test("has no row while the flag is off", async ({ page }) => {
    await seed();
    await openSecurity(page, email, false);

    await expect(
      page.getByRole("button", { name: "Выйти", exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Удалить аккаунт" })
    ).toHaveCount(0);
  });

  test("shows the amount, wants a tick, and deletes", async ({ page }) => {
    await seed();
    await openSecurity(page, email);
    const dialog = await openDialog(page);
    await expect(dialog.getByRole("checkbox")).toBeVisible();
    expect(await textOf(page, DIALOG)).toContain("123,45 ₽");

    await dialog.getByLabel("Пароль", { exact: true }).fill(SEED_PASSWORD);
    await submit(page);
    await expect(dialog.getByRole("checkbox")).toBeFocused();
    expect(await readDeletedAt()).toBeNull();

    await dialog.getByRole("checkbox").check();
    await dialog.getByLabel("Пароль", { exact: true }).fill("Wrong-pass-1!");
    await submit(page);
    await expect(dialog).toContainText("Неверный пароль");
    await expect(dialog.getByLabel("Пароль", { exact: true })).toBeFocused();

    await dialog.getByLabel("Пароль", { exact: true }).fill(SEED_PASSWORD);
    await submit(page);
    const done = page.getByRole("dialog", { name: "Аккаунт удалён" });
    await expect(done).toBeVisible();
    expect(await readDeletedAt()).not.toBeNull();
    await done.getByRole("button", { name: "Перейти ко входу" }).click();
    await expect(page).toHaveURL(LOGIN_URL_REGEX);
    await page.goto("/account");
    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });

  test("asks for no tick when nothing is lost", async ({ page }) => {
    await seed(0);
    await openSecurity(page, email);
    const dialog = await openDialog(page);

    await expect(dialog.getByLabel("Пароль", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await expect(dialog).not.toContainText("сгорит");

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Удалить аккаунт" })
    ).toBeFocused();
  });

  test("shows a balance that grew and asks again", async ({ page }) => {
    await seed();
    await openSecurity(page, email);
    const dialog = await openDialog(page);
    await dialog.getByRole("checkbox").check();
    await dialog.getByLabel("Пароль", { exact: true }).fill(SEED_PASSWORD);
    await withDatabase(async (db) => {
      await db
        .update(balance)
        .set({ topupAmount: 20_000 })
        .where(eq(balance.userId, userId));
    });

    await submit(page);

    await expect(dialog).toContainText("Остаток изменился");
    await expect(dialog.getByRole("checkbox")).not.toBeChecked();
    expect(await textOf(page, DIALOG)).toContain("200,00 ₽");
    expect(await readDeletedAt()).toBeNull();
  });

  test("says that nothing was deleted when the bank refuses", async ({
    page,
  }) => {
    await seed(0);
    await openSecurity(page, email);
    const dialog = await openDialog(page);
    await page.route("**/api/v1/me/deletion", (route) =>
      route.fulfill({
        status: 502,
        contentType: "application/json",
        body: JSON.stringify({
          defined: true,
          code: "UPSTREAM_ERROR",
          status: 502,
          message: "A service this request depends on failed. Try again.",
          data: { reason: "subscription_not_cancelled" },
        }),
      })
    );
    await dialog.getByLabel("Пароль", { exact: true }).fill(SEED_PASSWORD);

    await submit(page);

    await expect(dialog).toContainText("Банк не подтвердил отмену подписки");
  });

  test("an account without a password confirms with a code", async ({
    page,
  }) => {
    await seed(0);
    await openSecurity(page, email);
    // After sign-in, which needs the password.
    await withDatabase(async (db) => {
      await db.update(user).set({ password: null }).where(eq(user.id, userId));
    });
    // The letter is the mail service's, which a local run does not have.
    await page.route("**/api/v1/me/deletion/code", (route) =>
      route.fulfill({ status: 204 })
    );
    const dialog = await openDialog(page);

    await dialog.getByRole("button", { name: "Получить код" }).click();
    await expect(dialog).toContainText(`Мы отправили код на ${email}`);
    await submit(page);
    await expect(dialog).toContainText("Введите шесть цифр");
    await dialog.locator("[data-code-field] input").first().focus();
    await page.keyboard.type("123456");
    await submit(page);

    await expect(dialog).toContainText("Код не подошёл");
    expect(await readDeletedAt()).toBeNull();
  });

  test("claims nothing after a lost answer", async ({ page }) => {
    await seed(0);
    await openSecurity(page, email);
    const dialog = await openDialog(page);
    // The server deletes the account; the browser never hears of it.
    await page.route("**/api/v1/me/deletion", async (route) => {
      await route.fetch();
      await route.abort("failed");
    });
    await dialog.getByLabel("Пароль", { exact: true }).fill(SEED_PASSWORD);

    await submit(page);

    const ended = page.getByRole("dialog", { name: "Сеанс завершён" });
    await expect(ended).toContainText("Возможно, аккаунт удалён");
    await ended.getByRole("button", { name: "Перейти ко входу" }).click();
    await expect(page).toHaveURL(LOGIN_URL_REGEX);
  });
});
