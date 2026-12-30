import type { Session } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { loadTurnMemory as LoadTurnMemory } from "@/app/(chat)/api/chat/_lib/load-turn-memory";
import { prepareChatTurn } from "@/app/(chat)/api/chat/_lib/prepare-chat-turn";
import { createTurnAbort } from "@/app/(chat)/api/chat/_lib/turn-abort";
import type { TurnProjectSource } from "@/app/(chat)/api/chat/_lib/turn-project";
import type { PostRequestBody } from "@/app/(chat)/api/chat/schema";
import type { Chat, Project } from "@/server/db/schema";
import { checkTurnBalance } from "@/server/modules/billing/turn-balance";

const {
  afterMock,
  getProjectByIdMock,
  incrementProjectUsageMock,
  loadFilesMock,
  pinTurnModelMock,
  saveChatMock,
  scheduleMemoryMock,
  loadTurnMemoryMock,
  questionsFlagMock,
} = vi.hoisted(() => ({
  questionsFlagMock: vi.fn<(userId: string) => Promise<boolean>>(),
  loadTurnMemoryMock: vi.fn<typeof LoadTurnMemory>(),
  scheduleMemoryMock: vi.fn<(input: object) => void>(),
  afterMock: vi.fn<(task: () => Promise<void>) => void>(),
  getProjectByIdMock:
    vi.fn<(input: { id: string }) => Promise<Project | undefined>>(),
  incrementProjectUsageMock:
    vi.fn<(input: { id: string; userId: string }) => Promise<void>>(),
  loadFilesMock: vi.fn<(input: object) => Promise<string | undefined>>(),
  pinTurnModelMock: vi.fn(),
  saveChatMock: vi.fn<(input: object) => Promise<void>>(),
}));

vi.mock("@/server/http/read-claude-thought-titles-flag", () => ({
  readClaudeThoughtTitlesFlag: async () => false,
}));
vi.mock("@/server/http/read-chat-questions-flag", () => ({
  readChatQuestionsFlag: questionsFlagMock,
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
  () => ({ loadProjectFilesContext: loadFilesMock })
);
vi.mock("@/app/(chat)/api/chat/_lib/turn-budget", () => ({
  createTurnBudget: vi.fn(),
}));
vi.mock("@/app/(chat)/api/chat/_lib/pin-turn-model", () => ({
  pinTurnModel: pinTurnModelMock,
}));
vi.mock("next/server", () => ({ after: afterMock }));
vi.mock("@/app/(chat)/api/chat/_lib/load-turn-memory", () => ({
  loadTurnMemory: loadTurnMemoryMock,
}));
vi.mock("@/server/http/schedule-memory-pass", () => ({
  scheduleMessageMemoryPass: scheduleMemoryMock,
}));
vi.mock("@vercel/functions", () => ({ geolocation: () => ({}) }));
vi.mock("@/lib/ai/generate-chat-title", () => ({
  generateTitleFromUserMessage: vi.fn(),
}));
vi.mock("@/lib/ai/tools/generate-image", () => ({
  createImageUsageAccumulator: () => ({ totalCost: 0 }),
}));
vi.mock("@/server/modules/billing/turn-balance", () => ({
  checkTurnBalance: vi.fn(async () => ({
    isSufficient: true,
    requiredMinor: 0,
    availableMinor: 100,
  })),
}));
vi.mock("@/server/modules/chat/queries/create-stream-id", () => ({
  createStreamId: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/get-messages-by-chat-id", () => ({
  getMessagesByChatId: async () => [],
}));
vi.mock("@/server/modules/chat/queries/save-chat", () => ({
  saveChat: saveChatMock,
}));
vi.mock("@/server/modules/chat/queries/save-messages", () => ({
  saveMessages: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/update-chat-title", () => ({
  updateChatTitle: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/get-project-by-id", () => ({
  getProjectById: getProjectByIdMock,
}));
vi.mock("@/server/modules/projects/queries/increment-project-usage", () => ({
  incrementProjectUsage: incrementProjectUsageMock,
}));

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";
const MODEL_ID = "sonnet-5.6";
const IMAGE_MODEL_ID = "gpt-image-2";
const OWN_ID = "project-own";
const SELECTED_ID = "project-selected";
const FOREIGN_ID = "project-foreign";
const ARCHIVED_ID = "project-archived";

const projectRow = (id: string, overrides: Partial<Project> = {}): Project => ({
  id,
  userId: USER_ID,
  name: `Name of ${id}`,
  description: null,
  swatch: null,
  contextEntries: [`Context of ${id}`],
  isDefault: false,
  pinned: false,
  usageCount: 0,
  archivedAt: null,
  createdAt: new Date("2026-12-01T00:00:00Z"),
  updatedAt: new Date("2026-12-01T00:00:00Z"),
  ...overrides,
});

const storedProjects = [
  projectRow(OWN_ID),
  projectRow(SELECTED_ID),
  projectRow(FOREIGN_ID, { userId: OTHER_USER_ID }),
  projectRow(ARCHIVED_ID, { archivedAt: new Date("2026-12-02T00:00:00Z") }),
];

const contextOf = (id: string) => ({
  name: `Name of ${id}`,
  contextEntries: [`Context of ${id}`],
});

const chatOfProject = (projectId: string): Chat =>
  ({ id: "chat-1", userId: USER_ID, projectId }) as Chat;

/** Prepares a turn, then runs what it left for `after()`. */
const prepare = async ({
  body = {},
  existingChat = null,
}: {
  body?: Partial<PostRequestBody>;
  existingChat?: Chat | null;
}) => {
  const context = await prepareChatTurn(
    {
      id: "chat-1",
      message: {
        id: "message-1",
        role: "user",
        parts: [{ type: "text", text: "Hello" }],
      },
      selectedChatModel: MODEL_ID,
      ...body,
    } as PostRequestBody,
    { user: { id: USER_ID } } as Session,
    new Request("http://localhost/api/chat"),
    {
      turnAbort: createTurnAbort(),
      turnModel: { modelId: MODEL_ID, existingChat, pin: null },
    }
  );
  await Promise.all(afterMock.mock.calls.map(([task]) => task()));

  return context;
};

const savedChat = (): object => saveChatMock.mock.calls[0][0];

describe("the project of a prepared turn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pinTurnModelMock.mockResolvedValue(MODEL_ID);
    getProjectByIdMock.mockImplementation(async ({ id }) =>
      storedProjects.find((stored) => stored.id === id)
    );
  });

  it.each([
    ["a new chat of a project", { body: { projectId: OWN_ID } }, OWN_ID],
    ["a bound chat", { existingChat: chatOfProject(OWN_ID) }, OWN_ID],
    ["a new chat outside projects", {}, null],
    [
      // Its project's memory, never the account's.
      "a chat bound to a project that cannot be read",
      { existingChat: chatOfProject("project-gone") },
      "project-gone",
    ],
  ])(
    "schedules the memory pass for %s",
    async (_name, input, expectedProjectId) => {
      await prepare(input);

      expect(scheduleMemoryMock).toHaveBeenCalledExactlyOnceWith({
        userId: USER_ID,
        chatId: "chat-1",
        projectId: expectedProjectId,
        messageAt: expect.any(Date),
      });
    }
  );

  it.each([
    ["a new chat", null],
    [
      "a chat outside projects",
      { id: "chat-1", userId: USER_ID, projectId: null } as Chat,
    ],
  ])(
    "schedules nothing for %s with a project picked for one turn",
    async (_name, existingChat) => {
      await prepare({
        body: { selectedProjectId: SELECTED_ID },
        existingChat,
      });

      expect(scheduleMemoryMock).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["another user's", FOREIGN_ID],
    ["an archived", ARCHIVED_ID],
    ["a deleted", "project-gone"],
  ])(
    "schedules nothing for a new chat refused %s project",
    async (_name, projectId) => {
      await prepare({ body: { projectId } });

      expect(scheduleMemoryMock).not.toHaveBeenCalled();
    }
  );

  it("schedules nothing for a turn refused for lack of balance", async () => {
    vi.mocked(checkTurnBalance).mockResolvedValueOnce({
      isSufficient: false,
      requiredMinor: 100,
      availableMinor: 0,
    });

    await prepare({ existingChat: chatOfProject(OWN_ID) });

    expect(scheduleMemoryMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a bound chat", { existingChat: chatOfProject(OWN_ID) }, OWN_ID],
    ["a new chat of a project", { body: { projectId: OWN_ID } }, OWN_ID],
    ["a chat outside projects", {}, null],
    [
      "a project picked for one turn",
      { body: { selectedProjectId: SELECTED_ID } },
      null,
    ],
    ["a refused project", { body: { projectId: ARCHIVED_ID } }, null],
    [
      "a chat of another user's project",
      { existingChat: chatOfProject(FOREIGN_ID) },
      null,
    ],
  ])(
    "asks for the memory of %s and hands it to the turn",
    async (_name, input, expectedProjectId) => {
      const memory = {
        account: { records: "{}", count: 1 },
        project: { records: "", count: 0 },
        isRememberingOff: false,
        isSnapshotReused: false,
      };
      loadTurnMemoryMock.mockResolvedValue(memory);

      const context = await prepare(input);

      expect(loadTurnMemoryMock).toHaveBeenCalledExactlyOnceWith({
        mode: "text",
        userId: USER_ID,
        chatId: "chat-1",
        projectId: expect.any(Promise),
      });
      await expect(
        loadTurnMemoryMock.mock.calls[0]?.[0].projectId
      ).resolves.toBe(expectedProjectId);
      expect(context.memory).toBe(memory);
    }
  );

  it("binds a new chat to the caller's project", async () => {
    const context = await prepare({ body: { projectId: OWN_ID } });

    expect(savedChat()).toHaveProperty("projectId", OWN_ID);
    expect(context.projectContext).toEqual(contextOf(OWN_ID));
    expect(incrementProjectUsageMock).toHaveBeenCalledExactlyOnceWith({
      id: OWN_ID,
      userId: USER_ID,
    });
  });

  it("uses selectedProjectId without binding the new chat", async () => {
    const context = await prepare({
      body: { selectedProjectId: SELECTED_ID },
    });

    expect(savedChat()).not.toHaveProperty("projectId");
    expect(context.projectContext).toEqual(contextOf(SELECTED_ID));
  });

  it.each([
    ["another user's", FOREIGN_ID, {}],
    ["another user's", FOREIGN_ID, { selectedProjectId: SELECTED_ID }],
    ["an archived", ARCHIVED_ID, {}],
    ["an archived", ARCHIVED_ID, { selectedProjectId: SELECTED_ID }],
  ])(
    "saves a new chat with %s projectId without a project (%s, %o)",
    async (_name, projectId, extra) => {
      const context = await prepare({ body: { projectId, ...extra } });

      expect(savedChat()).not.toHaveProperty("projectId");
      expect(context.projectContext).toBeNull();
      expect(incrementProjectUsageMock).not.toHaveBeenCalled();
    }
  );

  it("keeps a bound chat on its own project", async () => {
    const context = await prepare({
      body: { projectId: SELECTED_ID, selectedProjectId: SELECTED_ID },
      existingChat: chatOfProject(OWN_ID),
    });

    expect(getProjectByIdMock).toHaveBeenCalledExactlyOnceWith({ id: OWN_ID });
    expect(context.projectContext).toEqual(contextOf(OWN_ID));
    expect(saveChatMock).not.toHaveBeenCalled();
  });

  it.each<[TurnProjectSource, Parameters<typeof prepare>[0]]>([
    ["bound", { existingChat: chatOfProject(FOREIGN_ID) }],
    ["selected", { body: { selectedProjectId: FOREIGN_ID } }],
  ])("gives nothing of another user's project (%s)", async (_source, turn) => {
    const context = await prepare(turn);

    expect(context.projectContext).toBeNull();
    expect(incrementProjectUsageMock).not.toHaveBeenCalled();
  });

  it("reads no project when the turn names none", async () => {
    const context = await prepare({});

    expect(getProjectByIdMock).not.toHaveBeenCalled();
    expect(context.projectContext).toBeNull();
  });
});

describe("the files of a prepared turn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pinTurnModelMock.mockResolvedValue(MODEL_ID);
    loadFilesMock.mockResolvedValue("<files>");
    getProjectByIdMock.mockImplementation(async ({ id }) =>
      storedProjects.find((stored) => stored.id === id)
    );
  });

  it.each<[string, Parameters<typeof prepare>[0]]>([
    ["a new chat", { body: { projectId: OWN_ID } }],
    ["a bound chat", { existingChat: chatOfProject(OWN_ID) }],
  ])("reads them for %s of the project", async (_name, turn) => {
    const context = await prepare(turn);

    expect(loadFilesMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: OWN_ID,
        userId: USER_ID,
        hasTools: true,
      })
    );
    expect(context.projectContext).toEqual({
      ...contextOf(OWN_ID),
      files: "<files>",
    });
    expect(context.fileProjectId).toBe(OWN_ID);
  });

  it.each<[string, Parameters<typeof prepare>[0]]>([
    ["a project picked for one turn", { body: { selectedProjectId: OWN_ID } }],
    ["another user's project", { existingChat: chatOfProject(FOREIGN_ID) }],
    ["a chat without a project", {}],
  ])("reads none for %s", async (_name, turn) => {
    const context = await prepare(turn);

    expect(loadFilesMock).not.toHaveBeenCalled();
    expect(context.fileProjectId).toBeUndefined();
  });

  it("reads none for an image chat", async () => {
    pinTurnModelMock.mockResolvedValue("gpt-image-2");

    const context = await prepare({ existingChat: chatOfProject(OWN_ID) });

    expect(loadFilesMock).not.toHaveBeenCalled();
    expect(context.fileProjectId).toBeUndefined();
  });
});

describe("the question card of a prepared turn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    questionsFlagMock.mockResolvedValue(true);
  });

  it("is allowed to a text turn when the account's flag is on", async () => {
    pinTurnModelMock.mockResolvedValue(MODEL_ID);

    const context = await prepare({});

    expect(questionsFlagMock).toHaveBeenCalledExactlyOnceWith(USER_ID);
    expect(context.canAskQuestions).toBe(true);
  });

  it("is not considered by an image turn", async () => {
    pinTurnModelMock.mockResolvedValue(IMAGE_MODEL_ID);

    const context = await prepare({
      body: { selectedChatModel: IMAGE_MODEL_ID },
    });

    expect(questionsFlagMock).not.toHaveBeenCalled();
    expect(context.canAskQuestions).toBeUndefined();
  });
});
