import {
  ANDROID_PACKAGE_NAME,
  ANDROID_SIGN_IN_URL,
} from "@/lib/app-links/android-app";
import {
  SIGN_IN_PAGE_CONTENT_SECURITY_POLICY,
  SIGN_IN_PAGE_STYLE,
} from "@/lib/app-links/sign-in-page-policy";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.app-link.json" with { type: "json" };
import type { AppReturn } from "@/server/modules/auth/external/app-return";
import { isAppSignInError } from "@/server/modules/auth/external/app-sign-in";
import { isSecretShaped } from "@/server/modules/auth/external/secrets";

// What brings a browser back to the Android app: the `intent://` address, built
// only here, and the page with it. No script, no outside file.

const t = createTranslator(messages, "signInPage");

/** What every answer with this page carries. */
export const SIGN_IN_PAGE_HEADERS: Readonly<Record<string, string>> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": SIGN_IN_PAGE_CONTENT_SECURITY_POLICY,
};

/**
 * One `code` or one `error` of a query, once and in its known form; anything
 * else is none. Anybody can forge an address.
 */
export const readAppReturnQuery = (
  query: URLSearchParams
): AppReturn | null => {
  const codes = query.getAll("code");
  const errors = query.getAll("error");
  if (codes.length + errors.length !== 1) {
    return null;
  }
  const [code] = codes;
  if (isSecretShaped(code)) {
    return { code };
  }
  const [error] = errors;

  return error !== undefined && isAppSignInError(error) ? { error } : null;
};

export class InvalidAppReturnError extends Error {
  constructor() {
    super("The result of an app sign-in is not in its known form");
    this.name = "InvalidAppReturnError";
  }
}

/**
 * Android's own form of a link, which only the app of this package receives,
 * whatever the phone has verified. No `S.browser_fallback_url`: it would put
 * the code into an address of the browser.
 */
export const toAppIntentUrl = (result: AppReturn): string => {
  const isKnown =
    "code" in result
      ? isSecretShaped(result.code)
      : isAppSignInError(result.error);
  if (!isKnown) {
    throw new InvalidAppReturnError();
  }
  const { host, pathname } = new URL(ANDROID_SIGN_IN_URL);
  const query = new URLSearchParams(result).toString();

  return `intent://${host}${pathname}?${query}#Intent;scheme=https;package=${ANDROID_PACKAGE_NAME};end`;
};

const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);

const toVariant = (result: AppReturn | null): "code" | "error" | "empty" => {
  if (!result) {
    return "empty";
  }

  return "code" in result ? "code" : "error";
};

/** With no result the page only says where a sign-in starts. */
export const renderSignInPage = (result: AppReturn | null): string => {
  const variant = toVariant(result);
  const button = result
    ? `<a href="${escapeHtml(toAppIntentUrl(result))}">${escapeHtml(t("open"))}</a>`
    : "";

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(t("documentTitle"))}</title>
<style>${SIGN_IN_PAGE_STYLE}</style>
</head>
<body>
<main>
<h1>${escapeHtml(t(`${variant}.title`))}</h1>
<p>${escapeHtml(t(`${variant}.text`))}</p>
${button}
</main>
</body>
</html>
`;
};
