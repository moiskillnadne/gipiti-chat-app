import type { CallToolResult } from "@ai-sdk/mcp";
import { z } from "zod/v4";
import type { IntegrationTool } from "@/server/db/schema";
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
const TARGET_TYPES = ["Issue", "Project", "Document", "Comment"];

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
  type: z.string(),
  identifier: z.string().nullish(),
  title: z.string().nullish(),
  name: z.string().nullish(),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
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
  const { issue, issues, project, target, assignee, parent } = toolArguments;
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
    // Only an issue's parent is known to be an issue.
    ["Issue", toolName.includes("Issue") ? parent : undefined],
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

/** The whole text: cutting it, as for the model, would break the JSON. */
const textOf = (answer: CallToolResult): string => {
  if ("isError" in answer && answer.isError === true) {
    return "";
  }
  const content: unknown = "content" in answer ? answer.content : undefined;

  return (Array.isArray(content) ? content : [])
    .map((item: unknown) =>
      isRecord(item) && typeof item.text === "string" ? item.text : ""
    )
    .join("");
};

/** One line without invisible characters, bounded. */
const cleanLabel = (text: string): string => {
  const line = text
    .replace(WHITESPACE_PATTERN, " ")
    .replace(INVISIBLE_PATTERN, "")
    .trim();

  return line.length > MAX_LABEL_CHARS
    ? `${Array.from(line).slice(0, MAX_LABEL_CHARS).join("")}…`
    : line;
};

const labelOf = ({
  identifier,
  title,
  name,
}: z.infer<typeof entitySchema>): string =>
  cleanLabel(
    identifier && title
      ? `${identifier} · ${title}`
      : (name ?? title ?? identifier ?? "")
  );

/** Only the ids that were asked about get a label. */
export const readLinearLabels = (
  answerText: string,
  references: readonly EntityReference[]
): Record<string, string> => {
  if (answerText.length > MAX_ANSWER_CHARS) {
    return {};
  }
  const { entities } = answerSchema.parse(JSON.parse(answerText));
  const found = entities.flatMap((entity) => {
    const parsed = entitySchema.safeParse(entity);

    return parsed.success ? [parsed.data] : [];
  });

  return Object.fromEntries(
    references.flatMap(({ type, id }) => {
      // A change may name an issue by its identifier instead of its id.
      const entity = found.find(
        (candidate) =>
          candidate.type === type &&
          (candidate.id === id || candidate.identifier === id)
      );
      const label = entity ? labelOf(entity) : "";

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
  const text = textOf(answer);

  return text ? readLinearLabels(text, references) : {};
};
