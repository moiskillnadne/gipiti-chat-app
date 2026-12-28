import type { CallToolResult } from "@ai-sdk/mcp";
import {
  cleanLabel,
  isRecord,
  parseJson,
  shortenId,
  textsOf,
} from "@/server/modules/integrations/describe-targets";

/**
 * Names in YouGile's answers. The project tree has been seen as it is; the
 * other shapes have not, so those objects are looked for wherever they are.
 */

const MAX_DEPTH = 8;
const MAX_NODES = 5000;
const LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{N}]/u;
/** "DEV-484", "#QERR-12", "TK1234"; never a UUID. */
const HUMAN_TASK_ID_PATTERN =
  /^#?(?:\p{L}[\p{L}\p{N}]{0,9}-|\p{L}{1,10})\d{1,9}$/u;
/** A chat's messages are people's text: nothing is named from them. */
const SKIPPED_KEYS: ReadonlySet<string> = new Set(["messages"]);

export type TreeKind = "column" | "board" | "project";

/** The JSON of an answer. Strings inside it are never parsed again. */
export const payloadsOf = (answer: CallToolResult): unknown[] => {
  if ("isError" in answer && answer.isError === true) {
    return [];
  }

  return [
    "structuredContent" in answer ? answer.structuredContent : undefined,
    ...textsOf(answer).map(parseJson),
  ];
};

/**
 * What `read` makes of the objects of an answer, when they all agree. Objects
 * that would give one id different names leave it without any.
 */
const findIn = (
  payloads: readonly unknown[],
  read: (entry: Record<string, unknown>) => string
): string => {
  const found = new Set<string>();
  const queue = payloads.map((value) => ({ value, depth: 0 }));
  for (let index = 0; index < queue.length && index < MAX_NODES; index++) {
    const { value, depth } = queue[index];
    if (isRecord(value)) {
      const label = read(value);
      if (label) {
        found.add(label);
      }
    }
    if (depth < MAX_DEPTH && typeof value === "object" && value !== null) {
      for (const [key, child] of Object.entries(value)) {
        if (!SKIPPED_KEYS.has(key)) {
          queue.push({ value: child, depth: depth + 1 });
        }
      }
    }
  }
  const [only = ""] = found;

  return found.size === 1 ? only : "";
};

/**
 * A name fit to show, or nothing. Each name is cut on its own, so that the
 * kind and the id written around it are never lost.
 */
const nameOf = (value: unknown): string => {
  const name = typeof value === "string" ? cleanLabel(value) : "";

  return LETTER_OR_DIGIT_PATTERN.test(name) ? name : "";
};

const isSameId = (value: unknown, id: string): boolean =>
  typeof value === "string" && value.toLowerCase() === id.toLowerCase();

/**
 * Whether an object is the task asked about. Files, checklists and events name
 * a task in `taskId` too, so that field counts only for a human id and only on
 * an object with an id of its own.
 */
const isTask = (entry: Record<string, unknown>, id: string): boolean =>
  isSameId(entry.id, id) ||
  (HUMAN_TASK_ID_PATTERN.test(id) &&
    typeof entry.id === "string" &&
    isSameId(entry.taskId, id));

/**
 * "DEV-12 · Title". Without a task number the label says it is a task, so that
 * a title such as "DEV-7 · Pay" cannot pose as one.
 */
export const readTaskLabel = (
  payloads: readonly unknown[],
  id: string
): string =>
  findIn(payloads, (entry) => {
    const title = nameOf(entry.title);
    if (!(title && isTask(entry, id))) {
      return "";
    }
    const taskNumber = nameOf(entry.taskId);

    return taskNumber
      ? `${taskNumber} · ${title}`
      : `Задача «${title}» (${shortenId(String(entry.id))})`;
  });

/**
 * The name of a user or a chat. Names are not unique, so the start of the id
 * stands beside it.
 */
export const readNamedLabel = (
  payloads: readonly unknown[],
  id: string
): string =>
  findIn(payloads, (entry) => {
    if (entry.id !== id) {
      return "";
    }
    const name =
      nameOf(entry.name) || nameOf(entry.realName) || nameOf(entry.title);

    return name ? `${name} (${shortenId(id)})` : "";
  });

type TreeEntry = {
  kind: TreeKind;
  id: string;
  /** The short name of a project, such as "DEV". */
  prefix: string;
  label: string;
};

export type ProjectTree = {
  entries: TreeEntry[];
  /** False when the service has more projects than the page read. */
  isComplete: boolean;
};

const recordsIn = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

type Named = [kindWord: string, name: string];

/**
 * "Колонка «Done», доска «Sprint», проект «Site» (c1234567…)": the card
 * approves deletions, so it says what kind of object goes and which one. A
 * parent without a name is left out.
 */
const entryOf = (
  kind: TreeKind,
  { id, idProject }: Record<string, unknown>,
  [own, ...parents]: [Named, ...Named[]]
): TreeEntry[] => {
  if (typeof id !== "string" || !own[1]) {
    return [];
  }
  const names = [own, ...parents]
    .filter(([, name]) => name)
    .map(([kindWord, name]) => `${kindWord} «${name}»`)
    .join(", ");

  return [
    {
      kind,
      id,
      prefix: typeof idProject === "string" ? idProject : "",
      label: `${names} (${shortenId(id)})`,
    },
  ];
};

const entriesOfProject = (project: Record<string, unknown>): TreeEntry[] => {
  const inProject: Named = ["проект", nameOf(project.title)];

  return [
    ...entryOf("project", project, [["Проект", inProject[1]]]),
    ...recordsIn(project.boards).flatMap((board) => {
      const inBoard: Named = ["доска", nameOf(board.title)];

      return [
        ...entryOf("board", board, [["Доска", inBoard[1]], inProject]),
        ...recordsIn(board.columns).flatMap((column) =>
          entryOf("column", column, [
            ["Колонка", nameOf(column.title)],
            inBoard,
            inProject,
          ])
        ),
      ];
    }),
  ];
};

/**
 * Every project, board and column of `get_project_tree`, with its label. The
 * same page may come both structured and as text: it is read once.
 */
export const readTree = (payloads: readonly unknown[]): ProjectTree => {
  const page = payloads
    .filter(isRecord)
    .find(({ projects }) => Array.isArray(projects));

  return {
    entries: recordsIn(page?.projects).flatMap(entriesOfProject),
    isComplete: !page?.nextCursor,
  };
};

/**
 * The label of an id among the kinds it may be. A project may also be named by
 * its short name, when the whole tree was read and only one project has it.
 */
export const readTreeLabel = (
  { entries, isComplete }: ProjectTree,
  id: string,
  kinds: readonly string[]
): string => {
  const candidates = entries.filter(({ kind }) => kinds.includes(kind));
  const exact = candidates.find((entry) => entry.id === id);
  if (exact) {
    return exact.label;
  }
  const byShortName = isComplete
    ? candidates.filter(
        ({ kind, prefix }) => kind === "project" && isSameId(prefix, id)
      )
    : [];

  return byShortName.length === 1 ? byShortName[0].label : "";
};
