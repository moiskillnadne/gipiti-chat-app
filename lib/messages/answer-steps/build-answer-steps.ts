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
  /** Nothing more will be added to the part. */
  isFinished: boolean;
  areThoughtTitles: boolean;
};

const buildThoughtSteps = ({
  text,
  ordinal,
  isActive,
  isFinished,
  areThoughtTitles,
}: ReasoningInput): ThoughtStep[] => {
  // `text` is as received: its line breaks tell which lines are over.
  const isLastLineOver = areThoughtTitles
    ? text.slice(text.trimEnd().length).includes("\n")
    : text.trimStart().includes("\n");
  const texts = areThoughtTitles
    ? text
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [text.trim()];

  return texts.map((thought, line) => ({
    kind: "thought",
    key: areThoughtTitles ? `thought-${ordinal}-${line}` : `thought-${ordinal}`,
    status: isActive && line === texts.length - 1 ? "active" : "done",
    refusalReason: null,
    text: thought,
    isTitle: areThoughtTitles,
    isTitleComplete:
      isFinished ||
      isLastLineOver ||
      (areThoughtTitles && line < texts.length - 1),
  }));
};

/** The steps of a `run-group` of `groupToolRuns`, in order. */
export const buildAnswerSteps = (
  parts: RunGroupPart["parts"],
  { isStreaming, areThoughtTitles }: BuildAnswerStepsOptions
): AnswerStep[] => {
  const steps: AnswerStep[] = [];
  const keyCounts = new Map<string, number>();
  const searchedAddresses = new Set<string>();
  let thoughtCount = 0;
  let searchCount = 0;
  for (const [index, part] of parts.entries()) {
    const isLast = index === parts.length - 1;

    if (part.type === "reasoning") {
      if (!part.text.trim()) {
        continue;
      }
      steps.push(
        ...buildThoughtSteps({
          text: part.text,
          ordinal: thoughtCount,
          isActive: isStreaming && isLast && part.state !== "done",
          isFinished: !isStreaming || part.state !== "streaming",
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
      // While the message streams, a call without a result may still get one,
      // whatever came after it. So its place in the group does not matter.
      isActive: isToolStepActive({
        isLastInGroup: true,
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
    // A call id may repeat between the steps of a turn; the first keeps its key.
    const occurrence = (keyCounts.get(step.key) ?? 0) + 1;
    keyCounts.set(step.key, occurrence);
    steps.push(
      occurrence > 1 ? { ...step, key: `${step.key}#${occurrence}` } : step
    );
  }

  return steps;
};
