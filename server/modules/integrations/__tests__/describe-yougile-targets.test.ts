import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeYougileTargets } from "@/server/modules/integrations/describe-yougile-targets";
import { TARGET_LABELS_READ_TIMEOUT_MS } from "@/server/modules/integrations/integration-config";
import { IntegrationError } from "@/server/modules/integrations/integration-error";

const readTool = (name: string) => ({
  name,
  description: "",
  inputSchema: {},
  isWrite: false,
});

const READ_TOOLS = [
  "get_project_tree",
  "get_task_data",
  "list_users",
  "list_group_chats",
].map(readTool);

const answerWith = (body: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(body) }],
});

const TREE = {
  projects: [
    {
      id: "aaaaaaaa-project",
      idProject: "DEV",
      title: "Website",
      boards: [
        {
          id: "board-1",
          title: "Sprint",
          columns: [
            { id: "column-1", title: "Doing" },
            { id: "column-2", title: "Done" },
          ],
        },
      ],
    },
  ],
  nextCursor: null,
};

const USERS = {
  users: [
    { id: "user-1-long-id", name: "Test Person", email: "a@example.test" },
    { id: "user-2-long-id", realName: "Other Person" },
  ],
};

const taskBody = (id: string) => ({
  id,
  taskId: `DEV-${id.split("-")[1]}`,
  title: `Title of ${id}`,
});

type Answers = Record<string, (args: Record<string, unknown>) => unknown>;

const DEFAULT_ANSWERS: Answers = {
  get_project_tree: () => TREE,
  get_task_data: ({ id }) => taskBody(String(id)),
  list_users: () => USERS,
  list_group_chats: () => ({ chats: [{ id: "chat-9-long", name: "Team" }] }),
};

const describeWith = async (
  toolName: string,
  toolArguments: Record<string, unknown>,
  { answers = {}, tools = READ_TOOLS } = {}
) => {
  const all: Answers = { ...DEFAULT_ANSWERS, ...answers };
  const read = vi.fn((name: string, args: Record<string, unknown>) =>
    Promise.resolve()
      .then(() => all[name](args))
      .then(answerWith)
  );
  const labels = await describeYougileTargets({
    toolName,
    toolArguments,
    tools,
    read,
  });

  return { labels, read };
};

const MOVE = {
  tasks: [{ id: "task-1", columnId: "column-2", title: null }],
};

describe("describeYougileTargets", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("names the task and the column of a move", async () => {
    const { labels, read } = await describeWith("manage_tasks", MOVE);

    expect(labels).toEqual({
      "task-1": "DEV-1 · Title of task-1",
      "column-2": "Колонка «Done», доска «Sprint», проект «Website» (column-2)",
    });
    expect(read).toHaveBeenCalledWith("get_project_tree", {
      id: null,
      cursor: null,
      projectState: "all",
    });
    expect(read).toHaveBeenCalledWith("get_task_data", {
      id: "task-1",
      cursor: null,
    });
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("names only the column of a task to be created", async () => {
    const { labels, read } = await describeWith("manage_tasks", {
      tasks: [{ id: null, columnId: "column-1" }],
    });

    expect(labels).toEqual({
      "column-1":
        "Колонка «Doing», доска «Sprint», проект «Website» (column-1)",
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a task", "task-1", "DEV-1 · Title of task-1"],
    [
      "a column",
      "column-1",
      "Колонка «Doing», доска «Sprint», проект «Website» (column-1)",
    ],
    ["a board", "board-1", "Доска «Sprint», проект «Website» (board-1)"],
    ["a project", "aaaaaaaa-project", "Проект «Website» (aaaaaaaa…)"],
    ["a project by its short name", "DEV", "Проект «Website» (aaaaaaaa…)"],
  ])("names %s to be deleted", async (_case, id, label) => {
    const { labels } = await describeWith(
      "change_object_lifecycle",
      { id, action: "delete" },
      {
        answers: {
          get_task_data: (args: Record<string, unknown>) =>
            String(args.id).startsWith("task") ? taskBody("task-1") : {},
        },
      }
    );

    expect(labels).toEqual({ [id]: label });
  });

  it("leaves the word for the last position alone", async () => {
    const { labels } = await describeWith("update_structure", {
      id: "column-1",
      parentId: "board-1",
      beforeId: "end",
    });

    expect(Object.keys(labels)).toEqual(["column-1", "board-1"]);
  });

  it("labels a list as written when every id is named", async () => {
    const users = "user-1-long-id, user-2-long-id";
    const { labels } = await describeWith("set_assigned", {
      id: "task-1",
      users,
    });

    expect(labels[users]).toBe(
      "Test Person (user-1-l…)\nOther Person (user-2-l…)"
    );
  });

  it("does not label a list that has an id without a name", async () => {
    const users = "user-1-long-id,user-3";
    const { labels } = await describeWith("add_task_without_board", { users });

    expect(labels).not.toHaveProperty([users]);
    expect(labels["user-1-long-id"]).toBe("Test Person (user-1-l…)");
    expect(console.warn).toHaveBeenCalledWith(
      "[integrations] targets left without a name",
      { asked: 2, named: 1 }
    );
  });

  it("keeps the other names when one read fails", async () => {
    const { labels } = await describeWith("manage_tasks", MOVE, {
      answers: {
        get_project_tree: () => {
          throw new IntegrationError("unavailable");
        },
      },
    });

    expect(labels).toEqual({ "task-1": "DEV-1 · Title of task-1" });
  });

  it("passes on an ended access", async () => {
    const described = describeWith("manage_tasks", MOVE, {
      answers: {
        get_task_data: () => {
          throw new IntegrationError("needs_reauth");
        },
      },
    });

    await expect(described).rejects.toMatchObject({ code: "needs_reauth" });
  });

  it.each([
    ["at the root", taskBody("task-1")],
    ["nested", { data: { items: [{ task: taskBody("task-1") }] } }],
  ])("finds a task %s", async (_case, body) => {
    const { labels } = await describeWith(
      "set_deadline",
      { id: "task-1" },
      { answers: { get_task_data: () => body } }
    );

    expect(labels).toEqual({ "task-1": "DEV-1 · Title of task-1" });
  });

  it("finds a task by its human id in any letter case", async () => {
    const { labels } = await describeWith(
      "set_checklist",
      { id: "dev-7" },
      { answers: { get_task_data: () => taskBody("task-7") } }
    );

    expect(labels).toEqual({ "dev-7": "DEV-7 · Title of task-7" });
  });

  it.each([
    ["chat messages", { messages: [taskBody("task-1")] }],
    ["JSON in a string", { raw: JSON.stringify(taskBody("task-1")) }],
  ])("takes no name from %s", async (_case, body) => {
    const { labels } = await describeWith(
      "set_sticker",
      { id: "task-1" },
      { answers: { get_task_data: () => body } }
    );

    expect(labels).toEqual({});
  });

  it("makes one clean line of a title", async () => {
    const { labels } = await describeWith(
      "create_new_subtask",
      { id: "task-1" },
      {
        answers: {
          get_task_data: () => ({
            id: "task-1",
            title: "First\n\nsecond\u200B\u202E line",
          }),
        },
      }
    );

    expect(labels).toEqual({
      "task-1": "Задача «First second line» (task-1)",
    });
  });

  it("names a group chat", async () => {
    const { labels } = await describeWith(
      "send_chat_message",
      { chatId: "chat-9-long" },
      { answers: { get_task_data: () => ({}) } }
    );

    expect(labels).toEqual({ "chat-9-long": "Team (chat-9-l…)" });
  });

  it("uses only read tools of the stored list", async () => {
    const { labels, read } = await describeWith("manage_tasks", MOVE, {
      tools: [
        { ...readTool("get_task_data"), isWrite: true },
        readTool("list_users"),
      ],
    });

    expect(labels).toEqual({});
    expect(read).not.toHaveBeenCalled();
  });

  it("reads at most five tasks", async () => {
    const tasks = Array.from({ length: 14 }, (_, index) => ({
      id: `task-${index}`,
      columnId: "column-1",
    }));

    const { labels, read } = await describeWith("manage_tasks", { tasks });

    expect(
      read.mock.calls.filter(([name]) => name === "get_task_data")
    ).toHaveLength(5);
    expect(Object.keys(labels)).toHaveLength(6);
  });

  it("does not label a list of more tasks than were read", async () => {
    const subtasks = Array.from(
      { length: 12 },
      (_, index) => `task-${index + 2}`
    ).join(",");

    const { labels } = await describeWith("change_task_subtasks", {
      id: "task-1",
      subtasks,
    });

    expect(labels).not.toHaveProperty([subtasks]);
  });

  it("asks nothing for a tool it does not know", async () => {
    const { labels, read } = await describeWith("kb_write_page", {
      id: "page-1",
    });

    expect(labels).toEqual({});
    expect(read).not.toHaveBeenCalled();
  });

  it("names a board and a column when a parent has no name", async () => {
    const tree = {
      projects: [
        {
          id: "project-1",
          title: " ",
          boards: [
            {
              id: "board-1",
              title: "",
              columns: [{ id: "column-1", title: "Doing" }],
            },
          ],
        },
      ],
    };

    const { labels } = await describeWith(
      "create_board",
      { projectId: "project-1" },
      { answers: { get_project_tree: () => tree } }
    );
    const column = await describeWith(
      "manage_tasks",
      { tasks: [{ id: null, columnId: "column-1" }] },
      { answers: { get_project_tree: () => tree } }
    );

    expect(labels).toEqual({});
    expect(column.labels).toEqual({ "column-1": "Колонка «Doing» (column-1)" });
  });

  it("keeps the kind and the id beside a very long title", async () => {
    const long = "x".repeat(500);
    const tree = {
      projects: [
        {
          id: "project-1",
          title: long,
          boards: [{ id: "board-long-id", title: long, columns: [] }],
        },
      ],
    };

    const { labels } = await describeWith(
      "create_column",
      { id: "board-long-id" },
      { answers: { get_project_tree: () => tree } }
    );

    const cut = `${"x".repeat(160)}…`;
    expect(labels["board-long-id"]).toBe(
      `Доска «${cut}», проект «${cut}» (board-lo…)`
    );
  });

  const TASK_UUID = "0a0a0a0a-1111-4222-8333-444444444444";

  it.each([
    [
      "an object that only refers to it",
      { files: [{ id: "file-1", taskId: TASK_UUID, title: "plan.pdf" }] },
    ],
    [
      "objects that disagree",
      [
        { id: TASK_UUID, title: "One" },
        { id: TASK_UUID, title: "Two" },
      ],
    ],
  ])("takes no task name from %s", async (_case, body) => {
    const { labels } = await describeWith(
      "set_deadline",
      { id: TASK_UUID },
      { answers: { get_task_data: () => body } }
    );

    expect(labels).toEqual({});
  });

  it.each(["#QERR-12", "TK1234"])(
    "finds a task by the number %s",
    async (taskId) => {
      const { labels } = await describeWith(
        "set_deadline",
        { id: taskId },
        {
          answers: {
            get_task_data: () => ({ id: "uuid-1", taskId, title: "Pay" }),
          },
        }
      );

      expect(labels).toEqual({ [taskId]: `${taskId} · Pay` });
    }
  );

  it("takes no number from an object without an id of its own", async () => {
    const { labels } = await describeWith(
      "set_deadline",
      { id: "DEV-1" },
      {
        answers: {
          get_task_data: () => ({ taskId: "DEV-1", title: "Event" }),
        },
      }
    );

    expect(labels).toEqual({});
  });

  it("reads a tree sent both structured and as text once", async () => {
    const read = vi.fn().mockResolvedValue({
      ...answerWith(TREE),
      structuredContent: TREE,
    });

    const labels = await describeYougileTargets({
      toolName: "create_board",
      toolArguments: { projectId: "DEV" },
      tools: READ_TOOLS,
      read,
    });

    expect(labels).toEqual({ DEV: "Проект «Website» (aaaaaaaa…)" });
  });

  it.each([
    ["the start of an id", "aaaaaaaa", TREE],
    ["a short name when more pages exist", "DEV", { ...TREE, nextCursor: "2" }],
  ])("names no project by %s", async (_case, projectId, tree) => {
    const { labels } = await describeWith(
      "create_board",
      { projectId },
      { answers: { get_project_tree: () => tree } }
    );

    expect(labels).toEqual({});
  });

  it("keeps the other names when one read never answers", async () => {
    vi.useFakeTimers();
    const read = vi.fn((name: string) =>
      name === "get_project_tree"
        ? new Promise<never>(() => {
            // Never answers.
          })
        : Promise.resolve(answerWith(taskBody("task-1")))
    );

    const described = describeYougileTargets({
      toolName: "manage_tasks",
      toolArguments: MOVE,
      tools: READ_TOOLS,
      read,
    });
    await vi.advanceTimersByTimeAsync(TARGET_LABELS_READ_TIMEOUT_MS);

    await expect(described).resolves.toEqual({
      "task-1": "DEV-1 · Title of task-1",
    });
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});
