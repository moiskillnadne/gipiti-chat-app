import {
  type GatewayCredential,
  resolveGatewayCredential,
} from "@/server/integrations/ai-gateway/gateway-credential";
import { parseUsdAmount } from "@/server/integrations/ai-gateway/parse-usd-amount";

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

/** How long the gateway may take to start answering (headers only). */
export const GATEWAY_HEADERS_TIMEOUT_MS = 120_000;
const LOOKUP_TIMEOUT_MS = 10_000;

/** The request never got an answer: the network failed or the timeout hit. */
export class GatewayNetworkError extends Error {
  readonly reason: "timeout" | "network";

  constructor(reason: "timeout" | "network") {
    super(`The AI Gateway request failed: ${reason}`);
    this.name = "GatewayNetworkError";
    this.reason = reason;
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
   * may run for as long as the route lets it.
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
 * The lookup's number is the one the answers carry as `gatewayCost`: what the
 * gateway debits (`gateway_cost`, equal to `total_cost`).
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

  return (
    parseUsdAmount(record.gateway_cost) ?? parseUsdAmount(record.total_cost)
  );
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
    } catch {
      throw new GatewayNetworkError(
        timeoutController.signal.aborted ? "timeout" : "network"
      );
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
