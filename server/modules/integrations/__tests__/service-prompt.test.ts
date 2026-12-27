import { MCPClientError } from "@ai-sdk/mcp";
import { describe, expect, it } from "vitest";
import {
  failureNumbersOf,
  toIntegrationError,
} from "@/server/modules/integrations/integration-error";
import {
  isDenialChoice,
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
  it("keeps the question and the choices in the service's order", () => {
    expect(readServicePrompt(params())).toEqual({
      kind: "choice",
      message: "GIPITI wants to **delete** an event",
      title: "Do you want to allow it?",
      choices: [
        { value: "ALLOW_ONCE", label: "Allow once" },
        { value: "DENY_ONCE", label: "Don't allow" },
      ],
    });
  });

  it.each([
    ["a second field", params({}, { approval_choice: field, note: field })],
    ["another field", params({}, { reason: { type: "string" } })],
    ["no choices", params({}, { approval_choice: { type: "string" } })],
    ["an empty list", params({}, { approval_choice: { enum: [] } })],
    ["a choice twice", params({}, { approval_choice: { enum: ["A", "A"] } })],
    [
      "a value with an invisible character",
      params({}, { approval_choice: { enum: ["A\u200B"] } }),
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
    const question = readServicePrompt(params()) as ServiceQuestion;

    expect(promptIdOf(question)).toBe(promptIdOf({ ...question }));
    expect(promptIdOf({ ...question, message: "Other" })).not.toBe(
      promptIdOf(question)
    );
    expect(
      promptIdOf({ ...question, choices: question.choices.slice(0, 1) })
    ).not.toBe(promptIdOf(question));
  });

  it("tells a denying choice from an allowing one", () => {
    expect(isDenialChoice("DENY_ONCE")).toBe(true);
    expect(isDenialChoice("ALLOW_TOOL_ALWAYS")).toBe(false);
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
