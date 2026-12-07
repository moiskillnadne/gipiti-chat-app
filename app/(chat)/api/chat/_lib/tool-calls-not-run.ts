import type { StepResult, ToolSet } from "ai";

/** The slice of a finished step the check reads. */
export type ToolCallsNotRunStep = Pick<
  StepResult<ToolSet>,
  "finishReason" | "rawFinishReason" | "toolCalls"
>;

export type ToolCallsNotRunLog = {
  finishReason: ToolCallsNotRunStep["finishReason"];
  rawFinishReason: string | undefined;
  toolNames: string[];
};

/** The SDK runs a tool only after a step that finished with one of these. */
const TOOL_RUNNING_FINISH_REASONS: readonly string[] = ["stop", "tool-calls"];

/**
 * What to log when a step issued tool calls that this app executes itself but
 * the step's finish reason keeps the SDK from running them. Returns null when
 * nothing was dropped. Carries no message text and no tool input.
 */
export const describeToolCallsNotRun = (
  step: ToolCallsNotRunStep
): ToolCallsNotRunLog | null => {
  if (TOOL_RUNNING_FINISH_REASONS.includes(step.finishReason)) {
    return null;
  }
  const toolNames = step.toolCalls
    .filter((toolCall) => !toolCall.providerExecuted)
    .map((toolCall) => toolCall.toolName);
  if (toolNames.length === 0) {
    return null;
  }
  return {
    finishReason: step.finishReason,
    rawFinishReason: step.rawFinishReason,
    toolNames,
  };
};

/** Writes the `[tool-call-not-run]` warning for a step; never throws. */
export const warnIfToolCallsNotRun = (
  step: ToolCallsNotRunStep,
  context: { chatId: string; modelId: string }
): void => {
  try {
    const description = describeToolCallsNotRun(step);
    if (description) {
      console.warn("[tool-call-not-run]", { ...context, ...description });
    }
  } catch {
    // Diagnostics must never reach the stream.
  }
};
