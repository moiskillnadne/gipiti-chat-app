import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { encryptOverrides } from "flags";
import { apiKey, transaction, user } from "@/server/db/schema";
import {
  removeAccount,
  SEED_PASSWORD,
  seedAccount,
  signIn,
  sweepStaleLeftovers,
  textOf,
  withDatabase,
} from "./helpers/billing-seed";

const DOCS_URL_REGEX = /\/account\/api-keys\/docs$/;
const ACCOUNT_URL_REGEX = /\/account$/;
const KEYS_URL_REGEX = /\/account\/api-keys$/;
const SECRET_REGEX = /sk-gipiti-[A-Za-z0-9]{46}/;
const BASE_URL_REGEX = /https?:\/\/\S+\/v1$/;
const CURSOR_URL_REGEX = /\/cursor\/v1$/;
const COPY_MODEL_ID_REGEX = /Скопировать идентификатор/;
const WRONG_PASSWORD_TEXT =
  "Пароль не подошёл. Проверьте его и попробуйте ещё раз.";
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const PHONE = { width: 375, height: 812 };
const NARROW = { width: 320, height: 700 };
const DESKTOP = { width: 1280, height: 860 };
/** 500 RUB, what API keys need paid in total. */
const PAID_THRESHOLD_MINOR = 50_000;

const setFlags = async (
  page: Page,
  { isApiKeysEnabled = true }: { isApiKeysEnabled?: boolean } = {}
): Promise<void> => {
  const value = await encryptOverrides(
    { isApiKeysEnabled },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    .addCookies([{ name: FLAG_COOKIE_NAME, value, url: page.url() }]);
};

const seedPayer = async (
  email: string,
  {
    balanceMinor = 100_000,
    hasPaid = true,
    isEmailVerified = true,
  }: {
    balanceMinor?: number;
    hasPaid?: boolean;
    isEmailVerified?: boolean;
  } = {}
): Promise<string> => {
  const { userId } = await seedAccount({
    email,
    subscriptionPoolMinor: 0,
    topupPoolMinor: balanceMinor,
    isEmailVerified,
  });
  if (hasPaid) {
    await withDatabase(async (db) => {
      await db.insert(transaction).values({
        userId,
        type: "topup_purchase",
        currencyCode: "RUB",
        pool: "topup",
        amount: PAID_THRESHOLD_MINOR,
        subscriptionBalanceAfter: 0,
        topupBalanceAfter: PAID_THRESHOLD_MINOR,
        referenceType: "payment_intent",
        referenceId: randomUUID(),
      });
    });
  }

  return userId;
};

const seedKey = async (
  userId: string,
  name: string,
  { isRevoked = false }: { isRevoked?: boolean } = {}
): Promise<void> => {
  await withDatabase(async (db) => {
    await db.insert(apiKey).values({
      userId,
      name,
      keyHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      keyPrefix: "sk-gipiti-Seed",
      keyLast4: "a91Q",
      revokedAt: isRevoked ? new Date("2026-12-03T09:00:00.000Z") : null,
      revokedReason: isRevoked ? "user" : null,
    });
  });
};

const openKeys = async (page: Page, email: string): Promise<void> => {
  await signIn(page, email);
  await setFlags(page);
  await page.goto("/account/api-keys");
  await expect(
    page.getByRole("heading", { name: "API-ключи", level: 1 })
  ).toBeVisible();
};

const columnRow = (page: Page) =>
  page.getByRole("navigation").getByRole("link", { name: "API-ключи" });

const keyRow = (page: Page, name: string) =>
  page.getByTestId("account-content").getByRole("button", { name });

/**
 * What sticks out past the right edge. `html` and `body` hide their overflow,
 * so the page never scrolls and only the boxes themselves can tell. Content of
 * a box that scrolls or cuts on its own is that box's business, except for a
 * card that merely clips its rounded corners.
 */
const findOverflows = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const edge = document.documentElement.clientWidth + 0.5;
    const content = document.querySelector(
      "[data-testid=account-content]"
    ) as HTMLElement;
    const isScrolled = (element: Element | null): boolean =>
      element !== null &&
      element !== content &&
      (["auto", "scroll"].includes(getComputedStyle(element).overflowX) ||
        isScrolled(element.parentElement));
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_ALL);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const box =
        node instanceof Element
          ? node.getBoundingClientRect()
          : range.getBoundingClientRect();
      const parent = node.parentElement;
      if (box.width > 1 && box.right > edge && !isScrolled(parent)) {
        found.push((node.textContent ?? "").slice(0, 60));
      }
    }

    return found;
  });

test.describe("Account API keys", () => {
  let email = "";

  test.beforeAll(async () => {
    await sweepStaleLeftovers();
  });

  test.beforeEach(async ({ page }) => {
    email = `e2e-billing-keys-${randomUUID().slice(0, 8)}@example.com`;
    await page.setViewportSize(DESKTOP);
  });

  test.afterEach(async () => {
    await removeAccount(email, "");
  });

  test("a key is made, its secret shown once, and the column follows", async ({
    page,
  }) => {
    await seedPayer(email);
    await openKeys(page, email);
    await expect(columnRow(page)).toContainText("нет ключей");

    await page.getByRole("button", { name: "Создать первый ключ" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Название").fill("E2E ключ");
    await dialog.getByLabel("Пароль от аккаунта").fill(SEED_PASSWORD);
    await dialog.getByRole("button", { name: "Создать ключ" }).click();

    const secretLocator = dialog.getByText(SECRET_REGEX).first();
    await expect(secretLocator).toBeVisible();
    const secret = (await secretLocator.innerText()).trim();
    // The list behind the dialog has reloaded; the secret is still there.
    await expect(
      page.getByTestId("account-content").getByText("1 из 10")
    ).toBeAttached();
    await expect(secretLocator).toHaveText(secret);

    // Closing without a copy asks first; going back keeps the secret.
    await dialog.getByRole("button", { name: "Закрыть" }).first().click();
    await expect(page.getByText("Закрыть, не скопировав ключ?")).toBeVisible();
    await page.getByRole("button", { name: "Вернуться к ключу" }).click();
    await expect(secretLocator).toHaveText(secret);

    await dialog.getByRole("button", { name: "Я сохранил ключ" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(columnRow(page)).toContainText("1 активный");
    await expect(keyRow(page, "E2E ключ")).toContainText("в месяц");
    expect(await page.content()).not.toContain(secret);
  });

  test("a wrong password keeps the form open and creates nothing", async ({
    page,
  }) => {
    const userId = await seedPayer(email);
    await openKeys(page, email);

    await page.getByRole("button", { name: "Создать первый ключ" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Название").fill("E2E ключ");
    await dialog.getByLabel("Пароль от аккаунта").fill("WrongPassword123!");
    await dialog.getByRole("button", { name: "Создать ключ" }).click();

    // The refusal is worded for a wrong password, and the password is gone.
    await expect(
      dialog.getByRole("alert").filter({ hasText: WRONG_PASSWORD_TEXT })
    ).toHaveText(WRONG_PASSWORD_TEXT);
    await expect(dialog.getByLabel("Пароль от аккаунта")).toHaveValue("");
    await expect(dialog.getByText("Сохраните ключ")).toHaveCount(0);
    const keys = await withDatabase(
      async (db) =>
        await db.select().from(apiKey).where(eq(apiKey.userId, userId))
    );
    expect(keys).toHaveLength(0);
  });

  test("an account without a password is sent to set one", async ({ page }) => {
    const userId = await seedPayer(email);
    await openKeys(page, email);
    await withDatabase(async (db) => {
      await db.update(user).set({ password: null }).where(eq(user.id, userId));
    });
    await page.getByRole("button", { name: "Создать первый ключ" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Название").fill("E2E ключ");
    await dialog.getByLabel("Пароль от аккаунта").fill(SEED_PASSWORD);
    await dialog.getByRole("button", { name: "Создать ключ" }).click();

    await expect(dialog.getByRole("alert")).toContainText(
      "сначала задайте пароль"
    );
    await expect(dialog).not.toContainText(WRONG_PASSWORD_TEXT);
    await expect(
      dialog.getByRole("link", { name: "Вход и данные" })
    ).toHaveAttribute("href", "/account/security");
  });

  test("a limit is edited, the key revoked and listed as revoked", async ({
    page,
  }) => {
    const userId = await seedPayer(email);
    await seedKey(userId, "E2E рабочий");
    await seedKey(userId, "E2E старый", { isRevoked: true });
    await openKeys(page, email);
    await expect(columnRow(page)).toContainText("1 активный");

    const folded = page.getByRole("button", { name: "Неактивные ключи" });
    await expect(folded).toContainText("1");
    await expect(keyRow(page, "E2E старый")).toBeHidden();
    await folded.click();
    await expect(keyRow(page, "E2E старый")).toContainText("Отозван 3 дек");

    await keyRow(page, "E2E рабочий").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Свой", { exact: true }).click();
    await dialog.getByLabel("Сумма лимита в месяц").fill("300");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(keyRow(page, "E2E рабочий")).toContainText(
      "Лимит 300,00 ₽ в месяц"
    );
    // The focus is back on the row that opened the dialog.
    await expect(keyRow(page, "E2E рабочий")).toBeFocused();

    await keyRow(page, "E2E рабочий").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Отозвать ключ" })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Отозвать", exact: true })
      .click();
    await expect(page.getByText("Ключ «E2E рабочий» отозван")).toBeVisible();
    await expect(page.getByText("Активных ключей нет")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "API-ключи", level: 1 })
    ).toBeFocused();
    await expect(folded).toContainText("2");
    await expect(columnRow(page)).toContainText("нет ключей");
  });

  test("the address is copied and the instruction opens without page scroll", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await seedPayer(email);
    await openKeys(page, email);
    await page.setViewportSize(NARROW);

    const address = page.getByText(BASE_URL_REGEX);
    const baseUrl = (await address.innerText()).trim();
    await page.getByRole("button", { name: "Скопировать адрес" }).click();
    await expect(page.getByText("Скопировано")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      baseUrl
    );
    expect(await findOverflows(page)).toEqual([]);

    await page.getByRole("link", { name: "Инструкция и цены моделей" }).click();
    await expect(page).toHaveURL(DOCS_URL_REGEX);
    await expect(
      page.getByRole("heading", { name: "Что важно знать" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Если что-то не работает" })
    ).toBeVisible();
    expect(await findOverflows(page)).toEqual([]);
    // The same base URL, and the one for Cursor beside it.
    await expect(page.getByText(BASE_URL_REGEX).first()).toBeVisible();
    await expect(page.getByText(CURSOR_URL_REGEX).first()).toBeVisible();
    // The gateway catalog is live: either a model row with a copy button of its
    // own or the note that prices are unavailable, exactly one of the two.
    const modelCopyButtons = page.getByRole("button", {
      name: COPY_MODEL_ID_REGEX,
    });
    const unavailableNote = page.getByText("Цены временно недоступны");
    await expect(modelCopyButtons.first().or(unavailableNote)).toBeVisible();
    const hasModels = (await modelCopyButtons.count()) > 0;
    expect(hasModels).not.toBe(await unavailableNote.isVisible());
    await page.getByRole("link", { name: "К ключам" }).click();
    await expect(page).toHaveURL(KEYS_URL_REGEX);
  });

  test("going back after an edit keeps the new limit", async ({ page }) => {
    const userId = await seedPayer(email);
    await seedKey(userId, "E2E рабочий");
    await openKeys(page, email);

    await keyRow(page, "E2E рабочий").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Свой", { exact: true }).click();
    await dialog.getByLabel("Сумма лимита в месяц").fill("300");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(keyRow(page, "E2E рабочий")).toContainText("Лимит 300,00");

    await page.getByRole("link", { name: "Инструкция и цены моделей" }).click();
    await expect(page).toHaveURL(DOCS_URL_REGEX);
    const reload = page.waitForResponse("**/api/v1/me/api-keys");
    await page.goBack();
    await reload;
    await expect(page).toHaveURL(KEYS_URL_REGEX);
    await expect(keyRow(page, "E2E рабочий")).toContainText("Лимит 300,00");
  });

  test("an unverified account that paid nothing has no step done", async ({
    page,
  }) => {
    await seedPayer(email, { isEmailVerified: false, hasPaid: false });
    await openKeys(page, email);

    const payment = page
      .getByRole("listitem")
      .filter({ hasText: "Оплатите от" });
    await expect(payment).toContainText("не выполнено");
  });

  test("an unverified email sees the steps", async ({ page }) => {
    await seedPayer(email, { isEmailVerified: false });
    await openKeys(page, email);

    await expect(
      page.getByRole("link", { name: "Подтвердить email" })
    ).toHaveAttribute("href", "/subscription/verify-email");
    await expect(page.getByText("Ключей пока нет")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Создать ключ" })
    ).toHaveCount(0);
  });

  test("before the payments the steps lead to the account on a phone", async ({
    page,
  }) => {
    await seedPayer(email, { hasPaid: false });
    await openKeys(page, email);

    const content = page.getByTestId("account-content");
    expect(await textOf(page, "[data-testid=account-content]")).toContain(
      "Оплачено 0 ₽ из 500 ₽"
    );
    await expect(
      content.getByRole("link", { name: "Оформить подписку" })
    ).toHaveAttribute("href", "/manage-subscription");
    // The column has the button on a desktop.
    await expect(
      content.getByRole("link", { name: "Пополнить", exact: true })
    ).toBeHidden();

    await page.setViewportSize(PHONE);
    await content.getByRole("link", { name: "Пополнить", exact: true }).click();
    await expect(page).toHaveURL(ACCOUNT_URL_REGEX);
  });

  test("an empty balance keeps the keys and blocks new ones", async ({
    page,
  }) => {
    const userId = await seedPayer(email, { balanceMinor: 0 });
    await seedKey(userId, "E2E рабочий");
    await openKeys(page, email);

    await expect(
      page.getByRole("button", { name: "Создать ключ" })
    ).toBeDisabled();
    await expect(
      page.getByText("Чтобы выпускать новые ключи, пополните баланс")
    ).toBeVisible();
    await keyRow(page, "E2E рабочий").click();
    await expect(
      page.getByRole("dialog").getByRole("button", { name: "Отозвать ключ" })
    ).toBeVisible();
    const [row] = await withDatabase(
      async (db) =>
        await db.select().from(apiKey).where(eq(apiKey.userId, userId))
    );
    expect(row.revokedAt).toBeNull();
  });

  test("the pages do not exist while API keys are off", async ({ page }) => {
    await seedPayer(email);
    await signIn(page, email);
    await setFlags(page, { isApiKeysEnabled: false });

    for (const path of ["/account/api-keys", "/account/api-keys/docs"]) {
      await page.goto(path);
      // Inside the account: the column stays, with a way back.
      await expect(
        page.getByTestId("account-content").getByText("Такой страницы нет")
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "К аккаунту" })
      ).toBeVisible();
      await expect(page.getByRole("main")).toHaveCount(1);
    }
  });
});
