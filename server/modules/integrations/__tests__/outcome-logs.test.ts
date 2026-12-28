import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callIntegrationTool } from "@/server/modules/integrations/call-tool";
import { decideIntegrationAction } from "@/server/modules/integrations/decide-action";
import { IntegrationError } from "@/server/modules/integrations/integration-error";

const mocks = vi.hoisted(() => ({
  runOnConnection: vi.fn(),
  getConnectionOfUser: vi.fn(),
  getActionOfUser: vi.fn(),
  decideAction: vi.fn(),
  finishAction: vi.fn(),
}));

vi.mock("@/server/modules/integrations/run-on-connection", () => ({
  runOnConnection: mocks.runOnConnection,
}));
vi.mock("@/server/modules/integrations/queries/connections", () => ({
  getConnectionOfUser: mocks.getConnectionOfUser,
}));
vi.mock("@/server/modules/integrations/queries/actions", () => ({
  askUser: vi.fn(),
  decideAction: mocks.decideAction,
  finishAction: mocks.finishAction,
  getActionOfUser: mocks.getActionOfUser,
  insertAction: vi.fn(),
}));

const CONNECTION = {
  id: "connection-1",
  provider: "linear",
  status: "active",
  tools: [{ name: "search", inputSchema: {}, isWrite: false }],
};
const ACTION = {
  id: "action-1",
  userId: "user-1",
  provider: "linear",
  connectionId: "connection-1",
  toolName: "UpdateIssue",
  toolArguments: { title: "secret title" },
  status: "pending",
  servicePrompt: null,
};
const SERVICE_ERROR = {
  isError: true,
  content: [{ type: "text", text: "secret words of the service" }],
};

let warn = vi.spyOn(console, "warn");

beforeEach(() => {
  vi.resetAllMocks();
  warn = vi.spyOn(console, "warn").mockImplementation(() => null);
  mocks.getConnectionOfUser.mockResolvedValue(CONNECTION);
  mocks.getActionOfUser.mockResolvedValue(ACTION);
  mocks.decideAction.mockResolvedValue(ACTION);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const approve = () =>
  decideIntegrationAction({
    userId: "user-1",
    actionId: "action-1",
    decision: "approve",
  });

const notMade = (status: string, code: string) => [
  [
    "[integrations] change not made",
    {
      provider: "linear",
      connectionId: "connection-1",
      actionId: "action-1",
      toolName: "UpdateIssue",
      status,
      code,
    },
  ],
];

describe("a read the service answers with an error", () => {
  it("leaves one line without the answer", async () => {
    mocks.runOnConnection.mockResolvedValue(SERVICE_ERROR);

    await callIntegrationTool({
      userId: "user-1",
      chatId: "chat-1",
      provider: "linear",
      toolName: "search",
      toolArguments: { query: "secret" },
    });

    expect(warn.mock.calls).toStrictEqual([
      [
        "[integrations] tool answered with an error",
        {
          provider: "linear",
          connectionId: "connection-1",
          toolName: "search",
          isWrite: false,
        },
      ],
    ]);
  });
});

describe("an approved change", () => {
  it("that the service answers with an error leaves one line", async () => {
    mocks.runOnConnection.mockResolvedValue({
      kind: "result",
      result: SERVICE_ERROR,
    });

    await approve();

    expect(warn.mock.calls).toStrictEqual(notMade("failed", "answered_error"));
  });

  it.each([
    ["timeout", "unknown"],
    ["unavailable", "unknown"],
    ["rejected", "failed"],
    ["needs_reauth", "failed"],
  ] as const)("that ends with %s is %s", async (code, status) => {
    mocks.runOnConnection.mockRejectedValue(new IntegrationError(code));

    await approve();

    expect(warn.mock.calls).toStrictEqual(notMade(status, code));
    expect(mocks.finishAction).toHaveBeenCalledWith("action-1", status, null);
  });

  it("asked about in a form we cannot show leaves one line", async () => {
    mocks.runOnConnection.mockResolvedValue({
      kind: "asks",
      prompt: { kind: "unsupported" },
    });

    await approve();

    expect(warn.mock.calls).toStrictEqual(
      notMade("failed", "unsupported_question")
    );
  });

  it("that succeeds leaves no line", async () => {
    mocks.runOnConnection.mockResolvedValue({
      kind: "result",
      result: { content: [] },
    });

    await approve();

    expect(warn).not.toHaveBeenCalled();
  });
});

describe("a proposed change", () => {
  it("runs the reads for its card labels as labels", async () => {
    mocks.getConnectionOfUser.mockResolvedValue({
      ...CONNECTION,
      tools: [
        { name: "UpdateIssue", inputSchema: {}, isWrite: true },
        { name: "RetrieveEntities", inputSchema: {}, isWrite: false },
      ],
    });
    mocks.runOnConnection.mockResolvedValue({ content: [] });

    await callIntegrationTool({
      userId: "user-1",
      chatId: "chat-1",
      provider: "linear",
      toolName: "UpdateIssue",
      toolArguments: { issue: { id: "issue-1" } },
    });

    expect(mocks.runOnConnection).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "connection-1" }),
      { operation: "labels", toolName: "RetrieveEntities" },
      expect.any(AbortSignal),
      expect.any(Function)
    );
  });
});
