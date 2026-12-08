import { describe, expect, it, vi } from "vitest";

import {
  createGatewayHttpClient,
  GATEWAY_BASE_URL,
  GATEWAY_HEADERS_TIMEOUT_MS,
  GATEWAY_PATHS,
  GatewayNetworkError,
  NOT_SENT_ERROR_CODES,
  wasRequestSent,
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

  it("waits 700 s for the headers of a non-streamed answer", () => {
    expect(GATEWAY_HEADERS_TIMEOUT_MS).toBe(700_000);
  });

  const fetchFailure = (code: string): TypeError =>
    new TypeError("fetch failed", {
      cause: Object.assign(new Error(code), { code }),
    });

  it.each([...NOT_SENT_ERROR_CODES])(
    "says the request was not sent for %s",
    async (code) => {
      // Arrange
      const fetchImpl = vi.fn().mockRejectedValue(fetchFailure(code));

      // Act
      const failure = buildClient(fetchImpl).forward({
        path: GATEWAY_PATHS.responses,
        body: "{}",
      });

      // Assert
      await expect(failure).rejects.toMatchObject({
        reason: "network",
        isRequestSent: false,
      });
    }
  );

  it.each(["ECONNRESET", "UND_ERR_SOCKET", "EPIPE", "UND_ERR_BODY_TIMEOUT"])(
    "treats %s as possibly sent",
    async (code) => {
      // Arrange
      const fetchImpl = vi.fn().mockRejectedValue(fetchFailure(code));

      // Act
      const failure = buildClient(fetchImpl).forward({
        path: GATEWAY_PATHS.responses,
        body: "{}",
      });

      // Assert
      await expect(failure).rejects.toMatchObject({ isRequestSent: true });
    }
  );

  it("treats an error without a code as possibly sent", () => {
    expect(wasRequestSent(new Error("boom"))).toBe(true);
    expect(wasRequestSent("not an error")).toBe(true);
  });

  it("finds the code of an AggregateError of failed addresses", () => {
    // Arrange
    const refused = Object.assign(new Error("refused"), {
      code: "ECONNREFUSED",
    });
    const aggregate = new AggregateError([refused, refused], "all failed");

    // Act + Assert
    expect(
      wasRequestSent(new TypeError("fetch failed", { cause: aggregate }))
    ).toBe(false);
  });

  it("treats a mix of pre-send and other codes as possibly sent", () => {
    // Arrange
    const mixed = new AggregateError(
      [
        Object.assign(new Error("a"), { code: "ECONNREFUSED" }),
        Object.assign(new Error("b"), { code: "ECONNRESET" }),
      ],
      "mixed"
    );

    // Act + Assert
    expect(wasRequestSent(new TypeError("x", { cause: mixed }))).toBe(true);
  });

  it("says a timeout was sent even when the abort has no cause code", async () => {
    // Arrange
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(fetchFailure("UND_ERR_CONNECT_TIMEOUT"))
          );
        })
    );

    // Act
    const failure = buildClient(
      fetchImpl as unknown as typeof fetch,
      20
    ).forward({ path: GATEWAY_PATHS.responses, body: "{}" });

    // Assert
    await expect(failure).rejects.toMatchObject({
      reason: "timeout",
      isRequestSent: true,
    });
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

  it("bills the market cost of a BYOK generation, whose total and gateway cost are 0", async () => {
    // Arrange
    const fetchImpl = vi.fn().mockResolvedValue(
      Response.json({
        data: {
          total_cost: 0,
          market_cost: 0.000_718,
          gateway_cost: 0,
          surcharge_cost: 0,
          upstream_inference_cost: 0.000_718,
          usage: 0,
          is_byok: true,
        },
      })
    );

    // Act
    const found = await buildClient(fetchImpl).lookupGeneration("gen_byok");

    // Assert
    expect(found).toEqual({ costUsd: 0.000_718 });
  });

  it("is unchanged for an ordinary generation, with or without a surcharge", async () => {
    // Arrange
    const plain = vi.fn().mockResolvedValue(
      Response.json({
        data: {
          total_cost: 0.0002,
          market_cost: 0.0002,
          gateway_cost: 0.0002,
          surcharge_cost: 0,
          upstream_inference_cost: 0,
          is_byok: false,
        },
      })
    );
    const surcharged = vi.fn().mockResolvedValue(
      Response.json({
        data: {
          total_cost: 0.000_21,
          market_cost: 0.0002,
          gateway_cost: 0.000_21,
          surcharge_cost: 0.000_01,
          upstream_inference_cost: 0,
        },
      })
    );

    // Act + Assert
    expect(await buildClient(plain).lookupGeneration("g")).toEqual({
      costUsd: 0.0002,
    });
    expect(await buildClient(surcharged).lookupGeneration("g")).toEqual({
      costUsd: 0.000_21,
    });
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
