import { describe, expect, it } from "vitest";

import { isToolStepActive } from "@/lib/messages/tool-step-activity";

describe("isToolStepActive", () => {
  it.each(["input-streaming", "input-available"])(
    "is active for the last step in %s state of a streaming message",
    (toolState) => {
      const isActive = isToolStepActive({
        isLastInGroup: true,
        toolState,
        isMessageStreaming: true,
      });

      expect(isActive).toBe(true);
    }
  );

  it("is not active once the message stopped streaming, even in input-available", () => {
    const isActive = isToolStepActive({
      isLastInGroup: true,
      toolState: "input-available",
      isMessageStreaming: false,
    });

    expect(isActive).toBe(false);
  });

  it("is not active for a finished tool", () => {
    const isActive = isToolStepActive({
      isLastInGroup: true,
      toolState: "output-available",
      isMessageStreaming: true,
    });

    expect(isActive).toBe(false);
  });

  it("is not active when another step follows it", () => {
    const isActive = isToolStepActive({
      isLastInGroup: false,
      toolState: "input-available",
      isMessageStreaming: true,
    });

    expect(isActive).toBe(false);
  });
});
