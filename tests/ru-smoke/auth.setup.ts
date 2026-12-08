import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { expect, type Page, test as setup } from "@playwright/test";

import { LoginPage } from "../pages/auth";
import type { RuSmokeAccount } from "./ru-smoke-env";
import { readRuSmokeEnv } from "./ru-smoke-env";
import { SIGN_IN_ERROR_PATH, SMOKE_STORAGE_STATE_PATH } from "./smoke-account";

const env = readRuSmokeEnv(process.env);

const SLOW_LINK_TIMEOUT_MS = 60_000;
const LOGIN_SUCCESS_URL_REGEX = /\/(chat|settings|verify-email)/;
const EMPTY_STORAGE_STATE = JSON.stringify({ cookies: [], origins: [] });

const signIn = async (page: Page, account: RuSmokeAccount): Promise<void> => {
  const loginPage = new LoginPage(page);
  await page.goto("/login", { timeout: SLOW_LINK_TIMEOUT_MS });
  await expect(loginPage.emailInput).toBeVisible({
    timeout: SLOW_LINK_TIMEOUT_MS,
  });
  await loginPage.login(account.email, account.password);
  await page.waitForURL(LOGIN_SUCCESS_URL_REGEX, {
    waitUntil: "commit",
    timeout: SLOW_LINK_TIMEOUT_MS,
  });
  await page.goto("/chat", { timeout: SLOW_LINK_TIMEOUT_MS });
  await expect(page.getByTestId("multimodal-input")).toBeVisible({
    timeout: SLOW_LINK_TIMEOUT_MS,
  });
};

/** The first line of the error, with the password masked just in case. */
const describeSignInError = (error: unknown, password: string): string => {
  const message = error instanceof Error ? error.message : String(error);
  const firstLine = message.split("\n")[0] ?? "unknown error";
  return firstLine.replaceAll(password, "***");
};

/**
 * Signs in once and saves the session. Without an account it writes an empty
 * state (so account tests can open a context) and skips; the account tests
 * skip themselves. A failed sign-in does not fail this project: it would skip
 * every dependent test, the network ones included. It writes an empty state
 * and SIGN_IN_ERROR_PATH, and the account tests fail with that text. Runs with
 * trace and screenshot off, so the password and the cookie never reach a trace.
 */
setup("sign in once", async ({ page }) => {
  setup.setTimeout(5 * 60 * 1000);
  mkdirSync(dirname(SMOKE_STORAGE_STATE_PATH), { recursive: true });
  rmSync(SIGN_IN_ERROR_PATH, { force: true });

  if (env.account === null) {
    writeFileSync(SMOKE_STORAGE_STATE_PATH, EMPTY_STORAGE_STATE);
    setup.skip(true, "RU_SMOKE_EMAIL / RU_SMOKE_PASSWORD are not set");
    return;
  }

  try {
    await signIn(page, env.account);
  } catch (error) {
    const reason = describeSignInError(error, env.account.password);
    writeFileSync(SMOKE_STORAGE_STATE_PATH, EMPTY_STORAGE_STATE);
    writeFileSync(SIGN_IN_ERROR_PATH, reason);
    setup.info().annotations.push({
      type: "warning",
      description: `Sign-in failed, account tests will fail: ${reason}`,
    });
    return;
  }

  await page.context().storageState({ path: SMOKE_STORAGE_STATE_PATH });
});
