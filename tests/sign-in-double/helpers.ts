/**
 * For specs: who comes back from the double, and how to say so. Every profile
 * has its own id and address, so parallel tests never meet.
 */
import { randomInt, randomUUID } from "node:crypto";

import type { BrowserContext, Page } from "@playwright/test";

import { ANSWER_COOKIE, ANSWER_FIELDS, answerToParams } from "./answer";
import { doubleOrigin, doublePort } from "./config";
import type { DoubleAnswer, DoubleOutcome, DoubleProfile } from "./types";

/** `email: null` is a person the service gives no address for. */
export const createDoubleProfile = ({
  email,
  ...overrides
}: Partial<Omit<DoubleProfile, "email">> & {
  email?: string | null;
} = {}): DoubleProfile => ({
  id: String(randomInt(1_000_000_000, 10_000_000_000)),
  firstName: "Тест",
  lastName: "Тестов",
  ...overrides,
  email:
    email === null
      ? undefined
      : (email ?? `double-${randomUUID()}@example.com`),
});

/**
 * Answers the next visit of this browser context to the authorize page without
 * a click. Call it before the press of the app's button.
 */
export const answerNextSignIn = async (
  context: BrowserContext,
  answer: DoubleAnswer
): Promise<void> => {
  await context.addCookies([
    {
      name: ANSWER_COOKIE,
      value: encodeURIComponent(answerToParams(answer).toString()),
      url: doubleOrigin(doublePort(process.env)),
    },
  ]);
};

const BUTTONS: Record<DoubleOutcome, string> = {
  approve: "Войти",
  cancel: "Отмена",
  down: "Service is down",
  slow: "Slow",
  "profile-down": "Profile is down",
};

/** Walks through the page the way a person does. */
export const answerOnDoublePage = async (
  page: Page,
  answer: DoubleAnswer
): Promise<void> => {
  if (answer.outcome !== "cancel") {
    const { id, email = "", firstName = "", lastName = "" } = answer.profile;
    const values = { id, email, firstName, lastName };
    for (const [key, value] of Object.entries(values)) {
      await page
        .locator(`input[name="${ANSWER_FIELDS[key as keyof DoubleProfile]}"]`)
        .fill(value);
    }
  }
  await page
    .getByRole("button", { name: BUTTONS[answer.outcome], exact: true })
    .click();
};

/**
 * For tests without a browser: the authorize address the app built, with the
 * answer in it. Fetch it with `redirect: "manual"` and read `Location`.
 */
export const answeredAuthorizeUrl = (
  authorizeUrl: string,
  answer: DoubleAnswer
): string => {
  const url = new URL(authorizeUrl);
  for (const [name, value] of answerToParams(answer)) {
    url.searchParams.set(name, value);
  }

  return url.toString();
};
