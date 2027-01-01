import {
  ANDROID_PACKAGE_NAME,
  ANDROID_SIGN_IN_URL,
} from "@/lib/app-links/android-app";
import { SIGN_IN_PAGE_STYLE } from "@/lib/app-links/sign-in-page-policy";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.app-link.json" with { type: "json" };
import { isAppSignInError } from "@/server/modules/auth/external/app-sign-in";
import { isSecretShaped } from "@/server/modules/auth/external/secrets";

// The page's address holds a one-time code and anybody can forge it: of the
// query only a value of a known form is printed. No script, no outside file.

const t = createTranslator(messages, "signInPage");

type ReturnedResult = { name: "code" | "error"; value: string };

/** One `code` or one `error`, once and in its known form; anything else is none. */
const readResult = (query: URLSearchParams): ReturnedResult | null => {
  const codes = query.getAll("code");
  const errors = query.getAll("error");
  if (codes.length + errors.length !== 1) {
    return null;
  }
  const [code] = codes;
  if (isSecretShaped(code)) {
    return { name: "code", value: code };
  }
  const [error] = errors;

  return error !== undefined && isAppSignInError(error)
    ? { name: "error", value: error }
    : null;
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

/** Android's own form of a link, which only the app of this package opens. */
const toIntentUrl = ({ name, value }: ReturnedResult): string => {
  const { host, pathname } = new URL(ANDROID_SIGN_IN_URL);
  const query = new URLSearchParams({ [name]: value }).toString();

  return `intent://${host}${pathname}?${query}#Intent;scheme=https;package=${ANDROID_PACKAGE_NAME};end`;
};

export const renderSignInPage = (query: URLSearchParams): string => {
  const result = readResult(query);
  const variant = result?.name ?? "empty";
  const button = result
    ? `<a href="${escapeHtml(toIntentUrl(result))}">${escapeHtml(t("open"))}</a>`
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
