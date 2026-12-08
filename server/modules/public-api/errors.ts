/**
 * Errors of the public API, in OpenAI's format so that every OpenAI client
 * shows `error.message` and can branch on `error.code`:
 * `{ "error": { "message", "type", "code", "param": null } }`.
 *
 * One table, one string per error holding both languages ("Russian / English"):
 * the client of a public API may speak either, and the body has no locale.
 * Later PRs add entries (400 and 402 for the paid endpoints) here.
 */

/** OpenAI's vocabulary for `error.type`. */
export type PublicApiErrorType =
  | "invalid_request_error"
  | "authentication_error"
  | "permission_error"
  | "rate_limit_error"
  | "api_error";

type PublicApiErrorDefinition = {
  status: number;
  type: PublicApiErrorType;
  message: string;
};

export const PUBLIC_API_ERRORS = {
  invalid_api_key: {
    status: 401,
    type: "authentication_error",
    message: "Неверный API-ключ. / Invalid API key.",
  },
  api_key_revoked: {
    status: 401,
    type: "authentication_error",
    message: "API-ключ отозван. / The API key has been revoked.",
  },
  api_key_expired: {
    status: 401,
    type: "authentication_error",
    message: "Срок действия API-ключа истёк. / The API key has expired.",
  },
  api_disabled: {
    status: 403,
    type: "permission_error",
    message:
      "Доступ к API закрыт для этого аккаунта. / API access is disabled for this account.",
  },
  email_not_verified: {
    status: 403,
    type: "permission_error",
    message:
      "Подтвердите почту аккаунта. / Verify the account's email address.",
  },
  model_not_found: {
    status: 404,
    type: "invalid_request_error",
    message: "Модель не найдена. / The model does not exist.",
  },
  not_found: {
    status: 404,
    type: "invalid_request_error",
    message: "Такого адреса нет. / Unknown request URL.",
  },
  method_not_allowed: {
    status: 405,
    type: "invalid_request_error",
    message: "Метод не поддерживается. / Method not allowed.",
  },
  rate_limit_exceeded: {
    status: 429,
    type: "rate_limit_error",
    message:
      "Слишком много запросов. Повторите позже. / Too many requests. Try again later.",
  },
  internal_error: {
    status: 500,
    type: "api_error",
    message: "Внутренняя ошибка сервера. / Internal server error.",
  },
  service_unavailable: {
    status: 503,
    type: "api_error",
    message:
      "Сервис временно недоступен. / The service is temporarily unavailable.",
  },
} as const satisfies Record<string, PublicApiErrorDefinition>;

export type PublicApiErrorCode = keyof typeof PUBLIC_API_ERRORS;

export type PublicApiErrorBody = {
  error: {
    message: string;
    type: PublicApiErrorType;
    code: PublicApiErrorCode;
    param: null;
  };
};

/**
 * The response for an error of the table. Never cached; a 429 carries
 * `Retry-After` (whole seconds, at least 1). No CORS headers on purpose: the
 * API is for servers and tools, and a browser page must not use a key.
 */
export const buildPublicApiErrorResponse = (
  code: PublicApiErrorCode,
  {
    retryAfterSeconds,
    extraHeaders,
  }: { retryAfterSeconds?: number; extraHeaders?: Record<string, string> } = {}
): Response => {
  const definition: PublicApiErrorDefinition = PUBLIC_API_ERRORS[code];
  const body: PublicApiErrorBody = {
    error: {
      message: definition.message,
      type: definition.type,
      code,
      param: null,
    },
  };
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  for (const [name, value] of Object.entries(extraHeaders ?? {})) {
    headers.set(name, value);
  }
  if (definition.status === 429 && retryAfterSeconds !== undefined) {
    headers.set(
      "Retry-After",
      String(Math.max(1, Math.ceil(retryAfterSeconds)))
    );
  }

  return new Response(JSON.stringify(body), {
    status: definition.status,
    headers,
  });
};
