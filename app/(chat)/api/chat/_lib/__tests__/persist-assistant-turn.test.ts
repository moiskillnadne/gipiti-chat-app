import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";
import type { ChatTurnContext } from "../context";

const {
  saveMessagesMock,
  getMessageCreatedAtMock,
  updateChatLastContextByIdMock,
  saveReplacingAnswersMock,
} = vi.hoisted(() => ({
  saveReplacingAnswersMock: vi.fn(),
  saveMessagesMock: vi.fn(),
  getMessageCreatedAtMock: vi.fn(),
  updateChatLastContextByIdMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/uploads/queue-unsaved-message-blobs", () => ({
  queueUnsavedMessageBlobs: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/save-messages", () => ({
  saveMessages: saveMessagesMock,
}));
vi.mock("@/server/modules/chat/queries/save-replacing-answers", () => ({
  saveReplacingAnswers: saveReplacingAnswersMock,
}));
vi.mock("@/server/modules/chat/queries/get-message-created-at", () => ({
  getMessageCreatedAt: getMessageCreatedAtMock,
}));
vi.mock("@/server/modules/chat/queries/update-chat-last-context-by-id", () => ({
  updateChatLastContextById: updateChatLastContextByIdMock,
}));

import { persistAssistantTurn } from "../persist-assistant-turn";

const USER_MESSAGE_CREATED_AT = new Date("2026-10-30T10:00:00.000Z");
const FINISHED_AT = new Date("2026-10-30T10:00:05.000Z");

const buildContext = (finalMediaPart?: unknown): ChatTurnContext =>
  ({
    chatId: "chat-1",
    model: "test-model",
    stepLimit: 5,
    message: { id: "user-message-1" },
    userMessageCreatedAt: USER_MESSAGE_CREATED_AT,
    lastUsage: {},
    finalMediaPart,
  }) as unknown as ChatTurnContext;

const ctx = buildContext();

const mediaCard = (status: string) => ({
  type: "data-mediaGeneration",
  id: "doc-1",
  data: { documentId: "doc-1", mediaType: "video", status },
});

const assistantMessage = (parts: unknown[]): ChatMessage =>
  ({ id: "assistant-1", role: "assistant", parts }) as unknown as ChatMessage;

const savedAssistantParts = (): unknown[] => {
  const [{ messages }] = saveMessagesMock.mock.calls[0];
  return messages.find(
    (message: { role: string }) => message.role === "assistant"
  ).parts;
};

describe("persistAssistantTurn", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    saveMessagesMock.mockResolvedValue(undefined);
    getMessageCreatedAtMock.mockResolvedValue(USER_MESSAGE_CREATED_AT);
  });

  it("saves an aborted media turn with its generating card stopped", async () => {
    const messages = [assistantMessage([mediaCard("generating")])];

    await persistAssistantTurn(ctx, messages, "video", {
      aborted: true,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([mediaCard("stopped")]);
  });

  it("closes a dangling generating card of a non-aborted media turn as an error", async () => {
    const messages = [assistantMessage([mediaCard("generating")])];

    await persistAssistantTurn(ctx, messages, "image", {
      aborted: false,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([mediaCard("error")]);
  });

  it("keeps a finished media card as it is", async () => {
    const messages = [assistantMessage([mediaCard("done")])];

    await persistAssistantTurn(ctx, messages, "video", {
      aborted: true,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([mediaCard("done")]);
  });

  it("drops an aborted media turn whose user message was edited meanwhile", async () => {
    getMessageCreatedAtMock.mockResolvedValue(undefined);
    const messages = [assistantMessage([mediaCard("generating")])];

    await persistAssistantTurn(ctx, messages, "video", {
      aborted: true,
      finishedAt: FINISHED_AT,
    });

    expect(saveMessagesMock).not.toHaveBeenCalled();
  });

  it("does not look up the user message for a turn that was not aborted", async () => {
    const messages = [assistantMessage([mediaCard("done")])];

    await persistAssistantTurn(ctx, messages, "image", {
      aborted: false,
      finishedAt: FINISHED_AT,
    });

    expect(getMessageCreatedAtMock).not.toHaveBeenCalled();
  });

  it("persists the handler's done card over a generating snapshot of a cancelled response", async () => {
    // The response was cancelled while the handler was still saving; the
    // handler finished with a result, so the turn is not counted as aborted.
    const turnContext = buildContext(mediaCard("done"));
    const messages = [assistantMessage([mediaCard("generating")])];

    await persistAssistantTurn(turnContext, messages, "video", {
      aborted: false,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([mediaCard("done")]);
  });

  it("keeps the handler's done card even when the turn is flagged aborted", async () => {
    const turnContext = buildContext(mediaCard("done"));
    const messages = [assistantMessage([mediaCard("generating")])];

    await persistAssistantTurn(turnContext, messages, "image", {
      aborted: true,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([mediaCard("done")]);
  });

  it("appends the handler's final card when the snapshot lacks it", async () => {
    const turnContext = buildContext(mediaCard("done"));
    const messages = [
      assistantMessage([{ type: "data-modelId", data: "test-model" }]),
    ];

    await persistAssistantTurn(turnContext, messages, "image", {
      aborted: false,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([
      { type: "data-modelId", data: "test-model" },
      mediaCard("done"),
    ]);
  });

  it("re-creates the file part of a done card when the snapshot lacks it", async () => {
    const doneCard = {
      ...mediaCard("done"),
      data: { ...mediaCard("done").data, url: "https://blob.example/v.mp4" },
    };
    const turnContext = buildContext(doneCard);
    const messages = [assistantMessage([mediaCard("generating")])];

    await persistAssistantTurn(turnContext, messages, "video", {
      aborted: false,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([
      doneCard,
      {
        type: "file",
        mediaType: "video/mp4",
        url: "https://blob.example/v.mp4",
      },
    ]);
  });

  it("does not duplicate the file part the snapshot already has", async () => {
    const url = "https://blob.example/i.png";
    const doneCard = {
      ...mediaCard("done"),
      data: { ...mediaCard("done").data, mediaType: "image", url },
    };
    const filePart = { type: "file", mediaType: "image/png", url };
    const turnContext = buildContext(doneCard);
    const messages = [assistantMessage([mediaCard("generating"), filePart])];

    await persistAssistantTurn(turnContext, messages, "image", {
      aborted: false,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([doneCard, filePart]);
  });

  it("closes a final card that is still generating according to the abort flag", async () => {
    const turnContext = buildContext(mediaCard("generating"));
    const messages = [assistantMessage([mediaCard("generating")])];

    await persistAssistantTurn(turnContext, messages, "video", {
      aborted: true,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([mediaCard("stopped")]);
  });

  it("ignores the final media part for a text turn", async () => {
    const turnContext = buildContext(mediaCard("done"));
    const messages = [
      assistantMessage([{ type: "text", text: "answer", state: "done" }]),
    ];

    await persistAssistantTurn(turnContext, messages, "text", {
      aborted: false,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([
      { type: "text", text: "answer", state: "done" },
    ]);
  });

  it("marks an aborted text turn as interrupted", async () => {
    const messages = [
      assistantMessage([{ type: "text", text: "partial", state: "streaming" }]),
    ];

    await persistAssistantTurn(ctx, messages, "text", {
      aborted: true,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([
      { type: "text", text: "partial", state: "done" },
      { type: "data-interrupted", data: { reason: "user" } },
    ]);
  });

  it("saves the stop reason in the interrupted mark", async () => {
    const messages = [
      assistantMessage([{ type: "text", text: "partial", state: "streaming" }]),
    ];

    await persistAssistantTurn(ctx, messages, "text", {
      aborted: true,
      finishedAt: FINISHED_AT,
      stopReason: "time_limit",
    });

    expect(savedAssistantParts()).toEqual([
      { type: "text", text: "partial", state: "done" },
      { type: "data-interrupted", data: { reason: "time_limit" } },
    ]);
  });

  it("keeps the mark the stream already carried", async () => {
    const messages = [
      assistantMessage([
        { type: "text", text: "partial", state: "done" },
        { type: "data-interrupted", data: { reason: "time_limit" } },
      ]),
    ];

    await persistAssistantTurn(ctx, messages, "text", {
      aborted: true,
      finishedAt: FINISHED_AT,
      stopReason: "time_limit",
    });

    expect(savedAssistantParts()).toEqual(messages[0].parts);
  });

  it("saves a completed text turn untouched", async () => {
    const messages = [
      assistantMessage([{ type: "text", text: "answer", state: "done" }]),
    ];

    await persistAssistantTurn(ctx, messages, "text", {
      aborted: false,
      finishedAt: FINISHED_AT,
    });

    expect(savedAssistantParts()).toEqual([
      { type: "text", text: "answer", state: "done" },
    ]);
  });

  describe("a superseded user message", () => {
    const answer = [
      assistantMessage([{ type: "text", text: "answer", state: "done" }]),
    ];
    const withLastUsage = (turnOutcome?: string): ChatTurnContext =>
      ({
        ...buildContext(),
        turnId: "turn-1",
        turnOutcome,
        lastUsage: { value: { totalTokens: 1 } },
      }) as unknown as ChatTurnContext;

    it("drops a completed text turn whose message was re-saved with a new timestamp", async () => {
      getMessageCreatedAtMock.mockResolvedValue(
        new Date("2026-10-30T10:00:03.000Z")
      );

      await persistAssistantTurn(withLastUsage("completed"), answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveMessagesMock).not.toHaveBeenCalled();
      expect(updateChatLastContextByIdMock).not.toHaveBeenCalled();
    });

    it("drops an errored text turn whose message is gone and warns with both timestamps", async () => {
      getMessageCreatedAtMock.mockResolvedValue(undefined);
      const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

      await persistAssistantTurn(withLastUsage("errored"), answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveMessagesMock).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith("[chat-turn] stale answer dropped", {
        chatId: "chat-1",
        turnId: "turn-1",
        outcome: "errored",
        turnMessageCreatedAt: USER_MESSAGE_CREATED_AT.toISOString(),
        storedCreatedAt: "missing",
      });
      warn.mockRestore();
    });

    it("logs a dropped stopped turn as info, not a warning", async () => {
      getMessageCreatedAtMock.mockResolvedValue(
        new Date("2026-10-30T10:00:03.000Z")
      );
      const info = vi.spyOn(console, "info").mockReturnValue(undefined);
      const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

      await persistAssistantTurn(withLastUsage(), answer, "text", {
        aborted: true,
        finishedAt: FINISHED_AT,
      });

      expect(info).toHaveBeenCalledWith(
        "[chat-turn] stale answer dropped",
        expect.objectContaining({
          outcome: "aborted",
          storedCreatedAt: "2026-10-30T10:00:03.000Z",
        })
      );
      expect(warn).not.toHaveBeenCalled();
      info.mockRestore();
      warn.mockRestore();
    });

    it("drops a stopped text turn whose message was replaced", async () => {
      getMessageCreatedAtMock.mockResolvedValue(undefined);

      await persistAssistantTurn(ctx, answer, "text", {
        aborted: true,
        finishedAt: FINISHED_AT,
      });

      expect(saveMessagesMock).not.toHaveBeenCalled();
    });

    it("looks the message up by id and chat", async () => {
      await persistAssistantTurn(ctx, answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(getMessageCreatedAtMock).toHaveBeenCalledWith({
        id: "user-message-1",
        chatId: "chat-1",
      });
    });

    it("saves a completed text turn whose message is unchanged", async () => {
      await persistAssistantTurn(withLastUsage("completed"), answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveMessagesMock).toHaveBeenCalledTimes(1);
      expect(updateChatLastContextByIdMock).toHaveBeenCalledTimes(1);
    });

    it("saves the answer of a plain regenerate that kept the stored row", async () => {
      // A regenerate re-sends the stored message: the turn started from the
      // stored timestamp, which is still the stored one.
      const storedAt = new Date("2026-10-29T08:00:00.000Z");
      const regenerateContext = {
        ...buildContext(),
        userMessageCreatedAt: storedAt,
      } as unknown as ChatTurnContext;
      getMessageCreatedAtMock.mockResolvedValue(storedAt);

      await persistAssistantTurn(regenerateContext, answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveMessagesMock).toHaveBeenCalledTimes(1);
    });

    it("replaces the old answers of a regenerate that made a new one", async () => {
      const regenerate = {
        ...ctx,
        replacedAnswerIds: ["old-1"],
        turnOutcome: "completed" as const,
      };

      await persistAssistantTurn(regenerate, answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveReplacingAnswersMock).toHaveBeenCalledWith(
        expect.objectContaining({
          chatId: "chat-1",
          questionId: "user-message-1",
          replacedIds: ["old-1"],
        })
      );
      expect(saveMessagesMock).not.toHaveBeenCalled();
    });

    it("keeps the old answers of a failed regenerate", async () => {
      const failed = {
        ...ctx,
        replacedAnswerIds: ["old-1"],
        turnOutcome: "errored" as const,
      };

      await persistAssistantTurn(failed, answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveReplacingAnswersMock).not.toHaveBeenCalled();
      expect(saveMessagesMock).toHaveBeenCalledTimes(1);
    });

    it("saves the answer beside the old one when replacing fails", async () => {
      saveReplacingAnswersMock.mockRejectedValue(new Error("secret text"));
      const error = vi.spyOn(console, "error").mockReturnValue(undefined);
      const regenerate = {
        ...ctx,
        replacedAnswerIds: ["old-1"],
        turnOutcome: "completed" as const,
      };

      await persistAssistantTurn(regenerate, answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveMessagesMock).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(error.mock.calls)).not.toContain("secret text");
      error.mockRestore();
    });

    it.each(["stalled", "time_limit"] as const)(
      "keeps the old answer of a regenerate cut off by %s",
      async (stopReason) => {
        const regenerate = {
          ...ctx,
          replacedAnswerIds: ["old-1"],
          turnOutcome: "aborted" as const,
        };

        await persistAssistantTurn(regenerate, answer, "text", {
          aborted: true,
          stopReason,
          finishedAt: FINISHED_AT,
        });

        expect(saveReplacingAnswersMock).not.toHaveBeenCalled();
      }
    );

    it("keeps the old answer when the balance cut the new one", async () => {
      const regenerate = {
        ...ctx,
        replacedAnswerIds: ["old-1"],
        turnOutcome: "completed" as const,
        isAnswerCutByBalance: true,
      };

      await persistAssistantTurn(regenerate, answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveReplacingAnswersMock).not.toHaveBeenCalled();
    });

    it("saves the answer when the lookup throws (fails open)", async () => {
      getMessageCreatedAtMock.mockRejectedValue(new Error("db down"));
      const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

      await persistAssistantTurn(ctx, answer, "text", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveMessagesMock).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it("keeps a finished media answer even when its message was replaced", async () => {
      getMessageCreatedAtMock.mockResolvedValue(undefined);
      const messages = [assistantMessage([mediaCard("done")])];

      await persistAssistantTurn(ctx, messages, "video", {
        aborted: false,
        finishedAt: FINISHED_AT,
      });

      expect(saveMessagesMock).toHaveBeenCalledTimes(1);
    });
  });
});

describe("the mark of an answer the balance cut", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    saveMessagesMock.mockResolvedValue(undefined);
    getMessageCreatedAtMock.mockResolvedValue(USER_MESSAGE_CREATED_AT);
  });

  const persist = async (
    isAnswerCutByBalance: boolean,
    parts: unknown[]
  ): Promise<unknown[]> => {
    await persistAssistantTurn(
      { ...buildContext(), isAnswerCutByBalance } as ChatTurnContext,
      [assistantMessage(parts)],
      "text",
      { aborted: false, finishedAt: FINISHED_AT }
    );
    return savedAssistantParts();
  };

  it("is stored beside the notice's text", async () => {
    const t = await getTranslations("chat");
    const parts = [
      { type: "text", text: "Half" },
      { type: "text", text: t("errors.answerCutByBalanceAssistant") },
      { type: "data-usage", data: {} },
    ];

    expect(await persist(true, parts)).toEqual([
      ...parts,
      {
        type: "data-balanceNotice",
        data: { kind: "cut", isEmailBonusOffered: false },
      },
    ]);
  });

  it("is not stored for an answer the balance did not cut", async () => {
    const t = await getTranslations("chat");
    const parts = [
      { type: "text", text: t("errors.answerCutByBalanceAssistant") },
    ];

    expect(await persist(false, parts)).toEqual(parts);
  });
});
