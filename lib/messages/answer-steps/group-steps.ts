import { countFiles, countPages } from "./count-done-steps";
import type { AnswerStepsMessage } from "./message-keys";
import type { AnswerStep } from "./types";

/** Up to this many steps, only reads of past chats are folded. */
export const MAX_UNGROUPED_STEPS = 8;

export type StepGroup = {
  /** Does not change when steps are added to the group. */
  key: string;
  steps: AnswerStep[];
  label: AnswerStepsMessage;
};

export type ChainItem =
  | { type: "step"; step: AnswerStep }
  | ({ type: "group" } & StepGroup);

/**
 * Steps with equal values may share a group. Null: never folded. Only finished,
 * successful actions are folded, so a failure, a refusal, a stop and the
 * current step stay in sight; each thought keeps its own words.
 */
const getFoldKey = (step: AnswerStep): string | null => {
  if (step.status !== "done" || step.kind === "thought") {
    return null;
  }
  if (step.kind === "service") {
    return `service-${step.serviceName}`;
  }
  return step.kind === "tool" ? `tool-${step.toolName}` : step.kind;
};

const countChats = (steps: readonly AnswerStep[]): number =>
  new Set(
    steps.flatMap((step) =>
      step.kind === "chatRead" ? [step.chatId ?? step.key] : []
    )
  ).size;

const getGroupLabel = (steps: AnswerStep[]): AnswerStepsMessage => {
  const [first] = steps;
  const count = steps.length;

  switch (first.kind) {
    case "search":
      return { key: "group.searches", values: { count } };
    case "page":
      return { key: "group.pages", values: { count: countPages(steps) } };
    case "file": {
      const fileCount = countFiles(steps);
      return fileCount === 1 && first.fileName
        ? { key: "group.sameFile", values: { name: first.fileName, count } }
        : { key: "group.files", values: { count: fileCount } };
    }
    case "chatSearch":
      return {
        key:
          first.scope === "project"
            ? "group.projectChatSearches"
            : "group.chatSearches",
        values: { count },
      };
    case "chatRead": {
      const chatCount = countChats(steps);
      return chatCount === 1 && first.title
        ? { key: "row.chatRead", values: { title: first.title } }
        : { key: "group.chats", values: { count: chatCount } };
    }
    case "service":
      return {
        key: "group.service",
        values: { service: first.serviceName ?? "", count },
      };
    case "tool":
      return { key: "group.tool", values: { tool: first.toolName, count } };
    default:
      return { key: "group.calculations", values: { count } };
  }
};

/** The chain of the window: single steps and folded runs of equal ones. */
export const groupSteps = (steps: readonly AnswerStep[]): ChainItem[] => {
  const isShort = steps.length <= MAX_UNGROUPED_STEPS;
  const runs: { foldKey: string | null; steps: AnswerStep[] }[] = [];
  // Parallel calls finish in any order. Steps after a running one of their kind
  // are not folded yet: its end would change the group's first step, so its key.
  let runningKind: AnswerStep["kind"] | null = null;
  for (const step of steps) {
    if (step.kind !== runningKind) {
      runningKind = step.status === "active" ? step.kind : null;
    }
    const isFoldable =
      step.kind !== runningKind && (!isShort || step.kind === "chatRead");
    const foldKey = isFoldable ? getFoldKey(step) : null;
    const lastRun = runs.at(-1);
    if (foldKey !== null && lastRun?.foldKey === foldKey) {
      lastRun.steps.push(step);
    } else {
      runs.push({ foldKey, steps: [step] });
    }
  }

  return runs.map((run) =>
    run.steps.length === 1
      ? { type: "step", step: run.steps[0] }
      : {
          type: "group",
          key: `group-${run.steps[0].key}`,
          steps: run.steps,
          label: getGroupLabel(run.steps),
        }
  );
};
