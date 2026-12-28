import { describe, expect, it, vi } from "vitest";

import { type RetryFlowDeps, runRetryFlow } from "../chat-retry-flow";

const FAILED = { status: "error", lastMessageId: "a1" };

const buildDeps = (overrides: Partial<RetryFlowDeps> = {}) => {
  const calls: string[] = [];
  const deps: RetryFlowDeps = {
    deleteFromId: "u1",
    before: FAILED,
    getNow: () => FAILED,
    deleteStoredTail: vi.fn(() => {
      calls.push("delete");
      return Promise.resolve();
    }),
    isNothingToDelete: (error) => error === "not_found",
    onDeleteFailed: vi.fn(() => {
      calls.push("failed");
    }),
    keepMessagesThrough: vi.fn(() => {
      calls.push("trim");
    }),
    start: vi.fn(() => {
      calls.push("start");
    }),
    ...overrides,
  };
  return { deps, calls };
};

describe("runRetryFlow", () => {
  it("deletes, then trims, then starts", async () => {
    const { deps, calls } = buildDeps();

    expect(await runRetryFlow(deps)).toBe("started");
    expect(calls).toEqual(["delete", "trim", "start"]);
    expect(deps.deleteStoredTail).toHaveBeenCalledWith("u1");
    expect(deps.keepMessagesThrough).toHaveBeenCalledWith("u1");
  });

  it("deletes nothing after a failed regenerate, and sends again", async () => {
    const { deps, calls } = buildDeps({ shouldKeepStoredTail: true });

    expect(await runRetryFlow(deps)).toBe("started");
    expect(calls).toEqual(["trim", "start"]);
  });

  it("goes on when the delete answers 404", async () => {
    const { deps, calls } = buildDeps({
      deleteStoredTail: () => Promise.reject("not_found"),
    });

    expect(await runRetryFlow(deps)).toBe("started");
    expect(calls).toEqual(["trim", "start"]);
  });

  it("stops on any other delete error, before changing anything", async () => {
    const { deps, calls } = buildDeps({
      deleteStoredTail: () => Promise.reject("boom"),
    });

    expect(await runRetryFlow(deps)).toBe("delete_failed");
    expect(calls).toEqual(["failed"]);
  });

  it("stops when the chat moved on during the delete", async () => {
    const { deps, calls } = buildDeps({
      getNow: () => ({ status: "streaming", lastMessageId: "u2" }),
    });

    expect(await runRetryFlow(deps)).toBe("stale");
    expect(calls).toEqual(["delete"]);
  });

  it("does nothing without a user message", async () => {
    const { deps, calls } = buildDeps({ deleteFromId: null });

    expect(await runRetryFlow(deps)).toBe("nothing_to_retry");
    expect(calls).toEqual([]);
  });
});
