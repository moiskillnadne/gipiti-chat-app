import type { ChatMessage } from "@/lib/types";
import { getProposedActionId } from "./integration-data";

type ChatMessagePart = ChatMessage["parts"][number];

const TOOL_PART_TYPE_PREFIX = "tool-";

/**
 * Media-producing tools whose result is rendered as a standalone card OUTSIDE
 * the tool-run card (like direct image/video model output). They are kept out
 * of the run-group so they pass through as top-level parts.
 */
const STANDALONE_MEDIA_TOOL_TYPES = new Set([
  "tool-generateImage",
  "tool-generatePdf",
  "tool-generateDocx",
  "tool-generateMarkdown",
  "tool-generateTxt",
  "tool-generateCsv",
  "tool-generatePptx",
]);

/**
 * A synthetic group emitted by `groupToolRuns` to bundle consecutive
 * reasoning + tool parts into a single render unit (the unified "tool run" card).
 */
export type RunGroupPart = {
  type: "run-group";
  key: string;
  parts: ChatMessagePart[];
};

export type GroupedMessagePart = ChatMessagePart | RunGroupPart;

/**
 * Returns true for parts that should fold into a tool-run card:
 * any `tool-*` part (except standalone media tools), plus `reasoning` parts
 * that have non-empty text.
 */
const isRunPart = (part: ChatMessagePart): boolean => {
  if (part.type === "reasoning") {
    return Boolean(part.text?.trim());
  }
  if (STANDALONE_MEDIA_TOOL_TYPES.has(part.type)) {
    return false;
  }
  // A question card is not a step of a run: it is rendered on its own.
  if (part.type === "tool-askUser") {
    return false;
  }
  // A change that waits for the user has its own card with the buttons.
  if (getProposedActionId(part) !== null) {
    return false;
  }
  return part.type.startsWith(TOOL_PART_TYPE_PREFIX);
};

const isEmptyReasoning = (part: ChatMessagePart): boolean =>
  part.type === "reasoning" && !part.text?.trim();

/**
 * Walks an assistant message's parts and bundles ALL reasoning + tool parts
 * into a single `run-group` synthetic part, regardless of any text/file/data-*
 * parts interleaved between them. The combined group is inserted at the
 * position of the first tool/reasoning part; subsequent run parts are absorbed
 * into that same group. All other parts (text, file, data-*) pass through in
 * their original order. Empty reasoning parts are dropped.
 */
export const groupToolRuns = (
  parts: ChatMessage["parts"]
): GroupedMessagePart[] => {
  const runParts: ChatMessagePart[] = [];
  let firstRunIndex = -1;

  parts.forEach((part, index) => {
    if (isEmptyReasoning(part)) {
      return;
    }
    if (isRunPart(part)) {
      if (firstRunIndex === -1) {
        firstRunIndex = index;
      }
      runParts.push(part);
    }
  });

  if (runParts.length === 0) {
    return parts.filter((part) => !isEmptyReasoning(part));
  }

  const group: RunGroupPart = {
    type: "run-group",
    key: "run-group-0",
    parts: runParts,
  };

  const result: GroupedMessagePart[] = [];
  parts.forEach((part, index) => {
    if (isEmptyReasoning(part)) {
      return;
    }
    if (isRunPart(part)) {
      if (index === firstRunIndex) {
        result.push(group);
      }
      return;
    }
    result.push(part);
  });

  return result;
};
