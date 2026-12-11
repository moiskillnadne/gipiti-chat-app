import { describe, expect, it } from "vitest";

import {
  affordableOutputTokens,
  affordableSearchCalls,
  DEFAULT_MAX_OUTPUT_TOKENS,
  detectShape,
  estimateInputTokens,
  estimateRequestCost,
  MIN_OUTPUT_TOKENS,
  resolveOutputCap,
  TOKENS_PER_IMAGE,
  WEB_SEARCH_CONTEXT_TOKENS,
  WEB_SEARCH_MAX_CALLS,
  WEB_SEARCH_MIN_ANSWER_TOKENS,
} from "@/server/modules/public-api/estimate-cost";
import type { ModelPricing } from "@/server/modules/public-api/model-pricing";
import { EFFORT_ONLY_REASONING_TOKENS } from "@/server/modules/public-api/reasoning-estimate";

const PRICING: ModelPricing = {
  inputUsdPerToken: 0.000_001,
  outputUsdPerToken: 0.000_005,
  cachedInputUsdPerToken: null,
  maxInputUsdPerToken: 0.000_002,
  maxOutputUsdPerToken: 0.000_01,
  variesByProvider: false,
  webSearchUsdPerCall: null,
};

/** A provider whose reasoning tokens count inside the cap: no effort surcharge. */
const INSIDE_CAP_MODEL = "openai/gpt-test";
const ANTHROPIC_MODEL = "anthropic/claude-test";

const okEstimate = (
  body: Record<string, unknown>,
  shape: "chat" | "responses" = "chat"
) => {
  const result = estimateRequestCost({
    body,
    shape,
    pricing: PRICING,
    gatewayModelId: INSIDE_CAP_MODEL,
  });
  if (result.kind !== "ok") {
    throw new Error(`expected ok, got ${result.message}`);
  }

  return result.estimate;
};

describe("estimateInputTokens", () => {
  it("is the UTF-8 size of the body over 3, rounded up", () => {
    // Arrange
    const body = {
      model: "m",
      messages: [{ role: "user", content: "привет" }],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(body)).length;

    // Act + Assert
    expect(estimateInputTokens(body)).toBe(Math.ceil(bytes / 3));
  });

  const imagePart = (url: string) => ({
    type: "image_url",
    image_url: { url },
  });
  const dataImage = (length: number) =>
    `data:image/png;base64,${"A".repeat(length)}`;

  it("counts an inline image part as a flat amount, not by its base64", () => {
    // Arrange
    const small = { c: [imagePart(dataImage(10))] };
    const huge = { c: [imagePart(dataImage(1_000_000))] };

    // Act + Assert
    expect(estimateInputTokens(huge)).toBe(estimateInputTokens(small));
    expect(TOKENS_PER_IMAGE).toBe(3000);
    expect(estimateInputTokens(huge)).toBeGreaterThanOrEqual(TOKENS_PER_IMAGE);
  });

  it("counts a remote image part the same flat amount", () => {
    // Arrange
    const remote = { c: [imagePart("https://example.com/a.png")] };
    const inline = { c: [imagePart(dataImage(10))] };

    // Act + Assert
    expect(estimateInputTokens(remote)).toBeGreaterThanOrEqual(
      TOKENS_PER_IMAGE
    );
    expect(estimateInputTokens(remote)).toBeLessThan(
      estimateInputTokens(inline) + 50
    );
  });

  it("reads a string image_url and a Responses input_image", () => {
    // Arrange
    const chatString = {
      c: [{ type: "image_url", image_url: dataImage(500) }],
    };
    const responses = {
      input: [{ type: "input_image", image_url: dataImage(500_000) }],
    };

    // Act + Assert
    expect(estimateInputTokens(chatString)).toBeLessThan(
      TOKENS_PER_IMAGE + 100
    );
    expect(estimateInputTokens(responses)).toBeLessThan(TOKENS_PER_IMAGE + 100);
  });

  it("counts every image part separately", () => {
    // Arrange
    const part = imagePart(dataImage(10));

    // Act
    const one = estimateInputTokens({ c: [part] });
    const two = estimateInputTokens({ c: [part, part] });

    // Assert
    expect(two - one).toBeGreaterThanOrEqual(TOKENS_PER_IMAGE);
  });

  it.each([
    [
      "file_data of a file part",
      (filler: string) => ({
        type: "file",
        file: { file_data: `data:application/pdf;base64,${filler}` },
      }),
    ],
    [
      "file_data of an input_file",
      (filler: string) => ({
        type: "input_file",
        file_data: `data:application/pdf;base64,${filler}`,
      }),
    ],
    [
      "audio data",
      (filler: string) => ({
        type: "input_audio",
        input_audio: { data: `data:audio/wav;base64,${filler}` },
      }),
    ],
    [
      "plain text that starts with data:,",
      (filler: string) => ({ type: "text", text: `data:,${filler}` }),
    ],
    [
      "a non-image data URL in an image part",
      (filler: string) => ({
        type: "image_url",
        image_url: { url: `data:text/html;base64,${filler}` },
      }),
    ],
    [
      "a data:image string outside an image part",
      (filler: string) => ({
        type: "text",
        text: `data:image/png;base64,${filler}`,
      }),
    ],
  ])("does not shrink %s to a flat amount", (_name, buildPart) => {
    // Arrange
    const part = buildPart("B".repeat(300_000));

    // Act
    const tokens = estimateInputTokens({ c: [part] });

    // Assert
    expect(tokens).toBeGreaterThan(100_000);
  });

  it("does not take ordinary text that mentions data: for an image", () => {
    // Act
    const tokens = estimateInputTokens({ text: "the data: field" });

    // Assert
    expect(tokens).toBeLessThan(TOKENS_PER_IMAGE);
  });
});

describe("detectShape", () => {
  it("uses the only allowed shape", () => {
    expect(detectShape({ input: "x" }, ["chat"])).toBe("chat");
    expect(detectShape({ messages: [] }, ["responses"])).toBe("responses");
  });

  it("tells the shape of a body on a route that allows both", () => {
    expect(detectShape({ input: "x" }, ["chat", "responses"])).toBe(
      "responses"
    );
    expect(
      detectShape({ messages: [], input: "x" }, ["chat", "responses"])
    ).toBe("chat");
    expect(detectShape({ messages: [] }, ["chat", "responses"])).toBe("chat");
  });
});

describe("estimateRequestCost", () => {
  it("prices the requested cap and the minimum at the highest prices", () => {
    // Arrange
    const body = { model: "m", messages: [], max_tokens: 1000 };

    // Act
    const estimate = okEstimate(body);

    // Assert
    const inputUsd = estimate.inputTokens * PRICING.maxInputUsdPerToken;
    expect(estimate.requestedOutputTokens).toBe(1000);
    expect(estimate.wantedUsd).toBeCloseTo(inputUsd + 1000 * 0.000_01, 12);
    expect(estimate.minimumUsd).toBeCloseTo(
      inputUsd + MIN_OUTPUT_TOKENS * 0.000_01,
      12
    );
  });

  it("uses the default cap when the client gave none", () => {
    // Act
    const estimate = okEstimate({ model: "m", messages: [] });

    // Assert
    expect(estimate.requestedOutputTokens).toBeNull();
    expect(estimate.wantedUsd).toBeCloseTo(
      estimate.inputTokens * PRICING.maxInputUsdPerToken +
        DEFAULT_MAX_OUTPUT_TOKENS * 0.000_01,
      12
    );
  });

  it("prefers the lowest of max_completion_tokens and max_tokens", () => {
    // Act
    const estimate = okEstimate({
      max_completion_tokens: 500,
      max_tokens: 300,
    });

    // Assert
    expect(estimate.requestedOutputTokens).toBe(300);
  });

  it("reads max_output_tokens for the Responses shape", () => {
    // Act
    const estimate = okEstimate(
      { input: "x", max_output_tokens: 700 },
      "responses"
    );

    // Assert
    expect(estimate.requestedOutputTokens).toBe(700);
  });

  it("multiplies the output side by n", () => {
    // Arrange
    const single = okEstimate({ max_tokens: 1000 });

    // Act
    const triple = okEstimate({ max_tokens: 1000, n: 3 });

    // Assert
    const singleOutputUsd =
      single.wantedUsd - single.inputTokens * PRICING.maxInputUsdPerToken;
    const tripleOutputUsd =
      triple.wantedUsd - triple.inputTokens * PRICING.maxInputUsdPerToken;
    expect(triple.choiceCount).toBe(3);
    expect(tripleOutputUsd).toBeCloseTo(3 * singleOutputUsd, 12);
  });

  it.each([0, -5, 1.5, "100", Number.NaN])("refuses max_tokens %s", (value) => {
    // Act
    const result = estimateRequestCost({
      body: { max_tokens: value },
      shape: "chat",
      pricing: PRICING,
      gatewayModelId: INSIDE_CAP_MODEL,
    });

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param: "max_tokens" });
  });

  it.each([0, 9, 2.5, "2"])("refuses n = %s", (value) => {
    // Act
    const result = estimateRequestCost({
      body: { n: value },
      shape: "chat",
      pricing: PRICING,
      gatewayModelId: INSIDE_CAP_MODEL,
    });

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param: "n" });
  });

  it("accepts n = 1 on the Responses shape and refuses any other", () => {
    // Act + Assert
    expect(okEstimate({ input: "x", n: 1 }, "responses").choiceCount).toBe(1);
    for (const n of [2, 99, 0, "1"]) {
      expect(
        estimateRequestCost({
          body: { input: "x", n },
          shape: "responses",
          pricing: PRICING,
          gatewayModelId: INSIDE_CAP_MODEL,
        })
      ).toMatchObject({ kind: "invalid", param: "n" });
    }
  });
});

describe("estimateRequestCost refusals", () => {
  const refusal = (
    body: Record<string, unknown>,
    shape: "chat" | "responses" = "chat"
  ) =>
    estimateRequestCost({
      body,
      shape,
      pricing: PRICING,
      gatewayModelId: INSIDE_CAP_MODEL,
    });

  it.each([
    [
      "a file_url on a file part",
      {
        messages: [
          {
            role: "user",
            content: [{ type: "file", file: { file_url: "https://x/f.pdf" } }],
          },
        ],
      },
      "chat",
      "messages[0].content[0]",
    ],
    [
      "a file_url on input_file",
      { input: [{ type: "input_file", file_url: "https://x/f.pdf" }] },
      "responses",
      "input[0]",
    ],
    [
      "a file_id on a chat file part",
      {
        messages: [
          {
            role: "user",
            content: [{ type: "file", file: { file_id: "file-1" } }],
          },
        ],
      },
      "chat",
      "messages[0].content[0]",
    ],
    [
      "a file_id on an input_image",
      { input: [{ type: "input_image", file_id: "file-1" }] },
      "responses",
      "input[0].file_id",
    ],
  ] as const)("refuses %s", (_name, body, shape, param) => {
    // Act
    const result = refusal(body as Record<string, unknown>, shape);

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param });
    expect((result as { message: string }).message).toContain("inline");
  });

  it.each([
    ["previous_response_id", { input: "x", previous_response_id: "resp_1" }],
    ["conversation", { input: "x", conversation: "conv_1" }],
    ["prompt", { input: "x", prompt: { id: "pmpt_1" } }],
  ])("refuses %s on Responses", (param, body) => {
    expect(refusal(body, "responses")).toMatchObject({
      kind: "invalid",
      param,
    });
  });

  it("does not touch a property named file_id inside a tool schema", () => {
    // Arrange
    const body = {
      messages: [],
      tools: [
        {
          type: "function",
          function: {
            name: "f",
            parameters: { properties: { file_id: { type: "string" } } },
          },
        },
      ],
    };

    // Act + Assert
    expect(refusal(body).kind).toBe("ok");
  });

  it.each([
    "web_search_preview",
    "code_interpreter",
    "image_generation",
    "file_search",
    "x_search",
  ])("refuses the denied tool %s", (type) => {
    // Act
    const result = refusal({ messages: [], tools: [{ type }] });

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param: "tools[0]" });
    expect((result as { message: string }).message).toContain(
      type === "x_search" || type === "web_search_preview"
        ? 'Only {"type": "web_search"} is supported'
        : `The tool "${type}" is not supported`
    );
  });

  it.each(["computer_use", "mcp", "unknown_tool_xyz"])(
    "lets the tool %s through",
    (type) => {
      expect(refusal({ messages: [], tools: [{ type }] }).kind).toBe("ok");
    }
  );

  it("names the route and model rule when web_search is refused", () => {
    // Act
    const result = refusal({ messages: [], tools: [{ type: "web_search" }] });

    // Assert
    expect(result).toMatchObject({
      kind: "invalid",
      param: "tools[0]",
      toolType: "web_search",
    });
    expect((result as { message: string }).message).toContain(
      "on /v1/responses for OpenAI models"
    );
  });

  it("refuses one hosted tool among function tools", () => {
    // Act
    const result = refusal({
      messages: [],
      tools: [
        { type: "function", function: { name: "f" } },
        { type: "code_interpreter" },
      ],
    });

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param: "tools[1]" });
    expect((result as { message: string }).message).toContain(
      "«code_interpreter»"
    );
  });

  it("does not repeat back a tool type that is not a plain identifier", () => {
    // Act
    const result = refusal({
      messages: [],
      tools: [{ type: "web_search<script>alert(1)</script>" }],
    });

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param: "tools[0]" });
    expect((result as { message: string }).message).not.toContain("<script>");
  });

  it("refuses tools that are not an array", () => {
    expect(
      refusal({ messages: [], tools: { type: "function" } })
    ).toMatchObject({ kind: "invalid", param: "tools" });
  });

  it("refuses web_search_options", () => {
    expect(refusal({ messages: [], web_search_options: {} })).toMatchObject({
      kind: "invalid",
      param: "web_search_options",
    });
  });

  it("allows function tools and a flat tool with a function key but no type", () => {
    // Act + Assert
    expect(
      refusal({
        messages: [],
        tools: [
          { type: "function", function: { name: "f" } },
          { function: { name: "g" } },
        ],
      }).kind
    ).toBe("ok");
    expect(
      refusal(
        {
          input: "x",
          tools: [{ type: "function", name: "f", parameters: {} }],
        },
        "responses"
      ).kind
    ).toBe("ok");
  });

  it("validates all three cap fields on every shape", () => {
    // Act + Assert
    expect(refusal({ max_output_tokens: 0 })).toMatchObject({
      kind: "invalid",
      param: "max_output_tokens",
    });
    expect(refusal({ input: "x", max_tokens: -1 }, "responses")).toMatchObject({
      kind: "invalid",
      param: "max_tokens",
    });
  });

  it("takes the lowest of all three cap fields on every shape", () => {
    // Act
    const estimate = okEstimate({
      max_completion_tokens: 900,
      max_tokens: 700,
      max_output_tokens: 300,
    });
    const responses = okEstimate(
      { input: "x", max_output_tokens: 900, max_tokens: 200 },
      "responses"
    );

    // Assert
    expect(estimate.requestedOutputTokens).toBe(300);
    expect(responses.requestedOutputTokens).toBe(200);
  });
});

const outputUsdOf = (estimate: ReturnType<typeof okEstimate>): number =>
  estimate.wantedUsd - estimate.inputTokens * PRICING.maxInputUsdPerToken;

describe("a requested reasoning budget", () => {
  it.each([
    ["reasoning", "max_tokens"],
    ["thinking", "budget_tokens"],
    ["thinking", "budgetTokens"],
  ])("is added to the output estimate (%s.%s)", (container, field) => {
    // Arrange
    const plain = okEstimate({ max_tokens: 1000 });

    // Act
    const withBudget = okEstimate({
      max_tokens: 1000,
      [container]: { [field]: 600 },
    });

    // Assert
    expect(withBudget.reasoningBudgetTokens).toBe(600);
    expect(outputUsdOf(withBudget) - outputUsdOf(plain)).toBeCloseTo(
      600 * PRICING.maxOutputUsdPerToken,
      12
    );
  });

  it("counts at most the output cap", () => {
    // Arrange
    const plain = okEstimate({ max_tokens: 1000 });

    // Act
    const huge = okEstimate({
      max_tokens: 1000,
      thinking: { budget_tokens: 5_000_000 },
    });

    // Assert
    expect(outputUsdOf(huge) - outputUsdOf(plain)).toBeCloseTo(
      1000 * PRICING.maxOutputUsdPerToken,
      12
    );
  });

  it("is refused when it is not a positive integer", () => {
    // Act
    const result = estimateRequestCost({
      body: { thinking: { budget_tokens: 0 } },
      shape: "chat",
      pricing: PRICING,
      gatewayModelId: INSIDE_CAP_MODEL,
    });

    // Assert
    expect(result).toMatchObject({
      kind: "invalid",
      param: "thinking.budget_tokens",
    });
  });

  it("lowers the affordable cap so cap plus budget fit the reserved money", () => {
    // Arrange
    const estimate = okEstimate({
      max_tokens: 4000,
      reasoning: { max_tokens: 300 },
    });
    const inputUsd = estimate.inputTokens * PRICING.maxInputUsdPerToken;

    // Act
    const small = affordableOutputTokens({
      budgetUsd: inputUsd + 1000 * PRICING.maxOutputUsdPerToken,
      estimate,
      pricing: PRICING,
    });
    const tight = affordableOutputTokens({
      budgetUsd: inputUsd + 400 * PRICING.maxOutputUsdPerToken,
      estimate,
      pricing: PRICING,
    });

    // Assert
    expect(small).toBe(700);
    expect(tight).toBe(200);
  });
});

describe("affordableOutputTokens and resolveOutputCap", () => {
  const estimate = okEstimate({ max_tokens: 4000 });
  const inputUsd = estimate.inputTokens * PRICING.maxInputUsdPerToken;

  it("is what the budget pays for after the input", () => {
    // Act
    const tokens = affordableOutputTokens({
      budgetUsd: inputUsd + 1000 * 0.000_01,
      estimate,
      pricing: PRICING,
    });

    // Assert
    expect(tokens).toBe(1000);
  });

  it("is zero, never negative, when the budget does not cover the input", () => {
    expect(
      affordableOutputTokens({
        budgetUsd: inputUsd / 2,
        estimate,
        pricing: PRICING,
      })
    ).toBe(0);
  });

  it("splits the output budget across n completions", () => {
    // Arrange
    const multi = okEstimate({ max_tokens: 4000, n: 2 });

    // Act
    const tokens = affordableOutputTokens({
      budgetUsd:
        multi.inputTokens * PRICING.maxInputUsdPerToken + 1000 * 0.000_01,
      estimate: multi,
      pricing: PRICING,
    });

    // Assert
    expect(tokens).toBe(500);
  });

  it("sends the lower of the requested and the affordable cap", () => {
    expect(resolveOutputCap({ estimate, affordableTokens: 1000 })).toBe(1000);
    expect(resolveOutputCap({ estimate, affordableTokens: 90_000 })).toBe(4000);
  });

  it("sends the default cap, lowered to the budget, when none was requested", () => {
    // Arrange
    const unset = okEstimate({});

    // Act + Assert
    expect(
      resolveOutputCap({ estimate: unset, affordableTokens: 200_000 })
    ).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(resolveOutputCap({ estimate: unset, affordableTokens: 600 })).toBe(
      600
    );
  });
});

describe("file parts are refused for now", () => {
  it.each([
    [
      "a file part with file_data",
      {
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "a" },
              {
                type: "file",
                file: { file_data: "data:application/pdf;base64,AAAA" },
              },
            ],
          },
        ],
      },
      "chat",
      "messages[0].content[1]",
    ],
    [
      "an input_file with file_data",
      {
        input: [
          {
            role: "user",
            content: [{ type: "input_file", file_data: "AAAA" }],
          },
        ],
      },
      "responses",
      "input[0].content[0]",
    ],
  ] as const)(
    "refuses %s with the part's path",
    (_name, body, shape, param) => {
      // Act
      const result = estimateRequestCost({
        body: body as unknown as Record<string, unknown>,
        shape,
        pricing: PRICING,
        gatewayModelId: INSIDE_CAP_MODEL,
      });

      // Assert
      expect(result).toMatchObject({ kind: "invalid", param });
      expect((result as { message: string }).message).toContain(
        "not supported yet"
      );
    }
  );

  it("still accepts audio and counts its bytes", () => {
    // Arrange
    const body = {
      messages: [
        {
          role: "user",
          content: [
            {
              type: "input_audio",
              input_audio: { data: "A".repeat(90_000), format: "wav" },
            },
          ],
        },
      ],
    };

    // Act
    const estimate = okEstimate(body);

    // Assert
    expect(estimate.inputTokens).toBeGreaterThan(30_000);
  });
});

describe("reasoning asked by effort only", () => {
  const priceOf = (body: Record<string, unknown>, gatewayModelId: string) => {
    const result = estimateRequestCost({
      body: { max_tokens: 1000, ...body },
      shape: "chat",
      pricing: PRICING,
      gatewayModelId,
    });
    if (result.kind !== "ok") {
      throw new Error(result.message);
    }

    return result.estimate;
  };
  const outputTokensOf = (estimate: ReturnType<typeof okEstimate>): number =>
    outputUsdOf(estimate) /
    (estimate.choiceCount * PRICING.maxOutputUsdPerToken);

  it.each([
    { reasoning_effort: "high" },
    { reasoning: { effort: "medium" } },
    { reasoning: { enabled: true } },
    { thinking: { type: "enabled" } },
    { thinking: { type: "adaptive" } },
    { reasoning: { summary: "auto" } },
    { reasoning: {} },
    { include_reasoning: true },
  ])("adds %o for an anthropic model", (extra) => {
    // Act
    const estimate = priceOf(extra, ANTHROPIC_MODEL);

    // Assert
    expect(estimate.effortReasoningTokens).toBe(EFFORT_ONLY_REASONING_TOKENS);
    expect(outputTokensOf(estimate)).toBeCloseTo(1000 + 32_000, 3);
  });

  it.each(["openai/gpt-test", "google/gemini-test"])(
    "adds nothing for include_reasoning true on %s",
    (model) => {
      expect(
        priceOf({ include_reasoning: true }, model).effortReasoningTokens
      ).toBe(0);
    }
  );

  it("adds nothing for include_reasoning false", () => {
    expect(
      priceOf({ include_reasoning: false }, ANTHROPIC_MODEL)
        .effortReasoningTokens
    ).toBe(0);
  });

  it.each(["openai/gpt-test", "google/gemini-test"])(
    "adds nothing for %s, which counts reasoning inside the cap",
    (model) => {
      expect(
        priceOf({ reasoning_effort: "high" }, model).effortReasoningTokens
      ).toBe(0);
    }
  );

  it.each([
    { reasoning_effort: "none" },
    { reasoning_effort: "minimal" },
    { reasoning: { effort: "minimal" } },
    { reasoning: { effort: "none", summary: "auto" } },
    { reasoning: { enabled: false } },
    { reasoning: null },
    { thinking: { type: "disabled" } },
    {},
  ])("adds nothing for %o", (extra) => {
    expect(priceOf(extra, ANTHROPIC_MODEL).effortReasoningTokens).toBe(0);
  });

  it("leaves an explicit budget on the cap + min(budget, cap) rule", () => {
    // Act
    const estimate = priceOf(
      {
        reasoning_effort: "high",
        thinking: { type: "enabled", budget_tokens: 600 },
      },
      ANTHROPIC_MODEL
    );

    // Assert
    expect(estimate.effortReasoningTokens).toBe(0);
    expect(outputTokensOf(estimate)).toBeCloseTo(1000 + 600, 3);
  });

  it("is multiplied by n", () => {
    // Act
    const estimate = priceOf(
      { reasoning_effort: "high", n: 3 },
      ANTHROPIC_MODEL
    );

    // Assert
    expect(outputUsdOf(estimate)).toBeCloseTo(
      3 * 33_000 * PRICING.maxOutputUsdPerToken,
      9
    );
  });

  it("must fit the budget: the cap is lowered by it, and 0 left means a refusal", () => {
    // Arrange
    const estimate = priceOf({ reasoning_effort: "high" }, ANTHROPIC_MODEL);
    const inputUsd = estimate.inputTokens * PRICING.maxInputUsdPerToken;

    // Act
    const roomy = affordableOutputTokens({
      budgetUsd: inputUsd + 33_000 * PRICING.maxOutputUsdPerToken,
      estimate,
      pricing: PRICING,
    });
    const tight = affordableOutputTokens({
      budgetUsd: inputUsd + 20_000 * PRICING.maxOutputUsdPerToken,
      estimate,
      pricing: PRICING,
    });

    // Assert
    expect(roomy).toBe(1000);
    expect(tight).toBe(0);
    expect(estimate.minimumUsd).toBeGreaterThan(
      inputUsd + 32_000 * PRICING.maxOutputUsdPerToken
    );
  });
});

describe("an image part with a non-image data URL is a file in disguise", () => {
  const check = (part: Record<string, unknown>, shape: "chat" | "responses") =>
    estimateRequestCost({
      body:
        shape === "chat"
          ? { messages: [{ role: "user", content: [part] }] }
          : { input: [{ role: "user", content: [part] }] },
      shape,
      pricing: PRICING,
      gatewayModelId: INSIDE_CAP_MODEL,
    });

  it.each([
    [
      "image_url string",
      { type: "image_url", image_url: "data:application/pdf;base64,AAAA" },
      "chat",
      "messages[0].content[0]",
    ],
    [
      "image_url object",
      {
        type: "image_url",
        image_url: { url: "data:application/pdf;base64,AAAA" },
      },
      "chat",
      "messages[0].content[0]",
    ],
    [
      "input_image",
      { type: "input_image", image_url: "DATA:Application/PDF;base64,AAAA" },
      "responses",
      "input[0].content[0]",
    ],
  ] as const)("refuses a PDF data URL in %s", (_name, part, shape, param) => {
    // Act
    const result = check({ ...part }, shape);

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param });
    expect((result as { message: string }).message).toContain(
      "not supported yet"
    );
  });

  it.each([
    [
      "a PNG data URL",
      { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
      "chat",
    ],
    [
      "an upper-case PNG data URL",
      { type: "input_image", image_url: "DATA:IMAGE/PNG;base64,AAAA" },
      "responses",
    ],
    [
      "an https URL",
      { type: "image_url", image_url: "https://example.com/a.png" },
      "chat",
    ],
  ] as const)("accepts %s", (_name, part, shape) => {
    expect(check({ ...part }, shape).kind).toBe("ok");
  });
});

describe("web search in the estimate", () => {
  const SEARCH_PRICING: ModelPricing = {
    ...PRICING,
    webSearchUsdPerCall: 0.01,
  };
  const USD_PER_SEARCH = 0.01 + WEB_SEARCH_CONTEXT_TOKENS * 0.000_002;
  const searchBody = (extra: object = {}): Record<string, unknown> => ({
    model: "m",
    input: "hi",
    tools: [{ type: "web_search" }],
    ...extra,
  });
  const estimateWithSearch = (body: Record<string, unknown>) =>
    estimateRequestCost({
      body,
      shape: "responses",
      pricing: SEARCH_PRICING,
      gatewayModelId: INSIDE_CAP_MODEL,
      webSearch: "allowed",
    });
  const okSearchEstimate = (body: Record<string, unknown>) => {
    const result = estimateWithSearch(body);
    if (result.kind !== "ok") {
      throw new Error(`expected ok, got ${result.message}`);
    }

    return result.estimate;
  };

  it("has no web search without the tool", () => {
    // Act
    const estimate = okSearchEstimate({ model: "m", input: "hi" });

    // Assert
    expect(estimate.webSearch).toBeNull();
  });

  it("caps the searches at the default and prices one search", () => {
    // Act
    const { webSearch } = okSearchEstimate(searchBody());

    // Assert
    expect(webSearch?.maxCalls).toBe(WEB_SEARCH_MAX_CALLS);
    expect(webSearch?.usdPerCall).toBeCloseTo(USD_PER_SEARCH, 10);
  });

  it("adds every search to the wanted cost and one to the minimum", () => {
    // Arrange
    const plain = okEstimate({ model: "m", input: "hi" }, "responses");
    const withTool = okSearchEstimate(searchBody());
    const toolOverhead = withTool.inputTokens - plain.inputTokens;
    const inputExtraUsd = toolOverhead * PRICING.maxInputUsdPerToken;

    // Assert
    expect(withTool.wantedUsd - plain.wantedUsd - inputExtraUsd).toBeCloseTo(
      WEB_SEARCH_MAX_CALLS * USD_PER_SEARCH,
      10
    );
    expect(withTool.minimumUsd - plain.minimumUsd - inputExtraUsd).toBeCloseTo(
      USD_PER_SEARCH,
      10
    );
  });

  it.each([
    [1, 1],
    [2, 2],
    [10, WEB_SEARCH_MAX_CALLS],
  ])("takes max_tool_calls %s as %s searches", (given, expected) => {
    // Act
    const { webSearch } = okSearchEstimate(
      searchBody({ max_tool_calls: given })
    );

    // Assert
    expect(webSearch?.maxCalls).toBe(expected);
  });

  it.each([0, -1, 1.5, "2"])("refuses max_tool_calls %s", (given) => {
    // Act
    const result = estimateWithSearch(searchBody({ max_tool_calls: given }));

    // Assert
    expect(result).toMatchObject({ kind: "invalid", param: "max_tool_calls" });
  });

  it("ignores max_tool_calls when there is no web search tool", () => {
    // Act
    const result = estimateWithSearch({
      model: "m",
      input: "hi",
      max_tool_calls: 0,
    });

    // Assert
    expect(result.kind).toBe("ok");
  });

  it("refuses the tool when web search is not allowed", () => {
    // Act
    const result = estimateRequestCost({
      body: searchBody(),
      shape: "responses",
      pricing: SEARCH_PRICING,
      gatewayModelId: INSIDE_CAP_MODEL,
    });

    // Assert
    expect(result).toMatchObject({
      kind: "invalid",
      param: "tools[0]",
      toolType: "web_search",
    });
  });

  describe("affordableSearchCalls", () => {
    const estimate = okSearchEstimate(searchBody());
    const baseUsd =
      estimate.inputTokens * PRICING.maxInputUsdPerToken +
      MIN_OUTPUT_TOKENS * PRICING.maxOutputUsdPerToken;

    it("is 0 without web search", () => {
      // Act
      const calls = affordableSearchCalls({
        budgetUsd: 100,
        estimate: okEstimate({ model: "m", input: "hi" }, "responses"),
        pricing: SEARCH_PRICING,
      });

      // Assert
      expect(calls).toBe(0);
    });

    it("keeps all searches when the budget pays for them", () => {
      expect(
        affordableSearchCalls({
          budgetUsd: 100,
          estimate,
          pricing: SEARCH_PRICING,
        })
      ).toBe(WEB_SEARCH_MAX_CALLS);
    });

    it("keeps as many as the budget pays for after the input and minimum output", () => {
      expect(
        affordableSearchCalls({
          budgetUsd: baseUsd + 2.5 * USD_PER_SEARCH,
          estimate,
          pricing: SEARCH_PRICING,
        })
      ).toBe(2);
    });

    it("keeps extra searches only while a real answer still fits", () => {
      // Arrange: the minimum plus two searches' worth leaves 3 searches
      // paid but fewer than 1024 output tokens.
      const budgetUsd = baseUsd + 2 * USD_PER_SEARCH;

      // Act
      const calls = affordableSearchCalls({
        budgetUsd,
        estimate,
        pricing: SEARCH_PRICING,
      });

      // Assert
      expect(calls).toBeLessThan(WEB_SEARCH_MAX_CALLS);
      expect(calls).toBeGreaterThanOrEqual(1);
      expect(
        affordableOutputTokens({
          budgetUsd,
          estimate,
          pricing: SEARCH_PRICING,
          searchCalls: calls,
        }) >= WEB_SEARCH_MIN_ANSWER_TOKENS || calls === 1
      ).toBe(true);
    });

    it("keeps at least one search however small the budget", () => {
      expect(
        affordableSearchCalls({
          budgetUsd: 0,
          estimate,
          pricing: SEARCH_PRICING,
        })
      ).toBe(1);
    });

    it("leaves the output the money left after the kept searches", () => {
      // Arrange
      const budgetUsd =
        baseUsd + 1 * USD_PER_SEARCH + 1000 * PRICING.maxOutputUsdPerToken;

      // Act
      const tokens = affordableOutputTokens({
        budgetUsd,
        estimate,
        pricing: SEARCH_PRICING,
        searchCalls: 1,
      });

      // Assert
      expect(tokens).toBe(MIN_OUTPUT_TOKENS + 1000);
    });

    it("falls below the output minimum when one search does not fit", () => {
      // Act
      const tokens = affordableOutputTokens({
        budgetUsd: baseUsd,
        estimate,
        pricing: SEARCH_PRICING,
        searchCalls: 1,
      });

      // Assert
      expect(tokens).toBeLessThan(MIN_OUTPUT_TOKENS);
    });
  });
});
