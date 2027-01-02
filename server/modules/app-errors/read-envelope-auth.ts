import { gunzipSync } from "node:zlib";

import type { ErrorTrackerUpstream } from "@/server/modules/app-errors/read-upstream";

/** What a sender says about itself, besides the report. */
export type SenderAuth = {
  /** Whether the key it names, wherever it names one, is ours. */
  isOurs: boolean;
  /** The SDK's name and version, such as `sentry.cocoa/9.38.0`. */
  client: string | null;
};

const AUTH_HEADER = "x-sentry-auth";
const AUTH_SCHEME = /^sentry\s+/i;
const CLIENT_PATTERN = /^[\w.\-/]{1,64}$/;
/** An unpacked envelope larger than this is not read. */
const MAX_UNPACKED_BYTES = 8 * 1024 * 1024;

const readAuthHeader = (headers: Headers): Map<string, string> => {
  const value = headers.get(AUTH_HEADER)?.replace(AUTH_SCHEME, "") ?? "";

  return new Map(
    value.split(",").map((pair) => {
      const [name = "", ...rest] = pair.split("=");

      return [name.trim(), rest.join("=").trim()];
    })
  );
};

/**
 * Whether the `dsn` of the envelope's own header (its first line) names our
 * project and key. Its host is ours (`gipiti.ru`), so it is not compared.
 */
const isEnvelopeDsnOurs = (
  body: Uint8Array,
  contentEncoding: string | null,
  { projectId, publicKey }: ErrorTrackerUpstream
): boolean => {
  try {
    const bytes =
      contentEncoding === "gzip"
        ? gunzipSync(body, { maxOutputLength: MAX_UNPACKED_BYTES })
        : Buffer.from(body);
    const lineEnd = bytes.indexOf("\n");
    const firstLine = bytes.subarray(0, lineEnd < 0 ? bytes.length : lineEnd);
    const { dsn } = JSON.parse(firstLine.toString("utf8")) as { dsn?: string };
    const url = new URL(dsn ?? "");

    return url.username === publicKey && url.pathname.endsWith(`/${projectId}`);
  } catch {
    return false;
  }
};

/**
 * Who sent the envelope. The key comes in `X-Sentry-Auth` (the Android and iOS
 * SDKs), in `?sentry_key=` (the JavaScript one) or, with neither, only in the
 * envelope's header. A key in any of the two first places must be ours.
 */
export const readSenderAuth = (
  request: Request,
  body: Uint8Array,
  upstream: ErrorTrackerUpstream
): SenderAuth => {
  const header = readAuthHeader(request.headers);
  const query = new URL(request.url).searchParams;
  const keys = [header.get("sentry_key"), query.get("sentry_key")].filter(
    (key) => typeof key === "string"
  );
  const client = header.get("sentry_client") ?? query.get("sentry_client");

  return {
    isOurs:
      keys.length > 0
        ? keys.every((key) => key === upstream.publicKey)
        : isEnvelopeDsnOurs(
            body,
            request.headers.get("content-encoding"),
            upstream
          ),
    client: client && CLIENT_PATTERN.test(client) ? client : null,
  };
};
