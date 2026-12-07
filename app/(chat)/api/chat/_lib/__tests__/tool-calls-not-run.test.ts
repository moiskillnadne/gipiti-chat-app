import { describe, expect, it, vi } from "vitest";

import {
  describeToolCallsNotRun,
  type ToolCallsNotRunStep,
  warnIfToolCallsNotRun,
} from "../tool-calls-not-run";

const buildStep = (
  finishReason: ToolCallsNotRunStep["finishReason"],
  toolCalls: Array<{ toolName: string; providerExecuted?: boolean }>
): ToolCallsNotRunStep =>
  ({
    finishReason,
    rawFinishReason: "raw-reason",
    toolCalls: toolCalls.map((toolCall, index) => ({
      type: "tool-call",
      toolCallId: `call-${index}`,
      input: {},
      ...toolCall,
    })),
  }) as ToolCallsNotRunStep;

describe("describeToolCallsNotRun", () => {
  it.each(["stop", "tool-calls"] as const)(
    "returns null when the step finished with %s",
    (finishReason) => {
      expect(
        describeToolCallsNotRun(buildStep(finishReason, [{ toolName: "a" }]))
      ).toBeNull();
    }
  );

  it.each(["length", "other"] as const)(
    "describes a dropped call when the step finished with %s",
    (finishReason) => {
      expect(
        describeToolCallsNotRun(
          buildStep(finishReason, [{ toolName: "a" }, { toolName: "b" }])
        )
      ).toEqual({
        finishReason,
        rawFinishReason: "raw-reason",
        toolNames: ["a", "b"],
      });
    }
  );

  it("returns null when the step has no tool calls", () => {
    expect(describeToolCallsNotRun(buildStep("length", []))).toBeNull();
  });

  it("ignores provider-executed calls", () => {
    expect(
      describeToolCallsNotRun(
        buildStep("length", [{ toolName: "search", providerExecuted: true }])
      )
    ).toBeNull();
    expect(
      describeToolCallsNotRun(
        buildStep("other", [
          { toolName: "search", providerExecuted: true },
          { toolName: "local" },
        ])
      )?.toolNames
    ).toEqual(["local"]);
  });
});

describe("warnIfToolCallsNotRun", () => {
  it("warns once with the chat and model and no tool input", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    warnIfToolCallsNotRun(buildStep("length", [{ toolName: "a" }]), {
      chatId: "chat-1",
      modelId: "model-1",
    });

    expect(warn).toHaveBeenCalledWith("[tool-call-not-run]", {
      chatId: "chat-1",
      modelId: "model-1",
      finishReason: "length",
      rawFinishReason: "raw-reason",
      toolNames: ["a"],
    });
    warn.mockRestore();
  });

  it("does not throw on a malformed step", () => {
    expect(() =>
      warnIfToolCallsNotRun({} as ToolCallsNotRunStep, {
        chatId: "c",
        modelId: "m",
      })
    ).not.toThrow();
  });
});
