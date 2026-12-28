import {
  isRecord,
  type TargetDescriber,
  type TargetDescriberInput,
} from "@/server/modules/integrations/describe-targets";
import { TARGET_LABELS_READ_TIMEOUT_MS } from "@/server/modules/integrations/integration-config";
import { IntegrationError } from "@/server/modules/integrations/integration-error";
import {
  payloadsOf,
  readNamedLabel,
  readTaskLabel,
  readTree,
  readTreeLabel,
  type TreeKind,
} from "@/server/modules/integrations/read-yougile-answer";

/**
 * YouGile's changes name tasks, columns, boards and users by id only. The
 * server asks YouGile what they are, for the confirmation card.
 */

const MAX_ID_CHARS = 64;
/** Each task takes a read, and each read a connection of its own. */
const MAX_TASK_READS = 5;

type Kind = TreeKind | "task" | "user" | "chat";

/** An argument holding one id, and what the id may be. */
type IdArgument = [name: string, kinds: readonly Kind[]];
/** An argument holding ids separated by commas. */
type ListArgument = [name: string, kind: Kind];

type ToolIds = { ids?: IdArgument[]; lists?: ListArgument[] };

const TASK: IdArgument = ["id", ["task"]];
const STRUCTURE: readonly Kind[] = ["project", "board", "column", "task"];

/** `manage_tasks` is apart: its ids are inside `tasks`. */
const ARGUMENT_IDS: Readonly<Record<string, ToolIds>> = {
  set_assigned: { ids: [TASK], lists: [["users", "user"]] },
  add_task_without_board: { lists: [["users", "user"]] },
  set_deadline: { ids: [TASK] },
  set_checklist: { ids: [TASK] },
  set_sticker: { ids: [TASK] },
  create_new_subtask: { ids: [TASK] },
  change_task_subtasks: { ids: [TASK], lists: [["subtasks", "task"]] },
  duplicate_object: { ids: [TASK, ["parentTaskId", ["task"]]] },
  change_object_lifecycle: { ids: [["id", STRUCTURE]] },
  update_structure: {
    ids: [
      ["id", STRUCTURE],
      ["parentId", ["project", "board"]],
      ["beforeId", ["column"]],
    ],
  },
  create_board: { ids: [["projectId", ["project"]]] },
  create_column: { ids: [["id", ["board"]]] },
  send_chat_message: { ids: [["chatId", ["task", "chat"]]] },
};

/** Said in place of an id: `beforeId` of the last position. */
const KEYWORDS: ReadonlySet<string> = new Set(["end"]);

type References = {
  /** Every id asked about, with what it may be. */
  ids: Map<string, readonly Kind[]>;
  /** Comma-separated arguments as written, with their ids. */
  lists: { written: string; ids: string[] }[];
};

const isId = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= MAX_ID_CHARS &&
  !KEYWORDS.has(value);

export const collectYougileReferences = (
  toolName: string,
  toolArguments: Record<string, unknown>
): References => {
  const ids = new Map<string, readonly Kind[]>();
  const lists: References["lists"] = [];
  const add = (value: unknown, kinds: readonly Kind[]): void => {
    if (isId(value) && !ids.has(value)) {
      ids.set(value, kinds);
    }
  };

  if (toolName === "manage_tasks" && Array.isArray(toolArguments.tasks)) {
    for (const task of toolArguments.tasks.filter(isRecord)) {
      // A task to be created has no id yet.
      add(task.id, ["task"]);
      add(task.columnId, ["column"]);
    }
  }
  const spec = Object.hasOwn(ARGUMENT_IDS, toolName)
    ? ARGUMENT_IDS[toolName]
    : {};
  for (const [name, kinds] of spec.ids ?? []) {
    add(toolArguments[name], kinds);
  }
  for (const [name, kind] of spec.lists ?? []) {
    const written = toolArguments[name];
    if (typeof written !== "string") {
      continue;
    }
    const listed = written
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    for (const id of listed) {
      add(id, [kind]);
    }
    lists.push({ written, ids: listed });
  }

  return { ids, lists };
};

/** The answer of a read, or null when it does not come in time. */
const withDeadline = async <T>(answer: Promise<T>): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), TARGET_LABELS_READ_TIMEOUT_MS);
  });
  try {
    return await Promise.race([answer, deadline]);
  } finally {
    clearTimeout(timer);
  }
};

/** The answers of the reads that these ids need, all made at once. */
const readFromYougile = async (
  ids: References["ids"],
  { tools, read }: Pick<TargetDescriberInput, "tools" | "read">
) => {
  const readOne = async (
    toolName: string,
    toolArguments: Record<string, unknown>
  ): Promise<unknown[]> => {
    const canRead = tools.some(
      ({ name, isWrite }) => name === toolName && !isWrite
    );
    if (!canRead) {
      return [];
    }
    try {
      const answer = await withDeadline(read(toolName, toolArguments));

      return answer ? payloadsOf(answer) : [];
    } catch (error) {
      // An ended access is for the caller. Any other failure costs only the
      // names this read would have given.
      if (error instanceof IntegrationError && error.code === "needs_reauth") {
        throw error;
      }

      return [];
    }
  };
  const kinds = new Set([...ids.values()].flat());
  const needsTree = ["project", "board", "column"].some((kind) =>
    kinds.has(kind as Kind)
  );
  const taskIds = [...ids]
    .filter(([, idKinds]) => idKinds.includes("task"))
    .map(([id]) => id)
    .slice(0, MAX_TASK_READS);

  const [tree, tasks, users, chats] = await Promise.all([
    needsTree
      ? readOne("get_project_tree", {
          id: null,
          cursor: null,
          projectState: "all",
        })
      : [],
    Promise.all(
      taskIds.map(
        async (id) =>
          [id, await readOne("get_task_data", { id, cursor: null })] as const
      )
    ),
    kinds.has("user")
      ? readOne("list_users", { projectId: null, cursor: null })
      : [],
    kinds.has("chat")
      ? readOne("list_group_chats", { cursor: null, userId: null })
      : [],
  ]);

  return { tree: readTree(tree), tasks: new Map(tasks), users, chats };
};

export const describeYougileTargets: TargetDescriber = async ({
  toolName,
  toolArguments,
  tools,
  read,
}) => {
  const { ids, lists } = collectYougileReferences(toolName, toolArguments);
  if (ids.size === 0) {
    return {};
  }
  const answers = await readFromYougile(ids, { tools, read });

  const labelOf = (id: string, kinds: readonly Kind[]): string =>
    readTreeLabel(answers.tree, id, kinds) ||
    (kinds.includes("task")
      ? readTaskLabel(answers.tasks.get(id) ?? [], id)
      : "") ||
    (kinds.includes("chat") ? readNamedLabel(answers.chats, id) : "") ||
    (kinds.includes("user") ? readNamedLabel(answers.users, id) : "");
  const labels = new Map(
    [...ids].flatMap(([id, kinds]) => {
      const label = labelOf(id, kinds);

      return label ? [[id, label] as const] : [];
    })
  );
  if (labels.size < ids.size) {
    // Counts only: ids, titles and names are the user's data.
    console.warn("[integrations] targets left without a name", {
      asked: ids.size,
      named: labels.size,
    });
  }
  // A list is labelled as written, and only when no id of it would be hidden.
  // It is not cut, for the same reason. One name per line: a title may hold a
  // comma, but never a line break.
  const listLabels = lists.flatMap(({ written, ids: listed }) =>
    listed.length > 0 && listed.every((id) => labels.has(id))
      ? [[written, listed.map((id) => labels.get(id)).join("\n")] as const]
      : []
  );

  return Object.fromEntries([...labels, ...listLabels]);
};
