/**
 * An in-process stand-in for the AI Gateway's HTTP API, for the integration
 * tests of the paid public endpoints. The gateway client is pointed at it
 * through its injected base URL; its answers are modelled on the spike's
 * recordings (docs/plans/api-keys/spike-findings.md).
 */
import {
  createServer,
  type IncomingHttpHeaders,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

export type RecordedRequest = {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
};

export type FakeGatewayHandler = (
  request: RecordedRequest,
  response: ServerResponse
) => void | Promise<void>;

export type FakeGateway = {
  baseUrl: string;
  /** Every POST received, in order. */
  requests: RecordedRequest[];
  /** The generation ids asked for, in order. */
  lookups: string[];
  /** Streams (or answers) the fake finished writing. */
  finishedResponses: () => number;
  /** What every POST answers until changed. */
  respond: (handler: FakeGatewayHandler) => void;
  /** The lookup answers 404 for `notFoundCalls` calls, then this cost. */
  setLookup: (
    cost: number | null,
    notFoundCalls?: number,
    options?: { isByok?: boolean }
  ) => void;
  reset: () => void;
  close: () => Promise<void>;
};

export const sendJson = (
  response: ServerResponse,
  status: number,
  body: unknown
): void => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

const pause = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Writes an SSE answer chunk by chunk. With `breakAfterChunks` the connection
 * is destroyed after that many chunks, as a crashed upstream would.
 */
export const sendSse = async (
  response: ServerResponse,
  chunks: Uint8Array[],
  options: {
    generationId?: string;
    delayMs?: number;
    breakAfterChunks?: number;
  } = {}
): Promise<void> => {
  response.writeHead(200, {
    "content-type": "text/event-stream",
    ...(options.generationId
      ? { "x-generation-id": options.generationId }
      : {}),
  });
  for (const [index, chunk] of chunks.entries()) {
    if (options.breakAfterChunks === index) {
      response.destroy();

      return;
    }
    response.write(chunk);
    await pause(options.delayMs ?? 0);
  }
  response.end();
};

export const startFakeGateway = async (): Promise<FakeGateway> => {
  const requests: RecordedRequest[] = [];
  const lookups: string[] = [];
  let finished = 0;
  let handler: FakeGatewayHandler = (_request, response) =>
    sendJson(response, 500, { error: { message: "no script" } });
  let lookupCost: number | null = null;
  let lookupNotFoundCalls = 0;
  let isLookupByok = false;

  const server = createServer((incoming, response) => {
    response.on("close", () => {
      finished += 1;
    });
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      const recorded: RecordedRequest = {
        method: incoming.method ?? "",
        url: incoming.url ?? "",
        headers: incoming.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      };

      if (
        recorded.method === "GET" &&
        recorded.url.startsWith("/v1/generation")
      ) {
        const id = new URL(recorded.url, "http://fake").searchParams.get("id");
        lookups.push(id ?? "");
        if (lookupCost === null || lookups.length <= lookupNotFoundCalls) {
          response.writeHead(404);
          response.end("Usage event not found");

          return;
        }
        // A BYOK generation: nothing debited, the amount is the provider's.
        sendJson(response, 200, {
          data: isLookupByok
            ? {
                id,
                total_cost: 0,
                gateway_cost: 0,
                surcharge_cost: 0,
                market_cost: lookupCost,
                upstream_inference_cost: lookupCost,
                is_byok: true,
              }
            : { id, total_cost: lookupCost, gateway_cost: lookupCost },
        });

        return;
      }

      requests.push(recorded);
      Promise.resolve(handler(recorded, response)).catch(() => {
        response.destroy();
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    lookups,
    finishedResponses: () => finished,
    respond: (next) => {
      handler = next;
    },
    setLookup: (cost, notFoundCalls = 0, options = {}) => {
      lookupCost = cost;
      lookupNotFoundCalls = notFoundCalls;
      isLookupByok = options.isByok ?? false;
    },
    reset: () => {
      requests.length = 0;
      lookups.length = 0;
      finished = 0;
      lookupCost = null;
      lookupNotFoundCalls = 0;
      isLookupByok = false;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};
