import { summarizeReasoning } from "@/lib/messages/summarize-reasoning";
import type { AnswerStepsMessage } from "./message-keys";
import { isRussianTitle } from "./title-language";
import type { AnswerStep, ThoughtStep } from "./types";

export const THINKING_MESSAGE: AnswerStepsMessage = { key: "live.thinking" };

/** The UI shows it instead of `THINKING_MESSAGE` after 12 s without news. */
export const STILL_THINKING_MESSAGE: AnswerStepsMessage = {
  key: "live.stillThinking",
};

/** A bold first line, which is how OpenAI titles each reasoning summary. */
const BOLD_HEADING = /^\*\*[^*\n]+\*\*[ \t]*(?:\n|$)/;
const BOLD_MARKERS = /\*\*/g;
/** One full stop, not the end of an ellipsis. */
const FINAL_FULL_STOP = /(?<!\.)\.$/;

/** The thought's own words for the line, or null when it has none to show. */
const getThoughtTitle = ({
  text,
  isTitle,
  isTitleComplete,
}: ThoughtStep): string | null => {
  if (!(isTitleComplete && (isTitle || BOLD_HEADING.test(text)))) {
    return null;
  }
  const title = (
    isTitle ? text.replace(BOLD_MARKERS, "") : summarizeReasoning(text)
  )
    .trim()
    .replace(FINAL_FULL_STOP, "");

  return isRussianTitle(title) ? title : null;
};

/** What the model says it is doing while it is at this step. */
export const getStepLiveText = (step: AnswerStep): AnswerStepsMessage => {
  switch (step.kind) {
    case "thought": {
      const title = getThoughtTitle(step);
      return title
        ? { key: "live.thought", values: { title } }
        : THINKING_MESSAGE;
    }
    case "search": {
      const { query, isFirstSearch } = step;
      if (!query) {
        return {
          key: isFirstSearch ? "live.searchNoQuery" : "live.nextSearchNoQuery",
        };
      }
      return {
        key: isFirstSearch ? "live.search" : "live.nextSearch",
        values: { query },
      };
    }
    case "page":
      if (!step.domain) {
        return { key: "live.readPageNoDomain" };
      }
      return {
        key: step.isFromSearch ? "live.checkPage" : "live.readPage",
        values: { domain: step.domain },
      };
    case "file":
      return step.fileName
        ? { key: "live.file", values: { name: step.fileName } }
        : { key: "live.fileNoName" };
    case "calculation":
      return { key: "live.calculation" };
    case "chatSearch": {
      const isProject = step.scope === "project";
      if (!step.query) {
        return {
          key: isProject
            ? "live.projectChatSearchNoQuery"
            : "live.chatSearchNoQuery",
        };
      }
      return {
        key: isProject ? "live.projectChatSearch" : "live.chatSearch",
        values: { query: step.query },
      };
    }
    case "chatRead":
      if (step.title) {
        return { key: "live.chatRead", values: { title: step.title } };
      }
      return {
        key:
          step.scope === "project"
            ? "live.projectChatReadNoName"
            : "live.chatReadNoName",
      };
    case "service":
      return step.serviceName
        ? { key: "live.service", values: { service: step.serviceName } }
        : { key: "live.serviceNoName" };
    default:
      return { key: "live.tool", values: { tool: step.toolName } };
  }
};

const isInputPending = (step: AnswerStep): boolean =>
  (step.kind === "chatSearch" || step.kind === "chatRead") &&
  step.isInputPending;

/**
 * The line while the model works: the latest active step, else "Думаю…". While
 * a title is still arriving, the title before it stays. A finished last title
 * stays until the next step starts, or it might never be seen.
 */
export const getLiveText = (
  steps: readonly AnswerStep[]
): AnswerStepsMessage => {
  const index = steps.findLastIndex((step) => step.status === "active");
  const activeStep = steps[index];
  // Until the call says what it is about, the line stays as it was.
  if (activeStep && isInputPending(activeStep)) {
    const known = steps.slice(0, index).findLast((s) => !isInputPending(s));
    return known ? getStepLiveText(known) : THINKING_MESSAGE;
  }
  if (!activeStep) {
    const lastStep = steps.at(-1);
    return lastStep?.kind === "thought" && lastStep.isTitle
      ? getStepLiveText(lastStep)
      : THINKING_MESSAGE;
  }
  const isArriving =
    activeStep.kind === "thought" &&
    activeStep.isTitle &&
    !activeStep.isTitleComplete;
  const previousStep = steps[index - 1];

  return getStepLiveText(
    isArriving && previousStep?.kind === "thought" && previousStep.isTitle
      ? previousStep
      : activeStep
  );
};
