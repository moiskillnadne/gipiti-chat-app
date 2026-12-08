import { describe, expect, it } from "vitest";

import {
  findUnsupportedInput,
  listUnrecognizedToolTypes,
} from "@/server/modules/public-api/validate-request-body";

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
    expect(found?.message).toContain("для моделей OpenAI");
    expect(found?.message).toContain("for OpenAI models");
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

describe("findUnsupportedInput and the tool deny-list", () => {
  const weatherFunction = {
    type: "function",
    name: "get_weather",
    parameters: { type: "object", properties: {} },
  };

  it.each([
    ["a function", weatherFunction],
    ["a flat function without a type", { function: { name: "g" } }],
    ["custom", { type: "custom", name: "run_sql" }],
    ["apply_patch", { type: "apply_patch" }],
    ["tool_search", { type: "tool_search" }],
    ["a shell without an environment", { type: "shell" }],
    [
      "a shell with a local environment",
      { type: "shell", environment: { type: "local" } },
    ],
    ["mcp", { type: "mcp", server_label: "s", server_url: "https://x.test" }],
    ["computer_use_preview", { type: "computer_use_preview" }],
    ["local_shell", { type: "local_shell" }],
    ["an Anthropic bash tool", { type: "bash_20250124", name: "bash" }],
    ["an unknown type", { type: "unknown_tool_xyz" }],
    [
      "a namespace of function, custom, mcp and unknown members",
      {
        type: "namespace",
        name: "n",
        tools: [
          weatherFunction,
          { type: "custom", name: "raw" },
          { type: "mcp" },
          { type: "unknown_tool_xyz" },
        ],
      },
    ],
    ["a namespace without tools", { type: "namespace", name: "n" }],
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

  it.each([
    ["code_interpreter", { type: "code_interpreter" }, "code_interpreter"],
    ["CODE_INTERPRETER", { type: "CODE_INTERPRETER" }, "CODE_INTERPRETER"],
    ["image_generation", { type: "image_generation" }, "image_generation"],
    ["file_search", { type: "file_search" }, "file_search"],
    ["container", { type: "container" }, "container"],
    [
      "code_execution_20250825",
      { type: "code_execution_20250825" },
      "code_execution_20250825",
    ],
    [
      "a shell in a hosted container",
      { type: "shell", environment: { type: "container_auto" } },
      "shell",
    ],
    [
      "web_search_preview",
      { type: "web_search_preview" },
      "web_search_preview",
    ],
    [
      "web_search_20250305",
      { type: "web_search_20250305" },
      "web_search_20250305",
    ],
    ["x_search", { type: "x_search" }, "x_search"],
    ["google_search", { type: "google_search" }, "google_search"],
    ["google_maps", { type: "google_maps" }, "google_maps"],
    [
      "collections_search",
      { type: "collections_search" },
      "collections_search",
    ],
    [
      "enterprise_web_search",
      { type: "enterprise_web_search" },
      "enterprise_web_search",
    ],
    ["Web_Search", { type: "Web_Search" }, "Web_Search"],
    ["WEB_SEARCH", { type: "WEB_SEARCH" }, "WEB_SEARCH"],
    [
      "a shell with a null environment",
      { type: "shell", environment: null },
      "shell",
    ],
  ])("refuses %s even when web search is allowed", (_name, tool, toolType) => {
    // Act
    const found = findUnsupportedInput(
      { input: "hi", tools: [weatherFunction, tool] },
      "responses",
      allowed
    );

    // Assert
    expect(found).toMatchObject({ param: "tools[1]", toolType });
  });

  it("names the refused tool in the deny-list text", () => {
    // Act
    const found = findUnsupportedInput(
      { input: "hi", tools: [{ type: "image_generation" }] },
      "responses",
      notAllowed
    );

    // Assert
    expect(found?.message).toContain("«image_generation»");
    expect(found?.message).toContain("Остальные инструменты разрешены");
    expect(found?.message).toContain("Other tools are allowed");
  });

  it.each(["wrong_route", "wrong_model", "unpriced"] as const)(
    "refuses web_search when the rule is %s",
    (webSearch) => {
      // Act
      const found = findUnsupportedInput(
        { input: "hi", tools: [{ type: "web_search" }] },
        "responses",
        { webSearch }
      );

      // Assert
      expect(found).toMatchObject({
        param: "tools[0]",
        toolType: "web_search",
      });
    }
  );

  it("refuses an item of tools that is not an object", () => {
    // Act
    const found = findUnsupportedInput(
      { input: "hi", tools: ["code_interpreter"] },
      "responses",
      notAllowed
    );

    // Assert
    expect(found?.param).toBe("tools[0]");
    expect(found?.toolType).toBeUndefined();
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

  it("refuses a namespace whose type is in another case, with a denied member", () => {
    // Act
    const found = findUnsupportedInput(
      {
        input: "hi",
        tools: [{ type: "Namespace", tools: [{ type: "file_search" }] }],
      },
      "responses",
      notAllowed
    );

    // Assert
    expect(found).toMatchObject({
      param: "tools[0].tools[0]",
      toolType: "file_search",
    });
  });

  it("refuses a namespace inside a namespace", () => {
    // Act
    const found = findUnsupportedInput(
      {
        input: "hi",
        tools: [
          {
            type: "namespace",
            tools: [weatherFunction, { type: "namespace", tools: [] }],
          },
        ],
      },
      "responses",
      notAllowed
    );

    // Assert
    expect(found).toMatchObject({ param: "tools[0].tools[1]" });
  });

  it("lets tool_search through although it ends in _search", () => {
    expect(
      findUnsupportedInput(
        { input: "hi", tools: [{ type: "tool_search" }] },
        "responses",
        notAllowed
      )
    ).toBeNull();
  });

  it("refuses an unsafe denied type without echoing it", () => {
    // Act
    const found = findUnsupportedInput(
      { input: "hi", tools: [{ type: "code_execution<script>" }] },
      "responses",
      notAllowed
    );

    // Assert
    expect(found?.param).toBe("tools[0]");
    expect(found?.toolType).toBeUndefined();
    expect(found?.message).not.toContain("<script>");
  });

  it("gives a malformed tools field its own text", () => {
    // Act
    const notArray = findUnsupportedInput({ tools: {} }, "chat");
    const notObject = findUnsupportedInput({ tools: [1] }, "chat");

    // Assert
    expect(notArray?.message).toContain("tools must be an array of objects");
    expect(notObject?.message).toContain("tools must be an array of objects");
  });
});

describe("listUnrecognizedToolTypes", () => {
  it("lists distinct lower-cased unknown types, namespace members included", () => {
    // Act
    const types = listUnrecognizedToolTypes({
      tools: [
        { type: "function" },
        { function: { name: "f" } },
        { type: "Computer_Use" },
        { type: "computer_use" },
        {
          type: "namespace",
          tools: [{ type: "bash_20250124" }, { type: "mcp" }],
        },
        { type: "web_search" },
      ],
    });

    // Assert
    expect(types).toEqual(["computer_use", "bash_20250124"]);
  });

  it("skips unsafe types, caps the list and ignores a missing tools field", () => {
    // Arrange
    const many = Array.from({ length: 15 }, (_, index) => ({
      type: `t${index}`,
    }));

    // Act + Assert
    expect(listUnrecognizedToolTypes({ tools: [{ type: "a<b>" }] })).toEqual(
      []
    );
    expect(listUnrecognizedToolTypes({ tools: many })).toHaveLength(10);
    expect(listUnrecognizedToolTypes({})).toEqual([]);
  });
});
