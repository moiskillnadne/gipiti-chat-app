import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GatewayCredentialError,
  resolveGatewayCredential,
} from "@/server/integrations/ai-gateway/gateway-credential";

const CONTEXT_KEY = Symbol.for("@vercel/request-context");

const setRequestContext = (headers: Record<string, string> | undefined) => {
  (globalThis as Record<symbol, unknown>)[CONTEXT_KEY] = headers
    ? { get: () => ({ headers }) }
    : undefined;
};

describe("resolveGatewayCredential", () => {
  beforeEach(() => {
    vi.stubEnv("AI_GATEWAY_PUBLIC_API_KEY", "");
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    vi.stubEnv("VERCEL_OIDC_TOKEN", "");
    setRequestContext(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    setRequestContext(undefined);
  });

  it("prefers the dedicated public API key", async () => {
    // Arrange
    vi.stubEnv("AI_GATEWAY_PUBLIC_API_KEY", "public-key");
    vi.stubEnv("AI_GATEWAY_API_KEY", "general-key");

    // Act + Assert
    expect(await resolveGatewayCredential()).toEqual({
      token: "public-key",
      authMethod: "api-key",
    });
  });

  it("then the general gateway key", async () => {
    // Arrange
    vi.stubEnv("AI_GATEWAY_API_KEY", "general-key");

    // Act + Assert
    expect(await resolveGatewayCredential()).toEqual({
      token: "general-key",
      authMethod: "api-key",
    });
  });

  it("then the OIDC token of the environment", async () => {
    // Arrange
    vi.stubEnv("VERCEL_OIDC_TOKEN", "oidc-token");

    // Act + Assert
    expect(await resolveGatewayCredential()).toEqual({
      token: "oidc-token",
      authMethod: "oidc",
    });
  });

  it("then the OIDC token of the request context", async () => {
    // Arrange
    setRequestContext({ "x-vercel-oidc-token": "context-token" });

    // Act + Assert
    expect(await resolveGatewayCredential()).toEqual({
      token: "context-token",
      authMethod: "oidc",
    });
  });

  it("throws a typed error with no credential at all", async () => {
    // Act + Assert
    await expect(resolveGatewayCredential()).rejects.toBeInstanceOf(
      GatewayCredentialError
    );
  });
});
