import type { Session } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { prepareChatTurn } from "@/app/(chat)/api/chat/_lib/prepare-chat-turn";
import { createTurnAbort } from "@/app/(chat)/api/chat/_lib/turn-abort";
import type { PostRequestBody } from "@/app/(chat)/api/chat/schema";

const { createTurnBudgetMock, pinTurnModelMock, readTitlesFlagMock } =
  vi.hoisted(() => ({
    createTurnBudgetMock: vi.fn(),
    pinTurnModelMock: vi.fn(),
    readTitlesFlagMock: vi.fn(async () => true),
  }));

vi.mock("@/server/http/read-chat-questions-flag", () => ({
  readChatQuestionsFlag: async () => false,
}));
vi.mock("@/server/http/read-claude-thought-titles-flag", () => ({
  readClaudeThoughtTitlesFlag: readTitlesFlagMock,
}));
vi.mock("@/server/http/read-enabled-integrations", () => ({
  readEnabledIntegrations: async () => new Set(),
}));
vi.mock("@/server/modules/integrations/queries/connections", () => ({
  listConnectionsOfUser: vi.fn(),
}));
vi.mock("@/server/modules/integrations/queries/actions", () => ({
  listActionsOfUser: vi.fn(),
}));
vi.mock("@/server/modules/integrations/get-integration-access", () => ({
  getIntegrationAccess: vi.fn(),
}));
vi.mock(
  "@/server/modules/projects/file-text/load-project-files-context",
  () => ({ loadProjectFilesContext: vi.fn() })
);
vi.mock("@/app/(chat)/api/chat/_lib/turn-budget", () => ({
  createTurnBudget: createTurnBudgetMock,
}));
vi.mock("@/app/(chat)/api/chat/_lib/pin-turn-model", () => ({
  pinTurnModel: pinTurnModelMock,
}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/app/(chat)/api/chat/_lib/load-turn-memory", () => ({
  loadTurnMemory: vi.fn(async () => null),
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
  checkTurnBalance: vi.fn(async () => ({ isSufficient: true })),
}));
vi.mock("@/server/modules/chat/queries/create-stream-id", () => ({
  createStreamId: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/get-messages-by-chat-id", () => ({
  getMessagesByChatId: async () => [],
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

const prepare = (model: string, extra: Partial<PostRequestBody> = {}) => {
  pinTurnModelMock.mockResolvedValue(model);
  const body = {
    id: "chat-1",
    turnId: "client-turn-id",
    message: {
      id: "message-1",
      role: "user",
      parts: [{ type: "text", text: "Hello" }],
    },
    selectedChatModel: model,
    ...extra,
  } as unknown as PostRequestBody;

  return prepareChatTurn(
    body,
    { user: { id: "user-1" } } as Session,
    new Request("http://localhost/api/chat"),
    { turnAbort: createTurnAbort(), turnModel: { existingChat: null } as never }
  );
};

describe("the turn budget of a prepared turn", () => {
  beforeEach(() => {
    createTurnBudgetMock.mockReset().mockReturnValue({});
  });

  it("claims under the server's stream id, not the client's turn id", async () => {
    const ctx = await prepare("sonnet-5.6");

    expect(createTurnBudgetMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        userId: "user-1",
        claimId: ctx.streamId,
        ttlMs: 800_000,
      })
    );
    expect(ctx.streamId).not.toBe("client-turn-id");
    expect(ctx.turnBudget).toBeDefined();
  });

  it("is not created for an image turn", async () => {
    const ctx = await prepare("gemini-3-pro-image");

    expect(createTurnBudgetMock).not.toHaveBeenCalled();
    expect(ctx.turnBudget).toBeUndefined();
  });
});

describe("the search toggle of a prepared turn", () => {
  beforeEach(() => {
    createTurnBudgetMock.mockReset().mockReturnValue({});
  });

  it.each([
    ["an absent toggle", {}, true],
    ["search on", { webSearchEnabled: true }, true],
    ["search off", { webSearchEnabled: false }, false],
  ])("reads %s", async (_name, extra, expected) => {
    const ctx = await prepare("sonnet-5.6", extra);

    expect(ctx.webSearchEnabled).toBe(expected);
  });
});

describe("the thought titles of a prepared turn", () => {
  beforeEach(() => {
    createTurnBudgetMock.mockReset().mockReturnValue({});
    readTitlesFlagMock.mockClear();
  });

  it("reads the account's flag for a Claude model that has titles", async () => {
    const ctx = await prepare("sonnet-5.6");

    expect(readTitlesFlagMock).toHaveBeenCalledExactlyOnceWith("user-1");
    expect(ctx.isThoughtTitlesEnabled).toBe(true);
  });

  it.each(["opus-4.8", "haiku-4.5", "gemini-3.8-flash"])(
    "does not read the flag for %s",
    async (model) => {
      const ctx = await prepare(model);

      expect(readTitlesFlagMock).not.toHaveBeenCalled();
      expect(ctx.isThoughtTitlesEnabled).toBeUndefined();
    }
  );
});
