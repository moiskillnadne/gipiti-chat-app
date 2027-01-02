import type { AnswerStepsMessage, AnswerStepsMessageKey } from "./message-keys";
import { getStepLiveText } from "./step-live-text";
import type {
  AnswerStep,
  CalculationStep,
  ChatReadStep,
  ChatSearchStep,
  PageStep,
  SearchStep,
  ThoughtStep,
} from "./types";

const LINE_BREAKS = /[\r\n\u2028\u2029]+/;

type FinishedStatus = Exclude<AnswerStep["status"], "active">;

type ActionStep = Exclude<AnswerStep, ThoughtStep>;

/** The key with the value in it, and the key for a step without one. */
type LabelKeys = Record<
  FinishedStatus,
  [AnswerStepsMessageKey, AnswerStepsMessageKey]
>;

const toLabel = (
  [withValue, withoutValue]: [AnswerStepsMessageKey, AnswerStepsMessageKey],
  name: string,
  value: string | null
): AnswerStepsMessage =>
  value ? { key: withValue, values: { [name]: value } } : { key: withoutValue };

const getSearchLabel = (
  { query, refusalReason }: SearchStep,
  status: FinishedStatus
): AnswerStepsMessage => {
  const keys: LabelKeys = {
    done: ["row.searched", "row.searchedNoQuery"],
    failed: ["row.searchFailed", "row.searchFailedNoQuery"],
    refused:
      refusalReason === "disabled"
        ? ["row.searchOff", "row.searchOffNoQuery"]
        : ["row.searchNoBalance", "row.searchNoBalanceNoQuery"],
    unfinished: ["row.searchUnfinished", "row.searchUnfinishedNoQuery"],
  };
  return toLabel(keys[status], "query", query);
};

const getPageLabel = (
  { domain, sites }: PageStep,
  status: FinishedStatus
): AnswerStepsMessage => {
  if (status === "done" && sites.length > 1) {
    return { key: "row.pagesRead", values: { count: sites.length } };
  }
  const keys: LabelKeys = {
    done: ["row.pageRead", "row.pageReadNoDomain"],
    failed: ["row.pageFailed", "row.pageFailedNoDomain"],
    refused: ["row.pageNoBalance", "row.pageNoBalanceNoDomain"],
    unfinished: ["row.pageUnfinished", "row.pageUnfinishedNoDomain"],
  };
  return toLabel(keys[status], "domain", domain);
};

const getChatSearchLabel = (
  { query, scope, refusalReason }: ChatSearchStep,
  status: FinishedStatus
): AnswerStepsMessage => {
  const isProject = scope === "project";
  if (status === "done") {
    const keys: [AnswerStepsMessageKey, AnswerStepsMessageKey] = isProject
      ? ["row.projectChatSearched", "row.projectChatSearchedNoQuery"]
      : ["row.chatSearched", "row.chatSearchedNoQuery"];
    return toLabel(keys, "query", query);
  }
  const keys: Record<Exclude<FinishedStatus, "done">, AnswerStepsMessageKey> = {
    failed: isProject ? "row.projectChatSearchFailed" : "row.chatSearchFailed",
    refused:
      refusalReason === "disabled"
        ? isProject
          ? "row.projectChatSearchOff"
          : "row.chatSearchOff"
        : isProject
          ? "row.projectChatSearchNoBalance"
          : "row.chatSearchNoBalance",
    unfinished: isProject
      ? "row.projectChatSearchUnfinished"
      : "row.chatSearchUnfinished",
  };
  return { key: keys[status] };
};

const getChatReadLabel = (
  { title, scope, isDeleted, refusalReason }: ChatReadStep,
  status: FinishedStatus
): AnswerStepsMessage => {
  if (refusalReason === "disabled" && status === "refused") {
    return {
      key:
        scope === "project" ? "row.projectChatSearchOff" : "row.chatSearchOff",
    };
  }
  if (isDeleted) {
    return { key: "row.chatReadDeleted" };
  }
  const keys: LabelKeys = {
    done: [
      "row.chatRead",
      scope === "project" ? "row.projectChatReadNoName" : "row.chatReadNoName",
    ],
    failed: ["row.chatReadFailed", "row.chatReadFailedNoName"],
    refused: ["row.chatReadNoBalance", "row.chatReadNoBalanceNoName"],
    unfinished: ["row.chatReadUnfinished", "row.chatReadUnfinishedNoName"],
  };
  return toLabel(keys[status], "title", title);
};

const getCalculationLabel = (
  { expression, result }: CalculationStep,
  status: FinishedStatus
): AnswerStepsMessage => {
  // A row is one line of HTML, where line breaks would glue the expressions.
  const oneLine = expression
    ?.split(LINE_BREAKS)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("; ");
  const calculation =
    oneLine && result ? `${oneLine} = ${result}` : (oneLine ?? null);
  const keys: LabelKeys = {
    done: ["row.calculated", "row.calculatedNoValue"],
    failed: ["row.calculationFailed", "row.calculationFailedNoValue"],
    refused: ["row.calculationFailed", "row.calculationFailedNoValue"],
    unfinished: ["row.calculationUnfinished", "row.calculationUnfinished"],
  };
  return toLabel(keys[status], "calculation", calculation);
};

const getActionLabel = (
  step: ActionStep,
  status: FinishedStatus
): AnswerStepsMessage => {
  switch (step.kind) {
    case "search":
      return getSearchLabel(step, status);
    case "page":
      return getPageLabel(step, status);
    case "calculation":
      return getCalculationLabel(step, status);
    case "chatSearch":
      return getChatSearchLabel(step, status);
    case "chatRead":
      return getChatReadLabel(step, status);
    case "file": {
      const keys: LabelKeys = {
        done: ["row.fileRead", "row.fileReadNoName"],
        failed: ["row.fileFailed", "row.fileFailedNoName"],
        refused: ["row.fileNoBalance", "row.fileNoBalanceNoName"],
        unfinished: ["row.fileUnfinished", "row.fileUnfinishedNoName"],
      };
      return toLabel(keys[status], "name", step.fileName);
    }
    case "service": {
      const keys: LabelKeys = {
        done: ["row.serviceCalled", "row.serviceCalledNoName"],
        failed: ["row.serviceFailed", "row.serviceFailedNoName"],
        refused: ["row.serviceNoBalance", "row.serviceNoBalanceNoName"],
        unfinished: ["row.serviceUnfinished", "row.serviceUnfinishedNoName"],
      };
      return toLabel(keys[status], "service", step.serviceName);
    }
    default: {
      const keys: LabelKeys = {
        done: ["row.toolUsed", "row.toolUsed"],
        failed: ["row.toolFailed", "row.toolFailed"],
        refused: ["row.toolFailed", "row.toolFailed"],
        unfinished: ["row.toolUnfinished", "row.toolUnfinished"],
      };
      return toLabel(keys[status], "tool", step.toolName);
    }
  }
};

/**
 * The text of a step's row in the window. Null for a thought that is over: the
 * row shows `step.text` itself.
 */
export const getStepLabel = (step: AnswerStep): AnswerStepsMessage | null => {
  if (step.kind === "thought") {
    return null;
  }
  return step.status === "active"
    ? getStepLiveText(step)
    : getActionLabel(step, step.status);
};
