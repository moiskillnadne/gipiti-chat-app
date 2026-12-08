export type GatewayAuthMethod = "api-key" | "oidc";

export type GatewayCredential = {
  token: string;
  /** Sent as `ai-gateway-auth-method`, as `@ai-sdk/gateway` does. */
  authMethod: GatewayAuthMethod;
};

/** No credential of any kind could be found; the caller answers 503. */
export class GatewayCredentialError extends Error {
  constructor() {
    super("No AI Gateway credential is available");
    this.name = "GatewayCredentialError";
  }
}

type RequestContext = { headers?: Record<string, string> };

/**
 * The Vercel OIDC token, read the way `getVercelOidcToken()` of
 * `@vercel/functions/oidc` reads it: the `VERCEL_OIDC_TOKEN` variable, else
 * the `x-vercel-oidc-token` header of the request context the platform
 * publishes on `globalThis`. That package is not imported: its `oidc` entry
 * pulls an optional AWS peer dependency that Turbopack cannot resolve.
 */
const readVercelOidcToken = (): string | null => {
  const fromEnvironment = process.env.VERCEL_OIDC_TOKEN?.trim();
  if (fromEnvironment) {
    return fromEnvironment;
  }
  const holder = (
    globalThis as Record<
      symbol,
      { get?: () => RequestContext | undefined } | undefined
    >
  )[Symbol.for("@vercel/request-context")];
  const token = holder?.get?.()?.headers?.["x-vercel-oidc-token"]?.trim();

  return token ? token : null;
};

const readEnvironmentKey = (name: string): string | null => {
  const value = process.env[name]?.trim();

  return value ? value : null;
};

/**
 * The credential for one request, resolved per request (an OIDC token
 * rotates). Order: `AI_GATEWAY_PUBLIC_API_KEY` (a key reserved for the public
 * API, so its spend is told apart in the gateway's dashboard),
 * `AI_GATEWAY_API_KEY`, then the Vercel OIDC token (sent with
 * `ai-gateway-auth-method: oidc`), which is how the chat authenticates in
 * production. The order `@ai-sdk/gateway` uses, with the dedicated key in
 * front. Never logged and never sent to a client.
 */
const readGatewayCredential = (): GatewayCredential => {
  const apiKey =
    readEnvironmentKey("AI_GATEWAY_PUBLIC_API_KEY") ??
    readEnvironmentKey("AI_GATEWAY_API_KEY");
  if (apiKey) {
    return { token: apiKey, authMethod: "api-key" };
  }

  const oidcToken = readVercelOidcToken();
  if (oidcToken) {
    return { token: oidcToken, authMethod: "oidc" };
  }

  throw new GatewayCredentialError();
};

export const resolveGatewayCredential = (): Promise<GatewayCredential> => {
  try {
    return Promise.resolve(readGatewayCredential());
  } catch (error) {
    return Promise.reject(error);
  }
};
