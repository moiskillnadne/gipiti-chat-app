import { cancelQuietly } from "@/server/modules/public-api/cancel-quietly";
import type { PublicApiErrorCode } from "@/server/modules/public-api/errors";

/** The most a request body may weigh: images travel inline as data URLs. */
export const MAX_REQUEST_BODY_BYTES = 4 * 1024 * 1024;

export type ReadRequestBodyResult =
  | { kind: "ok"; body: Record<string, unknown>; model: string }
  | { kind: "refused"; code: PublicApiErrorCode; message?: string };

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads the body as bytes with a hard cap. A declared `Content-Length` over
 * the cap is refused before anything is read; the cap is checked again while
 * reading because the header may be absent or wrong. Returns null when the
 * body is too large.
 */
const readCappedText = async (request: Request): Promise<string | null> => {
  const declaredLength = Number(request.headers.get("content-length"));
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_REQUEST_BODY_BYTES
  ) {
    await cancelQuietly(request.body);

    return null;
  }
  if (!request.body) {
    return "";
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    totalBytes += value.byteLength;
    if (totalBytes > MAX_REQUEST_BODY_BYTES) {
      await cancelQuietly(reader);

      return null;
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(bytes);
};

/**
 * The JSON object of a request and its `model`. Refusals carry the error code
 * of the public API's table; nothing of the body is put into a message.
 */
export const readRequestBody = async (
  request: Request
): Promise<ReadRequestBodyResult> => {
  const text = await readCappedText(request);
  if (text === null) {
    return { kind: "refused", code: "request_too_large" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: "refused", code: "invalid_json" };
  }

  if (!isJsonObject(parsed)) {
    return {
      kind: "refused",
      code: "invalid_request",
      message:
        "Тело запроса должно быть JSON-объектом. / The body must be a JSON object.",
    };
  }
  const { model } = parsed;
  if (typeof model !== "string" || model.trim() === "") {
    return {
      kind: "refused",
      code: "invalid_request",
      message: "Поле `model` обязательно. / The `model` field is required.",
    };
  }

  return { kind: "ok", body: parsed, model };
};
