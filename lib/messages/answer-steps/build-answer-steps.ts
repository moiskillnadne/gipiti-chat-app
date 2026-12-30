import type { RunGroupPart } from "@/lib/messages/group-tool-runs";
import { isToolStepActive } from "@/lib/messages/tool-step-activity";
import { buildToolStep } from "./build-tool-step";
import type { AnswerStep, ThoughtStep } from "./types";
import { normalizeAddress } from "./web-address";

export type BuildAnswerStepsOptions = {
  /** This message is being received right now. */
  isStreaming: boolean;
  /**
   * The message's reasoning consists of titles, one on each line. Derive it
   * with `hasClaudeThoughtTitles(modelId)`.
   */
  areThoughtTitles: boolean;
};

type ReasoningInput = {
  text: string;
  /** Among the message's thoughts, so the key survives new parts. */
  ordinal: number;
  isActive: boolean;
  areThoughtTitles: boolean;
};

const buildThoughtSteps = ({
  text,
  ordinal,
  isActive,
  areThoughtTitles,
}: ReasoningInput): ThoughtStep[] => {
  const texts = areThoughtTitles
    ? text
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [text];

  return texts.map((thought, line) => ({
    kind: "thought",
    key: areThoughtTitles ? `thought-${ordinal}-${line}` : `thought-${ordinal}`,
    status: isActive && line === texts.length - 1 ? "active" : "done",
    refusalReason: null,
    text: thought,
    isTitle: areThoughtTitles,
  }));
};

/** The steps of a `run-group` of `groupToolRuns`, in order. */
export const buildAnswerSteps = (
  parts: RunGroupPart["parts"],
  { isStreaming, areThoughtTitles }: BuildAnswerStepsOptions
): AnswerStep[] => {
  const steps: AnswerStep[] = [];
  const searchedAddresses = new Set<string>();
  let thoughtCount = 0;
  let searchCount = 0;
  const lastThoughtIndex = parts.findLastIndex(
    (part) => part.type === "reasoning" && part.text.trim()
  );

  for (const [index, part] of parts.entries()) {
    const isLast = index === parts.length - 1;

    if (part.type === "reasoning") {
      const text = part.text.trim();
      if (!text) {
        continue;
      }
      steps.push(
        ...buildThoughtSteps({
          text,
          ordinal: thoughtCount,
          isActive: isStreaming && isLast && part.state !== "done",
          areThoughtTitles,
        })
      );
      thoughtCount += 1;
      continue;
    }

    const state = "state" in part ? String(part.state) : "";
    const step = buildToolStep({
      part,
      index,
      // Parallel calls run together, so a later call does not end this one;
      // a later thought does.
      isActive: isToolStepActive({
        isLastInGroup: index > lastThoughtIndex,
        toolState: state,
        isMessageStreaming: isStreaming,
      }),
      isFirstSearch: searchCount === 0,
      searchedAddresses,
    });
    if (!step) {
      continue;
    }
    if (step.kind === "search") {
      searchCount += 1;
      for (const site of step.sites) {
        searchedAddresses.add(normalizeAddress(site.url));
      }
    }
    steps.push(step);
  }

  return steps;
};
