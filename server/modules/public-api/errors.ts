import { API_KEYS_MIN_PAID_MAJOR_UNITS } from "@/lib/billing/constants";
import {
  API_DISABLED_TEXT,
  API_KEYS_URL,
  EMAIL_NOT_VERIFIED_TEXT,
  EXPIRED_KEY_TEXT,
  TOP_UP_URL,
  toErrorMessage,
} from "@/server/modules/public-api/refusal-texts";

/**
 * Errors of the public API, in OpenAI's format so that every OpenAI client
 * shows `error.message` and can branch on `error.code`:
 * `{ "error": { "message", "type", "code", "param": null } }`.
 *
 * One table, one string per error holding both languages ("Russian / English"):
 * the client of a public API may speak either, and the body has no locale.
 */

/** OpenAI's vocabulary for `error.type`. */
export type PublicApiErrorType =
  | "invalid_request_error"
  | "authentication_error"
  | "permission_error"
  | "rate_limit_error"
  | "insufficient_quota"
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
    message: `API-ключ отозван. Создайте новый ключ: ${API_KEYS_URL} / The API key has been revoked. Create a new key: ${API_KEYS_URL}`,
  },
  api_key_expired: {
    status: 401,
    type: "authentication_error",
    message: toErrorMessage(EXPIRED_KEY_TEXT),
  },
  api_disabled: {
    status: 403,
    type: "permission_error",
    message: toErrorMessage(API_DISABLED_TEXT),
  },
  purchase_required: {
    status: 403,
    type: "permission_error",
    message: `Для API нужно оплатить в GIPITI от ${API_KEYS_MIN_PAID_MAJOR_UNITS} ₽ за всё время (подписка или пополнение). Оплатить подписку или пополнить баланс: https://gipiti.ru/subscription / The API needs at least ${API_KEYS_MIN_PAID_MAJOR_UNITS} RUB paid in GIPITI in total (subscription or top-up). Pay for a subscription or top up: https://gipiti.ru/subscription`,
  },
  email_not_verified: {
    status: 403,
    type: "permission_error",
    message: toErrorMessage(EMAIL_NOT_VERIFIED_TEXT),
  },
  invalid_json: {
    status: 400,
    type: "invalid_request_error",
    message:
      "Тело запроса не является корректным JSON. / The request body is not valid JSON.",
  },
  invalid_request: {
    status: 400,
    type: "invalid_request_error",
    message: "Некорректный запрос. / Invalid request.",
  },
  model_not_supported: {
    status: 400,
    type: "invalid_request_error",
    message:
      "Эта модель недоступна через API: поддерживаются только текстовые модели из GET /v1/models. / This model is not available through the API: only the text models of GET /v1/models are supported.",
  },
  insufficient_balance: {
    status: 402,
    type: "insufficient_quota",
    message: `Недостаточно средств на балансе GIPITI. Пополните баланс или оформите подписку: ${TOP_UP_URL} / Insufficient GIPITI balance. Top up or subscribe: ${TOP_UP_URL}`,
  },
  key_spend_limit_reached: {
    status: 402,
    type: "insufficient_quota",
    message: `Исчерпан месячный лимит расходов этого ключа. Он обновится 1-го числа по московскому времени; изменить лимит: ${API_KEYS_URL} / The monthly spend limit of this key is used up. It resets on the 1st of the month, Moscow time; change the limit: ${API_KEYS_URL}`,
  },
  model_not_found: {
    status: 404,
    type: "invalid_request_error",
    message: "Модель не найдена. / The model does not exist.",
  },
  request_too_large: {
    status: 413,
    type: "invalid_request_error",
    message:
      "Запрос слишком большой (максимум 4 МБ). / The request is too large (4 MB at most).",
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
  concurrency_limit_exceeded: {
    status: 429,
    type: "rate_limit_error",
    message:
      "Слишком много одновременных запросов. Дождитесь завершения текущих. / Too many concurrent requests. Wait for the running ones to finish.",
  },
  internal_error: {
    status: 500,
    type: "api_error",
    message: "Внутренняя ошибка сервера. / Internal server error.",
  },
  upstream_error: {
    status: 502,
    type: "api_error",
    message:
      "Ошибка при обращении к поставщику модели. / The model provider failed to answer.",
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
    param: string | null;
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
    message,
    param,
  }: {
    retryAfterSeconds?: number;
    extraHeaders?: Record<string, string>;
    /** A specific text for the code (validation details); never user data. */
    message?: string;
    /** The request field the error is about. */
    param?: string;
  } = {}
): Response => {
  const definition: PublicApiErrorDefinition = PUBLIC_API_ERRORS[code];
  const body: PublicApiErrorBody = {
    error: {
      message: message ?? definition.message,
      type: definition.type,
      code,
      param: param ?? null,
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
