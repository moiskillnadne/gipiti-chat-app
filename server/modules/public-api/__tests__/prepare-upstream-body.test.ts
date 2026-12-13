import { describe, expect, it } from "vitest";

import {
  isBackgroundRequest,
  prepareUpstreamBody,
} from "@/server/modules/public-api/prepare-upstream-body";

const prepare = (
  body: Record<string, unknown>,
  shape: "chat" | "responses" = "chat",
  outputCap = 500,
  searchCalls = 0
): Record<string, unknown> =>
  JSON.parse(
    prepareUpstreamBody({
      body,
      gatewayModelId: "anthropic/claude-sonnet-5.5",
      shape,
      outputCap,
      searchCalls,
    })
  );

describe("prepareUpstreamBody", () => {
  it("replaces the model with the gateway id", () => {
    expect(prepare({ model: "sonnet-5.5", messages: [] }).model).toBe(
      "anthropic/claude-sonnet-5.5"
    );
  });

  it("passes everything else through untouched", () => {
    // Arrange
    const body = {
      model: "sonnet-5.5",
      messages: [{ role: "user", content: "привет" }],
      temperature: 0.2,
      tools: [{ type: "function", function: { name: "f" } }],
      stream: true,
      stream_options: { include_usage: true },
      user: "end-user-1",
    };

    // Act
    const upstream = prepare(body);

    // Assert
    expect(upstream).toMatchObject({
      ...body,
      model: "anthropic/claude-sonnet-5.5",
    });
  });

  it("sets max_tokens when the client gave no cap on the chat shape", () => {
    expect(prepare({ messages: [] })).toMatchObject({ max_tokens: 500 });
  });

  it("sets max_output_tokens when the client gave none on the Responses shape", () => {
    // Act
    const upstream = prepare({ input: "x" }, "responses");

    // Assert
    expect(upstream.max_output_tokens).toBe(500);
    expect(upstream).not.toHaveProperty("max_tokens");
  });

  it("lowers the client's own field and adds no other", () => {
    // Act
    const upstream = prepare({ max_completion_tokens: 9000 });

    // Assert
    expect(upstream.max_completion_tokens).toBe(500);
    expect(upstream).not.toHaveProperty("max_tokens");
  });

  it("lowers every cap field the client set", () => {
    // Act
    const upstream = prepare({ max_completion_tokens: 9000, max_tokens: 8000 });

    // Assert
    expect(upstream).toMatchObject({
      max_completion_tokens: 500,
      max_tokens: 500,
    });
  });

  it("strips the gateway's routing and fallback options", () => {
    // Arrange
    const body = {
      messages: [],
      models: ["openai/other"],
      provider: { sort: "cost" },
    };

    // Act
    const upstream = prepare(body);

    // Assert
    expect(upstream).not.toHaveProperty("models");
    expect(upstream).not.toHaveProperty("provider");
  });

  it("replaces providerOptions with the gateway's automatic caching", () => {
    // Act
    const upstream = prepare({
      messages: [],
      providerOptions: {
        gateway: { order: ["a"], byok: { x: [{ apiKey: "k" }] } },
        anthropic: { thinking: { type: "enabled", budgetTokens: 99_999 } },
        openai: { serviceTier: "priority" },
      },
    });

    // Assert
    expect(upstream.providerOptions).toEqual({ gateway: { caching: "auto" } });
  });

  it.each(["chat", "responses"] as const)(
    "adds the cache marker on the %s shape when the client sent none",
    (shape) => {
      expect(prepare({ messages: [] }, shape).providerOptions).toEqual({
        gateway: { caching: "auto" },
      });
    }
  );

  it("replaces a client's gateway caching and order with ours", () => {
    // Act
    const upstream = prepare({
      messages: [],
      providerOptions: { gateway: { caching: "off", order: ["x"] } },
    });

    // Assert
    expect(upstream.providerOptions).toEqual({ gateway: { caching: "auto" } });
  });

  it("strips the gateway's top-level cache switches", () => {
    // Act
    const upstream = prepare({
      messages: [],
      caching: "auto",
      cache_ttl: "1h",
      cache_anchor_items: 3,
    });

    // Assert
    expect(upstream).not.toHaveProperty("caching");
    expect(upstream).not.toHaveProperty("cache_ttl");
    expect(upstream).not.toHaveProperty("cache_anchor_items");
  });

  it("removes the ttl of a client's cache_control at any depth and keeps the rest", () => {
    // Arrange
    const body = {
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "hi",
              cache_control: { type: "ephemeral", ttl: "1h" },
            },
          ],
        },
      ],
      tools: [
        { type: "function", cache_control: { type: "ephemeral", ttl: "1h" } },
      ],
      metadata: { ttl: "keep" },
    };
    const snapshot = structuredClone(body);

    // Act
    const upstream = prepare(body);

    // Assert
    expect(upstream.messages).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: "hi", cache_control: { type: "ephemeral" } },
        ],
      },
    ]);
    expect(upstream.tools).toEqual([
      { type: "function", cache_control: { type: "ephemeral" } },
    ]);
    expect(upstream.metadata).toEqual({ ttl: "keep" });
    expect(body).toEqual(snapshot);
  });

  it("keeps prompt_cache_key", () => {
    expect(prepare({ messages: [], prompt_cache_key: "k1" })).toMatchObject({
      prompt_cache_key: "k1",
    });
  });

  it("strips service_tier", () => {
    expect(
      prepare({ messages: [], service_tier: "priority" })
    ).not.toHaveProperty("service_tier");
  });

  it("forces store: false on Responses and leaves chat bodies without it", () => {
    // Act + Assert
    expect(prepare({ input: "x", store: true }, "responses").store).toBe(false);
    expect(prepare({ input: "x" }, "responses").store).toBe(false);
    expect(prepare({ messages: [] })).not.toHaveProperty("store");
  });

  it("lowers a cap field of the other shape and still sets the shape's own", () => {
    // Act
    const chat = prepare({ messages: [], max_output_tokens: 9000 });
    const responses = prepare(
      { input: "x", max_tokens: 9000, max_completion_tokens: 8000 },
      "responses"
    );

    // Assert
    expect(chat).toMatchObject({ max_output_tokens: 500, max_tokens: 500 });
    expect(responses).toMatchObject({
      max_output_tokens: 500,
      max_tokens: 500,
      max_completion_tokens: 500,
    });
  });

  it("lowers a reasoning budget to the output cap and keeps a lower one", () => {
    // Act
    const high = prepare({
      messages: [],
      reasoning: { max_tokens: 9000, effort: "high" },
      thinking: { budget_tokens: 9000, budgetTokens: 100 },
    });

    // Assert
    expect(high.reasoning).toEqual({ max_tokens: 500, effort: "high" });
    expect(high.thinking).toEqual({ budget_tokens: 500, budgetTokens: 100 });
  });

  it("does not modify the parsed body it was given", () => {
    // Arrange
    const body = {
      model: "x",
      models: ["a"],
      providerOptions: { gateway: {} },
      reasoning: { max_tokens: 9000 },
    };
    const before = JSON.stringify(body);

    // Act
    prepare(body);

    // Assert
    expect(JSON.stringify(body)).toBe(before);
  });
});

describe("isBackgroundRequest", () => {
  it("is true only for background: true", () => {
    expect(isBackgroundRequest({ background: true })).toBe(true);
    expect(isBackgroundRequest({ background: false })).toBe(false);
    expect(isBackgroundRequest({})).toBe(false);
  });
});

describe("prepareUpstreamBody with web search", () => {
  it("sets max_tool_calls to the affordable searches", () => {
    // Act
    const upstream = prepare(
      { model: "m", input: "hi", tools: [{ type: "web_search" }] },
      "responses",
      500,
      2
    );

    // Assert
    expect(upstream.max_tool_calls).toBe(2);
    expect(upstream.tools).toEqual([{ type: "web_search" }]);
  });

  it("sets no max_tool_calls without searches", () => {
    // Act
    const upstream = prepare({ model: "m", input: "hi" }, "responses");

    // Assert
    expect(upstream).not.toHaveProperty("max_tool_calls");
  });

  it("drops web_search_call items from a Responses input and keeps the rest", () => {
    // Arrange
    const message = { type: "message", role: "user", content: "hi" };
    const reasoning = { type: "reasoning", id: "rs_1" };

    // Act
    const upstream = prepare(
      {
        model: "m",
        input: [
          message,
          reasoning,
          { type: "web_search_call", id: "ws_1", status: "completed" },
          { type: "message", role: "assistant", content: "answer" },
        ],
      },
      "responses"
    );

    // Assert
    expect(upstream.input).toEqual([
      message,
      reasoning,
      { type: "message", role: "assistant", content: "answer" },
    ]);
  });

  it("leaves a string input alone", () => {
    expect(prepare({ model: "m", input: "hi" }, "responses").input).toBe("hi");
  });
});
