import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { Page } from "@playwright/test";

import { expect, test } from "./host-log";
import type { RuSmokeAccount, RuSmokeEnv } from "./ru-smoke-env";

/** Where the setup project saves the signed-in session (gitignored). */
export const SMOKE_STORAGE_STATE_PATH = resolve(
  __dirname,
  "../../.ru-smoke-auth/smoke-user.json"
);

/**
 * Written by the setup project when the sign-in failed. The setup itself
 * passes, so the network tests (which need no account) still run; the account
 * tests read this file and fail with its text.
 */
export const SIGN_IN_ERROR_PATH = resolve(
  __dirname,
  "../../.ru-smoke-auth/sign-in-error.txt"
);

const CHAT_INPUT_TEST_ID = "multimodal-input";

/**
 * Skips the current test when no smoke account is configured, and fails it
 * when the setup project could not sign in.
 */
export const skipWithoutAccount = (env: RuSmokeEnv): RuSmokeAccount => {
  test.skip(
    env.account === null,
    "RU_SMOKE_EMAIL / RU_SMOKE_PASSWORD are not set"
  );
  if (env.account === null) {
    throw new Error("unreachable: the test was skipped");
  }
  if (existsSync(SIGN_IN_ERROR_PATH)) {
    const reason = readFileSync(SIGN_IN_ERROR_PATH, "utf-8").trim();
    throw new Error(`The setup project could not sign in: ${reason}`);
  }
  return env.account;
};

/** Opens an empty new chat and waits until the composer is there. */
export const openNewChat = async (page: Page): Promise<void> => {
  await page.goto("/chat");
  await expect(page.getByTestId(CHAT_INPUT_TEST_ID)).toBeVisible({
    timeout: 60_000,
  });
};
