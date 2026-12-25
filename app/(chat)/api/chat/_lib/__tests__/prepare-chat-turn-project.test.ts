import type { Session } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { prepareChatTurn } from "@/app/(chat)/api/chat/_lib/prepare-chat-turn";
import { createTurnAbort } from "@/app/(chat)/api/chat/_lib/turn-abort";
import type { TurnProjectSource } from "@/app/(chat)/api/chat/_lib/turn-project";
import type { PostRequestBody } from "@/app/(chat)/api/chat/schema";
import type { Chat, Project } from "@/server/db/schema";

const {
  afterMock,
  getProjectByIdMock,
  incrementProjectUsageMock,
  pinTurnModelMock,
  saveChatMock,
} = vi.hoisted(() => ({
  afterMock: vi.fn<(task: () => Promise<void>) => void>(),
  getProjectByIdMock:
    vi.fn<(input: { id: string }) => Promise<Project | undefined>>(),
  incrementProjectUsageMock:
    vi.fn<(input: { id: string; userId: string }) => Promise<void>>(),
  pinTurnModelMock: vi.fn(),
  saveChatMock: vi.fn<(input: object) => Promise<void>>(),
}));

vi.mock("@/app/(chat)/api/chat/_lib/turn-budget", () => ({
  createTurnBudget: vi.fn(),
}));
vi.mock("@/app/(chat)/api/chat/_lib/pin-turn-model", () => ({
  pinTurnModel: pinTurnModelMock,
}));
vi.mock("next/server", () => ({ after: afterMock }));
vi.mock("@vercel/functions", () => ({ geolocation: () => ({}) }));
vi.mock("@/lib/ai/generate-chat-title", () => ({
  generateTitleFromUserMessage: vi.fn(),
}));
vi.mock("@/lib/ai/tools/generate-image", () => ({
  createImageUsageAccumulator: () => ({ totalCost: 0 }),
}));
vi.mock("@/server/modules/billing/turn-balance", () => ({
  checkTurnBalance: vi.fn(),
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
