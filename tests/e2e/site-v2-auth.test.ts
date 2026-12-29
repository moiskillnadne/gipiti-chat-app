/**
 * The four auth pages in both versions of the public site. The two render the
 * same form components, so each case runs once per version and expects the
 * same outcome.
 */
import { expect, type Page, test } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { encryptOverrides } from "flags";
import postgres from "postgres";
import { user } from "@/server/db/schema";
import { hashToken } from "@/server/modules/auth/reset-token";
import ru from "../../messages/ru.json" with { type: "json" };
import { TEST_USER, TIMEOUTS } from "../fixtures";
import { LoginPage } from "../pages/auth";

const { formErrors } = ru.auth;
const { resetPassword } = ru.auth;

const CHAT_URL = /\/chat/;
const LOGIN_URL = /\/login$/;
const PROJECTS_URL = /\/projects$/;
const SIGNED_IN_URL = /\/(chat|subscription\/verify-email)/;
const SIGN_IN_ADDRESS = /\/login/;
const NEW_PASSWORD = "Another-Password-1!";
const HOUR_MS = 60 * 60 * 1000;
const DRAFT_TEXT = "Как перевезти пианино";
const createdEmails: string[] = [];

// Not a headless browser's: the proxy asks no flag for those.
test.use({
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
});

const withDatabase = async (
  work: (db: ReturnType<typeof drizzle>) => Promise<unknown>
): Promise<void> => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required for these tests");
  }
  const client = postgres(connectionString);
  try {
    await work(drizzle(client));
  } finally {
    await client.end();
  }
};

const newEmail = (label: string): string => {
  const email = `site-v2-auth-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
};

/** An account holding a reset token that expires `lifetimeMs` from now. */
const seedResetAccount = async (
  lifetimeMs: number
): Promise<{ email: string; token: string }> => {
  const email = newEmail("reset");
  const token = crypto.randomUUID();
  await withDatabase((db) =>
    db.insert(user).values({
      email,
      password: hashSync(TEST_USER.password, genSaltSync(10)),
      emailVerified: true,
      resetPasswordToken: hashToken(token),
      resetPasswordTokenExpiry: new Date(Date.now() + lifetimeMs),
    })
  );
  return { email, token };
};

/** Opens a page in the given version, through the preview link. */
const open = async (
  page: Page,
  path: string,
  variant: "old" | "new"
): Promise<void> => {
  const separator = path.includes("?") ? "&" : "?";
  await page.goto(`${path}${separator}landing=${variant}`);
  await expect(page.locator('[data-site="v2"]')).toHaveCount(
    variant === "new" ? 1 : 0
  );
};

const submitRegistration = async (
  page: Page,
  email: string,
  password: string
): Promise<void> => {
  await page.locator("#email-display").fill(email);
  await page.locator("#password-display").fill(password);
  // Not a click: the list of password requirements moves the button.
  await page.locator("#password-display").press("Enter");
};

const fillNewPassword = async (
  page: Page,
  password: string,
  confirmation: string
): Promise<void> => {
  await page.locator("#password-display").fill(password);
  await page.locator("#confirm-password").fill(confirmation);
  await page.locator("#confirm-password").press("Enter");
};

test.afterAll(async () => {
  if (createdEmails.length > 0) {
    await withDatabase((db) =>
      db.delete(user).where(inArray(user.email, createdEmails))
    );
  }
});

for (const variant of ["old", "new"] as const) {
  test.describe(`Auth pages, ${variant} version`, () => {
    const errorOf = (page: Page) => page.getByTestId("form-error");

    test("signs in and follows callbackUrl", async ({ page }) => {
      await open(page, "/login?callbackUrl=%2Fprojects", variant);

      await new LoginPage(page).login(TEST_USER.email, TEST_USER.password);

      await page.waitForURL(PROJECTS_URL, {
        timeout: TIMEOUTS.formSubmission,
      });
    });

    test("answers a wrong password at the fields", async ({ page }) => {
      await open(page, "/login", variant);

      await new LoginPage(page).login(TEST_USER.email, "not-the-password-1A!");

      await expect(errorOf(page)).toHaveText(formErrors.invalidCredentials);
      await expect(page.locator("#password-display")).toBeFocused();
    });

    test("says what creating an account agrees to", async ({ page }) => {
      await open(page, "/register", variant);

      const consent = page.getByTestId("register-consent");
      const { intro, offer, and, privacy } = ru.auth.register.consent;

      await expect(consent).toHaveText(`${intro} ${offer} ${and} ${privacy}`);
      for (const [name, path] of [
        [offer, "/legal/offer"],
        [privacy, "/legal/privacy"],
      ]) {
        const link = consent.getByRole("link", { name });
        await expect(link).toHaveAttribute("href", path);
        await expect(link).toHaveAttribute("target", "_blank");
      }
    });

    test("signs in an account whose email is not verified", async ({
      page,
    }) => {
      const email = newEmail("unverified");
      await withDatabase((db) =>
        db.insert(user).values({
          email,
          password: hashSync(TEST_USER.password, genSaltSync(10)),
          emailVerified: false,
        })
      );
      await open(page, "/login", variant);

      await new LoginPage(page).login(email, TEST_USER.password);

      await page.waitForURL(SIGNED_IN_URL, {
        timeout: TIMEOUTS.formSubmission,
      });
    });

    test("refuses a taken email", async ({ page }) => {
      await open(page, "/register", variant);

      await submitRegistration(page, TEST_USER.email, TEST_USER.password);

      await expect(errorOf(page)).toHaveText(formErrors.userExists);
      await expect(page.locator("#email-display")).toBeFocused();
    });

    test("refuses a weak password", async ({ page }) => {
      await open(page, "/register", variant);

      await submitRegistration(page, newEmail("weak"), "weak");

      await expect(errorOf(page)).toHaveText(formErrors.registerInvalidData);
      await expect(
        page.locator("#password-display-requirements")
      ).toBeVisible();
    });

    test("signs up and hands the typed text to the chat", async ({ page }) => {
      await open(page, "/register", variant);
      await page.evaluate((text) => {
        window.sessionStorage.setItem(
          "landing-draft",
          JSON.stringify({ text, modelId: null, savedAt: Date.now() })
        );
      }, DRAFT_TEXT);

      await submitRegistration(page, newEmail("new"), TEST_USER.password);

      await page.waitForURL(CHAT_URL, { timeout: TIMEOUTS.formSubmission });
      await expect(page.locator("textarea")).toHaveValue(DRAFT_TEXT);
    });

    test("answers a reset request and returns to sign-in", async ({ page }) => {
      await open(page, "/forgot-password", variant);

      // No account: the answer is the same, and no email is sent.
      await page.locator("#email").fill(newEmail("unknown"));
      await page.locator("#email").press("Enter");

      await expect(page.getByTestId("toast")).toContainText(
        ru.auth.forgotPassword.success
      );
      await page.waitForURL(LOGIN_URL, { timeout: TIMEOUTS.formSubmission });
    });

    test("sets a new password by a real token", async ({ page }) => {
      const { email, token } = await seedResetAccount(HOUR_MS);
      await open(page, `/reset-password?token=${token}`, variant);
      // The preview may be gone by the time of the post.
      await page.context().clearCookies({ name: "gipiti_landing" });

      await fillNewPassword(page, NEW_PASSWORD, `${NEW_PASSWORD}x`);
      await expect(errorOf(page)).toHaveText(formErrors.passwordMismatch);
      await fillNewPassword(page, NEW_PASSWORD, NEW_PASSWORD);

      await page.waitForURL(LOGIN_URL, { timeout: TIMEOUTS.formSubmission });
      await new LoginPage(page).login(email, NEW_PASSWORD);
      await page.waitForURL(CHAT_URL, { timeout: TIMEOUTS.formSubmission });
    });

    test("refuses an expired token", async ({ page }) => {
      const { token } = await seedResetAccount(-HOUR_MS);
      await open(page, `/reset-password?token=${token}`, variant);

      await fillNewPassword(page, NEW_PASSWORD, NEW_PASSWORD);

      await expect(errorOf(page)).toContainText(formErrors.resetLinkInvalid);
      await expect(
        errorOf(page).getByRole("link", { name: resetPassword.requestNewLink })
      ).toHaveAttribute("href", "/forgot-password");
    });

    test("shows the invalid state for a link without a token", async ({
      page,
    }) => {
      await open(page, "/reset-password", variant);

      await expect(page.getByText(resetPassword.invalidToken)).toBeVisible();
      await expect(page.locator("#confirm-password")).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: resetPassword.requestNewLink })
      ).toHaveAttribute("href", "/forgot-password");
    });

    test("closes sign-up when it is switched off", async ({ page }) => {
      const secret = process.env.FLAGS_SECRET;
      test.skip(!secret, "FLAGS_SECRET is needed to override a flag");
      const value = await encryptOverrides({ isSignupEnabled: false }, secret);
      await page
        .context()
        .addCookies([
          { name: "vercel-flag-overrides", value, url: "http://localhost" },
        ]);

      // The preview link itself: the redirect carries it to `/login`.
      await page.goto(`/register?landing=${variant}`);

      await expect(page).toHaveURL(SIGN_IN_ADDRESS);
      await expect(page.locator('[data-site="v2"]')).toHaveCount(
        variant === "new" ? 1 : 0
      );
      await expect(page.locator("#email-display")).toBeVisible();
      await expect(page.locator("a[href='/register']")).toHaveCount(0);
    });
  });
}
