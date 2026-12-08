import {
  type GatewayCredential,
  resolveGatewayCredential,
} from "@/server/integrations/ai-gateway/gateway-credential";
import {
  highestAmount,
  parseUsdAmount,
  sumPresentAmounts,
} from "@/server/integrations/ai-gateway/parse-usd-amount";

/** The one place the gateway's address is written; tests inject their own. */
export const GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh";

export const GATEWAY_PATHS = {
  chatCompletions: "/v1/chat/completions",
  responses: "/v1/responses",
  cursorChatCompletions: "/cursor/v1/chat/completions",
  generation: "/v1/generation",
} as const;

export type GatewayForwardPath =
  | typeof GATEWAY_PATHS.chatCompletions
  | typeof GATEWAY_PATHS.responses
  | typeof GATEWAY_PATHS.cursorChatCompletions;

/**
 * How long the gateway may take to start answering (headers only) a
 * non-streamed request: a long generation sends nothing until it is done. Just
 * under the route's `maxDuration` of 800 s, so the timeout fires, and the
 * request is settled, before the platform kills the function.
 */
export const GATEWAY_HEADERS_TIMEOUT_MS = 700_000;
const LOOKUP_TIMEOUT_MS = 10_000;

/**
 * Node error codes (undici puts them on `cause`) that can only happen before
 * a single byte of the request was written: the name did not resolve, the
 * connection was refused or unroutable, or the connect or TLS handshake did
 * not complete. Anything else (a reset, a closed socket, a redirect) may have
 * come after the gateway received the request, so it counts as sent. The list
 * is deliberately short: a wrong "not sent" means a generation nobody pays for.
 */
export const NOT_SENT_ERROR_CODES: ReadonlySet<string> = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENETDOWN",
  "EADDRNOTAVAIL",
  "UND_ERR_CONNECT_TIMEOUT",
  "ERR_TLS_CERT_ALTNAMES_INVALID",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "SELF_SIGNED_CERT_IN_CHAIN",
]);

const MAX_ERROR_DEPTH = 5;

/** Every `code` in an error, its `cause` chain and its `errors` lists. */
const collectErrorCodes = (error: unknown, depth = 0): string[] => {
  if (depth > MAX_ERROR_DEPTH || typeof error !== "object" || error === null) {
    return [];
  }
  const { code, cause, errors } = error as {
    code?: unknown;
    cause?: unknown;
    errors?: unknown;
  };
  const nested = Array.isArray(errors) ? errors : [];

  return [
    ...(typeof code === "string" ? [code] : []),
    ...collectErrorCodes(cause, depth + 1),
    ...nested.flatMap((entry) => collectErrorCodes(entry, depth + 1)),
  ];
};

/**
 * Whether a failed `fetch` may have reached the gateway. Only an error whose
 * every code is a known pre-send code counts as "not sent"; an error without
 * any code is treated as sent.
 */
export const wasRequestSent = (error: unknown): boolean => {
  const codes = collectErrorCodes(error);

  return !(
    codes.length > 0 && codes.every((code) => NOT_SENT_ERROR_CODES.has(code))
  );
};

/** The request never got an answer: the network failed or the timeout hit. */
export class GatewayNetworkError extends Error {
  readonly reason: "timeout" | "network";
  /**
   * The gateway may have received the request, and so may have generated.
   * False only for a failure that provably happened before any byte was sent.
   */
  readonly isRequestSent: boolean;

  constructor(
    reason: "timeout" | "network",
    options: { isRequestSent?: boolean } = {}
  ) {
    super(`The AI Gateway request failed: ${reason}`);
    this.name = "GatewayNetworkError";
    this.reason = reason;
    this.isRequestSent = options.isRequestSent ?? true;
  }
}

export type GatewayHttpOptions = {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  resolveCredential?: () => Promise<GatewayCredential>;
  headersTimeoutMs?: number;
};

export type GatewayHttpClient = {
  /**
   * POSTs a JSON body. Any HTTP status comes back as a `Response`; it throws
   * only `GatewayNetworkError` (network failure, or no headers in time) and
   * `GatewayCredentialError`. The timeout covers the headers only: a stream
   * is limited by its own timers in the relay. The error says whether the
   * request may have reached the gateway (`isRequestSent`).
   */
  forward: (input: {
    path: GatewayForwardPath;
    body: string;
    signal?: AbortSignal;
  }) => Promise<Response>;
  /** The cost of a finished generation in USD; null while unknown. */
  lookupGeneration: (
    generationId: string,
    options?: { signal?: AbortSignal }
  ) => Promise<{ costUsd: number } | null>;
};

const buildHeaders = (
  credential: GatewayCredential,
  extra: Record<string, string>
): Headers =>
  new Headers({
    Authorization: `Bearer ${credential.token}`,
    "ai-gateway-auth-method": credential.authMethod,
    ...extra,
  });

/**
 * The lookup's cost: the highest of `total_cost`, `market_cost` +
 * `surcharge_cost` and `gateway_cost` + `upstream_inference_cost` that are
 * present. A BYOK generation has `total_cost` and `gateway_cost` at 0 (the
 * provider bills the owner directly) and the real amount in the others; for
 * an ordinary one they are all equal.
 */
const readLookupCost = (payload: unknown): number | null => {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const data = (payload as { data?: unknown }).data;
  if (typeof data !== "object" || data === null) {
    return null;
  }
  const record = data as Record<string, unknown>;

  return highestAmount([
    parseUsdAmount(record.total_cost),
    sumPresentAmounts([record.market_cost, record.surcharge_cost]),
    sumPresentAmounts([record.gateway_cost, record.upstream_inference_cost]),
  ]);
};

export const createGatewayHttpClient = ({
  baseUrl = GATEWAY_BASE_URL,
  fetchImpl = fetch,
  resolveCredential = resolveGatewayCredential,
  headersTimeoutMs = GATEWAY_HEADERS_TIMEOUT_MS,
}: GatewayHttpOptions = {}): GatewayHttpClient => {
  const forward: GatewayHttpClient["forward"] = async ({
    path,
    body,
    signal,
  }) => {
    const credential = await resolveCredential();
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), headersTimeoutMs);
    const requestSignal = signal
      ? AbortSignal.any([signal, timeoutController.signal])
      : timeoutController.signal;

    try {
      return await fetchImpl(`${baseUrl}${path}`, {
        method: "POST",
        headers: buildHeaders(credential, {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        }),
        body,
        signal: requestSignal,
        cache: "no-store",
        // The credential must never follow a redirect to another host.
        redirect: "error",
      });
    } catch (error) {
      const isTimeout = timeoutController.signal.aborted;

      throw new GatewayNetworkError(isTimeout ? "timeout" : "network", {
        // A timeout means the connection was up: the request went out.
        isRequestSent: isTimeout || wasRequestSent(error),
      });
    } finally {
      // Headers are in (or the call failed): the body has no timeout.
      clearTimeout(timer);
    }
  };

  const lookupGeneration: GatewayHttpClient["lookupGeneration"] = async (
    generationId,
    { signal } = {}
  ) => {
    const credential = await resolveCredential();
    const timeout = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
    try {
      const response = await fetchImpl(
        `${baseUrl}${GATEWAY_PATHS.generation}?id=${encodeURIComponent(generationId)}`,
        {
          method: "GET",
          headers: buildHeaders(credential, { Accept: "application/json" }),
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          cache: "no-store",
          redirect: "error",
        }
      );
      // 404 is "not recorded yet"; any other status is no answer either.
      if (!response.ok) {
        return null;
      }
      const costUsd = readLookupCost(await response.json());

      return costUsd === null ? null : { costUsd };
    } catch {
      throw new GatewayNetworkError(timeout.aborted ? "timeout" : "network");
    }
  };

  return { forward, lookupGeneration };
};

let defaultClient: GatewayHttpClient | undefined;

/** The process-wide client with the real address and credentials. */
export const getGatewayHttpClient = (): GatewayHttpClient => {
  defaultClient ??= createGatewayHttpClient();

  return defaultClient;
};
