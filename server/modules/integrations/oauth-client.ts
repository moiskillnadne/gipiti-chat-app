import { createHash, randomBytes } from "node:crypto";
import { z } from "zod/v4";
import type { OAuthProvider } from "@/server/modules/integrations/catalog";
import {
  getGoogleClient,
  getRedirectUri,
  OAUTH_REQUEST_TIMEOUT_MS,
} from "@/server/modules/integrations/integration-config";

/**
 * The OAuth 2.1 requests of an integration: the authorization code flow with
 * PKCE, refresh and revocation. Nothing here reads or writes our database, and
 * no error carries a token, a code or the server's words: of an answer only its
 * HTTP status and a short `error` identifier are kept.
 */

const CLIENT_NAME = "GIPITI";
const RANDOM_BYTES = 32;
const SCOPE_SEPARATOR_PATTERN = /[\s,]+/;
/** An `error` value of RFC 6749 or 7591; anything else may be free text. */
const OAUTH_ERROR_PATTERN = /^[a-z_]{1,64}$/;

/** An `error` value safe to log: anything that may be free text is dropped. */
export const toOAuthError = (value: string): string | undefined =>
  OAUTH_ERROR_PATTERN.test(value) ? value : undefined;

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

export type OAuthStep = "metadata" | "registration" | "token";

/** What of a failed request is safe to log. */
type OAuthFailureDetails = {
  step?: OAuthStep;
  status?: number;
  oauthError?: string;
};

export class OAuthRequestError extends Error {
  readonly code: OAuthFailureCode;
  readonly step?: OAuthStep;
  readonly status?: number;
  readonly oauthError?: string;

  constructor(
    code: OAuthFailureCode,
    message: string,
    { step, status, oauthError }: OAuthFailureDetails = {}
  ) {
    super(message);
    this.name = "OAuthRequestError";
    this.code = code;
    this.step = step;
    this.status = status;
    this.oauthError = oauthError;
  }
}

const metadataSchema = z.object({
  issuer: z.string(),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  registration_endpoint: z.string(),
  revocation_endpoint: z.string().nullish(),
  token_endpoint_auth_methods_supported: z.array(z.string()).nullish(),
});

const registrationSchema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().min(1).nullish(),
});

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).nullish(),
  // Null, zero or less means that no expiry is stated.
  expires_in: z.coerce.number().nullish(),
  scope: z.string().nullish(),
  id_token: z.string().nullish(),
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

const request = async (
  url: string,
  init?: RequestInit,
  step?: OAuthStep
): Promise<Response> => {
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
      "The authorization server could not be reached",
      { step }
    );
  }
};

const requireAnswer = async <T>(
  response: Response,
  schema: z.ZodType<T>,
  step: OAuthStep
): Promise<T> => {
  const body = await readJson(response);
  if (!response.ok) {
    const failure = errorSchema.safeParse(body);
    const oauthError = failure.success
      ? toOAuthError(failure.data.error)
      : undefined;
    throw new OAuthRequestError(
      oauthError === "invalid_grant" ? "grant_rejected" : "server_unavailable",
      `The authorization server answered ${response.status}`,
      { step, status: response.status, oauthError }
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new OAuthRequestError(
      "invalid_answer",
      "The authorization server sent an unexpected answer",
      { step, status: response.status }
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
}): Promise<{
  server: AuthorizationServer;
  registrationEndpoint: string;
  supportedAuthMethods: readonly string[] | null;
}> => {
  const metadata = await requireAnswer(
    await request(metadataUrl, undefined, "metadata"),
    metadataSchema,
    "metadata"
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
      "The authorization server names an endpoint outside its own domain",
      { step: "metadata" }
    );
  }

  return {
    server: {
      issuer: metadata.issuer,
      authorizationEndpoint: metadata.authorization_endpoint,
      tokenEndpoint: metadata.token_endpoint,
      revocationEndpoint: metadata.revocation_endpoint ?? undefined,
    },
    registrationEndpoint: metadata.registration_endpoint,
    supportedAuthMethods:
      metadata.token_endpoint_auth_methods_supported ?? null,
  };
};

/**
 * How our client proves itself at the token endpoint: without a secret, unless
 * the server says it does not take that.
 */
const chooseAuthMethod = (
  supportedAuthMethods: readonly string[] | null
): "none" | "client_secret_post" => {
  if (!supportedAuthMethods || supportedAuthMethods.includes("none")) {
    return "none";
  }
  if (supportedAuthMethods.includes("client_secret_post")) {
    return "client_secret_post";
  }
  throw new OAuthRequestError(
    "invalid_answer",
    "The authorization server takes no authentication method of ours",
    { step: "registration" }
  );
};

const registerClient = async ({
  registrationEndpoint,
  supportedAuthMethods,
  scopes,
}: {
  registrationEndpoint: string;
  supportedAuthMethods: readonly string[] | null;
  scopes: readonly string[];
}): Promise<OAuthClient> => {
  const authMethod = chooseAuthMethod(supportedAuthMethods);
  const answer = await requireAnswer(
    await request(
      registrationEndpoint,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: CLIENT_NAME,
          redirect_uris: [getRedirectUri()],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: authMethod,
          scope: scopes.join(" "),
        }),
      },
      "registration"
    ),
    registrationSchema,
    "registration"
  );
  if (authMethod === "client_secret_post" && !answer.client_secret) {
    throw new OAuthRequestError(
      "invalid_answer",
      "The authorization server registered our client without a secret",
      { step: "registration" }
    );
  }

  return {
    clientId: answer.client_id,
    ...(answer.client_secret ? { clientSecret: answer.client_secret } : {}),
  };
};

const resolveClient = async (
  provider: OAuthProvider
): Promise<{ server: AuthorizationServer; client: OAuthClient }> => {
  const { auth } = provider;
  if (auth.kind === "google") {
    const client = getGoogleClient();
    if (!client) {
      throw new OAuthRequestError(
        "not_configured",
        "The Google OAuth client is not configured"
      );
    }
    return { server: GOOGLE_SERVER, client };
  }
  const { server, registrationEndpoint, supportedAuthMethods } =
    await discoverServer(auth);

  return {
    server,
    client: await registerClient({
      registrationEndpoint,
      supportedAuthMethods,
      scopes: auth.scopes,
    }),
  };
};

/** RFC 8707: which server the token is for. Google does not take it. */
const resourceParam = ({
  auth,
  serverUrl,
}: OAuthProvider): Record<string, string> =>
  auth.kind === "google" ? {} : { resource: auth.resource ?? serverUrl };

/** Everything needed to send the user to the service's consent screen. */
export const beginOAuthFlow = async (
  provider: OAuthProvider,
  statePrefix = ""
): Promise<{ authorizationUrl: string; state: string; flow: OAuthFlow }> => {
  const { server, client } = await resolveClient(provider);
  const state = `${statePrefix}${randomToken()}`;
  const codeVerifier = randomToken();
  const isGoogle = provider.auth.kind === "google";
  const scopes = isGoogle
    ? [...provider.auth.scopes, ...GOOGLE_IDENTITY_SCOPES]
    : provider.auth.scopes;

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
      : resourceParam(provider)),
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
    await request(
      tokenEndpoint,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          ...params,
          client_id: client.clientId,
          ...(client.clientSecret
            ? { client_secret: client.clientSecret }
            : {}),
        }),
      },
      "token"
    ),
    tokenSchema,
    "token"
  );

  return {
    accessToken: answer.access_token,
    refreshToken: answer.refresh_token ?? undefined,
    expiresAt:
      answer.expires_in && answer.expires_in > 0
        ? new Date(requestedAt + answer.expires_in * 1000)
        : null,
    grantedScopes:
      answer.scope?.split(SCOPE_SEPARATOR_PATTERN).filter(Boolean) ?? null,
    accountLabel: readEmail(answer.id_token ?? undefined),
  };
};

export const exchangeCode = (
  provider: OAuthProvider,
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
  provider: OAuthProvider,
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
