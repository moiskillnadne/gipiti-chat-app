import { describe, expect, it } from "vitest";

import { groupToolRuns } from "@/lib/messages/group-tool-runs";
import type { ChatMessage } from "@/lib/types";

type Part = ChatMessage["parts"][number];

const askPart = (state: string): Part =>
  ({ type: "tool-askUser", toolCallId: "call-1", state }) as Part;

const search = {
  type: "tool-webSearch",
  toolCallId: "call-2",
  state: "output-available",
} as Part;

describe("groupToolRuns and a question card", () => {
  it.each([
    "input-streaming",
    "input-available",
    "output-available",
    "output-error",
  ])("keeps a card in state %s out of the run group", (state) => {
    // Act
    const grouped = groupToolRuns([search, askPart(state)]);

    // Assert
    expect(grouped.map((part) => part.type)).toEqual([
      "run-group",
      "tool-askUser",
    ]);
  });
});
