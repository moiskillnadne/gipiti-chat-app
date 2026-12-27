import { randomUUID } from "node:crypto";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { encryptOverrides } from "flags";
import { integrationConnection } from "@/server/db/schema";
import {
  PLAN_CODE_PREFIX,
  removeAccount,
  seedAccount,
  seedSubscription,
  signIn,
  sweepStaleLeftovers,
  withDatabase,
} from "./helpers/billing-seed";

const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const PAGE_PATH = "/account/integrations";
const ACCOUNT_LABEL = "e2e-integration@example.com";

const SCREENS = [
  { name: "desktop", viewport: { width: 1280, height: 860 } },
  { name: "phone", viewport: { width: 375, height: 812 } },
] as const;

type Connection = {
  provider: "gmail" | "linear";
  status?: "active" | "needs_reauth";
};

/**
 * Connections straight in the database. The sealed value opens nowhere, so a
 * disconnect deletes the row and asks the service nothing.
 */
const seedConnections = async (
  userId: string,
  connections: Connection[]
): Promise<void> => {
  await withDatabase(async (db) => {
    await db.insert(integrationConnection).values(
      connections.map(({ provider, status = "active" }) => ({
        userId,
        provider,
        status,
        accountLabel: ACCOUNT_LABEL,
        sealedCredentials: "e2e-not-a-sealed-value",
      }))
    );
  });
};

const setFlags = async (
  page: Page,
  isIntegrationsEnabled: boolean
): Promise<void> => {
  const value = await encryptOverrides(
    { isAccountRedesignEnabled: true, isIntegrationsEnabled },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    .addCookies([{ name: FLAG_COOKIE_NAME, value, url: page.url() }]);
};

const content = (page: Page): Locator => page.getByTestId("account-content");

const row = (page: Page, provider: string): Locator =>
  content(page).getByTestId(`integration-${provider}`);

/** The column's row; a phone keeps it mounted but hidden on a section. */
const columnRow = (page: Page): Locator =>
  page.locator(`main nav a[href="${PAGE_PATH}"]`);

let email = "";
let planCode = "";

test.beforeAll(async () => {
  await sweepStaleLeftovers();
});

test.beforeEach(() => {
  const runToken = randomUUID().slice(0, 8);
  email = `e2e-billing-integr-${runToken}@example.com`;
  planCode = `${PLAN_CODE_PREFIX}${runToken}`;
});

test.afterEach(async () => {
  await removeAccount(email, planCode);
});

const openAs = async (
  page: Page,
  {
    hasSubscription = true,
    connections = [],
  }: { hasSubscription?: boolean; connections?: Connection[] }
): Promise<void> => {
  const { userId } = await seedAccount({
    email,
    subscriptionPoolMinor: 0,
    topupPoolMinor: 10_000,
  });
  if (hasSubscription) {
    await seedSubscription(userId, planCode);
  }
  if (connections.length > 0) {
    await seedConnections(userId, connections);
  }
  await signIn(page, email);
  await setFlags(page, true);
};

for (const screen of SCREENS) {
  test.describe(`Account integrations, ${screen.name}`, () => {
    test.use({ viewport: screen.viewport });

    test("lists the services and disconnects one", async ({ page }) => {
      await openAs(page, {
        connections: [{ provider: "gmail" }, { provider: "linear" }],
      });
      await page.goto("/account");
      await expect(columnRow(page)).toContainText("2 подключены");
      await columnRow(page).click();

      await expect(page).toHaveURL(PAGE_PATH);
      await expect(row(page, "gmail")).toContainText(
        `Подключено · ${ACCOUNT_LABEL}`
      );
      const opener = row(page, "gmail").getByRole("button", {
        name: "Отключить",
      });

      // Cancel changes nothing and gives the focus back.
      await opener.click();
      const dialog = page.getByRole("alertdialog", {
        name: "Отключить Gmail?",
      });
      await dialog.getByRole("button", { name: "Отмена" }).click();
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();

      await opener.click();
      await dialog.getByRole("button", { name: "Отключить" }).click();

      await expect(dialog).toBeHidden();
      await expect(row(page, "gmail")).not.toContainText("Подключено");
      await expect(columnRow(page)).toContainText("1 подключён");
      // The button that opened the dialog has left with the connection.
      await expect(
        content(page).getByRole("heading", { name: "Интеграции" })
      ).toBeFocused();
    });

    test("keeps the dialog open when the disconnect fails", async ({
      page,
    }) => {
      await openAs(page, { connections: [{ provider: "linear" }] });
      await page.goto(PAGE_PATH);
      await page.route("**/api/v1/me/integrations/linear", (route) =>
        route.fulfill({ status: 500, body: "" })
      );

      await row(page, "linear")
        .getByRole("button", { name: "Отключить" })
        .click();
      const dialog = page.getByRole("alertdialog");
      await dialog.getByRole("button", { name: "Отключить" }).click();

      await expect(page.locator("[data-sonner-toast]")).toHaveCount(1);
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("alert")).toHaveCount(0);
    });

    test("asks to connect again after the access ended", async ({ page }) => {
      await openAs(page, {
        connections: [{ provider: "linear", status: "needs_reauth" }],
      });
      await page.goto(PAGE_PATH);

      await expect(row(page, "linear")).toContainText("Доступ закончился");
      await expect(
        row(page, "linear").getByRole("button", { name: "Подключить снова" })
      ).toBeEnabled();
      await expect(columnRow(page)).toContainText("нужно подключить снова");
    });

    test("says that a service is connected once", async ({ page }) => {
      await openAs(page, { connections: [{ provider: "linear" }] });
      await page.goto(`${PAGE_PATH}?connected=linear`);

      const notice = content(page).getByText("Linear подключён.", {
        exact: false,
      });
      await expect(notice).toBeVisible();
      await expect(page).toHaveURL(PAGE_PATH);
      await page.reload();
      await expect(row(page, "linear")).toBeVisible();
      await expect(notice).toHaveCount(0);
    });

    test("says why a connection failed once", async ({ page }) => {
      await openAs(page, {});
      await page.goto(`${PAGE_PATH}?failed=declined`);

      const notice = content(page).getByText("Вы не дали доступ", {
        exact: false,
      });
      await expect(notice).toBeVisible();
      await expect(page).toHaveURL(PAGE_PATH);
      await page.reload();
      await expect(row(page, "linear")).toBeVisible();
      await expect(notice).toHaveCount(0);
      await expect(columnRow(page)).toContainText("не подключены");
    });

    test("needs a payment first", async ({ page }) => {
      await openAs(page, { hasSubscription: false });
      await page.goto(PAGE_PATH);

      await expect(
        content(page).getByText("после первой оплаты", { exact: false })
      ).toBeVisible();
      await expect(
        row(page, "linear").getByRole("button", { name: "Подключить" })
      ).toBeDisabled();
      await expect(columnRow(page)).toContainText("после первой оплаты");
      // The account has one top-up button; the section only leads to it.
      await expect(
        page.getByRole("button", {
          name: "Пополнить",
          exact: true,
          includeHidden: true,
        })
      ).toHaveCount(1);
    });

    test("is not there while the flag is off", async ({ page }) => {
      await openAs(page, {});
      await setFlags(page, false);

      const response = await page.goto(PAGE_PATH);

      expect(response?.status()).toBe(404);
      await expect(
        content(page).getByRole("heading", { name: "Такой страницы нет" })
      ).toBeVisible();
      await expect(row(page, "linear")).toHaveCount(0);
      await expect(columnRow(page)).toHaveCount(0);
    });
  });
}
