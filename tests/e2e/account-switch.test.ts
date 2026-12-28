import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { encryptOverrides } from "flags";
import { balance, memory, memoryFact } from "@/server/db/schema";
import { LoginPage } from "../pages/auth";
import {
  removeAccount,
  SEED_PASSWORD,
  seedAccount,
  signIn,
  sweepStaleLeftovers,
  withDatabase,
} from "./helpers/billing-seed";

const LOGIN_URL_REGEX = /\/login/;
const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const BALANCE_API_URL = "**/api/v1/me/billing/balance";
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1280, height: 860 };
const SPACES_REGEX = /\s/g;

const MOVED_PAGES = [
  ["/subscription", "/account"],
  ["/subscription/manage", "/account/subscription"],
  ["/subscription/usage", "/account/spending"],
  ["/api-keys", "/account/api-keys"],
  ["/api-keys/docs", "/account/api-keys/docs"],
] as const;

const QUERY = "?from=chat&tag=a&tag=b";

const setFlags = async (page: Page, isEnabled = false): Promise<void> => {
  const value = await encryptOverrides(
    {
      isApiKeysEnabled: true,
      isGmailIntegrationEnabled: isEnabled,
      isGoogleCalendarIntegrationEnabled: isEnabled,
      isLinearIntegrationEnabled: isEnabled,
    },
    process.env.FLAGS_SECRET
  );
  await page
    .context()
    .addCookies([{ name: FLAG_COOKIE_NAME, value, url: page.url() }]);
};

const openSidebar = async (page: Page): Promise<void> => {
  await page.getByTestId("sidebar-toggle-button").first().click();
  // Also waits out the streamed copy React holds before it swaps it in.
  await expect(page.getByTestId("user-nav-button")).toHaveCount(1);
  await expect(page.getByTestId("user-nav-button")).toBeInViewport();
};

/** By the arrow: in development Next.js's own badge covers the left corner. */
const openAccountFromFooter = async (page: Page): Promise<void> => {
  const footer = page.getByTestId("user-nav-button");
  await footer.locator("svg").last().click();
};

const openChat = async (page: Page, email: string): Promise<void> => {
  await signIn(page, email);
  await setFlags(page);
  await page.goto("/chat");
};

const footerBalance = async (page: Page): Promise<string> =>
  (await page.getByTestId("sidebar-balance").innerText()).replace(
    SPACES_REGEX,
    " "
  );

/** What the sidebar held before the account area had them. */
const sidebarIcons = (page: Page) => [
  page.getByRole("button", { name: "Удалить все чаты" }),
  page.getByRole("link", { name: "Поддержка" }),
  page.getByRole("button", { name: "Выйти" }),
];

test.describe("The account area: old addresses and the sidebar", () => {
  let email = "";

  test.beforeAll(async () => {
    await sweepStaleLeftovers();
  });

  test.beforeEach(async ({ page }) => {
    email = `e2e-billing-switch-${randomUUID().slice(0, 8)}@example.com`;
    await page.setViewportSize(PHONE);
  });

  test.afterEach(async () => {
    await removeAccount(email, "");
  });

  const seed = (topupPoolMinor = 143_869) =>
    seedAccount({ email, subscriptionPoolMinor: 0, topupPoolMinor });

  test("the old pages redirect and keep the query", async ({ page }) => {
    await seed();
    await openChat(page, email);

    for (const [oldPath, newPath] of MOVED_PAGES) {
      await page.goto(`${oldPath}${QUERY}`);

      const address = new URL(page.url());
      expect(`${address.pathname}${address.search}`).toBe(`${newPath}${QUERY}`);
    }
  });

  test("a signed-out visitor is sent to the login page", async ({ page }) => {
    for (const [oldPath, newPath] of MOVED_PAGES) {
      await page.goto(`${oldPath}${QUERY}`);

      await expect(page).toHaveURL(LOGIN_URL_REGEX);
      const callbackUrl = new URL(page.url()).searchParams.get("callbackUrl");
      const target = new URL(callbackUrl ?? "", page.url());
      expect(`${target.pathname}${target.search}`).toBe(`${newPath}${QUERY}`);
    }
  });

  test("signing in leads to the page an old address named", async ({
    page,
  }) => {
    await seed();
    await page.goto("/subscription/usage?from=chat");
    await expect(page).toHaveURL(LOGIN_URL_REGEX);

    await new LoginPage(page).login(email, SEED_PASSWORD);

    await expect(page).toHaveURL(
      new URL("/account/spending?from=chat", page.url()).href
    );
  });

  test("the email confirmation keeps its own address", async ({ page }) => {
    await seedAccount({
      email,
      subscriptionPoolMinor: 0,
      topupPoolMinor: 5000,
      isEmailVerified: false,
    });
    await openChat(page, email);

    await page.goto("/subscription/verify-email");

    expect(new URL(page.url()).pathname).toBe("/subscription/verify-email");
  });

  test("the chat reads the v1 balance, not /api/usage", async ({ page }) => {
    await seed();
    const paths: string[] = [];
    page.on("request", (request) => {
      paths.push(new URL(request.url()).pathname);
    });
    await openChat(page, email);

    await expect.poll(() => paths).toContain("/api/v1/me/billing/balance");
    expect(paths).not.toContain("/api/usage");
  });

  test("a confirmed address leaves verify-email without a loop", async ({
    page,
  }) => {
    await seed();
    await openChat(page, email);

    const response = await page.goto("/subscription/verify-email");

    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe("/account");
    await expect(page.getByRole("heading", { name: "Аккаунт" })).toBeVisible();
  });

  test("the footer shows the balance and no icons", async ({ page }) => {
    await seed();
    await openChat(page, email);
    await openSidebar(page);

    await expect.poll(() => footerBalance(page)).toContain("1 438,69 ₽");
    const link = page.getByRole("link", { name: "Открыть личный кабинет" });
    await expect(link).toHaveAttribute("href", "/account");
    await expect(link).toHaveAccessibleName(
      new RegExp(`${email}.*Баланс 1\\s438,69\\s₽`)
    );
    for (const icon of sidebarIcons(page)) {
      await expect(icon).toHaveCount(0);
    }
  });

  test("the avatar is a letter, not a picture from outside", async ({
    page,
  }) => {
    await seed();
    await openChat(page, email);
    await openSidebar(page);

    const link = page.getByTestId("user-nav-button");
    await expect(page.getByTestId("user-initial")).toHaveText("E");
    await expect(link.locator("img")).toHaveCount(0);
  });

  test("the balance is re-read when the window gets the focus back", async ({
    page,
  }) => {
    const { userId } = await seed();
    await openChat(page, email);
    await openSidebar(page);
    await expect.poll(() => footerBalance(page)).toContain("1 438,69 ₽");

    await withDatabase(async (db) => {
      await db
        .update(balance)
        .set({ topupAmount: 200_000 })
        .where(eq(balance.userId, userId));
    });

    await expect
      .poll(async () => {
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        return await footerBalance(page);
      })
      .toContain("2 000,00 ₽");
  });

  test("the server already sends the account footer", async ({
    browser,
    page,
  }) => {
    await seed();
    await page.setViewportSize(DESKTOP);
    await openChat(page, email);

    // Without scripts the page is exactly the server's HTML.
    const context = await browser.newContext({
      javaScriptEnabled: false,
      storageState: await page.context().storageState(),
      viewport: DESKTOP,
    });
    const plain = await context.newPage();
    await plain.goto(new URL("/chat", page.url()).href);
    const footer = plain.getByRole("link", {
      name: "Открыть личный кабинет",
      includeHidden: true,
    });
    await expect(footer.first()).toBeAttached();
    await expect(plain.getByText("Загрузка статуса авторизации")).toHaveCount(
      0
    );
    await context.close();
  });

  test("a negative balance shows its minus", async ({ page }) => {
    await seed(-12_550);
    await openChat(page, email);
    await openSidebar(page);

    await expect.poll(() => footerBalance(page)).toContain("−125,50 ₽");
  });

  test("a failed balance request falls back to the plan", async ({ page }) => {
    await seed();
    await page.route(BALANCE_API_URL, (route) =>
      route.fulfill({ status: 500, body: "" })
    );
    await openChat(page, email);
    await openSidebar(page);

    const link = page.getByTestId("user-nav-button");
    await expect(link).toContainText("Free · без подписки");
    await expect(link).not.toContainText("₽");
    await expect(page.getByTestId("sidebar-balance")).toHaveCount(0);
  });

  test("the footer opens the account and the menu stays closed", async ({
    page,
  }) => {
    await seed();
    await openChat(page, email);
    await openSidebar(page);

    await openAccountFromFooter(page);
    await expect(page).toHaveURL(new URL("/account", page.url()).href);
    await expect(page.getByRole("heading", { name: "Аккаунт" })).toBeVisible();
    await page.goBack();

    await expect(page.getByTestId("multimodal-input")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("user-nav-button")).toHaveCount(0);
  });

  test("neither memory nor integrations is in the sidebar", async ({
    page,
  }) => {
    await seed();
    await signIn(page, email);
    await setFlags(page, true);
    await page.goto("/chat");
    await openSidebar(page);

    const sidebar = page.getByRole("dialog");
    await expect(
      sidebar.getByRole("button", { name: "Проекты" })
    ).toBeVisible();
    for (const name of ["Память", "Интеграции"]) {
      await expect(sidebar.getByRole("button", { name })).toHaveCount(0);
      await expect(
        sidebar.getByRole("link", { name, exact: true })
      ).toHaveCount(0);
    }
  });

  test("the old addresses of memory and integrations keep the query", async ({
    page,
  }) => {
    await seed();
    await signIn(page, email);
    await setFlags(page, true);

    for (const path of ["/memory", "/integrations"]) {
      await page.goto(`${path}?from=chat`);

      const address = new URL(page.url());
      expect(`${address.pathname}${address.search}`).toBe(
        `/account${path}?from=chat`
      );
    }
  });

  test("a signed-out visitor of the old addresses ends at the login", async ({
    page,
  }) => {
    for (const path of ["/memory", "/integrations"]) {
      await page.goto(path);

      await expect(page).toHaveURL(LOGIN_URL_REGEX);
    }
  });

  test("an old memory address keeps the project it names", async ({ page }) => {
    await seed();
    const path = `/memory?project=${randomUUID()}`;
    await page.goto(path);
    await expect(page).toHaveURL(LOGIN_URL_REGEX);
    const callbackUrl = new URL(page.url()).searchParams.get("callbackUrl");
    const target = new URL(callbackUrl ?? "", page.url());
    expect(`${target.pathname}${target.search}`).toBe(`/account${path}`);

    await signIn(page, email);
    await setFlags(page);
    await page.goto(path);

    const address = new URL(page.url());
    expect(`${address.pathname}${address.search}`).toBe(`/account${path}`);
  });

  test("the memory row counts the facts and opens the memory section", async ({
    page,
  }) => {
    const { userId } = await seed();
    await withDatabase(async (db) => {
      const [accountMemory] = await db
        .insert(memory)
        .values({ userId })
        .returning({ id: memory.id });
      await db.insert(memoryFact).values(
        ["Отвечать коротко", "Третий курс"].map((text) => ({
          memoryId: accountMemory.id,
          text,
          kind: "fact" as const,
          origin: "user" as const,
        }))
      );
    });
    await signIn(page, email);
    await setFlags(page);
    await page.goto("/account");

    const row = page.getByRole("navigation").getByRole("link", {
      name: "Память",
    });
    await expect(row).toContainText("2 факта");
    await row.click();
    await expect(page).toHaveURL(new URL("/account/memory", page.url()).href);
    await page.getByRole("link", { name: "Назад в аккаунт" }).click();

    await expect(page).toHaveURL(new URL("/account", page.url()).href);
  });

  test("a press on a section row is tracked", async ({ page }) => {
    await seed();
    await page.addInitScript(() => {
      (
        window as unknown as { __gipitiAnalytics: unknown[] }
      ).__gipitiAnalytics = [];
    });
    await page.setViewportSize(DESKTOP);
    await openChat(page, email);
    await page.goto("/account");

    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Вход и данные" })
      .click();
    await expect(page).toHaveURL(new URL("/account/security", page.url()).href);

    const events = await page.evaluate(() =>
      (
        window as unknown as {
          __gipitiAnalytics: { name?: string; props?: unknown }[];
        }
      ).__gipitiAnalytics.filter(
        (entry) => entry.name === "account_section_opened"
      )
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.props).toEqual({ section: "security" });
  });
});
