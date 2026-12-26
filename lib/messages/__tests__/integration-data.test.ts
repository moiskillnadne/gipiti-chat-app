import { describe, expect, it } from "vitest";
import { formatToolName } from "@/lib/messages/format-tool-name";
import { groupToolRuns } from "@/lib/messages/group-tool-runs";
import type { ChatMessage } from "@/lib/types";

type Part = ChatMessage["parts"][number];

const call = (
  toolCallId: string,
  output: Extract<
    Part,
    { type: "tool-callIntegrationTool"; state: "output-available" }
  >["output"]
): Part => ({
  type: "tool-callIntegrationTool",
  toolCallId,
  state: "output-available",
  input: { service: "gmail", tool: "send_message" },
  output,
});

describe("integration parts of a message", () => {
  it("keeps a read in the run card and a proposed change on its own", () => {
    const read = call("read", { result: "text" });
    const change = call("change", {
      status: "awaiting_confirmation",
      actionId: "action-1",
    });

    const groups = groupToolRuns([read, change]);

    expect(groups).toEqual([
      { type: "run-group", key: "run-group-0", parts: [read] },
      change,
    ]);
  });

  it.each([
    ["create_event", "create event"],
    ["CreateIssue", "create issue"],
  ])("reads %s as %j", (name, expected) => {
    expect(formatToolName(name)).toBe(expected);
  });
});
