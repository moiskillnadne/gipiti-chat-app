import { describe, expect, it } from "vitest";

import {
  isBackgroundRequest,
  prepareUpstreamBody,
} from "@/server/modules/public-api/prepare-upstream-body";

const prepare = (
  body: Record<string, unknown>,
  shape: "chat" | "responses" = "chat",
  outputCap = 500
): Record<string, unknown> =>
  JSON.parse(
    prepareUpstreamBody({
      body,
      gatewayModelId: "anthropic/claude-sonnet-5.5",
      shape,
      outputCap,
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
      providerOptions: { openai: { reasoningEffort: "low" } },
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

  it("strips the gateway's routing, fallback and credential options", () => {
    // Arrange
    const body = {
      messages: [],
      models: ["openai/other"],
      provider: { sort: "cost" },
      providerOptions: {
        gateway: {
          order: ["a"],
          only: ["b"],
          byok: { x: [{ apiKey: "k" }] },
          user: "u",
        },
        anthropic: { thinking: { type: "enabled" } },
      },
    };

    // Act
    const upstream = prepare(body);

    // Assert
    expect(upstream).not.toHaveProperty("models");
    expect(upstream).not.toHaveProperty("provider");
    expect(upstream.providerOptions).toEqual({
      anthropic: { thinking: { type: "enabled" } },
    });
  });

  it("drops providerOptions when only gateway options were in it", () => {
    expect(
      prepare({ providerOptions: { gateway: { caching: "auto" } } })
    ).not.toHaveProperty("providerOptions");
  });

  it("does not modify the parsed body it was given", () => {
    // Arrange
    const body = {
      model: "x",
      models: ["a"],
      providerOptions: { gateway: {} },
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
