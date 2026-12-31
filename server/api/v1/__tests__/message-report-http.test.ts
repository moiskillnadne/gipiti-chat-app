import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { reportMessage } from "@/server/modules/message-reports/report-message";

// The handler, the router, the middlewares and the schemas are real.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/integrations/resend/client", () => ({
  resend: {},
  emailConfig: {},
  resendWebhookSecret: undefined,
  RESEND_TIMEOUT_MS: 0,
}));
vi.mock("@/server/flags", () => ({ isSignupEnabled: vi.fn() }));
vi.mock("@/server/modules/auth/cookie-session", () => ({
  getCookieSessionUserId: vi.fn(),
}));
vi.mock("@/server/modules/auth/sessions", () => ({
  resolveBearerSession: vi.fn(),
}));
vi.mock("@/server/modules/message-reports/report-message", () => ({
  reportMessage: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const CHAT_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const MESSAGE_ID = "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f";

const handlers = createHandler(v1Router, { prefix: "/api/v1" });

const send = (body: unknown): Promise<Response> =>
  handlers.POST(
    new Request(
      `https://gipiti.test/api/v1/chats/${CHAT_ID}/messages/${MESSAGE_ID}/report`,
      {
        method: "POST",
        headers: {
          authorization: "Bearer header.payload.signature",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }
    )
  );

describe("POST /chats/{chatId}/messages/{messageId}/report", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveBearerSession).mockResolvedValue({
      userId: USER_ID,
      sessionId: "9d1b3f0c-1b7e-4a52-8c0a-6e5d4c3b2a1d",
    });
    vi.mocked(reportMessage).mockResolvedValue({ status: "reported" });
  });

  it("answers 204 and passes the trimmed comment on", async () => {
    // Act
    const response = await send({ reason: "self_harm", comment: "  why  " });

    // Assert
    expect(response.status).toBe(204);
    expect(reportMessage).toHaveBeenCalledWith({
      userId: USER_ID,
      chatId: CHAT_ID,
      messageId: MESSAGE_ID,
      reason: "self_harm",
      comment: "why",
    });
  });

  it.each([
    ["an unknown reason", { reason: "spam" }],
    ["no reason", {}],
    [
      "a comment over 1000 characters",
      { reason: "other", comment: "a".repeat(1001) },
    ],
    ["a NUL in the comment", { reason: "other", comment: "a\u0000b" }],
  ])("answers 400 to %s", async (_case, body) => {
    // Act
    const response = await send(body);

    // Assert
    expect(response.status).toBe(400);
    expect(reportMessage).not.toHaveBeenCalled();
  });

  it.each([
    ["message_not_found", 404],
    ["rate_limited", 429],
  ] as const)("answers %s with %i", async (status, httpStatus) => {
    // Arrange
    vi.mocked(reportMessage).mockResolvedValue({ status });

    // Act
    const response = await send({ reason: "other" });

    // Assert
    expect(response.status).toBe(httpStatus);
  });
});
