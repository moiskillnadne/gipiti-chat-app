import { MCPClientError } from "@ai-sdk/mcp";
import { describe, expect, it } from "vitest";
import {
  failureNumbersOf,
  toIntegrationError,
} from "@/server/modules/integrations/integration-error";
import {
  describePromptShape,
  isLastingChoice,
  promptIdOf,
  readServicePrompt,
  type ServiceQuestion,
} from "@/server/modules/integrations/service-prompt";

const field = {
  type: "string",
  title: "Do you want to allow it?",
  enum: ["ALLOW_ONCE", "DENY_ONCE"],
  enumNames: ["Allow once", "Don't allow"],
};

const params = (
  overrides: Record<string, unknown> = {},
  properties: Record<string, unknown> = { approval_choice: field }
) => ({
  mode: "form",
  message: "GIPITI wants to **delete** an event\u202E",
  requestedSchema: {
    type: "object",
    properties,
    required: ["approval_choice"],
  },
  ...overrides,
});

describe("readServicePrompt", () => {
  const question = {
    kind: "choice",
    message: "GIPITI wants to **delete** an event",
    title: "Do you want to allow it?",
    description: null,
    choices: [{ value: "ALLOW_ONCE", label: "Allow once" }],
  };

  it("keeps the question and its approvals only", () => {
    expect(readServicePrompt(params())).toEqual(question);
  });

  it.each(["oneOf", "anyOf"])("reads choices given as %s", (keyword) => {
    const options = [
      { const: "ALLOW_ONCE", title: "Allow once" },
      { const: "DENY_ONCE", title: "Don't allow" },
    ];

    expect(
      readServicePrompt(
        params(
          {},
          {
            approval_choice: {
              type: "string",
              title: field.title,
              description: "About the choice",
              [keyword]: options,
            },
          }
        )
      )
    ).toEqual({ ...question, description: "About the choice" });
  });

  it.each(["APPROVE", "accept_once", "ALLOW_TOOL_ALWAYS"])(
    "takes %s as an approval",
    (value) => {
      const prompt = readServicePrompt(
        params({}, { approval_choice: { enum: [value] } })
      );

      expect(prompt).toMatchObject({ choices: [{ value }] });
    }
  );

  it.each([
    "DENY",
    "Decline_once",
    "REJECT",
    "DISALLOW",
    "BLOCK",
    "CANCEL",
    "NO",
    "NEVER",
  ])("takes %s as a refusal, which is not offered", (value) => {
    const prompt = readServicePrompt(
      params({}, { approval_choice: { enum: ["ALLOW", value] } })
    );

    expect(prompt).toMatchObject({ choices: [{ value: "ALLOW" }] });
  });

  it("logs the shape of a question without its words", () => {
    const shape = describePromptShape(
      params({ message: "secret" }, { approval_choice: field })
    );

    expect(shape).toEqual([
      {
        name: "approval_choice",
        type: "string",
        values: ["ALLOW_ONCE", "DENY_ONCE"],
      },
    ]);
  });

  it.each([
    ["a second field", params({}, { approval_choice: field, note: field })],
    ["another field", params({}, { reason: { type: "string" } })],
    ["no choices", params({}, { approval_choice: { type: "string" } })],
    ["an empty list", params({}, { approval_choice: { enum: [] } })],
    ["only refusals", params({}, { approval_choice: { enum: ["DENY"] } })],
    [
      "a choice of no known meaning",
      params({}, { approval_choice: { enum: ["ALLOW", "LATER"] } }),
    ],
    [
      "a word that only begins like one",
      params({}, { approval_choice: { enum: ["NOTIFY"] } }),
    ],
    [
      "a choice twice",
      params({}, { approval_choice: { enum: ["ALLOW", "ALLOW"] } }),
    ],
    [
      "a value with an invisible character",
      params({}, { approval_choice: { enum: ["ALLOW\u200B"] } }),
    ],
    ["a question too long to show", params({ message: "x".repeat(4001) })],
    [
      "another required field",
      {
        message: "?",
        requestedSchema: {
          type: "object",
          properties: { approval_choice: field },
          required: ["approval_choice", "password"],
        },
      },
    ],
  ])("does not guess at %s", (_case, input) => {
    expect(readServicePrompt(input)).toEqual({ kind: "unsupported" });
  });

  it("gives another id to another question or choice", () => {
    const asked = readServicePrompt(params()) as ServiceQuestion;

    expect(promptIdOf(asked)).toBe(promptIdOf({ ...asked }));
    expect(promptIdOf({ ...asked, message: "Other" })).not.toBe(
      promptIdOf(asked)
    );
    expect(promptIdOf({ ...asked, choices: asked.choices.slice(1) })).not.toBe(
      promptIdOf(asked)
    );
  });

  it("tells a lasting approval", () => {
    expect(isLastingChoice("ALLOW_TOOL_ALWAYS")).toBe(true);
    expect(isLastingChoice("ALLOW_ONCE")).toBe(false);
  });
});

describe("toIntegrationError", () => {
  it.each([
    [{ code: -32_021, statusCode: 400 }, "needs_approval"],
    [{ code: -32_602, statusCode: 400 }, "rejected"],
    [{ statusCode: 429 }, "rejected"],
    [{ statusCode: 403 }, "no_permission"],
    [{ statusCode: 503 }, "unavailable"],
    [{ code: -32_603 }, "unavailable"],
  ])("reads %j as %s", (failure, code) => {
    const numbers: { code?: number; statusCode?: number } = failure;
    const error = new MCPClientError({ message: "secret", ...numbers });

    expect(toIntegrationError(error).code).toBe(code);
    expect(failureNumbersOf(error)).toEqual({
      rpcCode: numbers.code,
      statusCode: numbers.statusCode,
    });
  });
});
