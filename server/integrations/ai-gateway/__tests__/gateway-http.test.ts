import { describe, expect, it, vi } from "vitest";

import {
  createGatewayHttpClient,
  GATEWAY_BASE_URL,
  GATEWAY_PATHS,
  GatewayNetworkError,
} from "@/server/integrations/ai-gateway/gateway-http";

const CREDENTIAL = { token: "gw-secret-token", authMethod: "api-key" } as const;

const buildClient = (fetchImpl: typeof fetch, headersTimeoutMs?: number) =>
  createGatewayHttpClient({
    fetchImpl,
    resolveCredential: () => Promise.resolve(CREDENTIAL),
    headersTimeoutMs,
  });

describe("gateway http client: forward", () => {
  it("POSTs the body with the bearer credential and no reporting header", async () => {
    // Arrange
    const fetchImpl = vi.fn().mockResolvedValue(new Response("{}"));

    // Act
    await buildClient(fetchImpl).forward({
      path: GATEWAY_PATHS.chatCompletions,
      body: '{"model":"m"}',
    });

    // Assert
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(url).toBe(`${GATEWAY_BASE_URL}/v1/chat/completions`);
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"model":"m"}');
    expect(headers.get("authorization")).toBe("Bearer gw-secret-token");
    expect(headers.get("ai-gateway-auth-method")).toBe("api-key");
    expect(headers.has("ai-reporting-user")).toBe(false);
    expect(init.redirect).toBe("error");
  });

  it("uses an injected base URL", async () => {
    // Arrange
    const fetchImpl = vi.fn().mockResolvedValue(new Response("{}"));

    // Act
    await createGatewayHttpClient({
      baseUrl: "http://127.0.0.1:9",
      fetchImpl,
      resolveCredential: () => Promise.resolve(CREDENTIAL),
    }).forward({ path: GATEWAY_PATHS.cursorChatCompletions, body: "{}" });

    // Assert
    expect(fetchImpl.mock.calls[0][0]).toBe(
      "http://127.0.0.1:9/cursor/v1/chat/completions"
    );
  });

  it.each([400, 401, 429, 500])(
    "returns a %s response without throwing",
    async (status) => {
      // Arrange
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(new Response("{}", { status }));

      // Act
      const response = await buildClient(fetchImpl).forward({
        path: GATEWAY_PATHS.responses,
        body: "{}",
      });

      // Assert
      expect(response.status).toBe(status);
    }
  );

  it("throws a typed network error without leaking the cause", async () => {
    // Arrange
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new Error("connect ECONNREFUSED gw-secret-token"));

    // Act
    const failure = buildClient(fetchImpl).forward({
      path: GATEWAY_PATHS.responses,
      body: "{}",
    });

    // Assert
    await expect(failure).rejects.toBeInstanceOf(GatewayNetworkError);
    await expect(failure).rejects.toMatchObject({ reason: "network" });
    await expect(failure).rejects.not.toThrow("gw-secret-token");
  });

  it("times out when the headers do not arrive, as a timeout error", async () => {
    // Arrange: a fetch that never answers and honours the abort signal.
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new Error("aborted"))
          );
        })
    );

    // Act
    const failure = buildClient(
      fetchImpl as unknown as typeof fetch,
      20
    ).forward({
      path: GATEWAY_PATHS.responses,
      body: "{}",
    });

    // Assert
    await expect(failure).rejects.toMatchObject({ reason: "timeout" });
  });

  it("does not time out a body that streams after the headers arrived", async () => {
    // Arrange
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start: (streamController) => {
        controller = streamController;
      },
    });
    const fetchImpl = vi.fn().mockResolvedValue(new Response(body));
    const response = await buildClient(fetchImpl, 20).forward({
      path: GATEWAY_PATHS.responses,
      body: "{}",
    });

    // Act: the body starts well after the timeout.
    await new Promise((resolve) => setTimeout(resolve, 60));
    controller?.enqueue(new TextEncoder().encode("late"));
    controller?.close();

    // Assert
    expect(await response.text()).toBe("late");
  });
});

describe("gateway http client: lookupGeneration", () => {
  it("returns the gateway cost of the generation", async () => {
    // Arrange
    const fetchImpl = vi.fn().mockResolvedValue(
      Response.json({
        data: { total_cost: 0.000_294_11, gateway_cost: 0.000_294_11 },
      })
    );

    // Act
    const found = await buildClient(fetchImpl).lookupGeneration("gen_1");

    // Assert
    expect(found).toEqual({ costUsd: 0.000_294_11 });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${GATEWAY_BASE_URL}/v1/generation?id=gen_1`);
    expect(init.method).toBe("GET");
  });

  it("falls back to total_cost", async () => {
    // Arrange
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(Response.json({ data: { total_cost: 0.5 } }));

    // Act + Assert
    expect(await buildClient(fetchImpl).lookupGeneration("gen_1")).toEqual({
      costUsd: 0.5,
    });
  });

  it.each([404, 500, 401])("answers null for HTTP %s", async (status) => {
    // Arrange
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response("Usage event not found", { status }));

    // Act + Assert
    expect(await buildClient(fetchImpl).lookupGeneration("gen_1")).toBeNull();
  });

  it("answers null for a body without a usable cost", async () => {
    // Arrange
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(Response.json({ data: { total_cost: "x" } }));

    // Act + Assert
    expect(await buildClient(fetchImpl).lookupGeneration("gen_1")).toBeNull();
  });

  it("escapes the id in the query", async () => {
    // Arrange
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response("", { status: 404 }));

    // Act
    await buildClient(fetchImpl).lookupGeneration("gen_1&x=y");

    // Assert
    expect(fetchImpl.mock.calls[0][0]).toContain("id=gen_1%26x%3Dy");
  });

  it("throws a typed error when the network fails", async () => {
    // Arrange
    const fetchImpl = vi.fn().mockRejectedValue(new Error("down"));

    // Act + Assert
    await expect(
      buildClient(fetchImpl).lookupGeneration("gen_1")
    ).rejects.toBeInstanceOf(GatewayNetworkError);
  });
});
