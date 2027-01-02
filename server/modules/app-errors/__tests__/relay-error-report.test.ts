import { gzipSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkAppErrorsRateLimit } from "@/server/http/rate-limit";
import { parseDsn } from "@/server/modules/app-errors/read-upstream";
import {
  APP_ERROR_MAX_BYTES,
  BODY_READ_TIMEOUT_MS,
  relayErrorReport,
} from "@/server/modules/app-errors/relay-error-report";

vi.mock("@/server/http/rate-limit", () => ({
  checkAppErrorsRateLimit: vi.fn(),
}));

const KEY = "0123456789abcdef0123456789abcdef";
const OTHER_KEY = "f".repeat(32);
const PROJECT = "4500000000000001";
const DSN = `https://${KEY}@o1.ingest.de.sentry.io/${PROJECT}`;
const APP_DSN = `https://${KEY}@gipiti.ru/api/v1/app-errors/${PROJECT}`;
const URL_BASE = `https://gipiti.test/api/v1/app-errors/api/${PROJECT}/envelope/`;
const ENVELOPE = `{"event_id":"a","dsn":"${APP_DSN}"}\n{"type":"event"}\n{}\n`;

const fetchMock = vi.fn<typeof fetch>();

const report = (
  headers: Record<string, string> = {
    "x-sentry-auth": `Sentry sentry_version=7,sentry_client=sentry.java.android/8.69.1,sentry_key=${KEY}`,
  },
  body: BodyInit = ENVELOPE,
  query = ""
): Request =>
  new Request(`${URL_BASE}${query}`, { method: "POST", headers, body });

const sent = () => {
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  return { url, headers: init?.headers, body: init?.body as Uint8Array };
};

beforeEach(() => {
  vi.stubEnv("APP_ERRORS_SENTRY_DSN", DSN);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockResolvedValue(new Response('{"id":"a"}'));
  vi.mocked(checkAppErrorsRateLimit).mockResolvedValue({ success: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("relayErrorReport", () => {
  it("passes a gzipped envelope on, byte for byte, with nothing of the visitor", async () => {
    // Arrange
    const packed = new Uint8Array(gzipSync(ENVELOPE));
    const request = report(
      {
        "content-type": "application/x-sentry-envelope",
        "content-encoding": "gzip",
        "x-sentry-auth": `Sentry sentry_version=7,sentry_client=sentry.cocoa/9.38.0,sentry_key=${KEY},sentry_secret=s`,
        cookie: "gipiti_aid=1",
        authorization: "Bearer token",
        "x-forwarded-for": "203.0.113.7",
        "user-agent": "someone",
      },
      packed
    );

    // Act
    const response = await relayErrorReport(request, PROJECT);

    // Assert
    expect(response.status).toBe(200);
    expect(sent().url).toBe(
      `https://o1.ingest.de.sentry.io/api/${PROJECT}/envelope/`
    );
    expect(sent().headers).toEqual({
      "content-type": "application/x-sentry-envelope",
      "content-encoding": "gzip",
      "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${KEY}, sentry_client=sentry.cocoa/9.38.0`,
    });
    expect(Buffer.from(sent().body).equals(Buffer.from(packed))).toBe(true);
    expect(checkAppErrorsRateLimit).toHaveBeenCalledWith("203.0.113.7");
  });

  it("takes the key from the query, as the JavaScript SDK sends it", async () => {
    const request = report({}, ENVELOPE, `?sentry_version=7&sentry_key=${KEY}`);

    const response = await relayErrorReport(request, PROJECT);

    expect(response.status).toBe(200);
  });

  it.each([
    ["plain", {}, ENVELOPE],
    [
      "gzipped",
      { "content-encoding": "gzip" },
      new Uint8Array(gzipSync(ENVELOPE)),
    ],
  ])(
    "takes the key from a %s envelope's header",
    async (_label, headers, body) => {
      const response = await relayErrorReport(report(headers, body), PROJECT);

      expect(response.status).toBe(200);
    }
  );

  it.each([
    [
      "another key in the header",
      report({ "x-sentry-auth": `Sentry sentry_key=${OTHER_KEY}` }),
    ],
    [
      "another key in the query",
      report({}, ENVELOPE, `?sentry_key=${OTHER_KEY}`),
    ],
    ["another key in the envelope", report({}, ENVELOPE.replace(KEY, "x"))],
    ["no key at all", report({}, "{}\n")],
    ["not an envelope", report({ "content-encoding": "gzip" }, "nonsense")],
  ])("refuses %s", async (_label, request) => {
    const response = await relayErrorReport(request, PROJECT);

    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 404 for another project", async () => {
    const response = await relayErrorReport(report(), "4500000000000002");

    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["", "not a url", "https://k@evil.example/1"])(
    "answers 404 when the variable is %j",
    async (dsn) => {
      vi.stubEnv("APP_ERRORS_SENTRY_DSN", dsn);
      vi.spyOn(console, "warn").mockReturnValue(undefined);

      const response = await relayErrorReport(report(), PROJECT);

      expect(response.status).toBe(404);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it("refuses a body over the limit, declared or not", async () => {
    const large = new Uint8Array(APP_ERROR_MAX_BYTES + 1);

    const response = await relayErrorReport(report(undefined, large), PROJECT);

    expect(response.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a wrong key before it reads the body", async () => {
    const request = report({
      "x-sentry-auth": `Sentry sentry_key=${OTHER_KEY}`,
    });

    await relayErrorReport(request, PROJECT);

    expect(request.bodyUsed).toBe(false);
  });

  it("gives up on a body that does not arrive", async () => {
    vi.useFakeTimers();
    const request = new Request(URL_BASE, {
      method: "POST",
      headers: { "x-sentry-auth": `Sentry sentry_key=${KEY}` },
      body: new ReadableStream(),
      duplex: "half",
    } as RequestInit);

    const answer = relayErrorReport(request, PROJECT);
    await vi.advanceTimersByTimeAsync(BODY_READ_TIMEOUT_MS);

    expect((await answer).status).toBe(408);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("tells the SDK to wait past the rate limit", async () => {
    vi.mocked(checkAppErrorsRateLimit).mockResolvedValue({ success: false });

    const response = await relayErrorReport(report(), PROJECT);

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes back Sentry's status and back-off headers only", async () => {
    fetchMock.mockResolvedValue(
      new Response("slow down", {
        status: 429,
        headers: {
          "retry-after": "17",
          "x-sentry-rate-limits": "17:error:organization",
          "set-cookie": "a=1",
        },
      })
    );

    const response = await relayErrorReport(report(), PROJECT);

    expect(response.status).toBe(429);
    expect(Object.fromEntries(response.headers)).toEqual({
      "retry-after": "17",
      "x-sentry-rate-limits": "17:error:organization",
    });
  });

  it("answers 502 when Sentry cannot be reached, logging no envelope", async () => {
    const error = vi.spyOn(console, "error").mockReturnValue(undefined);
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    const response = await relayErrorReport(report(), PROJECT);

    expect(response.status).toBe(502);
    expect(error).toHaveBeenCalledWith(
      "[app-errors] the report was not passed on:",
      "TypeError"
    );
  });
});

describe("parseDsn", () => {
  it.each(["de.", "us.", ""])("accepts the %singest host", (region) => {
    const upstream = parseDsn(
      `https://${KEY}@o1.ingest.${region}sentry.io/${PROJECT}`
    );

    expect(upstream?.projectId).toBe(PROJECT);
  });

  it.each([
    ["another host", `https://${KEY}@gipiti.ru/${PROJECT}`],
    ["a look-alike", `https://${KEY}@o1.ingest.de.sentry.io.evil.ru/1`],
    ["plain http", `http://${KEY}@o1.ingest.sentry.io/1`],
    ["a port", `https://${KEY}@o1.ingest.sentry.io:8443/1`],
    ["no key", "https://o1.ingest.sentry.io/1"],
    ["no project", `https://${KEY}@o1.ingest.sentry.io/`],
    ["a path", `https://${KEY}@o1.ingest.sentry.io/a/1`],
  ])("refuses %s", (_label, dsn) => {
    expect(parseDsn(dsn)).toBeNull();
  });
});
