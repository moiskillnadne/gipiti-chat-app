import type { CallToolResult } from "@ai-sdk/mcp";
import { z } from "zod/v4";
import type { IntegrationTool } from "@/server/db/schema";
import { parseLinearText } from "@/server/modules/integrations/parse-linear-answer";
import { INVISIBLE_PATTERN } from "@/server/modules/integrations/tool-definitions";

/**
 * Linear's arguments name issues and projects by id, which tells the user
 * nothing. Before a change is stored, the server asks Linear itself (never the
 * model) what those ids are, for the confirmation card.
 */

const READ_TOOL_NAME = "RetrieveEntities";
const MAX_REFERENCES = 10;
const MAX_ID_CHARS = 64;
const MAX_LABEL_CHARS = 160;
const MAX_ANSWER_CHARS = 1_000_000;
const WHITESPACE_PATTERN = /\s+/g;
/** `RetrieveEntities` does not read comments. */
const TARGET_TYPES = ["Issue", "Project", "Document"];
const PARENT_ISSUE_TOOLS = new Set([
  "CreateIssue",
  "UpdateIssue",
  "BulkUpdateIssue",
]);
/** States and teams: their name alone says which one is meant. */
const NAMED_TYPES = new Set(["WorkflowState", "Team"]);
const SHORT_ID_CHARS = 8;
const LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{N}]/u;

export type EntityReference = { type: string; id: string };

export type TargetDescriberInput = {
  toolName: string;
  toolArguments: Record<string, unknown>;
  /** The stored tools of the connection. */
  tools: readonly IntegrationTool[];
  /** Runs one of the service's tools. */
  read: (
    toolName: string,
    toolArguments: Record<string, unknown>
  ) => Promise<CallToolResult>;
};

/** Labels by id, for the ids of a change. May reject: labels are optional. */
export type TargetDescriber = (
  input: TargetDescriberInput
) => Promise<Record<string, string>>;

const answerSchema = z.object({ entities: z.array(z.unknown()) });

const entitySchema = z.object({
  id: z.string(),
  // Some entities have a `type` of their own; `entityName` is then the kind.
  entityName: z.string().nullish(),
  type: z.unknown().optional(),
  identifier: z.string().nullish(),
  title: z.string().nullish(),
  name: z.string().nullish(),
});

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const idOf = (value: unknown): string | null =>
  isRecord(value) &&
  typeof value.id === "string" &&
  value.id.length > 0 &&
  value.id.length <= MAX_ID_CHARS
    ? value.id
    : null;

/** What the arguments of a change point at, each once. */
export const collectLinearReferences = (
  toolName: string,
  toolArguments: Record<string, unknown>
): EntityReference[] => {
  const { issue, issues, project, target, assignee, parent, state, team } =
    toolArguments;
  const targetType =
    isRecord(target) && typeof target.type === "string" ? target.type : "";
  const candidates: [type: string, value: unknown][] = [
    ["Issue", issue],
    ...(Array.isArray(issues) ? issues : []).map((item): [string, unknown] => [
      "Issue",
      item,
    ]),
    ["Project", project],
    ...(TARGET_TYPES.includes(targetType)
      ? [[targetType, target] as [string, unknown]]
      : []),
    ["User", assignee],
    // Only for these is the parent known to be an issue.
    ["Issue", PARENT_ISSUE_TOOLS.has(toolName) ? parent : undefined],
    ["WorkflowState", state],
    ["Team", team],
  ];

  const references = new Map<string, EntityReference>();
  for (const [type, value] of candidates) {
    const id = idOf(value);
    if (id && !references.has(id)) {
      references.set(id, { type, id });
    }
  }

  return [...references.values()].slice(0, MAX_REFERENCES);
};

export const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const entitiesIn = (value: unknown): unknown[] | null =>
  answerSchema.safeParse(value).data?.entities ?? null;

/** The text blocks of an answer, leaving out an unreadably large one. */
export const textsOf = (answer: CallToolResult): string[] => {
  const content: unknown = "content" in answer ? answer.content : undefined;

  return (Array.isArray(content) ? content : []).flatMap((item: unknown) =>
    isRecord(item) &&
    typeof item.text === "string" &&
    item.text.length <= MAX_ANSWER_CHARS
      ? [item.text]
      : []
  );
};

/**
 * The entities of an answer: its structured content, else the first text block
 * that is JSON, else the first in Linear's own text format. The whole text is
 * read: cutting it, as for the model, would break it.
 */
const entitiesOf = (answer: CallToolResult, maxEntities: number): unknown[] => {
  if ("isError" in answer && answer.isError === true) {
    return [];
  }
  const structured = entitiesIn(
    "structuredContent" in answer ? answer.structuredContent : undefined
  );
  if (structured) {
    return structured;
  }
  const texts = textsOf(answer);
  for (const text of texts) {
    const entities = entitiesIn(parseJson(text));
    if (entities) {
      return entities;
    }
  }
  for (const text of texts) {
    const entities = parseLinearText(text, maxEntities);
    if (entities) {
      return entities;
    }
  }

  return [];
};

/** One line without invisible characters, bounded. */
export const cleanLabel = (text: string): string => {
  const line = text
    .replace(WHITESPACE_PATTERN, " ")
    .replace(INVISIBLE_PATTERN, "")
    .trim();

  return line.length > MAX_LABEL_CHARS
    ? `${Array.from(line).slice(0, MAX_LABEL_CHARS).join("")}…`
    : line;
};

export const shortenId = (id: string): string =>
  id.length > SHORT_ID_CHARS ? `${id.slice(0, SHORT_ID_CHARS)}…` : id;

/**
 * Which fields name an entity of each kind. A long text in the answer can put
 * lines of its own among the fields, so a field the kind does not have means the
 * entity cannot be trusted.
 */
const NAMING_FIELDS: Readonly<Record<string, readonly string[]>> = {
  Issue: ["identifier", "title"],
  Document: ["title"],
};
const DEFAULT_NAMING_FIELDS = ["name"];
const ALL_NAMING_FIELDS = ["identifier", "title", "name"] as const;
/**
 * Fields a kind has beside those that name it: a project has a number of its
 * own ("P-ENG-1"). They are never shown.
 */
const OTHER_FIELDS: Readonly<Record<string, readonly string[]>> = {
  Project: ["identifier"],
};

/**
 * "ENG-12 · Title" for an issue. A name that is not unique (a user, a project)
 * gets the start of the id beside it, so the user can tell namesakes apart.
 */
const labelOf = (
  entity: z.infer<typeof entitySchema>,
  { type, id }: EntityReference
): string => {
  const fields = NAMING_FIELDS[type] ?? DEFAULT_NAMING_FIELDS;
  const known = [...fields, ...(OTHER_FIELDS[type] ?? [])];
  const isForeign = ALL_NAMING_FIELDS.some(
    (field) => !known.includes(field) && typeof entity[field] === "string"
  );
  const values = fields.map((field) =>
    cleanLabel(entity[field as (typeof ALL_NAMING_FIELDS)[number]] ?? "")
  );
  const own = values.at(-1) ?? "";
  if (isForeign || values.includes("") || !LETTER_OR_DIGIT_PATTERN.test(own)) {
    return "";
  }
  if (type === "Issue") {
    return cleanLabel(values.join(" · "));
  }

  return NAMED_TYPES.has(type) ? own : `${own} (${shortenId(id)})`;
};

/** Only the ids that were asked about get a label. */
export const readLinearLabels = (
  entities: readonly unknown[],
  references: readonly EntityReference[]
): Record<string, string> => {
  const found = entities.flatMap((entity) => {
    const parsed = entitySchema.safeParse(entity);

    return parsed.success ? [parsed.data] : [];
  });

  return Object.fromEntries(
    references.flatMap((reference) => {
      const { type, id } = reference;
      // A change may name an issue by its identifier instead of its id.
      const entity = found.find(
        (candidate) =>
          (candidate.entityName ?? candidate.type) === type &&
          (candidate.id === id ||
            (type === "Issue" && candidate.identifier === id))
      );
      const label = entity ? labelOf(entity, reference) : "";

      return label ? [[id, label]] : [];
    })
  );
};

export const describeLinearTargets: TargetDescriber = async ({
  toolName,
  toolArguments,
  tools,
  read,
}) => {
  const references = collectLinearReferences(toolName, toolArguments);
  const canRead = tools.some(
    ({ name, isWrite }) => name === READ_TOOL_NAME && !isWrite
  );
  if (references.length === 0 || !canRead) {
    return {};
  }
  const answer = await read(READ_TOOL_NAME, { entities: references });

  const entities = entitiesOf(answer, references.length);
  const labels = readLinearLabels(entities, references);
  const labelCount = Object.keys(labels).length;
  if (labelCount < references.length) {
    // Counts only: ids, titles and names are the user's data.
    console.warn("[integrations] targets left without a name", {
      asked: references.length,
      read: entities.length,
      named: labelCount,
    });
  }

  return labels;
};
