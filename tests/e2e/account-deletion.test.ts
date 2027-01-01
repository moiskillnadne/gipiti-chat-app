import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { and, eq, isNotNull, like, lt } from "drizzle-orm";
import { encryptOverrides } from "flags";
import { balance, user } from "@/server/db/schema";
import {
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
const EMAIL_PREFIX = "e2e-billing-del-";
const STALE_AFTER_MS = 60 * 60 * 1000;

/**
 * What a killed run left deleted: its address is a stub that the shared sweep
 * does not match, and the canonical one still says whose it was.
 */
const sweepDeletedLeftovers = async (): Promise<void> => {
  await withDatabase(async (db) => {
    await db
      .delete(user)
      .where(
        and(
          isNotNull(user.deletedAt),
          like(user.emailCanonical, `${EMAIL_PREFIX}%`),
          lt(user.createdAt, new Date(Date.now() - STALE_AFTER_MS))
        )
      );
  });
};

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
    await sweepDeletedLeftovers();
  });

  test.beforeEach(async ({ page }) => {
    userId = "";
    email = `${EMAIL_PREFIX}${randomUUID().slice(0, 8)}@example.com`;
    await page.setViewportSize(PHONE);
  });

  // By id: a deleted account no longer has its address. None after a failed
  // seed, whose own error must stay the one reported.
  test.afterEach(async () => {
    if (!userId) {
      return;
    }
    await withDatabase(async (db) => {
      await db.delete(user).where(eq(user.id, userId));
    });
  });

  const seed = async (topupPoolMinor = 12_345): Promise<void> => {
    ({ userId } = await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor,
    }));
    // As a sign-up writes it: the sweep finds a deleted account by it.
    await withDatabase(async (db) => {
      await db
        .update(user)
        .set({ emailCanonical: email })
        .where(eq(user.id, userId));
    });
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
    await expect(dialog).toContainText("Продление уже могло быть отключено");
  });

  test("says that a busy server may have stopped the renewal", async ({
    page,
  }) => {
    await seed(0);
    await openSecurity(page, email);
    const dialog = await openDialog(page);
    await page.route("**/api/v1/me/deletion", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          defined: true,
          code: "SERVICE_UNAVAILABLE",
          status: 503,
          message: "The service is temporarily unavailable.",
          data: { reason: "try_later" },
        }),
      })
    );
    await dialog.getByLabel("Пароль", { exact: true }).fill(SEED_PASSWORD);

    await submit(page);

    await expect(dialog).toContainText("Аккаунт не удалён: сервер был занят");
    await expect(dialog).toContainText("Продление подписки уже могло");
  });

  test("leads to the login when the session is over", async ({ page }) => {
    await seed();
    await openSecurity(page, email);
    await page.route("**/api/v1/me/billing/balance", (route) =>
      route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          defined: true,
          code: "UNAUTHORIZED",
          status: 401,
          message: "Authentication failed.",
        }),
      })
    );

    await page.getByRole("button", { name: "Удалить аккаунт" }).click();

    await expect(page).toHaveURL(LOGIN_URL_REGEX);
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
    const firstCell = dialog.locator("[data-code-field] input").first();
    await expect(firstCell).toBeFocused();
    await submit(page);
    await expect(dialog).toContainText("Введите шесть цифр");
    await expect(firstCell).toBeFocused();
    await page.keyboard.type("1");
    await expect(dialog).not.toContainText("Введите шесть цифр");
    await page.keyboard.type("23456");
    await submit(page);

    await expect(dialog).toContainText("Код не подошёл");
    expect(await readDeletedAt()).toBeNull();
  });

  test("shows the boxes to a person who already has a code", async ({
    page,
  }) => {
    await seed(0);
    await openSecurity(page, email);
    await withDatabase(async (db) => {
      await db.update(user).set({ password: null }).where(eq(user.id, userId));
    });
    let letters = 0;
    await page.route("**/api/v1/me/deletion/code", (route) => {
      letters += 1;

      return route.fulfill({ status: 204 });
    });
    const dialog = await openDialog(page);
    const boxes = dialog.locator("[data-code-field] input");

    await dialog
      .getByRole("button", { name: "У меня уже есть код" })
      .press("Enter");

    await expect(dialog).toContainText("Если код у вас уже есть");
    await expect(boxes.first()).toBeFocused();
    await expect(
      dialog.getByRole("button", { name: "Отправить снова" })
    ).toBeVisible();
    expect(letters).toBe(0);

    await page.keyboard.press("Escape");
    await openDialog(page);
    await expect(boxes).toHaveCount(6);
  });

  test("keeps the focus on the link after a failed resend", async ({
    page,
  }) => {
    await seed(0);
    await openSecurity(page, email);
    await withDatabase(async (db) => {
      await db.update(user).set({ password: null }).where(eq(user.id, userId));
    });
    let requests = 0;
    // A short wait first, so that a failure has a timer to clear.
    await page.route("**/api/v1/me/deletion/code", (route) => {
      requests += 1;
      const [status, code, data] =
        requests === 1
          ? [429, "TOO_MANY_REQUESTS", { retryAfterSeconds: 2 }]
          : [503, "SERVICE_UNAVAILABLE", undefined];

      return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({
          defined: true,
          code,
          status,
          message: "Refused.",
          data,
        }),
      });
    });
    const dialog = await openDialog(page);
    const resend = dialog.getByRole("button", { name: "Отправить снова" });

    await dialog.getByRole("button", { name: "У меня уже есть код" }).click();
    await resend.press("Enter");
    await expect(
      dialog.locator("[data-code-field] input").first()
    ).toBeFocused();

    await resend.press("Enter");

    await expect(dialog).toContainText("Письмо не отправилось");
    await expect(resend).toBeFocused();
  });

  test("shows no boxes for a letter that did not leave", async ({ page }) => {
    await seed(0);
    await openSecurity(page, email);
    await withDatabase(async (db) => {
      await db.update(user).set({ password: null }).where(eq(user.id, userId));
    });
    let requests = 0;
    await page.route("**/api/v1/me/deletion/code", (route) => {
      requests += 1;
      const [status, code, data] =
        requests === 1
          ? [503, "SERVICE_UNAVAILABLE", undefined]
          : [429, "TOO_MANY_REQUESTS", { retryAfterSeconds: 40 }];

      return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({
          defined: true,
          code,
          status,
          message: "Refused.",
          data,
        }),
      });
    });
    const dialog = await openDialog(page);
    const getCode = dialog.getByRole("button", { name: "Получить код" });
    const boxes = dialog.locator("[data-code-field] input");

    await getCode.click();
    await expect(dialog).toContainText("Письмо не отправилось");
    await getCode.click();
    await expect(dialog).toContainText("Попробовать снова можно через");
    await expect(boxes).toHaveCount(0);

    await page.keyboard.press("Escape");
    await openDialog(page);
    await getCode.click();
    await expect(dialog).toContainText("Если код у вас уже есть");
    await expect(dialog).not.toContainText("Мы отправили код");
    await expect(boxes).toHaveCount(6);
  });

  test("leads out after a reopening finds the session over", async ({
    page,
  }) => {
    await seed(0);
    await openSecurity(page, email);
    const dialog = await openDialog(page);
    // Deleted, the answer lost, and the question about it lost as well.
    await page.route("**/api/v1/me/deletion", async (route) => {
      await route.fetch();
      await route.abort("failed");
    });
    await page.route("**/api/v1/me", (route) => route.abort("failed"));
    await dialog.getByLabel("Пароль", { exact: true }).fill(SEED_PASSWORD);
    await submit(page);
    await expect(page.getByRole("dialog")).toContainText("Не удалось узнать");

    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Удалить аккаунт" }).click();
    const ended = page.getByRole("dialog", { name: "Сеанс завершён" });
    await ended.getByRole("button", { name: "Перейти ко входу" }).click();

    await expect(page).toHaveURL(LOGIN_URL_REGEX);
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
