import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/lib/types";
import type { ChatTurnContext } from "../context";

const { saveMessagesMock, getMessageCreatedAtMock } = vi.hoisted(() => ({
  saveMessagesMock: vi.fn(),
  getMessageCreatedAtMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/uploads/queue-unsaved-message-blobs", () => ({
  queueUnsavedMessageBlobs: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/save-messages", () => ({
  saveMessages: saveMessagesMock,
}));
vi.mock("@/server/modules/chat/queries/save-replacing-answers", () => ({
  saveReplacingAnswers: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/get-message-created-at", () => ({
  getMessageCreatedAt: getMessageCreatedAtMock,
}));
vi.mock("@/server/modules/chat/queries/update-chat-last-context-by-id", () => ({
  updateChatLastContextById: vi.fn(),
}));

import { persistAssistantTurn } from "../persist-assistant-turn";
import { createTurnAbort } from "../turn-abort";
import { closeStreamOnForcedAbort, getLiveStopMark } from "../turn-lifecycle";

const MARK = { type: "data-interrupted", data: { reason: "time_limit" } };

const noMark = (): string | undefined => {
  return;
};

// Executor that never calls resolve: a source that hangs forever.
const NEVER_SETTLES = (_resolve: unknown): void => {
  return;
};

const streamOf = (chunks: string[]) =>
  new ReadableStream<string>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });

const hangingStream = () =>
  new ReadableStream<string>({ pull: () => new Promise<never>(NEVER_SETTLES) });

const drain = async (stream: ReadableStream<unknown>): Promise<unknown[]> => {
  const chunks: unknown[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return chunks;
    }
    chunks.push(value);
  }
};

describe("getLiveStopMark", () => {
  it("marks an aborted turn stopped by the time limit", () => {
    expect(getLiveStopMark("aborted", "time_limit")).toEqual(MARK);
  });

  it("marks an aborted turn stopped by the user, for every reader", () => {
    expect(getLiveStopMark("aborted", "user")).toEqual({
      type: "data-interrupted",
      data: { reason: "user" },
    });
  });

  it("marks an aborted turn stopped as stalled", () => {
    expect(getLiveStopMark("aborted", "stalled")).toEqual({
      type: "data-interrupted",
      data: { reason: "stalled" },
    });
  });

  it("writes nothing for a user stop after the answer completed", () => {
    expect(getLiveStopMark("completed", "user")).toBeUndefined();
  });

  it("writes nothing when the answer completed before the stop", () => {
    expect(getLiveStopMark("completed", "time_limit")).toBeUndefined();
  });

  it("writes nothing without a stop reason", () => {
    expect(getLiveStopMark("aborted", undefined)).toBeUndefined();
  });
});

describe("closeStreamOnForcedAbort stop mark", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("appends exactly one mark before the normal end", async () => {
    const turnAbort = createTurnAbort();
    turnAbort.requestStop("time_limit");

    const wrapped = closeStreamOnForcedAbort(
      streamOf(["a", "b"]),
      turnAbort,
      () => "mark"
    );

    expect(await drain(wrapped)).toEqual(["a", "b", "mark"]);
  });

  it("appends exactly one mark before a forced close", async () => {
    const turnAbort = createTurnAbort();
    turnAbort.setAbortGate(() => false);
    turnAbort.requestStop("time_limit");

    const wrapped = closeStreamOnForcedAbort(
      hangingStream(),
      turnAbort,
      () => "mark"
    );
    const drained = drain(wrapped);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(await drained).toEqual(["mark"]);
  });

  it("adds no chunk when the stop mark is undefined", async () => {
    const wrapped = closeStreamOnForcedAbort(
      streamOf(["a"]),
      createTurnAbort(),
      noMark
    );

    expect(await drain(wrapped)).toEqual(["a"]);
  });
});

describe("persisting a user stop already marked by the stream", () => {
  it("saves exactly one mark", async () => {
    saveMessagesMock.mockReset();
    saveMessagesMock.mockResolvedValue(undefined);
    getMessageCreatedAtMock.mockResolvedValue(new Date(0));
    const ctx = {
      chatId: "chat-1",
      model: "m",
      stepLimit: 5,
      message: { id: "u1" },
      userMessageCreatedAt: new Date(0),
      lastUsage: {},
    } as unknown as ChatTurnContext;
    const userMark = { type: "data-interrupted", data: { reason: "user" } };
    const message = {
      id: "a1",
      role: "assistant",
      parts: [{ type: "text", text: "partial", state: "done" }, userMark],
    } as unknown as ChatMessage;

    await persistAssistantTurn(ctx, [message], "text", {
      aborted: true,
      finishedAt: new Date(1000),
      stopReason: "user",
    });

    const [{ messages }] = saveMessagesMock.mock.calls[0];
    const marks = messages[0].parts.filter(
      (part: { type: string }) => part.type === "data-interrupted"
    );
    expect(marks).toEqual([userMark]);
  });
});

describe("persisting a stream-marked partial message", () => {
  it("drops the dangling tool part and keeps the stream's mark", async () => {
    saveMessagesMock.mockReset();
    saveMessagesMock.mockResolvedValue(undefined);
    getMessageCreatedAtMock.mockResolvedValue(new Date(0));
    const ctx = {
      chatId: "chat-1",
      model: "m",
      stepLimit: 5,
      message: { id: "u1" },
      userMessageCreatedAt: new Date(0),
      lastUsage: {},
    } as unknown as ChatTurnContext;
    const message = {
      id: "a1",
      role: "assistant",
      parts: [
        { type: "text", text: "partial", state: "streaming" },
        { type: "tool-webSearch", toolCallId: "1", state: "input-available" },
        MARK,
      ],
    } as unknown as ChatMessage;

    await persistAssistantTurn(ctx, [message], "text", {
      aborted: true,
      finishedAt: new Date(1000),
      stopReason: "time_limit",
    });

    const [{ messages }] = saveMessagesMock.mock.calls[0];
    expect(messages[0].parts).toEqual([
      { type: "text", text: "partial", state: "done" },
      MARK,
    ]);
  });
});
