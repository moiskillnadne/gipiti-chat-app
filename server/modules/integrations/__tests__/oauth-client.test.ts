import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
  isOAuthProvider,
  type OAuthProvider,
} from "@/server/modules/integrations/catalog";
import {
  beginOAuthFlow,
  exchangeCode,
  OAuthRequestError,
  refreshTokens,
} from "@/server/modules/integrations/oauth-client";

const SECRET_PATTERN = /code-123|secret|verifier/;
/** `token_endpoint_auth_methods_supported` of each server, read on 2026-12-28. */
const AUTH_METHODS = {
  linear: ["client_secret_basic", "client_secret_post", "none"],
  yougile: ["none"],
  kaiten: ["none"],
  planfix: ["none", "client_secret_post", "client_secret_basic"],
  bitrix24: ["client_secret_post"],
};
const BITRIX24_METADATA = {
  issuer: "https://mcp.bitrix24.tech",
  authorization_endpoint: "https://mcp.bitrix24.tech/oauth/authorize",
  token_endpoint: "https://mcp.bitrix24.tech/oauth/token",
  registration_endpoint: "https://mcp.bitrix24.tech/oauth/register",
  token_endpoint_auth_methods_supported: AUTH_METHODS.bitrix24,
};
const METADATA = {
  issuer: "https://mcp.linear.app",
  authorization_endpoint: "https://mcp.linear.app/authorize",
  token_endpoint: "https://mcp.linear.app/token",
  registration_endpoint: "https://mcp.linear.app/register",
  revocation_endpoint: "https://mcp.linear.app/revoke",
  token_endpoint_auth_methods_supported: AUTH_METHODS.linear,
};

const getOAuthProvider = (id: IntegrationProviderId): OAuthProvider => {
  const provider = getIntegrationProvider(id);
  if (!isOAuthProvider(provider)) {
    throw new Error(`${id} has no consent screen`);
  }
  return provider;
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
      getOAuthProvider("gmail")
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
    expect(url.searchParams.has("resource")).toBe(false);
    expect(authorizationUrl).not.toContain("google-secret");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("registers our client at Linear and names the server the token is for", async () => {
    fetchMock
      .mockResolvedValueOnce(answer(METADATA))
      .mockResolvedValueOnce(answer({ client_id: "registered" }, 201));

    const { authorizationUrl } = await beginOAuthFlow(
      getOAuthProvider("linear")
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
      beginOAuthFlow(getOAuthProvider("linear"))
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
      revocation_endpoint: "https://ru.yougile.com/oauth/revoke",
      token_endpoint_auth_methods_supported: AUTH_METHODS.yougile,
    },
    scope: "read-write",
    resource: "https://ru.yougile.com/data/ai/mcp",
    serverUrl: "https://ru.yougile.com/data/ai/mcp",
    registration: { client_id: "registered" },
    authMethod: "none",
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
      token_endpoint_auth_methods_supported: AUTH_METHODS.kaiten,
    },
    scope: "mcp:read mcp:write",
    resource: "https://mcp.kaiten.ru/mcp",
    serverUrl: "https://mcp.kaiten.ru/mcp",
    registration: { client_id: "registered" },
    authMethod: "none",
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
      revocation_endpoint: "https://auth.planfix.ru/oauth2/revoke",
      token_endpoint_auth_methods_supported: AUTH_METHODS.planfix,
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
    serverUrl: "https://mcp.planfix.ru/mcp",
    registration: { client_id: "registered" },
    authMethod: "none",
    foreignEndpoint: "http://auth.planfix.ru/oauth2/token",
  },
  {
    id: "bitrix24",
    metadataUrl:
      "https://mcp.bitrix24.tech/.well-known/oauth-authorization-server",
    metadata: BITRIX24_METADATA,
    scope: "auth profile",
    resource: "https://mcp.bitrix24.tech",
    serverUrl: "https://mcp.bitrix24.tech/mcp/",
    registration: { client_id: "registered", client_secret: "issued-secret" },
    authMethod: "client_secret_post",
    foreignEndpoint: "https://bitrix24.tech.evil.example/token",
  },
] as const)(
  "beginOAuthFlow for $id",
  ({
    id,
    metadataUrl,
    metadata,
    scope,
    resource,
    serverUrl,
    registration,
    authMethod,
    foreignEndpoint,
  }) => {
    it("registers our client and asks consent with PKCE for its server", async () => {
      fetchMock
        .mockResolvedValueOnce(answer(metadata))
        .mockResolvedValueOnce(answer(registration, 201));

      const { authorizationUrl, state, flow } = await beginOAuthFlow(
        getOAuthProvider(id)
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
      expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
        client_name: "GIPITI",
        redirect_uris: ["https://gipiti.test/api/integrations/callback"],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: authMethod,
        scope,
      });
      expect(getOAuthProvider(id).serverUrl).toBe(serverUrl);
    });

    it("says in the catalog whether its access can be revoked", () => {
      const { auth } = getOAuthProvider(id);

      expect(auth).toHaveProperty(
        "hasRevocation",
        "revocation_endpoint" in metadata
      );
    });

    it("refuses metadata that names a foreign endpoint", async () => {
      fetchMock.mockResolvedValueOnce(
        answer({ ...metadata, token_endpoint: foreignEndpoint })
      );

      await expect(beginOAuthFlow(getOAuthProvider(id))).rejects.toMatchObject({
        code: "invalid_answer",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  }
);

describe("Linear's revocation", () => {
  it("is in the catalog as its metadata has it", () => {
    const { auth } = getOAuthProvider("linear");

    expect(auth).toHaveProperty(
      "hasRevocation",
      "revocation_endpoint" in METADATA
    );
  });
});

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

    const tokens = await exchangeCode(getOAuthProvider("gmail"), flow, "code");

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
      getOAuthProvider("gmail"),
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

    const started = await beginOAuthFlow(getOAuthProvider("linear"));

    expect(started.flow.server.revocationEndpoint).toBeUndefined();
  });

  it("is an absent secret in the registration", async () => {
    fetchMock
      .mockResolvedValueOnce(answer(METADATA))
      .mockResolvedValueOnce(
        answer({ client_id: "registered", client_secret: null }, 201)
      );

    const started = await beginOAuthFlow(getOAuthProvider("linear"));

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

    const tokens = await exchangeCode(getOAuthProvider("linear"), flow, "code");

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
        getOAuthProvider("linear"),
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

    const failure = await beginOAuthFlow(getOAuthProvider("linear")).catch(
      (error: unknown) => error
    );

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

      const failure = await beginOAuthFlow(getOAuthProvider("linear")).catch(
        (error: unknown) => error
      );

      expect(failure).toMatchObject({ step: "metadata", status: 500 });
      expect((failure as OAuthRequestError).oauthError).toBeUndefined();
      expect(JSON.stringify(failure)).not.toContain(value);
    }
  );
});

const BITRIX24_FLOW = {
  codeVerifier: "verifier",
  client: { clientId: "registered", clientSecret: "issued-secret" },
  server: {
    issuer: BITRIX24_METADATA.issuer,
    authorizationEndpoint: BITRIX24_METADATA.authorization_endpoint,
    tokenEndpoint: BITRIX24_METADATA.token_endpoint,
  },
};

const sentBody = (call: number): string =>
  String(fetchMock.mock.calls[call]?.[1]?.body);

const sentForm = (call: number): Record<string, string> =>
  Object.fromEntries(new URLSearchParams(sentBody(call)));

describe("the authentication method of the registration", () => {
  const register = async (
    methods: string[] | null | undefined,
    registration: Record<string, string>
  ) => {
    fetchMock
      .mockResolvedValueOnce(
        answer({
          ...METADATA,
          token_endpoint_auth_methods_supported: methods,
        })
      )
      .mockResolvedValueOnce(answer(registration, 201));

    return await beginOAuthFlow(getOAuthProvider("linear"));
  };

  it.each([
    ["absent", undefined],
    ["null", null],
    ["listed with none", ["client_secret_post", "none"]],
  ])("asks for none when the methods are %s", async (_, methods) => {
    await register(methods, { client_id: "registered" });

    expect(JSON.parse(sentBody(1)).token_endpoint_auth_method).toBe("none");
  });

  it("asks for client_secret_post when none is not taken", async () => {
    const { flow } = await register(
      ["client_secret_basic", "client_secret_post"],
      { client_id: "registered", client_secret: "issued-secret" }
    );

    expect(JSON.parse(sentBody(1)).token_endpoint_auth_method).toBe(
      "client_secret_post"
    );
    expect(flow.client).toEqual({
      clientId: "registered",
      clientSecret: "issued-secret",
    });
  });

  it.each([[["client_secret_basic"]], [[]]])(
    "registers nothing when the server offers only %j",
    async (methods) => {
      const failure = register(methods, { client_id: "registered" });

      await expect(failure).rejects.toMatchObject({
        code: "invalid_answer",
        step: "registration",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  );

  it("refuses a registration without the secret it asked for", async () => {
    const failure = register(["client_secret_post"], {
      client_id: "registered",
    });

    await expect(failure).rejects.toMatchObject({
      code: "invalid_answer",
      step: "registration",
    });
  });
});

describe("Bitrix24", () => {
  const provider = getOAuthProvider("bitrix24");

  it("asks consent for the resource the server names itself by", async () => {
    fetchMock
      .mockResolvedValueOnce(answer(BITRIX24_METADATA))
      .mockResolvedValueOnce(
        answer({ client_id: "registered", client_secret: "issued-secret" }, 201)
      );

    const { authorizationUrl } = await beginOAuthFlow(provider);

    const url = new URL(authorizationUrl);
    expect(url.searchParams.get("resource")).toBe("https://mcp.bitrix24.tech");
    expect(url.searchParams.get("scope")).toBe("auth profile");
    expect(authorizationUrl).not.toContain("issued-secret");
  });

  it("sends the secret and the resource with the code", async () => {
    fetchMock.mockResolvedValueOnce(answer({ access_token: "access" }));

    await exchangeCode(provider, BITRIX24_FLOW, "code");

    expect(sentForm(0)).toEqual({
      grant_type: "authorization_code",
      code: "code",
      code_verifier: "verifier",
      redirect_uri: "https://gipiti.test/api/integrations/callback",
      resource: "https://mcp.bitrix24.tech",
      client_id: "registered",
      client_secret: "issued-secret",
    });
  });

  it("sends the secret and the resource with a refresh", async () => {
    fetchMock.mockResolvedValueOnce(answer({ access_token: "access" }));

    await refreshTokens(provider, {
      tokenEndpoint: BITRIX24_METADATA.token_endpoint,
      client: BITRIX24_FLOW.client,
      refreshToken: "refresh",
    });

    expect(sentForm(0)).toEqual({
      grant_type: "refresh_token",
      refresh_token: "refresh",
      resource: "https://mcp.bitrix24.tech",
      client_id: "registered",
      client_secret: "issued-secret",
    });
  });
});

describe.each([
  {
    id: "linear",
    origin: "https://mcp.linear.app",
    scope: "read write",
    resource: "https://mcp.linear.app/mcp",
  },
  {
    id: "yougile",
    origin: "https://ru.yougile.com",
    scope: "read-write",
    resource: "https://ru.yougile.com/data/ai/mcp",
  },
  {
    id: "kaiten",
    origin: "https://mcp.kaiten.ru",
    scope: "mcp:read mcp:write",
    resource: "https://mcp.kaiten.ru/mcp",
  },
  {
    id: "planfix",
    origin: "https://auth.planfix.ru",
    scope: getOAuthProvider("planfix").auth.scopes.join(" "),
    resource: "https://mcp.planfix.ru/mcp",
  },
] as const)("the requests of $id", ({ id, origin, scope, resource }) => {
  const provider = getOAuthProvider(id);
  const metadata = {
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    registration_endpoint: `${origin}/register`,
    token_endpoint_auth_methods_supported: AUTH_METHODS[id],
  };
  const flow = {
    codeVerifier: "verifier",
    client: { clientId: "registered" },
    server: {
      issuer: origin,
      authorizationEndpoint: metadata.authorization_endpoint,
      tokenEndpoint: metadata.token_endpoint,
    },
  };

  it("register a client without a secret", async () => {
    fetchMock
      .mockResolvedValueOnce(answer(metadata))
      .mockResolvedValueOnce(answer({ client_id: "registered" }, 201));

    await beginOAuthFlow(provider);

    expect(JSON.parse(sentBody(1))).toEqual({
      client_name: "GIPITI",
      redirect_uris: ["https://gipiti.test/api/integrations/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope,
    });
  });

  it("name the MCP address as the resource of the code and a refresh", async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ access_token: "access" }))
      .mockResolvedValueOnce(answer({ access_token: "access" }));

    await exchangeCode(provider, flow, "code");
    await refreshTokens(provider, {
      tokenEndpoint: metadata.token_endpoint,
      client: flow.client,
      refreshToken: "refresh",
    });

    expect(sentForm(0)).toEqual({
      grant_type: "authorization_code",
      code: "code",
      code_verifier: "verifier",
      redirect_uri: "https://gipiti.test/api/integrations/callback",
      resource,
      client_id: "registered",
    });
    expect(sentForm(1)).toEqual({
      grant_type: "refresh_token",
      refresh_token: "refresh",
      resource,
      client_id: "registered",
    });
  });
});

describe("the requests to Google", () => {
  const provider = getOAuthProvider("gmail");
  const client = { clientId: "google-client", clientSecret: "google-secret" };
  const tokenEndpoint = "https://oauth2.googleapis.com/token";

  it("name no resource with the code or a refresh", async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ access_token: "access" }))
      .mockResolvedValueOnce(answer({ access_token: "access" }));
    const flow = {
      codeVerifier: "verifier",
      client,
      server: {
        issuer: "https://accounts.google.com",
        authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenEndpoint,
      },
    };

    await exchangeCode(provider, flow, "code");
    await refreshTokens(provider, {
      tokenEndpoint,
      client,
      refreshToken: "refresh",
    });

    expect(sentForm(0)).toEqual({
      grant_type: "authorization_code",
      code: "code",
      code_verifier: "verifier",
      redirect_uri: "https://gipiti.test/api/integrations/callback",
      client_id: "google-client",
      client_secret: "google-secret",
    });
    expect(sentForm(1)).toEqual({
      grant_type: "refresh_token",
      refresh_token: "refresh",
      client_id: "google-client",
      client_secret: "google-secret",
    });
  });
});
