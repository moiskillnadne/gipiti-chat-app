import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { journalContract } from "@/server/api/v1/journal/contract";
import { v1Router } from "@/server/api/v1/router";
import {
  checkJournalBrowserRateLimit,
  checkJournalRateLimit,
} from "@/server/http/rate-limit";
import { insertAnalyticsEvents } from "@/server/modules/analytics/queries/insert-analytics-events";
import { getCookieSessionUserId } from "@/server/modules/auth/cookie-session";

// The handler, the router, the middlewares, the schema and the catalogue check
// are real; the insert and the session are replaced.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/email/send-api-key-created", () => ({
  sendApiKeyCreatedEmail: vi.fn(),
}));
vi.mock("@/server/flags", () => ({ isSignupEnabled: vi.fn() }));
vi.mock("@/server/modules/auth/cookie-session", () => ({
  getCookieSessionUserId: vi.fn(),
}));
vi.mock("@/server/modules/auth/sessions", () => ({
  resolveBearerSession: vi.fn(),
}));
vi.mock("@/server/modules/auth/authenticate-credentials", () => ({
  authenticateCredentials: vi.fn(),
}));
vi.mock("@/server/modules/auth/change-password", () => ({
  changePassword: vi.fn(),
}));
vi.mock("@/server/modules/auth/register-user", () => ({
  registerUser: vi.fn(),
}));
vi.mock("@/server/modules/auth/request-password-reset", () => ({
  requestPasswordReset: vi.fn(),
}));
vi.mock("@/server/modules/auth/reset-password", () => ({
  resetPassword: vi.fn(),
}));
vi.mock("@/server/modules/auth/send-verification-code", () => ({
  sendVerificationCode: vi.fn(),
}));
vi.mock("@/server/modules/auth/verify-email-code", () => ({
  verifyEmailCode: vi.fn(),
}));
vi.mock("@/server/http/rate-limit", async (importActual) => ({
  ...(await importActual<typeof import("@/server/http/rate-limit")>()),
  checkJournalRateLimit: vi.fn(),
  checkJournalBrowserRateLimit: vi.fn(),
}));
vi.mock("@/server/modules/analytics/queries/insert-analytics-events", () => ({
  insertAnalyticsEvents: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const ANONYMOUS_ID = "9d1b3f0c-1b7e-4a52-8c0a-6e5d4c3b2a1d";
const EVENT_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const SESSION_ID = "7b2f1a75-3c8d-4e4f-8b9c-1d2e3f4a5b6c";
const BROWSER_UA = "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1";

const { POST } = createHandler(v1Router, { prefix: PREFIX });

const event = (overrides: Record<string, unknown> = {}) => ({
  id: EVENT_ID,
  name: "section_viewed",
  props: { page: "home", section: "hero" },
  context: {
    flags: { isVoiceInputEnabled: true },
    experiments: { new_landing: "new" },
    buildId: "abc",
    viewport: "mobile",
    utm: null,
    referrerHost: "ya.ru",
    entryPath: "/?secret=1",
    sequence: 4,
  },
  path: "/models?token=secret#x",
  sessionId: SESSION_ID,
  occurredAt: 10_000,
  ...overrides,
});

const send = (
  body: unknown,
  headers: Record<string, string> = {}
): Promise<Response> =>
  POST(
    new Request(`${ORIGIN}${PREFIX}/journal`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": BROWSER_UA,
        "sec-fetch-site": "same-origin",
        "x-vercel-ip-country": "DE",
        "x-forwarded-for": "203.0.113.7",
        cookie: `gipiti_aid=${ANONYMOUS_ID}`,
        ...headers,
      },
      body: JSON.stringify(body),
    })
  );

const storedRows = () => vi.mocked(insertAnalyticsEvents).mock.calls[0]?.[0];

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  vi.mocked(getCookieSessionUserId).mockResolvedValue(null);
  vi.mocked(checkJournalRateLimit).mockResolvedValue({ success: true });
  vi.mocked(checkJournalBrowserRateLimit).mockResolvedValue({ success: true });
});

describe("POST /journal", () => {
  it("stores an anonymous visitor's event without the query or the address", async () => {
    // Act
    const response = await send({ sentAt: 12_000, events: [event()] });

    // Assert
    expect(response.status).toBe(204);
    expect(storedRows()).toEqual([
      {
        id: EVENT_ID,
        name: "section_viewed",
        anonymousId: ANONYMOUS_ID,
        userId: null,
        sessionId: SESSION_ID,
        path: "/models",
        props: { page: "home", section: "hero" },
        context: {
          flags: { isVoiceInputEnabled: true },
          experiments: { new_landing: "new" },
          buildId: "abc",
          viewport: "mobile",
          utm: null,
          referrerHost: "ya.ru",
          entryPath: "/",
          sequence: 4,
          country: "DE",
        },
        createdAt: expect.any(Date),
      },
    ]);
    expect(JSON.stringify(storedRows())).not.toContain("203.0.113.7");
    expect(checkJournalRateLimit).toHaveBeenCalledWith("203.0.113.7");
  });

  it("takes the account from the session, never from the body", async () => {
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    await send({
      sentAt: 10_000,
      events: [event({ userId: ANONYMOUS_ID })],
      userId: ANONYMOUS_ID,
    });

    expect(storedRows()?.[0].userId).toBe(USER_ID);
  });

  it.each([
    ["an unknown event", event({ name: "secret_thing" })],
    ["a prototype name", event({ name: "toString", props: {} })],
    ["a bad prop", event({ props: { page: "home", section: "Нет" } })],
    ["a stray prop", event({ props: { page: "a", section: "b", email: "x" } })],
    ["a bad id", event({ id: "nope" })],
  ])("drops %s with one warning and still answers 204", async (_label, bad) => {
    const response = await send({ sentAt: 10_000, events: [bad, bad] });

    expect(response.status).toBe(204);
    expect(insertAnalyticsEvents).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("keeps the good events of a batch with a bad one, emptying a bad context field", async () => {
    await send({
      sentAt: 10_000,
      events: [
        event({ context: { viewport: "tv", referrerHost: "a.ru/path?q=1" } }),
        event({ name: "secret_thing" }),
      ],
    });

    expect(storedRows()).toHaveLength(1);
    expect(storedRows()?.[0].context).toMatchObject({
      viewport: null,
      referrerHost: null,
      flags: {},
    });
  });

  it("refuses more than 20 events", async () => {
    const events = Array.from({ length: 21 }, () => event());

    const response = await send({ sentAt: 10_000, events });

    expect(response.status).toBe(400);
    expect(insertAnalyticsEvents).not.toHaveBeenCalled();
  });

  it("refuses a body over 16 KB", async () => {
    const response = await send({
      sentAt: 10_000,
      events: [event({ padding: "x".repeat(17_000) })],
    });

    expect(response.status).toBe(413);
    expect(insertAnalyticsEvents).not.toHaveBeenCalled();
  });

  it.each([
    ["a bot", { "user-agent": "Mozilla/5.0 (compatible; YandexBot/3.0)" }],
    ["a headless browser", { "user-agent": "HeadlessChrome/130.0" }],
  ])("stores nothing from %s", async (_label, headers) => {
    const response = await send({ sentAt: 10_000, events: [event()] }, headers);

    expect(response.status).toBe(204);
    expect(insertAnalyticsEvents).not.toHaveBeenCalled();
  });

  it("stores nothing past the rate limit", async () => {
    vi.mocked(checkJournalRateLimit).mockResolvedValue({ success: false });

    const response = await send({ sentAt: 10_000, events: [event()] });

    expect(response.status).toBe(204);
    expect(insertAnalyticsEvents).not.toHaveBeenCalled();
  });

  it("drops a batch with neither the browser id nor a session", async () => {
    // Act
    const response = await send(
      { sentAt: 10_000, events: [event()] },
      { cookie: "gipiti_aid=junk" }
    );

    // Assert
    expect(response.status).toBe(204);
    expect(insertAnalyticsEvents).not.toHaveBeenCalled();
  });

  it("stores a signed-in batch that has no cookie", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    await send({ sentAt: 10_000, events: [event()] }, { cookie: "" });

    // Assert
    expect(storedRows()?.[0]).toMatchObject({
      userId: USER_ID,
      anonymousId: null,
    });
  });

  it("stores nothing past the limit of one browser", async () => {
    // Arrange
    vi.mocked(checkJournalBrowserRateLimit).mockResolvedValue({
      success: false,
    });

    // Act
    const response = await send({ sentAt: 10_000, events: [event()] });

    // Assert
    expect(response.status).toBe(204);
    expect(checkJournalBrowserRateLimit).toHaveBeenCalledWith(ANONYMOUS_ID);
    expect(insertAnalyticsEvents).not.toHaveBeenCalled();
  });

  it("masks invite codes and drops UTM values holding an address", async () => {
    // Act
    await send({
      sentAt: 10_000,
      events: [
        event({
          path: "/i/0123456789",
          context: {
            entryPath: "/i/0123456789/x",
            utm: { source: "a@b.ru", medium: "cpc", campaign: null },
          },
        }),
      ],
    });

    // Assert
    expect(storedRows()?.[0]).toMatchObject({
      path: "/i",
      context: {
        entryPath: "/i",
        utm: { source: null, medium: "cpc", campaign: null },
      },
    });
  });

  it("answers 204 when the insert fails", async () => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.mocked(insertAnalyticsEvents).mockRejectedValue(new Error("down"));

    const response = await send({ sentAt: 10_000, events: [event()] });

    expect(response.status).toBe(204);
  });

  it("refuses a signed-in request from another site", async () => {
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    const response = await send(
      { sentAt: 10_000, events: [event()] },
      { "sec-fetch-site": "cross-site" }
    );

    expect(response.status).toBe(403);
  });
});

describe("journal input schema", () => {
  it("refuses a longer list without reading its elements", async () => {
    const schema = journalContract.write["~orpc"].inputSchema;
    const events = Array.from({ length: 21 }, () => 0);

    const result = await schema?.["~standard"].validate({ sentAt: 1, events });

    expect(result?.issues).toHaveLength(1);
  });
});
