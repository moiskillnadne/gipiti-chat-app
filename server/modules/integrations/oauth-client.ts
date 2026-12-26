import { createHash, randomBytes } from "node:crypto";
import { z } from "zod/v4";
import type { IntegrationProvider } from "@/server/modules/integrations/catalog";
import {
  getGoogleClient,
  getRedirectUri,
  OAUTH_REQUEST_TIMEOUT_MS,
} from "@/server/modules/integrations/integration-config";

/**
 * The OAuth 2.1 requests of an integration: the authorization code flow with
 * PKCE, refresh and revocation. Nothing here reads or writes our database, and
 * no error carries a token, a code or what the server answered.
 */

const CLIENT_NAME = "GIPITI";
const RANDOM_BYTES = 32;
const SCOPE_SEPARATOR_PATTERN = /[\s,]+/;

const GOOGLE_SERVER: AuthorizationServer = {
  issuer: "https://accounts.google.com",
  authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenEndpoint: "https://oauth2.googleapis.com/token",
  revocationEndpoint: "https://oauth2.googleapis.com/revoke",
};

/** Tells which Google account was connected; not needed by the MCP servers. */
const GOOGLE_IDENTITY_SCOPES = ["openid", "email"];

export type AuthorizationServer = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint?: string;
};

export type OAuthClient = { clientId: string; clientSecret?: string };

/** What has to survive the trip to the consent screen and back. */
export type OAuthFlow = {
  codeVerifier: string;
  client: OAuthClient;
  server: AuthorizationServer;
};

export type TokenSet = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date | null;
  grantedScopes: string[] | null;
  accountLabel: string | null;
};

export type OAuthFailureCode =
  | "server_unavailable"
  | "grant_rejected"
  | "invalid_answer"
  | "not_configured";

export class OAuthRequestError extends Error {
  readonly code: OAuthFailureCode;

  constructor(code: OAuthFailureCode, message: string) {
    super(message);
    this.name = "OAuthRequestError";
    this.code = code;
  }
}

const metadataSchema = z.object({
  issuer: z.string(),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  registration_endpoint: z.string(),
  revocation_endpoint: z.string().optional(),
});

const registrationSchema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().min(1).optional(),
});

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce.number().positive().optional(),
  scope: z.string().optional(),
  id_token: z.string().optional(),
});

const errorSchema = z.object({ error: z.string() });

const randomToken = (): string =>
  randomBytes(RANDOM_BYTES).toString("base64url");

export const hashState = (state: string): string =>
  createHash("sha256").update(state).digest("hex");

const readJson = async (response: Response): Promise<unknown> => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

const request = async (url: string, init?: RequestInit): Promise<Response> => {
  try {
    return await fetch(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(OAUTH_REQUEST_TIMEOUT_MS),
    });
  } catch {
    // The cause may name the request, which carries secrets.
    throw new OAuthRequestError(
      "server_unavailable",
      "The authorization server could not be reached"
    );
  }
};

const requireAnswer = async <T>(
  response: Response,
  schema: z.ZodType<T>
): Promise<T> => {
  const body = await readJson(response);
  if (!response.ok) {
    const failure = errorSchema.safeParse(body);
    const isGrantRejected =
      failure.success && failure.data.error === "invalid_grant";
    throw new OAuthRequestError(
      isGrantRejected ? "grant_rejected" : "server_unavailable",
      `The authorization server answered ${response.status}`
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new OAuthRequestError(
      "invalid_answer",
      "The authorization server sent an unexpected answer"
    );
  }

  return parsed.data;
};

/** `https`, the default port, and the trusted host or a host below it. */
const isTrustedEndpoint = (value: string, trustedHost: string): boolean => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    (url.hostname === trustedHost || url.hostname.endsWith(`.${trustedHost}`))
  );
};

const discoverServer = async ({
  metadataUrl,
  trustedHost,
}: {
  metadataUrl: string;
  trustedHost: string;
}): Promise<{ server: AuthorizationServer; registrationEndpoint: string }> => {
  const metadata = await requireAnswer(
    await request(metadataUrl),
    metadataSchema
  );
  const endpoints = [
    metadata.issuer,
    metadata.authorization_endpoint,
    metadata.token_endpoint,
    metadata.registration_endpoint,
    ...(metadata.revocation_endpoint ? [metadata.revocation_endpoint] : []),
  ];
  if (!endpoints.every((value) => isTrustedEndpoint(value, trustedHost))) {
    throw new OAuthRequestError(
      "invalid_answer",
      "The authorization server names an endpoint outside its own domain"
    );
  }

  return {
    server: {
      issuer: metadata.issuer,
      authorizationEndpoint: metadata.authorization_endpoint,
      tokenEndpoint: metadata.token_endpoint,
      revocationEndpoint: metadata.revocation_endpoint,
    },
    registrationEndpoint: metadata.registration_endpoint,
  };
};

const registerClient = async (
  registrationEndpoint: string,
  scopes: readonly string[]
): Promise<OAuthClient> => {
  const answer = await requireAnswer(
    await request(registrationEndpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: CLIENT_NAME,
        redirect_uris: [getRedirectUri()],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: scopes.join(" "),
      }),
    }),
    registrationSchema
  );

  return {
    clientId: answer.client_id,
    ...(answer.client_secret ? { clientSecret: answer.client_secret } : {}),
  };
};

const resolveClient = async (
  provider: IntegrationProvider
): Promise<{ server: AuthorizationServer; client: OAuthClient }> => {
  const { oauth } = provider;
  if (oauth.kind === "google") {
    const client = getGoogleClient();
    if (!client) {
      throw new OAuthRequestError(
        "not_configured",
        "The Google OAuth client is not configured"
      );
    }
    return { server: GOOGLE_SERVER, client };
  }
  const { server, registrationEndpoint } = await discoverServer(oauth);

  return {
    server,
    client: await registerClient(registrationEndpoint, oauth.scopes),
  };
};

/** Everything needed to send the user to the service's consent screen. */
export const beginOAuthFlow = async (
  provider: IntegrationProvider
): Promise<{ authorizationUrl: string; state: string; flow: OAuthFlow }> => {
  const { server, client } = await resolveClient(provider);
  const state = randomToken();
  const codeVerifier = randomToken();
  const isGoogle = provider.oauth.kind === "google";
  const scopes = isGoogle
    ? [...provider.oauth.scopes, ...GOOGLE_IDENTITY_SCOPES]
    : provider.oauth.scopes;

  const url = new URL(server.authorizationEndpoint);
  const params: Record<string, string> = {
    response_type: "code",
    client_id: client.clientId,
    redirect_uri: getRedirectUri(),
    scope: scopes.join(" "),
    state,
    code_challenge: createHash("sha256")
      .update(codeVerifier)
      .digest("base64url"),
    code_challenge_method: "S256",
    ...(isGoogle
      ? // `offline` gives a refresh token, and only together with a consent
        // screen on every connect.
        { access_type: "offline", prompt: "consent select_account" }
      : { resource: provider.serverUrl }),
  };
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }

  return {
    authorizationUrl: url.toString(),
    state,
    flow: { codeVerifier, client, server },
  };
};

/**
 * The email of an `id_token`. The signature is not checked: the token came
 * straight from the token endpoint over TLS, and the email is only shown.
 */
const readEmail = (idToken: string | undefined): string | null => {
  const payload = idToken?.split(".")[1];
  if (!payload) {
    return null;
  }
  try {
    const claims: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    );
    const parsed = z.object({ email: z.string().max(320) }).safeParse(claims);

    return parsed.success ? parsed.data.email : null;
  } catch {
    return null;
  }
};

const requestTokens = async (
  tokenEndpoint: string,
  client: OAuthClient,
  params: Record<string, string>
): Promise<TokenSet> => {
  const requestedAt = Date.now();
  const answer = await requireAnswer(
    await request(tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        ...params,
        client_id: client.clientId,
        ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
      }),
    }),
    tokenSchema
  );

  return {
    accessToken: answer.access_token,
    refreshToken: answer.refresh_token,
    expiresAt: answer.expires_in
      ? new Date(requestedAt + answer.expires_in * 1000)
      : null,
    grantedScopes:
      answer.scope?.split(SCOPE_SEPARATOR_PATTERN).filter(Boolean) ?? null,
    accountLabel: readEmail(answer.id_token),
  };
};

/** RFC 8707: which server the token is for. Google does not take it. */
const resourceParam = (
  provider: IntegrationProvider
): Record<string, string> =>
  provider.oauth.kind === "google" ? {} : { resource: provider.serverUrl };

export const exchangeCode = (
  provider: IntegrationProvider,
  flow: OAuthFlow,
  code: string
): Promise<TokenSet> =>
  requestTokens(flow.server.tokenEndpoint, flow.client, {
    grant_type: "authorization_code",
    code,
    code_verifier: flow.codeVerifier,
    redirect_uri: getRedirectUri(),
    ...resourceParam(provider),
  });

export const refreshTokens = (
  provider: IntegrationProvider,
  {
    tokenEndpoint,
    client,
    refreshToken,
  }: { tokenEndpoint: string; client: OAuthClient; refreshToken: string }
): Promise<TokenSet> =>
  requestTokens(tokenEndpoint, client, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    ...resourceParam(provider),
  });

export const revokeToken = async ({
  revocationEndpoint,
  client,
  token,
}: {
  revocationEndpoint: string;
  client: OAuthClient;
  token: string;
}): Promise<void> => {
  const response = await request(revocationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      token,
      client_id: client.clientId,
      ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
    }),
  });
  if (!response.ok) {
    throw new OAuthRequestError(
      "server_unavailable",
      `The revocation was answered with ${response.status}`
    );
  }
};
