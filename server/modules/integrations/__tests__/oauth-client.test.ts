import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getIntegrationProvider } from "@/server/modules/integrations/catalog";
import {
  beginOAuthFlow,
  exchangeCode,
  OAuthRequestError,
} from "@/server/modules/integrations/oauth-client";

const SECRET_PATTERN = /code-123|secret|verifier/;
const METADATA = {
  issuer: "https://mcp.linear.app",
  authorization_endpoint: "https://mcp.linear.app/authorize",
  token_endpoint: "https://mcp.linear.app/token",
  registration_endpoint: "https://mcp.linear.app/register",
};

const answer = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://gipiti.test");
  vi.stubEnv("GOOGLE_MCP_CLIENT_ID", "google-client");
  vi.stubEnv("GOOGLE_MCP_CLIENT_SECRET", "google-secret");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("beginOAuthFlow", () => {
  it("sends a Google user to a consent that gives a refresh token", async () => {
    const { authorizationUrl, state, flow } = await beginOAuthFlow(
      getIntegrationProvider("gmail")
    );

    const url = new URL(authorizationUrl);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "google-client",
      redirect_uri: "https://gipiti.test/api/integrations/callback",
      access_type: "offline",
      prompt: "consent select_account",
      state,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256")
        .update(flow.codeVerifier)
        .digest("base64url"),
    });
    expect(authorizationUrl).not.toContain("google-secret");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("registers our client at Linear and names the server the token is for", async () => {
    fetchMock
      .mockResolvedValueOnce(answer(METADATA))
      .mockResolvedValueOnce(answer({ client_id: "registered" }, 201));

    const { authorizationUrl } = await beginOAuthFlow(
      getIntegrationProvider("linear")
    );

    const url = new URL(authorizationUrl);
    expect(url.searchParams.get("client_id")).toBe("registered");
    expect(url.searchParams.get("resource")).toBe("https://mcp.linear.app/mcp");
    const registration = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(registration.redirect_uris).toEqual([
      "https://gipiti.test/api/integrations/callback",
    ]);
  });

  it.each([
    "https://evil.example/token",
    "https://linear.app.evil.example/token",
    "https://evillinear.app/token",
    "http://mcp.linear.app/token",
    "https://user@mcp.linear.app/token",
  ])("refuses metadata that names %s", async (endpoint) => {
    fetchMock.mockResolvedValueOnce(
      answer({ ...METADATA, token_endpoint: endpoint })
    );

    await expect(
      beginOAuthFlow(getIntegrationProvider("linear"))
    ).rejects.toMatchObject({ code: "invalid_answer" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe.each([
  {
    id: "yougile",
    metadataUrl:
      "https://ru.yougile.com/.well-known/oauth-authorization-server",
    metadata: {
      issuer: "https://ru.yougile.com",
      authorization_endpoint: "https://ru.yougile.com/oauth/authorize",
      token_endpoint: "https://ru.yougile.com/oauth/token",
      registration_endpoint: "https://ru.yougile.com/oauth/register",
    },
    scope: "read-write",
    resource: "https://ru.yougile.com/data/ai/mcp",
    foreignEndpoint: "https://yougile.com.evil.example/token",
  },
  {
    id: "kaiten",
    metadataUrl:
      "https://mcp.kaiten.ru/.well-known/oauth-authorization-server/auth",
    metadata: {
      issuer: "https://mcp.kaiten.ru/auth",
      authorization_endpoint: "https://mcp.kaiten.ru/auth/authorize",
      token_endpoint: "https://mcp.kaiten.ru/auth/token",
      registration_endpoint: "https://mcp.kaiten.ru/auth/register",
    },
    scope: "mcp:read mcp:write",
    resource: "https://mcp.kaiten.ru/mcp",
    foreignEndpoint: "https://evilkaiten.ru/token",
  },
  {
    id: "planfix",
    metadataUrl:
      "https://auth.planfix.ru/.well-known/oauth-authorization-server",
    metadata: {
      issuer: "https://auth.planfix.ru",
      authorization_endpoint: "https://auth.planfix.ru/oauth2/authorize",
      token_endpoint: "https://auth.planfix.ru/oauth2/token",
      registration_endpoint: "https://auth.planfix.ru/oauth2/register",
    },
    scope: [
      "contact_readonly contact_add contact_update",
      "task_readonly task_add task_update",
      "project_readonly project_add project_update",
      "user_readonly comment_readonly comment_add comment_update",
      "datatag_readonly file_readonly directory_readonly report_readonly",
      "object_readonly planner_readonly userinfo",
    ].join(" "),
    resource: "https://mcp.planfix.ru/mcp",
    foreignEndpoint: "http://auth.planfix.ru/oauth2/token",
  },
] as const)(
  "beginOAuthFlow for $id",
  ({ id, metadataUrl, metadata, scope, resource, foreignEndpoint }) => {
    it("registers our client and asks consent with PKCE for its server", async () => {
      fetchMock
        .mockResolvedValueOnce(answer(metadata))
        .mockResolvedValueOnce(answer({ client_id: "registered" }, 201));

      const { authorizationUrl, state, flow } = await beginOAuthFlow(
        getIntegrationProvider(id)
      );

      const url = new URL(authorizationUrl);
      expect(`${url.origin}${url.pathname}`).toBe(
        metadata.authorization_endpoint
      );
      expect(Object.fromEntries(url.searchParams)).toEqual({
        response_type: "code",
        client_id: "registered",
        redirect_uri: "https://gipiti.test/api/integrations/callback",
        scope,
        state,
        resource,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(flow.codeVerifier)
          .digest("base64url"),
      });
      expect(fetchMock.mock.calls[0]?.[0]).toBe(metadataUrl);
      expect(fetchMock.mock.calls[1]?.[0]).toBe(metadata.registration_endpoint);
    });

    it("refuses metadata that names a foreign endpoint", async () => {
      fetchMock.mockResolvedValueOnce(
        answer({ ...metadata, token_endpoint: foreignEndpoint })
      );

      await expect(
        beginOAuthFlow(getIntegrationProvider(id))
      ).rejects.toMatchObject({ code: "invalid_answer" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  }
);

describe("exchangeCode", () => {
  const flow = {
    codeVerifier: "verifier",
    client: { clientId: "id", clientSecret: "secret" },
    server: {
      issuer: "https://accounts.google.com",
      authorizationEndpoint: "https://accounts.google.com/auth",
      tokenEndpoint: "https://oauth2.googleapis.com/token",
    },
  };

  it("reads the account's email from the id token", async () => {
    const claims = Buffer.from(
      JSON.stringify({ email: "me@example.test" })
    ).toString("base64url");
    fetchMock.mockResolvedValueOnce(
      answer({
        access_token: "access",
        refresh_token: "refresh",
        expires_in: 3600,
        scope: "a b",
        id_token: `header.${claims}.signature`,
      })
    );

    const tokens = await exchangeCode(
      getIntegrationProvider("gmail"),
      flow,
      "code"
    );

    expect(tokens).toMatchObject({
      accessToken: "access",
      refreshToken: "refresh",
      grantedScopes: ["a", "b"],
      accountLabel: "me@example.test",
    });
  });

  it("never puts the server's words or our secrets into an error", async () => {
    fetchMock.mockResolvedValueOnce(
      answer({ error: "invalid_grant", error_description: "code-123" }, 400)
    );

    const failure = await exchangeCode(
      getIntegrationProvider("gmail"),
      flow,
      "code-123"
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(OAuthRequestError);
    expect(failure).toMatchObject({ code: "grant_rejected" });
    expect(String(failure)).not.toMatch(SECRET_PATTERN);
  });
});

describe("null in an answer", () => {
  const flow = {
    codeVerifier: "verifier",
    client: { clientId: "id" },
    server: {
      issuer: "https://mcp.linear.app",
      authorizationEndpoint: "https://mcp.linear.app/authorize",
      tokenEndpoint: "https://mcp.linear.app/token",
    },
  };

  it("is an absent revocation endpoint in the metadata", async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ ...METADATA, revocation_endpoint: null }))
      .mockResolvedValueOnce(answer({ client_id: "registered" }, 201));

    const started = await beginOAuthFlow(getIntegrationProvider("linear"));

    expect(started.flow.server.revocationEndpoint).toBeUndefined();
  });

  it("is an absent secret in the registration", async () => {
    fetchMock
      .mockResolvedValueOnce(answer(METADATA))
      .mockResolvedValueOnce(
        answer({ client_id: "registered", client_secret: null }, 201)
      );

    const started = await beginOAuthFlow(getIntegrationProvider("linear"));

    expect(started.flow.client).toEqual({ clientId: "registered" });
  });

  it("is an absent value in the tokens", async () => {
    fetchMock.mockResolvedValueOnce(
      answer({
        access_token: "access",
        refresh_token: null,
        expires_in: null,
        scope: null,
        id_token: null,
      })
    );

    const tokens = await exchangeCode(
      getIntegrationProvider("linear"),
      flow,
      "code"
    );

    expect(tokens).toEqual({
      accessToken: "access",
      refreshToken: undefined,
      expiresAt: null,
      grantedScopes: null,
      accountLabel: null,
    });
  });

  it.each([0, -1, "0"])(
    "states no expiry with expires_in %j",
    async (value) => {
      fetchMock.mockResolvedValueOnce(
        answer({ access_token: "access", expires_in: value })
      );

      const tokens = await exchangeCode(
        getIntegrationProvider("linear"),
        flow,
        "code"
      );

      expect(tokens.expiresAt).toBeNull();
    }
  );
});

describe("what a failure keeps of the answer", () => {
  it("names the step, the status and the short error identifier", async () => {
    fetchMock.mockResolvedValueOnce(answer(METADATA)).mockResolvedValueOnce(
      answer(
        {
          error: "invalid_redirect_uri",
          error_description: "secret description",
        },
        400
      )
    );

    const failure = await beginOAuthFlow(
      getIntegrationProvider("linear")
    ).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      step: "registration",
      status: 400,
      oauthError: "invalid_redirect_uri",
    });
    expect(JSON.stringify(failure)).not.toContain("secret description");
    expect(String(failure)).not.toContain("secret description");
  });

  it.each(["Secret-Token-123", "a secret sentence", "x".repeat(65)])(
    "drops an error value that is no identifier: %s",
    async (value) => {
      fetchMock.mockResolvedValueOnce(answer({ error: value }, 500));

      const failure = await beginOAuthFlow(
        getIntegrationProvider("linear")
      ).catch((error: unknown) => error);

      expect(failure).toMatchObject({ step: "metadata", status: 500 });
      expect((failure as OAuthRequestError).oauthError).toBeUndefined();
      expect(JSON.stringify(failure)).not.toContain(value);
    }
  );
});
