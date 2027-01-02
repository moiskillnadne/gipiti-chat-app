/**
 * Passes an error report of the mobile app on to Sentry, which the app's phone
 * may not reach. Nothing about the visitor goes along (no cookie, address or
 * `Authorization`), and the envelope is never read into a log.
 */

import { getClientIp } from "@/server/http/client-ip";
import { fetchWithDeadline } from "@/server/http/fetch-with-deadline";
import { checkAppErrorsRateLimit } from "@/server/http/rate-limit";
import {
  isEnvelopeDsnOurs,
  readSenderAuth,
} from "@/server/modules/app-errors/read-envelope-auth";
import { readLimitedBody } from "@/server/modules/app-errors/read-limited-body";
import {
  type ErrorTrackerUpstream,
  readErrorTrackerUpstream,
} from "@/server/modules/app-errors/read-upstream";

/**
 * Of an envelope as sent, which the phones gzip. Far above a native crash with
 * all its threads, and under the platform's 4.5 MB.
 */
export const APP_ERROR_MAX_BYTES = 2 * 1024 * 1024;

export const BODY_READ_TIMEOUT_MS = 15_000;
const UPSTREAM_TIMEOUT_MS = 10_000;
const RATE_LIMITED_RETRY_SECONDS = 60;
/** What makes an SDK back off. */
const BACKOFF_HEADERS = ["retry-after", "x-sentry-rate-limits"];
const ENVELOPE_CONTENT_TYPE = "application/x-sentry-envelope";

const refuse = (status: number, headers?: Record<string, string>): Response =>
  new Response(null, { status, headers });

/** Made from scratch, so that only what Sentry needs leaves. */
const toUpstreamHeaders = (
  request: Request,
  { publicKey }: ErrorTrackerUpstream,
  client: string | null
): Record<string, string> => {
  const contentEncoding = request.headers.get("content-encoding");
  const auth = `Sentry sentry_version=7, sentry_key=${publicKey}`;

  return {
    "content-type":
      request.headers.get("content-type") ?? ENVELOPE_CONTENT_TYPE,
    ...(contentEncoding && { "content-encoding": contentEncoding }),
    "x-sentry-auth": client ? `${auth}, sentry_client=${client}` : auth,
  };
};

/** Sentry's status and back-off headers; its body is of no use to an SDK. */
const toAnswer = async (response: Response): Promise<Response> => {
  await response.body?.cancel();
  const headers = new Headers();
  for (const name of BACKOFF_HEADERS) {
    const value = response.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }

  return new Response(null, { status: response.status, headers });
};

export const relayErrorReport = async (
  request: Request,
  projectId: string
): Promise<Response> => {
  const upstream = readErrorTrackerUpstream();
  if (!upstream || projectId !== upstream.projectId) {
    return refuse(404);
  }

  const { success } = await checkAppErrorsRateLimit(
    getClientIp(request.headers)
  );
  if (!success) {
    return refuse(429, { "retry-after": String(RATE_LIMITED_RETRY_SECONDS) });
  }

  const { keys, client } = readSenderAuth(request);
  if (keys.some((key) => key !== upstream.publicKey)) {
    return refuse(403);
  }

  const read = await readLimitedBody(request, {
    maxBytes: APP_ERROR_MAX_BYTES,
    timeoutMs: BODY_READ_TIMEOUT_MS,
  });
  if (read.kind !== "read") {
    return refuse(read.kind === "too_large" ? 413 : 408);
  }
  const { body } = read;

  const isNamedInEnvelopeOnly = keys.length === 0;
  const contentEncoding = request.headers.get("content-encoding");
  if (
    isNamedInEnvelopeOnly &&
    !isEnvelopeDsnOurs(body, contentEncoding, upstream)
  ) {
    return refuse(403);
  }

  try {
    return await fetchWithDeadline({
      url: upstream.envelopeUrl,
      init: {
        method: "POST",
        headers: toUpstreamHeaders(request, upstream, client),
        body,
        redirect: "error",
      },
      operation: "error report relay",
      timeoutMs: UPSTREAM_TIMEOUT_MS,
      read: toAnswer,
    });
  } catch (error) {
    console.error(
      "[app-errors] the report was not passed on:",
      error instanceof Error ? error.name : "unknown error"
    );
    return refuse(502);
  }
};
