import { inspect } from "node:util";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { checkIntegrationRequestRateLimit } from "@/server/http/rate-limit";
import { readEnabledIntegrations } from "@/server/http/read-enabled-integrations";
import { getCookieSessionUserId } from "@/server/modules/auth/cookie-session";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import type { IntegrationProviderId } from "@/server/modules/integrations/catalog";
import { decideIntegrationAction } from "@/server/modules/integrations/decide-action";
import { disconnectIntegration } from "@/server/modules/integrations/disconnect-integration";
import { getActionOfUser } from "@/server/modules/integrations/queries/actions";
import { addIntegrationRequest } from "@/server/modules/integrations/queries/requests";
import { startConnection } from "@/server/modules/integrations/start-connection";
import { isFreeUserById } from "@/server/modules/subscription/is-free-user";

// The handler, the router, the list and access services, the schemas and the
// mappers are real. The flags, the database and the services are replaced.

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/flags", () => ({ isSignupEnabled: vi.fn() }));
vi.mock("@/server/modules/email/send-api-key-created", () => ({
  sendApiKeyCreatedEmail: vi.fn(),
}));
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
vi.mock("@/server/http/read-enabled-integrations", () => ({
  readEnabledIntegrations: vi.fn(),
}));
vi.mock("@/server/http/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/http/rate-limit")>()),
  checkIntegrationConnectRateLimit: vi.fn(async () => ({ success: true })),
  checkIntegrationRequestRateLimit: vi.fn(async () => ({ success: true })),
}));
vi.mock("@/server/modules/subscription/is-free-user", () => ({
  isFreeUserById: vi.fn(async () => false),
}));
vi.mock("@/server/modules/integrations/integration-config", () => ({
  isProviderConfigured: () => true,
}));
vi.mock("@/server/modules/integrations/queries/connections", () => ({
  listConnectionsOfUser: vi.fn(async () => []),
}));
vi.mock("@/server/modules/integrations/queries/actions", () => ({
  getActionOfUser: vi.fn(),
}));
vi.mock("@/server/modules/integrations/queries/requests", () => ({
  addIntegrationRequest: vi.fn(),
}));
vi.mock("@/server/modules/integrations/decide-action", () => ({
  decideIntegrationAction: vi.fn(),
  InvalidChoiceError: class extends Error {},
}));
vi.mock("@/server/modules/integrations/disconnect-integration", () => ({
  disconnectIntegration: vi.fn(),
}));
vi.mock("@/server/modules/integrations/start-connection", () => ({
  startConnection: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const ACTION_ID = "0d9f2a1c-8b7e-4c5d-a1b2-c3d4e5f60718";
const CHAT_ID = "1e2d3c4b-5a69-4788-9675-a4b3c2d1e0f9";
const ACCESS_TOKEN = "header.payload.signature";

const ACTION = {
  id: ACTION_ID,
  userId: USER_ID,
  chatId: CHAT_ID,
  connectionId: null,
  provider: "gmail" as const,
  toolName: "send_message",
  toolArguments: { to: "someone@example.com" },
  targetLabels: null,
  status: "pending" as const,
  servicePrompt: null,
  resultSummary: null,
  createdAt: new Date("2026-03-04T05:06:07.123Z"),
  decidedAt: null,
  finishedAt: null,
  expiresAt: new Date("2999-01-01T00:00:00.000Z"),
};

const handlers = createHandler(v1Router, { prefix: PREFIX });

const call = (
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: unknown
): Promise<Response> =>
  handlers[method](
    new Request(`${ORIGIN}${PREFIX}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${ACCESS_TOKEN}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );

const enable = (...providers: IntegrationProviderId[]): void => {
  vi.mocked(readEnabledIntegrations).mockResolvedValue(new Set(providers));
};

const authorize = (provider: string): Promise<Response> =>
  call("POST", `/me/integrations/${provider}/authorization`);

const decide = (decision: "approve" | "deny"): Promise<Response> =>
  call("POST", `/me/integration-actions/${ACTION_ID}/decision`, { decision });

const requestService = (serviceName: string): Promise<Response> =>
  call("POST", "/me/integration-requests", { serviceName });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCookieSessionUserId).mockResolvedValue(null);
  vi.mocked(resolveBearerSession).mockResolvedValue({
    userId: USER_ID,
    sessionId: "session",
  });
  vi.mocked(getActionOfUser).mockResolvedValue(ACTION);
  vi.mocked(decideIntegrationAction).mockResolvedValue(ACTION);
  vi.mocked(startConnection).mockResolvedValue({
    kind: "started",
    authorizationUrl: "https://service.test/consent",
  });
  enable("linear");
});

describe("GET /me/integrations", () => {
  it("lists only the services switched on for the caller", async () => {
    const response = await call("GET", "/me/integrations");

    const body = await response.json();
    expect(body.access).toEqual({ state: "available" });
    expect(
      body.items.map((item: { provider: string }) => item.provider)
    ).toEqual(["linear"]);
  });

  it("answers disabled with no items when nothing is enabled", async () => {
    enable();

    const response = await call("GET", "/me/integrations");

    expect(await response.json()).toEqual({
      items: [],
      access: { state: "disabled" },
    });
  });
});

describe("POST /me/integrations/{provider}/authorization", () => {
  it("answers 403 when nothing is enabled", async () => {
    enable();

    const response = await authorize("linear");

    expect(response.status).toBe(403);
    expect((await response.json()).data).toEqual({
      reason: "integrations_unavailable",
    });
  });

  it("answers 404 for a switched-off service while another is on", async () => {
    const response = await authorize("gmail");

    expect(response.status).toBe(404);
    expect(startConnection).not.toHaveBeenCalled();
  });

  it("starts a connection of a switched-on service", async () => {
    const response = await authorize("linear");

    expect(response.status).toBe(200);
    expect(startConnection).toHaveBeenCalledWith(USER_ID, "linear");
  });
});

describe("POST /me/integration-actions/{actionId}/decision", () => {
  it("refuses to approve a change of a switched-off service", async () => {
    const response = await decide("approve");

    expect(response.status).toBe(403);
    expect((await response.json()).data).toEqual({
      reason: "integrations_unavailable",
    });
    expect(decideIntegrationAction).not.toHaveBeenCalled();
  });

  it("declines a change of a switched-off service", async () => {
    enable();

    const response = await decide("deny");

    expect(response.status).toBe(200);
    expect(decideIntegrationAction).toHaveBeenCalledWith(
      expect.objectContaining({ decision: "deny" })
    );
  });

  it("approves a change of a switched-on service", async () => {
    enable("gmail");

    const response = await decide("approve");

    expect(response.status).toBe(200);
    expect(decideIntegrationAction).toHaveBeenCalledWith(
      expect.objectContaining({ decision: "approve" })
    );
  });

  it("answers 404 for an approval of a missing action", async () => {
    vi.mocked(getActionOfUser).mockResolvedValue(null);

    const response = await decide("approve");

    expect(response.status).toBe(404);
  });
});

describe("DELETE /me/integrations/{provider}", () => {
  it("disconnects a switched-off service", async () => {
    const response = await call("DELETE", "/me/integrations/gmail");

    expect(response.status).toBe(204);
    expect(disconnectIntegration).toHaveBeenCalledWith(USER_ID, "gmail");
  });
});

describe("POST /me/integration-requests", () => {
  it("records the cleaned name and answers 204", async () => {
    const response = await requestService("  amo \n CRM ");

    expect(response.status).toBe(204);
    expect(addIntegrationRequest).toHaveBeenCalledWith(USER_ID, "amo CRM");
  });

  it("takes a request of an account that has not paid", async () => {
    vi.mocked(isFreeUserById).mockResolvedValueOnce(true);

    const response = await requestService("amoCRM");

    expect(response.status).toBe(204);
    expect(addIntegrationRequest).toHaveBeenCalled();
  });

  it("answers 400 for a name with no letter or digit", async () => {
    const response = await requestService(" ?! ");

    expect(response.status).toBe(400);
    expect(addIntegrationRequest).not.toHaveBeenCalled();
  });

  it("answers 403 when nothing is enabled", async () => {
    enable();

    const response = await requestService("amoCRM");

    expect(response.status).toBe(403);
    expect((await response.json()).data).toEqual({
      reason: "integrations_unavailable",
    });
    expect(addIntegrationRequest).not.toHaveBeenCalled();
  });

  it("answers 500 to a failed write and logs no typed name", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => null);
    vi.mocked(addIntegrationRequest).mockRejectedValueOnce(
      new Error("Failed query: insert, params: Secret CRM")
    );

    const response = await requestService("Secret CRM");

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("Secret CRM");
    expect(log).toHaveBeenCalled();
    expect(inspect(log.mock.calls, { depth: 8 })).not.toContain("Secret CRM");
    log.mockRestore();
  });

  it("answers 429 past the daily limit", async () => {
    vi.mocked(checkIntegrationRequestRateLimit).mockResolvedValueOnce({
      success: false,
    });

    const response = await requestService("amoCRM");

    expect(response.status).toBe(429);
    expect(addIntegrationRequest).not.toHaveBeenCalled();
  });
});
