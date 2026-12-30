import { beforeEach, describe, expect, it, vi } from "vitest";

import { getChatById } from "@/server/modules/chat/queries/get-chat-by-id";
import { applyOperations } from "@/server/modules/memory/apply-operations";
import { MemoryExtractionError } from "@/server/modules/memory/extraction-error";
import {
  type DueChat,
  type PassDeps,
  processChat,
} from "@/server/modules/memory/process-chat";
import { rescheduleChat } from "@/server/modules/memory/queries/chat-memory-states";
import { listFacts } from "@/server/modules/memory/queries/list-facts";
import { loadPassMessages } from "@/server/modules/memory/queries/load-pass-messages";

import {
  lostFact,
  messageOf,
  NOW,
  SECRET_TEXT,
  state,
} from "./process-chat-fixtures";

vi.mock("@/server/modules/memory/apply-operations", () => ({
  applyOperations: vi.fn(),
}));
vi.mock("@/server/modules/memory/queries/chat-memory-states", () => ({
  rescheduleChat: vi.fn(),
}));
vi.mock("@/server/modules/memory/queries/list-facts", () => ({
  listFacts: vi.fn(),
}));
vi.mock("@/server/modules/memory/queries/load-pass-messages", () => ({
  loadPassMessages: vi.fn(),
}));
vi.mock("@/server/modules/memory/queries/memories", () => ({
  getMemoryById: vi.fn(async () => ({ id: "memory-1", readFrom: null })),
}));
vi.mock("@/server/modules/chat/queries/get-chat-by-id", () => ({
  getChatById: vi.fn(async () => ({ userId: "user-1", projectId: "p-1" })),
}));
vi.mock("@/server/modules/projects/queries/get-project-by-id", () => ({
  getProjectById: vi.fn(async () => ({ name: "Thesis", contextEntries: [] })),
}));

const deps = {
  checkPassLimit: vi.fn<PassDeps["checkPassLimit"]>(),
  extract: vi.fn<PassDeps["extract"]>(),
};

const run = (
  overrides: Partial<DueChat> = {},
  abortSignal = new AbortController().signal,
  projectId: string | null = "p-1"
) =>
  processChat(
    {
      claim: {
        id: "memory-1",
        userId: "user-1",
        projectId,
        leaseToken: "token",
      },
      state: { ...state, ...overrides },
      abortSignal,
    },
    deps
  );

const logLines = (): string => {
  const { info, warn } = console;
  const calls = [info, warn].flatMap((log) => vi.mocked(log).mock.calls);
  return calls.map((call) => call.join(" ")).join("\n");
};

const silence = (): void => {
  // The log lines are not the subject here.
};

describe("processChat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: NOW });
    vi.spyOn(console, "info").mockImplementation(silence);
    vi.spyOn(console, "warn").mockImplementation(silence);
    vi.mocked(applyOperations).mockResolvedValue("applied");
    vi.mocked(listFacts).mockResolvedValue([]);
    vi.mocked(loadPassMessages).mockResolvedValue({
      messages: [messageOf(SECRET_TEXT)],
      hasMoreRows: false,
    });
    deps.checkPassLimit.mockResolvedValue({ status: "allowed" });
    deps.extract.mockResolvedValue({
      accepted: [
        {
          op: "add",
          text: SECRET_TEXT,
          kind: "goal",
          sourceMessageId: "message-1",
        },
      ],
      rejected: [],
      usage: { inputTokens: 100, outputTokens: 10 },
      costUsd: 0.001,
    });
  });

  it("writes what the model proposed and logs counts without any text", async () => {
    await run();

    expect(applyOperations).toHaveBeenCalledOnce();
    expect(logLines()).toContain('"added":1');
    expect(logLines()).toContain('"outcome":"applied"');
    expect(logLines()).toContain(
      `"newUserChars":${SECRET_TEXT.length},"shownFacts":0`
    );
    expect(logLines()).not.toContain("January");
    expect(logLines()).not.toContain("Thesis");
  });

  it("only moves the mark when the new text is too short", async () => {
    vi.mocked(loadPassMessages).mockResolvedValue({
      messages: [messageOf("thanks")],
      hasMoreRows: false,
    });

    await run();

    expect(deps.checkPassLimit).not.toHaveBeenCalled();
    expect(deps.extract).not.toHaveBeenCalled();
    expect(applyOperations).toHaveBeenCalledWith(
      expect.objectContaining({
        operations: [],
        coveredThrough: new Date("2026-12-26T10:00:00Z"),
      })
    );
    expect(logLines()).toContain('"outcome":"skipped"');
    expect(logLines()).toContain('"newUserChars":6,"shownFacts":0');
  });

  it("deletes a fact whose source is gone without calling the model", async () => {
    vi.mocked(listFacts).mockResolvedValue([lostFact("gone")]);
    vi.mocked(loadPassMessages).mockResolvedValue({
      messages: [],
      hasMoreRows: false,
    });

    await run();

    expect(deps.extract).not.toHaveBeenCalled();
    expect(applyOperations).toHaveBeenCalledWith(
      expect.objectContaining({ lostFacts: [lostFact("gone")] })
    );
    expect(logLines()).toContain('"removedLostSource":1');
  });

  it("calls the model for a short rewritten message and hides the fact", async () => {
    vi.mocked(listFacts).mockResolvedValue([lostFact("rewritten")]);
    vi.mocked(loadPassMessages).mockResolvedValue({
      messages: [messageOf("on Friday")],
      hasMoreRows: false,
    });

    await run();

    expect(deps.extract).toHaveBeenCalledWith(
      expect.objectContaining({ facts: [] })
    );
  });

  it("keeps a rewritten fact until the pass that reads the message", async () => {
    vi.mocked(listFacts).mockResolvedValue([
      { ...lostFact("rewritten"), sourceMessageId: "not-read-yet" },
    ]);
    vi.mocked(loadPassMessages).mockResolvedValue({
      messages: [messageOf(SECRET_TEXT)],
      hasMoreRows: true,
    });

    await run();

    expect(applyOperations).toHaveBeenCalledWith(
      expect.objectContaining({ lostFacts: [], hasMore: true })
    );
  });

  it("puts the chat off to the next day over the limit, not as a failure", async () => {
    const resetAt = NOW.getTime() + 3_600_000;
    deps.checkPassLimit.mockResolvedValue({ status: "limited", resetAt });

    await run({ attempts: 2 });

    expect(deps.extract).not.toHaveBeenCalled();
    expect(applyOperations).not.toHaveBeenCalled();
    expect(rescheduleChat).toHaveBeenCalledWith(
      expect.objectContaining({ dueAt: new Date(resetAt), attempts: 2 })
    );
  });

  it("retries in an hour when the limit cannot be checked", async () => {
    deps.checkPassLimit.mockResolvedValue({ status: "unavailable" });

    await run({ attempts: 2 });

    expect(deps.extract).not.toHaveBeenCalled();
    expect(rescheduleChat).toHaveBeenCalledWith(
      expect.objectContaining({
        dueAt: new Date(NOW.getTime() + 3_600_000),
        attempts: 2,
      })
    );
  });

  it("counts its own 60 s timeout as a failure", async () => {
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(AbortSignal.abort());
    deps.extract.mockImplementation(({ abortSignal }) =>
      Promise.reject(abortSignal?.reason ?? new Error("not aborted"))
    );

    await run();

    expect(timeout).toHaveBeenCalledWith(60_000);
    expect(logLines()).toContain('"errorName":"AbortError"');
    expect(rescheduleChat).toHaveBeenCalledWith(
      expect.objectContaining({ attempts: 1 })
    );
    timeout.mockRestore();
  });

  it.each(["lease_lost", "mark_moved", "source_gone", "conflict"] as const)(
    "counts a paid answer lost to %s as an attempt",
    async (status) => {
      vi.mocked(applyOperations).mockResolvedValue(status);

      await run({ attempts: 1 });

      expect(rescheduleChat).toHaveBeenCalledWith(
        expect.objectContaining({
          dueAt: new Date(NOW.getTime() + 20 * 60_000),
          attempts: 2,
        })
      );
    }
  );

  it("counts no attempt when no model was paid for", async () => {
    vi.mocked(applyOperations).mockResolvedValue("mark_moved");
    vi.mocked(loadPassMessages).mockResolvedValue({
      messages: [messageOf("thanks")],
      hasMoreRows: false,
    });

    await run();

    expect(rescheduleChat).not.toHaveBeenCalled();
  });

  it.each([
    [0, 10],
    [1, 20],
    [2, 40],
    [3, 80],
  ])("after failure %i waits %i minutes", async (attempts, minutes) => {
    deps.extract.mockRejectedValue(new Error(SECRET_TEXT));

    await run({ attempts });

    expect(rescheduleChat).toHaveBeenCalledWith(
      expect.objectContaining({
        dueAt: new Date(NOW.getTime() + minutes * 60_000),
        attempts: attempts + 1,
      })
    );
    expect(logLines()).not.toContain("January");
  });

  it("gives the chat up after the fifth failure", async () => {
    deps.extract.mockRejectedValue(
      new MemoryExtractionError({
        finishReason: "length",
        usage: null,
        costUsd: null,
      })
    );

    vi.mocked(listFacts).mockResolvedValue([
      { ...lostFact("gone"), sourceMessageId: null, lostSource: null },
    ]);

    await run({ attempts: 4 });

    expect(rescheduleChat).toHaveBeenCalledWith(
      expect.objectContaining({ dueAt: null, attempts: 5 })
    );
    expect(logLines()).toContain('"outcome":"model_failed"');
    expect(logLines()).toContain(
      `"newUserChars":${SECRET_TEXT.length},"shownFacts":1`
    );
  });

  it("leaves the chat due when our deadline aborts the call", async () => {
    const controller = new AbortController();
    controller.abort();
    deps.extract.mockRejectedValue(new Error("aborted"));

    await run({}, controller.signal);

    expect(rescheduleChat).not.toHaveBeenCalled();
    expect(logLines()).toContain('"outcome":"deadline"');
  });

  it("reads an account chat only from when it last left a project", async () => {
    const projectLeftAt = new Date("2026-12-26T09:00:00Z");
    vi.mocked(getChatById).mockResolvedValue({
      userId: "user-1",
      projectId: null,
      projectLeftAt,
    } as Awaited<ReturnType<typeof getChatById>>);

    await run({}, undefined, null);

    expect(loadPassMessages).toHaveBeenCalledWith(
      expect.objectContaining({ readFrom: projectLeftAt })
    );
    expect(deps.extract).toHaveBeenCalledWith(
      expect.objectContaining({ scope: "account" })
    );
    expect(deps.extract.mock.calls[0]?.[0]).not.toHaveProperty("projectName");
    expect(applyOperations).toHaveBeenCalledWith(
      expect.objectContaining({ projectLeftAt })
    );
    expect(logLines()).toContain('"scope":"account"');
  });

  it.each([
    [new Date("2026-12-26T09:00:00Z"), ["user"]],
    [null, ["user", "assistant"]],
  ])(
    "reads the assistant of an account chat unless it left a project (%s)",
    async (projectLeftAt, roles) => {
      vi.mocked(getChatById).mockResolvedValue({
        userId: "user-1",
        projectId: null,
        projectLeftAt,
      } as Awaited<ReturnType<typeof getChatById>>);
      vi.mocked(loadPassMessages).mockResolvedValue({
        messages: [
          messageOf(SECRET_TEXT),
          { ...messageOf("Noted"), id: "message-2", role: "assistant" },
        ],
        hasMoreRows: false,
      });

      await run({}, undefined, null);

      expect(
        deps.extract.mock.calls[0]?.[0].lines.map((line) => line.role)
      ).toEqual(roles);
    }
  );
});
