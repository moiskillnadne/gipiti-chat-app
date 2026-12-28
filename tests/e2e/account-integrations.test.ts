import { randomUUID } from "node:crypto";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { encryptOverrides } from "flags";
import {
  integrationConnection,
  integrationRequest,
  user,
} from "@/server/db/schema";
import {
  PLAN_CODE_PREFIX,
  removeAccount,
  SECOND_CURRENCY_CODE,
  seedAccount,
  seedSubscription,
  signIn,
  sweepStaleLeftovers,
  withDatabase,
} from "./helpers/billing-seed";
import { clickInDialog } from "./helpers/dialog";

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
  isEnabled: boolean,
  {
    isGoogleEnabled = isEnabled,
    isYougileEnabled = false,
    isMpstatsEnabled = false,
  }: {
    isGoogleEnabled?: boolean;
    isYougileEnabled?: boolean;
    isMpstatsEnabled?: boolean;
  } = {}
): Promise<void> => {
  const value = await encryptOverrides(
    {
      isGmailIntegrationEnabled: isGoogleEnabled,
      isGoogleCalendarIntegrationEnabled: isGoogleEnabled,
      isLinearIntegrationEnabled: isEnabled,
      isYougileIntegrationEnabled: isYougileEnabled,
      isKaitenIntegrationEnabled: false,
      isPlanfixIntegrationEnabled: false,
      isBitrix24IntegrationEnabled: false,
      isMpstatsIntegrationEnabled: isMpstatsEnabled,
      isYandexDiskIntegrationEnabled: false,
    },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    // The root path: the API must get the same flags as the page.
    .addCookies([
      { name: FLAG_COOKIE_NAME, value, url: new URL("/", page.url()).href },
    ]);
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

const readUserId = (address: string): Promise<string> =>
  withDatabase(async (db) => {
    const [account] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, address));
    return account.id;
  });

const requestRow = (page: Page): Locator =>
  content(page).getByTestId("integration-request");

const readRequestedNames = async (): Promise<string[]> => {
  const userId = await readUserId(email);

  return withDatabase(async (db) => {
    const rows = await db
      .select({ name: integrationRequest.serviceName })
      .from(integrationRequest)
      .where(eq(integrationRequest.userId, userId));
    return rows.map(({ name }) => name);
  });
};

/** Types into the request form; repeated until the page is hydrated. */
const typeServiceName = async (page: Page, name: string): Promise<void> => {
  const form = requestRow(page);
  await expect(async () => {
    await form.getByLabel("Название сервиса").fill(name);
    await expect(form.getByRole("button", { name: "Отправить" })).toBeEnabled({
      timeout: 1000,
    });
  }).toPass();
};

const openAs = async (
  page: Page,
  {
    hasSubscription = true,
    connections = [],
    currencyCode,
  }: {
    hasSubscription?: boolean;
    connections?: Connection[];
    currencyCode?: string;
  }
): Promise<void> => {
  const { userId } = await seedAccount({
    email,
    subscriptionPoolMinor: 0,
    topupPoolMinor: 10_000,
    currencyCode,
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

const TOKEN_ROUTE = "**/api/v1/me/integrations/mpstats/token";

/** The click is repeated until the page is hydrated. */
const openTokenDialog = async (
  page: Page
): Promise<{ dialog: Locator; field: Locator }> => {
  const dialog = page.getByRole("alertdialog", { name: "Подключить MPStats" });
  await expect(async () => {
    await row(page, "mpstats")
      .getByRole("button", { name: "Подключить: MPStats" })
      .click();
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();

  return { dialog, field: dialog.getByLabel("Токен", { exact: true }) };
};

test.describe("Account integrations, what the server says anew", () => {
  test.use({ viewport: SCREENS[0].viewport });

  test("enables the buttons after a payment", async ({ page }) => {
    await openAs(page, { hasSubscription: false });
    let listReads = 0;
    page.on("response", (response) => {
      if (response.url().endsWith("/api/v1/me/integrations")) {
        listReads += 1;
      }
    });
    await page.goto(PAGE_PATH);
    const connect = row(page, "linear").getByRole("button", {
      name: "Подключить: Linear",
    });
    await expect(connect).toBeDisabled();
    // The list is now kept by the tab, as after any visit of some length. A
    // focus before the page is hydrated reads nothing, so it is repeated.
    await expect
      .poll(async () => {
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        return listReads;
      })
      .toBeGreaterThan(0);

    const userId = await readUserId(email);
    await seedSubscription(userId, planCode);
    // Away and back without a load: the server renders the section anew.
    const column = page.getByRole("navigation");
    await column.getByRole("link", { name: "Вход и данные" }).click();
    await expect(page).toHaveURL("/account/security");
    await columnRow(page).click();

    await expect(connect).toBeEnabled();
  });

  test("leads to «Подписка» where there is no top-up", async ({ page }) => {
    await openAs(page, {
      hasSubscription: false,
      currencyCode: SECOND_CURRENCY_CODE,
    });
    await page.goto(PAGE_PATH);

    await expect(
      content(page).getByRole("link", { name: "Открыть «Подписку»" })
    ).toHaveAttribute("href", "/account/subscription");
    await expect(
      content(page).getByText("Кнопка «Пополнить»", { exact: false })
    ).toHaveCount(0);
  });
});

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
        name: "Отключить: Gmail",
        exact: true,
      });

      // Cancel changes nothing and gives the focus back.
      await opener.click();
      const dialog = page.getByRole("alertdialog", {
        name: "Отключить Gmail?",
      });
      await clickInDialog(dialog, "Отмена");
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();

      await opener.click();
      await clickInDialog(dialog, "Отключить");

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
      await clickInDialog(dialog, "Отключить");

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
      await expect(columnRow(page)).toContainText("доступ закончился");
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

    test("records a missing service and takes another", async ({ page }) => {
      await openAs(page, {});
      await page.goto(PAGE_PATH);
      const form = requestRow(page);
      const input = form.getByLabel("Название сервиса");
      await expect(
        form.getByRole("button", { name: "Отправить" })
      ).toBeDisabled();

      await typeServiceName(page, "amoCRM");
      await input.press("Enter");

      await expect(form.getByRole("status")).toHaveText(
        "Спасибо, записали: amoCRM"
      );
      const again = form.getByRole("button", { name: "Предложить ещё" });
      await expect(again).toBeFocused();
      expect(await readRequestedNames()).toEqual(["amoCRM"]);

      await again.click();

      await expect(input).toBeFocused();
      await expect(input).toHaveValue("");
    });

    test("takes a request before the first payment", async ({ page }) => {
      await openAs(page, { hasSubscription: false });
      await page.goto(PAGE_PATH);
      await typeServiceName(page, "МойСклад");

      await requestRow(page).getByRole("button", { name: "Отправить" }).click();

      await expect(requestRow(page).getByRole("status")).toHaveText(
        "Спасибо, записали: МойСклад"
      );
      expect(await readRequestedNames()).toEqual(["МойСклад"]);
    });

    test("keeps the text when the request fails", async ({ page }) => {
      await openAs(page, {});
      await page.goto(PAGE_PATH);
      await page.route("**/api/v1/me/integration-requests", (route) =>
        route.fulfill({ status: 500, body: "" })
      );
      await typeServiceName(page, "amoCRM");

      await requestRow(page).getByRole("button", { name: "Отправить" }).click();

      await expect(page.locator("[data-sonner-toast]")).toHaveCount(1);
      const input = requestRow(page).getByLabel("Название сервиса");
      await expect(input).toHaveValue("amoCRM");
      // The button had the focus and was disabled for the request.
      await expect(input).toBeFocused();
    });

    test("shows only the services that are switched on", async ({ page }) => {
      await openAs(page, {
        connections: [{ provider: "gmail" }, { provider: "linear" }],
      });
      await setFlags(page, true, { isGoogleEnabled: false });

      await page.goto(PAGE_PATH);

      await expect(row(page, "linear")).toBeVisible();
      await expect(row(page, "gmail")).toHaveCount(0);
      await expect(row(page, "google_calendar")).toHaveCount(0);
      await expect(columnRow(page)).toContainText("1 подключён");
    });

    test("lists a new service only while its flag is on", async ({ page }) => {
      await openAs(page, {});
      await page.goto(PAGE_PATH);
      await expect(row(page, "linear")).toBeVisible();
      await expect(row(page, "yougile")).toHaveCount(0);

      await setFlags(page, true, { isYougileEnabled: true });
      await page.reload();

      await expect(row(page, "yougile")).toContainText("YouGile");
      await expect(row(page, "kaiten")).toHaveCount(0);
      await expect(row(page, "planfix")).toHaveCount(0);
      await expect(row(page, "bitrix24")).toHaveCount(0);
    });

    test("keeps a refused token in the dialog and says why", async ({
      page,
    }) => {
      await openAs(page, {});
      await setFlags(page, true, { isMpstatsEnabled: true });
      await page.goto(PAGE_PATH);
      await page.route(TOKEN_ROUTE, (route) =>
        route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({
            defined: true,
            code: "BAD_REQUEST",
            status: 400,
            message: "The request is not valid.",
            data: { reason: "invalid_token" },
          }),
        })
      );
      const { dialog, field } = await openTokenDialog(page);

      await field.fill("wrong-token");
      await clickInDialog(dialog, "Подключить");

      await expect(dialog).toContainText("Сервис не принял токен.");
      await expect(field).toHaveValue("wrong-token");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(field).toBeFocused();

      // A cancelled dialog forgets the token.
      await clickInDialog(dialog, "Отмена");
      await expect(dialog).toBeHidden();
      const again = await openTokenDialog(page);
      await expect(again.field).toHaveValue("");
    });

    test("closes the dialog once the token is taken", async ({ page }) => {
      await openAs(page, {});
      await setFlags(page, true, { isMpstatsEnabled: true });
      await page.goto(PAGE_PATH);
      await page.route(TOKEN_ROUTE, (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            provider: "mpstats",
            name: "MPStats",
            status: "active",
            accountLabel: null,
            connectedAt: new Date().toISOString(),
            connectMethod: "token",
            tokenPageUrl: "https://mpstats.io/",
            accessAfterDisconnect: "kept",
          }),
        })
      );
      const { dialog, field } = await openTokenDialog(page);
      await expect(
        dialog.getByRole("link", { name: "Открыть MPStats" })
      ).toHaveAttribute("href", "https://mpstats.io/");

      await field.fill("good-token");
      await field.press("Enter");

      await expect(dialog).toBeHidden();
      await expect(
        page.locator("[data-sonner-toast]", { hasText: "MPStats подключён" })
      ).toBeVisible();
    });

    test("is not there while every flag is off", async ({ page }) => {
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
