import type { Session } from "next-auth";
import { describe, expect, it, vi } from "vitest";

import { prepareChatTurn } from "@/app/(chat)/api/chat/_lib/prepare-chat-turn";
import { createTurnAbort } from "@/app/(chat)/api/chat/_lib/turn-abort";
import type { PostRequestBody } from "@/app/(chat)/api/chat/schema";
import type { Chat } from "@/server/db/schema";

const storedMessages = vi.hoisted(() =>
  ["user", "assistant"].map((role, index) => ({
    id: role === "user" ? "question" : "answer",
    chatId: "chat-1",
    role,
    parts: [{ type: "text", text: role }],
    attachments: [],
    createdAt: new Date(Date.UTC(2027, 0, 1, 10, 0, index)),
    modelId: null,
  }))
);

vi.mock("@/server/http/read-claude-thought-titles-flag", () => ({
  readClaudeThoughtTitlesFlag: async () => false,
}));
vi.mock("@/server/http/read-chat-questions-flag", () => ({
  readChatQuestionsFlag: async () => false,
}));
vi.mock("@/server/http/read-enabled-integrations", () => ({
  readEnabledIntegrations: async () => new Set(),
}));
vi.mock("@/server/modules/integrations/apply-action-outcomes", () => ({
  applyActionOutcomes: async (messages: unknown) => messages,
}));
vi.mock("@/server/modules/integrations/turn-integrations", () => ({
  listTurnIntegrations: vi.fn(async () => []),
}));
vi.mock(
  "@/server/modules/projects/file-text/load-project-files-context",
  () => ({ loadProjectFilesContext: vi.fn() })
);
vi.mock("@/app/(chat)/api/chat/_lib/turn-budget", () => ({
  createTurnBudget: vi.fn(),
}));
vi.mock("@/app/(chat)/api/chat/_lib/pin-turn-model", () => ({
  pinTurnModel: async () => "sonnet-5.6",
}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/app/(chat)/api/chat/_lib/load-turn-memory", () => ({
  loadTurnMemory: vi.fn(),
}));
vi.mock("@/server/http/schedule-memory-pass", () => ({
  scheduleMessageMemoryPass: vi.fn(),
}));
vi.mock("@vercel/functions", () => ({ geolocation: () => ({}) }));
vi.mock("@/lib/ai/generate-chat-title", () => ({
  generateTitleFromUserMessage: vi.fn(),
}));
vi.mock("@/lib/ai/tools/generate-image", () => ({
  createImageUsageAccumulator: () => ({ totalCost: 0 }),
}));
vi.mock("@/server/modules/billing/turn-balance", () => ({
  checkTurnBalance: async () => ({ isSufficient: true }),
}));
vi.mock("@/server/modules/chat/queries/create-stream-id", () => ({
  createStreamId: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/get-messages-by-chat-id", () => ({
  getMessagesByChatId: async () => storedMessages,
}));
vi.mock("@/server/modules/chat/queries/save-chat", () => ({
  saveChat: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/save-messages", () => ({
  saveMessages: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/update-chat-title", () => ({
  updateChatTitle: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/get-project-by-id", () => ({
  getProjectById: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/increment-project-usage", () => ({
  incrementProjectUsage: vi.fn(),
}));

const prepare = (messageId: string) =>
  prepareChatTurn(
    {
      id: "chat-1",
      message: {
        id: messageId,
        role: "user",
        parts: [{ type: "text", text: "user" }],
      },
      selectedChatModel: "sonnet-5.6",
      previousGenerationId: "generation-1",
    } as PostRequestBody,
    { user: { id: "user-1" } } as Session,
    new Request("http://localhost/api/chat"),
    {
      turnAbort: createTurnAbort(),
      turnModel: {
        modelId: "sonnet-5.6",
        existingChat: { id: "chat-1", userId: "user-1" } as Chat,
        pin: null,
      },
    }
  );

describe("prepareChatTurn for a stored question", () => {
  it("leaves the old answer out, to be replaced and not edited", async () => {
    const context = await prepare("question");

    expect(context.uiMessages.map(({ id }) => id)).toEqual(["question"]);
    expect(context.replacedAnswerIds).toEqual(["answer"]);
    expect(context.previousGenerationId).toBeUndefined();
  });

  it("keeps the history and the generation id of a new message", async () => {
    const context = await prepare("next");

    expect(context.uiMessages.map(({ id }) => id)).toEqual([
      "question",
      "answer",
      "next",
    ]);
    expect(context.replacedAnswerIds).toEqual([]);
    expect(context.previousGenerationId).toBe("generation-1");
  });
});
