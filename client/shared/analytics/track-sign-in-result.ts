import {
  parseSignInResult,
  SIGN_IN_RESULT_COOKIE_NAME,
} from "@/lib/auth/sign-in-result-cookie";

import { track } from "./analytics";

const readCookie = (name: string): string | null =>
  document.cookie
    .split("; ")
    .find((pair) => pair.startsWith(`${name}=`))
    ?.slice(name.length + 1) ?? null;

/**
 * Reports the sign-in through a service the server just finished or refused.
 * Its cookie is read once and deleted.
 */
export const trackSignInResult = (): void => {
  const value = readCookie(SIGN_IN_RESULT_COOKIE_NAME);
  if (value === null) {
    return;
  }
  // biome-ignore lint/suspicious/noDocumentCookie: the server leaves the result for scripts
  document.cookie = `${SIGN_IN_RESULT_COOKIE_NAME}=; Max-Age=0; Path=/`;

  const result = parseSignInResult(value);
  if (!result) {
    return;
  }
  const { outcome, method, isNewAccount } = result;
  // A person who said no at the service met no error: `signup_failed` is the
  // public site test's guard for form errors.
  if (outcome === "cancelled") {
    return;
  }
  if (outcome !== "success") {
    track("signup_failed", { reason: outcome, method });
  } else if (isNewAccount) {
    track("signup_completed", { method });
  } else {
    track("login_completed", { method });
  }
};
