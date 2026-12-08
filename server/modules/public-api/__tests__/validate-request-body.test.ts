import { describe, expect, it } from "vitest";

import { findUnsupportedInput } from "@/server/modules/public-api/validate-request-body";

const allowed = { webSearch: "allowed" } as const;
const notAllowed = { webSearch: "wrong_route" } as const;

describe("findUnsupportedInput and web_search", () => {
  it("lets a web_search tool through when it is allowed, with its own fields", () => {
    // Arrange
    const body = {
      model: "m",
      input: "hi",
      tools: [
        { type: "function", name: "f" },
        { type: "web_search", search_context_size: "low" },
      ],
    };

    // Act
    const found = findUnsupportedInput(body, "responses", allowed);

    // Assert
    expect(found).toBeNull();
  });

  it("refuses a second web_search tool", () => {
    // Act
    const found = findUnsupportedInput(
      { input: "hi", tools: [{ type: "web_search" }, { type: "web_search" }] },
      "responses",
      allowed
    );

    // Assert
    expect(found).toMatchObject({ param: "tools[1]", toolType: "web_search" });
  });

  it("refuses web_search with the specific text when it is not allowed", () => {
    // Act
    const found = findUnsupportedInput(
      { input: "hi", tools: [{ type: "web_search" }] },
      "responses",
      notAllowed
    );

    // Assert
    expect(found).toMatchObject({ param: "tools[0]", toolType: "web_search" });
    expect(found?.message).toContain("только для моделей OpenAI");
    expect(found?.message).toContain("only for OpenAI models");
  });

  it("refuses web_search by default", () => {
    // Act
    const found = findUnsupportedInput(
      { messages: [], tools: [{ type: "web_search" }] },
      "chat"
    );

    // Assert
    expect(found?.toolType).toBe("web_search");
  });

  it("still refuses another hosted tool when web search is allowed", () => {
    // Act
    const found = findUnsupportedInput(
      {
        input: "hi",
        tools: [{ type: "web_search" }, { type: "code_interpreter" }],
      },
      "responses",
      allowed
    );

    // Assert
    expect(found).toMatchObject({
      param: "tools[1]",
      toolType: "code_interpreter",
    });
    expect(found?.message).toContain("code_interpreter");
  });

  it("still refuses web_search_options of a chat request", () => {
    // Act
    const found = findUnsupportedInput(
      { messages: [], web_search_options: {} },
      "chat",
      allowed
    );

    // Assert
    expect(found?.param).toBe("web_search_options");
  });

  it("says web search is not available for a model without a search price", () => {
    // Act
    const found = findUnsupportedInput(
      { input: "hi", tools: [{ type: "web_search" }] },
      "responses",
      { webSearch: "unpriced" }
    );

    // Assert
    expect(found?.message).toContain("Для этой модели веб-поиск недоступен");
    expect(found?.toolType).toBe("web_search");
  });
});

describe("findUnsupportedInput and tools the client runs", () => {
  const weatherFunction = {
    type: "function",
    name: "get_weather",
    parameters: { type: "object", properties: {} },
  };

  it.each([
    ["custom", { type: "custom", name: "run_sql" }],
    ["apply_patch", { type: "apply_patch" }],
    ["tool_search", { type: "tool_search" }],
    ["a local shell", { type: "shell" }],
    [
      "a shell with a local environment",
      { type: "shell", environment: { type: "local" } },
    ],
  ])("lets %s through", (_name, tool) => {
    // Act
    const found = findUnsupportedInput(
      { input: "hi", tools: [tool] },
      "responses",
      notAllowed
    );

    // Assert
    expect(found).toBeNull();
  });

  it("lets a namespace of function and custom tools through", () => {
    // Arrange
    const body = {
      input: "hi",
      tools: [
        {
          type: "namespace",
          name: "weather",
          description: "Weather tools",
          tools: [
            { ...weatherFunction, defer_loading: true },
            { type: "custom", name: "raw" },
          ],
        },
        { type: "tool_search" },
      ],
    };

    // Act
    const found = findUnsupportedInput(body, "responses", notAllowed);

    // Assert
    expect(found).toBeNull();
  });

  it("refuses a provider-run tool inside a namespace and names its path", () => {
    // Arrange
    const body = {
      input: "hi",
      tools: [
        weatherFunction,
        {
          type: "namespace",
          name: "mixed",
          tools: [weatherFunction, { type: "code_interpreter" }],
        },
      ],
    };

    // Act
    const found = findUnsupportedInput(body, "responses", allowed);

    // Assert
    expect(found).toMatchObject({
      param: "tools[1].tools[1]",
      toolType: "code_interpreter",
    });
  });

  it("refuses web_search inside a namespace even when web search is allowed", () => {
    // Act
    const found = findUnsupportedInput(
      {
        input: "hi",
        tools: [
          { type: "namespace", name: "n", tools: [{ type: "web_search" }] },
        ],
      },
      "responses",
      allowed
    );

    // Assert
    expect(found).toMatchObject({
      param: "tools[0].tools[0]",
      toolType: "web_search",
    });
  });

  it("refuses a shell that runs in a hosted container", () => {
    // Act
    const found = findUnsupportedInput(
      {
        input: "hi",
        tools: [{ type: "shell", environment: { type: "container_auto" } }],
      },
      "responses",
      notAllowed
    );

    // Assert
    expect(found).toMatchObject({ param: "tools[0]", toolType: "shell" });
  });

  it("lists what is allowed in the refusal of an unknown tool", () => {
    // Act
    const found = findUnsupportedInput(
      { input: "hi", tools: [{ type: "image_generation" }] },
      "responses",
      notAllowed
    );

    // Assert
    expect(found?.message).toContain("«image_generation»");
    expect(found?.message).toContain("namespace");
    expect(found?.message).toContain("tool_search");
  });
});
