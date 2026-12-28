import { MCPClientError } from "@ai-sdk/mcp";
import { describe, expect, it } from "vitest";

import { IntegrationError } from "@/server/modules/integrations/integration-error";
import { isServiceFailure } from "@/server/modules/integrations/is-service-failure";
import { OAuthRequestError } from "@/server/modules/integrations/oauth-client";
import { SealedSecretError } from "@/server/modules/integrations/sealed-secret";

const mcp = (numbers: {
  statusCode?: number;
  code?: number;
  message?: string;
  cause?: unknown;
}): MCPClientError => new MCPClientError({ message: "failed", ...numbers });

const oauth = (
  code: ConstructorParameters<typeof OAuthRequestError>[0],
  oauthError?: string
): OAuthRequestError => new OAuthRequestError(code, "failed", { oauthError });

const refreshFailed = (cause: unknown): IntegrationError =>
  new IntegrationError("unavailable", { cause });

const timeout = new DOMException("took too long", "TimeoutError");
const databaseError = new Error("Failed query", {
  cause: Object.assign(new Error("deadlock"), { code: "40P01" }),
});

describe("isServiceFailure", () => {
  it.each([
    ["a timeout", timeout],
    ["an aborted request that timed out", mcp({ cause: timeout })],
    ["HTTP 500", mcp({ statusCode: 500 })],
    ["HTTP 503 with a JSON-RPC body", mcp({ statusCode: 503, code: -32_602 })],
    ["a failed fetch", new TypeError("fetch failed")],
    ["a lost answer", new TypeError("terminated")],
    ["an answer the client cannot read", mcp({})],
    ["JSON-RPC internal error", mcp({ code: -32_603 })],
    [
      "a stream that ended early",
      mcp({ code: -32_000, message: "MCP HTTP Transport Error: SSE ended" }),
    ],
    ["no OAuth server", refreshFailed(oauth("server_unavailable"))],
    ["an unreadable OAuth answer", oauth("invalid_answer")],
    [
      "Google's refused client",
      refreshFailed(oauth("server_unavailable", "invalid_client")),
    ],
  ])("counts %s", (_case, error) => {
    expect(isServiceFailure(error)).toBe(true);
  });

  it.each([
    ["a database error", databaseError],
    ["a database error during a refresh", refreshFailed(databaseError)],
    ["a sealed secret that does not open", new SealedSecretError("bad key")],
    ["a fault of our code", new TypeError("x is not a function")],
    ["a wait for another refresh", new IntegrationError("unavailable")],
    ["JSON-RPC invalid request", mcp({ code: -32_600 })],
    ["JSON-RPC method not found", mcp({ code: -32_601 })],
    ["JSON-RPC invalid params", mcp({ code: -32_602 })],
    ["JSON-RPC parse error", mcp({ code: -32_700 })],
    ["JSON-RPC of another kind", mcp({ code: -32_000 })],
    ["HTTP 400", mcp({ statusCode: 400 })],
    ["HTTP 401", mcp({ statusCode: 401 })],
    ["HTTP 403", mcp({ statusCode: 403 })],
    ["HTTP 429", mcp({ statusCode: 429 })],
    ["a rejected grant", oauth("grant_rejected")],
    ["a missing configuration", oauth("not_configured")],
    [
      "an ended access",
      new IntegrationError("needs_reauth", {
        cause: oauth("server_unavailable", "invalid_client"),
      }),
    ],
  ])("does not count %s", (_case, error) => {
    expect(isServiceFailure(error)).toBe(false);
  });
});
