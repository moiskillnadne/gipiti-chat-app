import { ANSWER_FIELDS } from "./answer";
import type { DoubleService } from "./types";

const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);

const page = (title: string, body: string): string => `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
body { font: 16px system-ui, sans-serif; max-width: 24rem; margin: 3rem auto; padding: 0 1rem; }
label, input, button { display: block; box-sizing: border-box; width: 100%; }
input, button { margin: 0.25rem 0 0.75rem; padding: 0.5rem; }
</style>
</head>
<body>
<h1>${title}</h1>
${body}
</body>
</html>`;

const field = (label: string, name: string, value = ""): string =>
  `<label>${label}<input name="${name}" value="${escapeHtml(value)}"></label>`;

const button = (label: string, outcome: string): string =>
  `<button name="${ANSWER_FIELDS.outcome}" value="${outcome}">${label}</button>`;

/** The page stands where the service's consent screen would be. */
export const authorizePage = (
  service: DoubleService,
  query: URLSearchParams,
  suggestedId: string
): string => {
  // An answer left in the address, an empty id for one, would win over the form.
  const answerFields: string[] = Object.values(ANSWER_FIELDS);
  const hidden = [...query]
    .filter(([name]) => !answerFields.includes(name))
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`
    )
    .join("\n");

  return page(
    `Sign-in double: ${service}`,
    `<form method="get">
${hidden}
${field("ID", ANSWER_FIELDS.id, suggestedId)}
${field("E-mail (empty: none)", ANSWER_FIELDS.email)}
${field("Имя", ANSWER_FIELDS.firstName, "Тест")}
${field("Фамилия", ANSWER_FIELDS.lastName, "Тестов")}
${button("Войти", "approve")}
${button("Отмена", "cancel")}
${button("Service is down", "down")}
${button("Slow", "slow")}
${button("Profile is down", "profile-down")}
</form>`
  );
};

export const refusalPage = (error: string, description: string): string =>
  page(
    "Sign-in double: refused",
    `<p><code>${escapeHtml(error)}</code></p><p>${escapeHtml(description)}</p>`
  );
