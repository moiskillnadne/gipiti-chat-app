import type { ChatMessage } from "@/lib/types";
import {
  getLookupRefusalReason,
  type LookupRefusalReason,
} from "./refused-lookup";

/** A key of the `chat.tools.run` messages. */
export type RunTitleKey =
  | "thoughtFor"
  | "lookedItUp"
  | "researched"
  | "searchOffTitle"
  | "searchSkippedTitle"
  | "fileSkippedTitle";

type Part = ChatMessage["parts"][number];

/** A part the tool-run card draws as a step. */
const isStep = (part: Part): boolean =>
  part.type === "reasoning"
    ? Boolean(part.text?.trim())
    : part.type.startsWith("tool-");

/**
 * The title of a finished tool run. A run whose lookups were all refused, with
 * nothing else done but thinking, must not claim that something was found.
 */
export const getRunTitleKey = (parts: Part[]): RunTitleKey => {
  const steps = parts.filter(isStep);
  const toolSteps = steps.filter((part) => part.type !== "reasoning");
  const refusalReasons = toolSteps
    .map(getLookupRefusalReason)
    .filter((reason): reason is LookupRefusalReason => reason !== null);

  if (refusalReasons.length > 0 && refusalReasons.length === toolSteps.length) {
    if (refusalReasons.includes("disabled")) {
      return "searchOffTitle";
    }
    return toolSteps.every((part) => part.type === "tool-readProjectFile")
      ? "fileSkippedTitle"
      : "searchSkippedTitle";
  }
  if (steps.length === 1) {
    return toolSteps.length === 0 ? "thoughtFor" : "lookedItUp";
  }
  return "researched";
};
