import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/types";
import type { IntegrationAction } from "@/server/db/schema";
import { addActionOutcomes } from "@/server/modules/integrations/action-outcomes";

const at = (minute: number): Date => new Date(Date.UTC(2026, 0, 1, 10, minute));

const user = (id: string, minute?: number): ChatMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text: id }],
  ...(minute === undefined
    ? {}
    : { metadata: { createdAt: at(minute).toISOString() } }),
});

const proposing = (id: string, actionId: string): ChatMessage => ({
  id,
  role: "assistant",
  parts: [
    {
      type: "tool-callIntegrationTool",
      toolCallId: `call-${actionId}`,
      state: "output-available",
      input: { service: "linear", tool: "UpdateIssue" },
      output: { status: "awaiting_confirmation", actionId },
    },
    { type: "text", text: "It waits for your confirmation." },
  ],
});

const action = (
  id: string,
  overrides: Partial<IntegrationAction> = {}
): IntegrationAction => ({
  id,
  userId: "user-1",
  chatId: "chat-1",
  connectionId: "connection-1",
  provider: "linear",
  toolName: "UpdateIssue",
  toolArguments: {},
  targetLabels: null,
  servicePrompt: null,
  status: "succeeded",
  resultSummary: "Their answer",
  createdAt: at(1),
  expiresAt: at(59),
  decidedAt: at(2),
  finishedAt: at(2),
  ...overrides,
});

const byId = (...actions: IntegrationAction[]) =>
  new Map(actions.map((entry) => [entry.id, entry]));

const noteOf = (message: ChatMessage | undefined): string => {
  const [part] = message?.parts ?? [];

  return part?.type === "text" && part.text.startsWith("[GIPITI")
    ? part.text
    : "";
};

const history = [user("u1", 0), proposing("a1", "one"), user("u2")];

describe("addActionOutcomes", () => {
  it("puts the news before the user's next words, and their answer into the result", () => {
    const stored = JSON.stringify(history);

    const [first, reply, next] = addActionOutcomes(
      history,
      byId(action("one")),
      at(3)
    );

    expect(first).toBe(history[0]);
    expect(noteOf(next)).toContain("Linear · update issue: approved and done.");
    expect(noteOf(next)).not.toContain("Their answer");
    expect(next?.parts[1]).toEqual({ type: "text", text: "u2" });
    expect(reply?.parts[0]).toMatchObject({
      output: {
        status: "awaiting_confirmation",
        actionId: "one",
        answerAfterConfirmation: "Their answer",
      },
    });
    expect(JSON.stringify(history)).toBe(stored);
  });

  it.each([
    ["failed", "approved, but the service did not do it."],
    ["denied", "declined by the user, not done."],
    ["unknown", "it is not known whether it was done"],
  ] as const)("says that it %s", (status, text) => {
    const messages = addActionOutcomes(
      history,
      byId(action("one", { status })),
      at(3)
    );

    expect(noteOf(messages[2])).toContain(text);
  });

  it("says nothing while it runs, then tells the message sent after it ended", () => {
    const messages = [
      user("u1", 0),
      proposing("a1", "one"),
      user("u2", 3),
      user("u3", 6),
    ];
    const running = action("one", {
      status: "running",
      finishedAt: null,
      resultSummary: null,
    });

    expect(
      addActionOutcomes(messages.slice(0, 3), byId(running), at(3))
    ).toEqual(messages.slice(0, 3));

    const later = addActionOutcomes(
      messages,
      byId(action("one", { finishedAt: at(5) })),
      at(7)
    );

    expect(later[2]).toBe(messages[2]);
    expect(noteOf(later[3])).toContain("approved and done");
  });

  it("says that the time ran out", () => {
    const expired = action("one", {
      status: "pending",
      decidedAt: null,
      finishedAt: null,
      resultSummary: null,
      expiresAt: at(5),
    });

    const messages = addActionOutcomes(history, byId(expired), at(6));

    expect(noteOf(messages[2])).toContain("not answered in time");
  });

  it("changes nothing while the card waits", () => {
    const pending = action("one", {
      status: "pending",
      decidedAt: null,
      resultSummary: null,
    });

    expect(addActionOutcomes(history, byId(pending), at(3))).toBe(history);
  });

  it("goes to the message sent after the answer, not to one sent before it", () => {
    const messages = addActionOutcomes(
      [
        user("u1", 0),
        proposing("a1", "one"),
        user("u2", 1),
        user("u3", 4),
        user("u4", 5),
      ],
      byId(action("one")),
      at(6)
    );

    expect(messages.map((message) => noteOf(message) !== "")).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);
  });

  it("goes to an older message that is answered again", () => {
    const messages = addActionOutcomes(
      [user("u1", 0), proposing("a1", "one"), user("u2", 1)],
      byId(action("one")),
      at(3)
    );

    expect(noteOf(messages[2])).toContain("approved and done");
  });

  it("stands after the reply when no user message follows it", () => {
    const messages = addActionOutcomes(
      [user("u1", 0), proposing("a1", "one")],
      byId(action("one")),
      at(3)
    );

    expect(messages).toHaveLength(3);
    expect(messages[2]?.role).toBe("user");
    expect(noteOf(messages[2])).toContain("approved and done");
  });

  it("lists several actions in order in one part", () => {
    const messages = addActionOutcomes(
      [
        user("u1", 0),
        proposing("a1", "one"),
        proposing("a2", "two"),
        user("u2"),
      ],
      byId(
        action("one"),
        action("two", { toolName: "PostComment", status: "denied" })
      ),
      at(3)
    );

    expect(messages[3]?.parts).toHaveLength(2);
    expect(noteOf(messages[3]).split("\n").slice(1, 3)).toEqual([
      "Linear · update issue: approved and done.",
      "Linear · post comment: declined by the user, not done.",
    ]);
  });
});
