/**
 * Sign-in with Yandex ID and VK ID against the local double, in both versions
 * of the public site, on a phone and on a desktop.
 */
import { expect, type Page, test } from "@playwright/test";
import ru from "../../messages/ru.json" with { type: "json" };
import { TEST_USER } from "../fixtures";
import {
  answerNextSignIn,
  createDoubleProfile,
} from "../sign-in-double/helpers";
import type { DoubleAnswer, DoubleProfile } from "../sign-in-double/types";
import { installAnalyticsLog, readAnalyticsLog } from "./helpers/analytics-log";
import {
  button,
  CODE,
  codeField,
  newEmail,
  open,
  readAccount,
  removeAccounts,
  SERVICES_ON,
  seedAccount,
  seedCode,
  setFlags,
  texts,
  type Version,
  WRONG_CODE,
  waitForHydration,
  withService,
} from "./helpers/external-sign-in";

const FORGOT_PASSWORD = ru.auth.login.forgotPasswordLink;
const YANDEX = texts.services.yandex;
const VK = texts.services.vk;
const SIGNED_IN_URL = /\/(chat|subscription\/verify-email)/;
const CONFIRM_URL = /\/login\/confirm$/;
const EMAIL_URL = /\/login\/email$/;
const LOGIN_URL = /\/login$/;
const SPENDING_URL = /\/account\/spending$/;
const CARRIED_URL = /\/login\?callbackUrl=%2Faccount%2Fspending$/;
const CARRIED_REGISTER_HREF = "/register?callbackUrl=%2Faccount%2Fspending";
const CARRIED_START_HREF =
  "/api/sign-in/vk/start?return_to=%2Faccount%2Fspending";
const REGISTER_URL = /\/register$/;
const ANY_LOGIN_URL = /\/login/;
const PROJECTS_URL = /\/projects$/;
const CHAT_URL = /\/chat/;
const HOUR_MS = 60 * 60 * 1000;
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 1280, height: 832 },
];

test.describe.configure({ timeout: 180_000 });

test.afterAll(removeAccounts);

const approve = (profile: DoubleProfile): DoubleAnswer => ({
  outcome: "approve",
  profile,
});

const signInWith = async (
  page: Page,
  service: string,
  answer: DoubleAnswer
): Promise<void> => {
  await answerNextSignIn(page.context(), answer);
  // The link works without JavaScript, but the press would not be counted.
  await waitForHydration(button(page, service));
  await button(page, service).click();
};

/** Types once the field is React's: a code typed earlier is never sent. */
const typeCode = async (page: Page, code: string): Promise<void> => {
  await waitForHydration(codeField(page));
  await codeField(page).fill(code);
};

const eventsNamed = async (page: Page, name: string): Promise<unknown[]> =>
  (await readAnalyticsLog(page))
    .filter((entry) => entry.name === name)
    .map((entry) => entry.props);

for (const version of ["old", "new"] as const satisfies readonly Version[]) {
  for (const viewport of VIEWPORTS) {
    test.describe(`Sign-in through a service, ${version} at ${viewport.width}`, () => {
      test.use({ viewport });

      test.beforeEach(async ({ page, baseURL }) => {
        await setFlags(page.context(), SERVICES_ON, baseURL ?? "");
        await installAnalyticsLog(page);
      });

      for (const [service, method] of [
        [YANDEX, "yandex"],
        [VK, "vk"],
      ] as const) {
        test(`makes an account through ${method} and lets the same person in again`, async ({
          page,
          baseURL,
        }) => {
          const email = newEmail(method);
          const profile = createDoubleProfile({ email });
          await open(page, "/login", version);
          await expect(page.getByTestId("sign-in-consent")).toBeVisible();
          await expect(page.locator("#email-display")).not.toBeFocused();

          await signInWith(page, service, approve(profile));

          await page.waitForURL(SIGNED_IN_URL);
          await expect
            .poll(() => eventsNamed(page, "signup_completed"))
            .toEqual([{ method }]);
          expect(await eventsNamed(page, "sign_in_provider_clicked")).toEqual([
            { provider: method },
          ]);
          expect(await readAccount(email)).toEqual({
            hasPassword: false,
            providers: [method],
          });

          await page.context().clearCookies();
          await setFlags(page.context(), SERVICES_ON, baseURL ?? "");
          await open(page, "/register", version);
          await signInWith(page, service, approve(profile));

          await page.waitForURL(SIGNED_IN_URL);
          await expect
            .poll(() => eventsNamed(page, "login_completed"))
            .toEqual([{ method }]);
        });
      }

      test("asks a confirmed account for the code once", async ({ page }) => {
        const email = newEmail("confirmed");
        await seedAccount({ email, isVerified: true });
        await open(page, "/login?callbackUrl=%2Fprojects", version);
        await signInWith(page, VK, approve(createDoubleProfile({ email })));
        await page.waitForURL(CONFIRM_URL);
        await expect(page.locator("h1")).toHaveText(texts.code.existingTitle);
        await expect(page.getByTestId("wipe-warning")).toHaveCount(0);
        await seedCode(email);
        await page.reload();

        await typeCode(page, WRONG_CODE);
        await expect(page.getByText(texts.code.wrong)).toBeVisible();
        await expect(codeField(page)).toBeFocused();
        await typeCode(page, CODE);
        await page.getByRole("button", { name: texts.code.submit }).click();

        await page.waitForURL(PROJECTS_URL);
        expect(await readAccount(email)).toEqual({
          hasPassword: true,
          providers: ["vk"],
        });
      });

      test("says that a code is out of date", async ({ page }) => {
        const email = newEmail("expired");
        await seedAccount({ email, isVerified: true });
        await open(page, "/login", version);
        await signInWith(page, VK, approve(createDoubleProfile({ email })));
        await page.waitForURL(CONFIRM_URL);
        await seedCode(email);
        await page.reload();
        await expect(page.getByText(texts.code.validFor)).toBeVisible();
        await seedCode(email, -HOUR_MS);

        await typeCode(page, CODE);

        await expect(page.getByText(texts.code.expired)).toBeVisible();
        await expect(
          page.getByRole("link", { name: FORGOT_PASSWORD })
        ).toHaveAttribute("href", "/forgot-password");
        // A reload says the same, not that nothing is known.
        await page.reload();
        await expect(page.getByText(texts.code.expired)).toBeVisible();
        await expect(
          page.getByRole("link", { name: FORGOT_PASSWORD })
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: texts.code.submit })
        ).toBeDisabled();
      });

      test("warns before the code of an unconfirmed account", async ({
        page,
      }) => {
        const email = newEmail("unconfirmed");
        await seedAccount({ email, isVerified: false });
        await open(page, "/login", version);
        await signInWith(page, YANDEX, approve(createDoubleProfile({ email })));
        await page.waitForURL(CONFIRM_URL);
        await expect(page.getByTestId("wipe-warning")).toContainText(
          texts.wipeWarning.beforeCode
        );
        await seedCode(email);
        await page.reload();

        await typeCode(page, CODE);

        await page.waitForURL(CHAT_URL);
        expect(await readAccount(email)).toEqual({
          hasPassword: false,
          providers: ["yandex"],
        });
      });

      test("asks for an address, and warns after the code", async ({
        page,
      }) => {
        const email = newEmail("typed");
        await seedAccount({ email, isVerified: false });
        await open(page, "/login", version);
        await signInWith(
          page,
          VK,
          approve(createDoubleProfile({ email: null }))
        );
        await page.waitForURL(EMAIL_URL);
        const field = page.getByLabel(texts.email.label);
        await waitForHydration(field);
        await field.fill("ivan@mail");
        await field.press("Enter");
        await expect(page.getByText(texts.email.invalid)).toBeVisible();
        await field.fill(email);
        await field.press("Enter");
        // The letter leaves or it does not, by the mail key of the machine.
        await expect(
          page.getByText(texts.code.sendFailed).or(codeField(page))
        ).toBeVisible();
        await seedCode(email);
        await page.reload();
        await expect(page.getByTestId("wipe-warning")).toHaveCount(0);

        await typeCode(page, CODE);
        await expect(page.getByTestId("wipe-warning")).toContainText(
          texts.wipeWarning.afterCode
        );
        await page
          .getByRole("button", { name: texts.wipeWarning.continue })
          .click();

        await page.waitForURL(CHAT_URL);
        expect(await readAccount(email)).toEqual({
          hasPassword: false,
          providers: ["vk"],
        });
      });

      for (const [outcome, code] of [
        ["cancel", "cancelled"],
        ["down", "unavailable"],
      ] as const) {
        test(`comes back to /login when the answer is ${outcome}`, async ({
          page,
        }) => {
          await open(page, "/login", version);

          await signInWith(
            page,
            YANDEX,
            outcome === "cancel"
              ? { outcome }
              : { outcome, profile: createDoubleProfile() }
          );

          const notice = page.getByTestId("sign-in-notice");
          await expect(notice).toContainText(
            withService(texts.result[code].title, YANDEX)
          );
          await expect(page).toHaveURL(LOGIN_URL);
          await expect
            .poll(() => eventsNamed(page, "sign_in_provider_clicked"))
            .toEqual([{ provider: "yandex" }]);
          // A cancel is no error of ours.
          await expect
            .poll(() => eventsNamed(page, "signup_failed"))
            .toEqual(
              outcome === "cancel" ? [] : [{ reason: code, method: "yandex" }]
            );
        });
      }

      test("goes back from the register page to the form", async ({ page }) => {
        await open(page, "/login?signin=cancelled&via=vk", version);
        await expect(page.getByTestId("sign-in-notice")).toBeVisible();
        await expect(page).toHaveURL(LOGIN_URL);

        await page.locator('a[href="/register"]').click();
        await expect(page).toHaveURL(REGISTER_URL);
        await page.goBack();

        await expect(page).toHaveURL(LOGIN_URL);
        await expect(
          page.getByRole("button", { name: ru.auth.login.signInButton })
        ).toBeVisible();
      });

      test("lets the person refuse after the code, and correct the address", async ({
        page,
      }) => {
        const email = newEmail("refuse");
        await seedAccount({ email, isVerified: false });
        await open(page, "/login", version);
        await signInWith(
          page,
          VK,
          approve(createDoubleProfile({ email: null }))
        );
        await page.waitForURL(EMAIL_URL);
        const field = page.getByLabel(texts.email.label);
        await waitForHydration(field);
        await field.fill(email);
        await field.press("Enter");
        await expect(
          page.getByText(texts.code.sendFailed).or(codeField(page))
        ).toBeVisible();
        await seedCode(email);
        await page.reload();

        const changeEmail = page.getByRole("button", {
          name: texts.code.changeEmail,
        });
        await waitForHydration(changeEmail);
        await changeEmail.click();
        await expect(field).toBeFocused();
        await expect(field).toHaveValue(email);
        await page.reload();
        await typeCode(page, CODE);
        await expect(page.getByTestId("wipe-warning")).toBeFocused();
        await page
          .getByRole("link", { name: texts.code.signInByPassword })
          .click();

        await expect(page).toHaveURL(ANY_LOGIN_URL);
        expect(await readAccount(email)).toEqual({
          hasPassword: true,
          providers: [],
        });
      });

      test("keeps the way back through a cancel", async ({ page }) => {
        const email = newEmail("cancel-return");
        await seedAccount({ email, isVerified: true });
        await open(page, "/login?callbackUrl=%2Faccount%2Fspending", version);
        await signInWith(page, YANDEX, { outcome: "cancel" });
        await expect(page.getByTestId("sign-in-notice")).toBeVisible();
        await expect(page).toHaveURL(CARRIED_URL);
        await expect(
          page.getByRole("link", { name: ru.auth.login.signUpLink })
        ).toHaveAttribute("href", CARRIED_REGISTER_HREF);
        await expect(button(page, VK)).toHaveAttribute(
          "href",
          CARRIED_START_HREF
        );

        await waitForHydration(page.locator("#email-display"));
        await page.locator("#email-display").fill(email);
        await page.locator("#password-display").fill(TEST_USER.password);
        await page.locator("#password-display").press("Enter");

        await page.waitForURL(SPENDING_URL);
      });

      test("keeps the way back for a second try through a service", async ({
        page,
      }) => {
        await open(page, "/login?callbackUrl=%2Faccount%2Fspending", version);
        await signInWith(page, VK, { outcome: "cancel" });
        await expect(page.getByTestId("sign-in-notice")).toBeVisible();
        await expect(page).toHaveURL(CARRIED_URL);

        await signInWith(
          page,
          YANDEX,
          approve(createDoubleProfile({ email: newEmail("second-try") }))
        );

        await page.waitForURL(SPENDING_URL);
      });

      test("says that sign-up is closed", async ({ page, baseURL }) => {
        await setFlags(
          page.context(),
          { ...SERVICES_ON, isSignupEnabled: false },
          baseURL ?? ""
        );
        await open(page, "/login", version);
        await expect(page.getByTestId("sign-in-consent")).toHaveCount(0);

        await signInWith(page, VK, approve(createDoubleProfile()));

        await expect(page.getByTestId("sign-in-notice")).toContainText(
          texts.result.signup_closed.title
        );
      });

      test("shows the press and takes it back", async ({ page }) => {
        await open(page, "/login", version);
        // An empty answer keeps the browser on the page, as a slow one does.
        await page.route("**/api/sign-in/**", (route) =>
          route.fulfill({ status: 204 })
        );

        await waitForHydration(button(page, YANDEX));
        await button(page, YANDEX).click();

        await expect(
          page.getByText(withService(texts.opening, YANDEX))
        ).toBeVisible();
        await expect(button(page, VK)).toHaveAttribute("aria-disabled", "true");
        await page.evaluate(() => {
          window.dispatchEvent(new PageTransitionEvent("pageshow"));
        });
        await expect(page.getByText(texts.signInWithHeading)).toBeVisible();
        await expect(button(page, VK)).toHaveAttribute(
          "aria-disabled",
          "false"
        );
      });
    });
  }

  test.describe(`Sign-in services switched off, ${version}`, () => {
    test("leaves no trace of them", async ({ page }) => {
      await open(page, "/login", version);

      await expect(page.locator("#email-display")).toBeFocused();
      await expect(page.getByTestId("sign-in-notice")).toHaveCount(0);
      await expect(page.getByText(texts.signInWithHeading)).toHaveCount(0);
      await expect(button(page, YANDEX)).toHaveCount(0);

      await open(page, "/register", version);
      await expect(page.locator("#email-display")).toBeFocused();
      await expect(button(page, VK)).toHaveCount(0);

      // A link made by hand says nothing about a feature that is off.
      await open(page, "/login?signin=unavailable&via=vk", version);
      await expect(page.getByTestId("sign-in-notice")).toHaveCount(0);
      await expect(button(page, VK)).toHaveCount(0);

      await page.goto("/api/sign-in/vk/start");
      await expect(page).toHaveURL(ANY_LOGIN_URL);
      await page.goto("/login/confirm");
      await expect(page).toHaveURL(ANY_LOGIN_URL);
      await expect(codeField(page)).toHaveCount(0);
    });
  });
}

// The staging element of a suspended `<Suspense>` boundary (GIPITI-229).
const STREAMED_SEGMENT_MARKUP = '<div hidden id="S:';

test.describe("With the buttons on, the form is in the first HTML chunk", () => {
  for (const path of ["/login", "/register"]) {
    test(`${path} sends the buttons and the form at once`, async ({
      context,
      baseURL,
    }) => {
      await setFlags(context, SERVICES_ON, baseURL ?? "");

      const response = await context.request.get(path);
      const html = await response.text();

      expect(html).toContain("/api/sign-in/yandex/start");
      const withCallback = await context.request.get(
        `${path}?callbackUrl=%2Fprojects`
      );
      expect(await withCallback.text()).toContain(
        "/api/sign-in/yandex/start?return_to=%2Fprojects"
      );
      expect(html).toContain('id="email-display"');
      expect(html).not.toContain(STREAMED_SEGMENT_MARKUP);
    });
  }
});
