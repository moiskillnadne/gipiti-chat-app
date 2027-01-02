import { assignSites } from "./assign-sites";
import {
  type ChatSummary,
  getChatSummary,
  getChatWarningKey,
} from "./chat-outcome";
import { countFiles, countPages } from "./count-done-steps";
import type { AnswerStepsMessage, AnswerStepsMessageKey } from "./message-keys";
import type {
  AnswerSite,
  AnswerStep,
  AnswerStepKind,
  SearchStep,
} from "./types";

export type AnswerOutcome = {
  /** The line after the work. */
  message: AnswerStepsMessage;
  /** The tone of `message`. */
  tone: "normal" | "warning";
  /**
   * A second line, always a warning: «Не на всё хватило баланса». Set beside a
   * headline of any tone that does not speak of the balance itself.
   */
  warning: AnswerStepsMessage | null;
  /** False when a tap has nothing to show: one successful calculation. */
  hasDetails: boolean;
  /** For the site icons of the line; the same list the window counts. */
  sites: AnswerSite[];
};

type Headline = Pick<AnswerOutcome, "message" | "tone">;

const FAILED_KEYS: Record<
  Exclude<AnswerStepKind, "thought" | "search" | "chatSearch" | "chatRead">,
  AnswerStepsMessageKey
> = {
  page: "outcome.pageFailed",
  file: "outcome.fileFailed",
  calculation: "outcome.calculationFailed",
  service: "outcome.serviceFailed",
  tool: "outcome.toolFailed",
};

const BALANCE_KEYS: ReadonlySet<AnswerStepsMessageKey> = new Set([
  "outcome.noBalanceForSearch",
  "outcome.noBalanceForPage",
  "outcome.noBalanceForFile",
  "outcome.noBalanceForService",
  "outcome.noBalanceForChat",
]);

const normal = (
  key: AnswerStepsMessageKey,
  values?: AnswerStepsMessage["values"]
): Headline => ({ message: { key, values }, tone: "normal" });

const warning = (key: AnswerStepsMessageKey): Headline => ({
  message: { key },
  tone: "warning",
});

const ofKind = <Kind extends AnswerStepKind>(
  steps: readonly AnswerStep[],
  kind: Kind
): Extract<AnswerStep, { kind: Kind }>[] =>
  steps.filter(
    (step): step is Extract<AnswerStep, { kind: Kind }> => step.kind === kind
  );

/** Why no search of the message gave anything, if that has to be said. */
const getSearchWarning = (
  searches: SearchStep[],
  hasReadPage: boolean
): Headline | null => {
  if (searches.length === 0) {
    return null;
  }
  if (searches.every((step) => step.refusalReason === "disabled")) {
    // A page the user linked can be read with search off.
    return hasReadPage ? null : warning("outcome.searchOff");
  }
  if (searches.some((step) => step.refusalReason === "balance")) {
    return warning("outcome.noBalanceForSearch");
  }
  return searches.some((step) => step.status === "failed")
    ? warning("outcome.searchFailed")
    : null;
};

/** A web search together with a look into past chats. */
const getCombinedHeadline = (
  { isProject }: ChatSummary,
  siteCount: number
): Headline => {
  if (siteCount === 0) {
    return normal(
      isProject ? "outcome.projectChatsAndWeb" : "outcome.chatsAndWeb"
    );
  }
  return normal(
    isProject ? "outcome.projectChatsAndSites" : "outcome.chatsAndSites",
    { count: siteCount }
  );
};

/** What was done, the first kind that applies. Null: nothing but thoughts. */
const getDoneHeadline = (done: readonly AnswerStep[]): Headline | null => {
  const [page] = ofKind(done, "page");
  if (page) {
    const count = countPages(done);
    if (count > 1) {
      return normal("outcome.pagesRead", { count });
    }
    return page.domain
      ? normal("outcome.pageRead", { domain: page.domain })
      : normal("outcome.pageReadNoDomain");
  }

  const [file] = ofKind(done, "file");
  if (file) {
    const count = countFiles(done);
    if (count > 1) {
      return normal("outcome.filesRead", { count });
    }
    return file.fileName
      ? normal("outcome.fileRead", { name: file.fileName })
      : normal("outcome.fileReadNoName");
  }

  const calculations = ofKind(done, "calculation");
  if (calculations.length > 1) {
    return normal("outcome.calculatedTimes", { count: calculations.length });
  }
  if (calculations.length === 1) {
    const [{ result }] = calculations;
    return result
      ? normal("outcome.calculated", { result })
      : normal("outcome.calculatedNoResult");
  }

  const services = ofKind(done, "service");
  if (services.length > 0) {
    const names = [...new Set(services.map((step) => step.serviceName))];
    if (names.length > 1) {
      return normal("outcome.servicesCalled", { count: names.length });
    }
    return names[0]
      ? normal("outcome.serviceCalled", { service: names[0] })
      : normal("outcome.serviceCalledNoName");
  }

  const [tool] = ofKind(done, "tool");
  return tool ? normal("outcome.toolUsed", { tool: tool.toolName }) : null;
};

/** Nothing was done: say what did not work. */
const getMissedHeadline = (steps: readonly AnswerStep[]): Headline | null => {
  const refused = steps.filter(
    (step) =>
      step.kind !== "search" &&
      step.kind !== "chatSearch" &&
      step.kind !== "chatRead" &&
      step.refusalReason === "balance"
  );
  if (refused.length > 0) {
    if (refused.every((step) => step.kind === "file")) {
      return warning("outcome.noBalanceForFile");
    }
    return refused.some((step) => step.kind === "page")
      ? warning("outcome.noBalanceForPage")
      : warning("outcome.noBalanceForService");
  }
  for (const step of steps) {
    if (
      step.status === "failed" &&
      step.kind !== "thought" &&
      step.kind !== "search" &&
      step.kind !== "chatSearch" &&
      step.kind !== "chatRead"
    ) {
      return warning(FAILED_KEYS[step.kind]);
    }
  }
  return null;
};

/** The line after the work. Null when there is no thought and no step. */
export const getAnswerOutcome = (
  steps: readonly AnswerStep[]
): AnswerOutcome | null => {
  if (steps.length === 0) {
    return null;
  }
  const { sites } = assignSites(steps);
  const done = steps.filter(
    (step) => step.status === "done" && step.kind !== "thought"
  );
  const searches = ofKind(steps, "search");
  const hasSearched = searches.some((step) => step.status === "done");

  const chats = getChatSummary(steps);

  const searchedChats = (): Headline =>
    normal(
      chats.isProject ? "outcome.projectChatsSearched" : "outcome.chatsSearched"
    );

  const getChatsHeadline = (): Headline | null => {
    if (chats.isReadUnpaid) {
      return warning("outcome.noBalanceForChat");
    }
    return chats.hasChats ? searchedChats() : null;
  };

  /** A search that found nothing, unless a failure keeps that unknown. */
  const getEmptySearchHeadline = (): Headline | null => {
    if (chats.hasFoundNothing) {
      return normal(
        chats.isProject
          ? "outcome.projectChatsNotFound"
          : "outcome.chatsNotFound"
      );
    }
    return chats.hasRun ? searchedChats() : null;
  };

  const getChatWarning = (): Headline | null => {
    const key = getChatWarningKey(steps);
    return key ? warning(key) : null;
  };

  const getHeadline = (): Headline => {
    if (hasSearched) {
      // A refused read is then said by the second line.
      if ((chats.hasRun && !chats.isReadUnpaid) || chats.hasFoundNothing) {
        return getCombinedHeadline(chats, sites.length);
      }
      return sites.length > 0
        ? normal("outcome.searchedSites", { count: sites.length })
        : normal("outcome.searched");
    }
    const headline =
      getChatsHeadline() ??
      getSearchWarning(searches, countPages(done) > 0) ??
      getChatWarning() ??
      getDoneHeadline(done) ??
      getEmptySearchHeadline() ??
      getMissedHeadline(steps);
    if (headline) {
      return headline;
    }
    if (steps.some((step) => step.kind === "thought")) {
      return normal("outcome.thought");
    }
    if (searches.length > 0) {
      return normal("outcome.searchUnfinished");
    }
    return normal("outcome.unfinished");
  };

  const headline = getHeadline();
  const hasBalanceRefusal = steps.some(
    (step) => step.refusalReason === "balance"
  );

  /** What the headline about the internet leaves unsaid. */
  const getSecondLine = (): AnswerStepsMessage | null => {
    const chatKey = hasSearched ? getChatWarningKey(steps) : null;
    if (chatKey) {
      return { key: chatKey };
    }
    return hasBalanceRefusal && !BALANCE_KEYS.has(headline.message.key)
      ? { key: "outcome.noBalanceForSome" }
      : null;
  };
  const [first] = steps;

  return {
    ...headline,
    warning: getSecondLine(),
    hasDetails: !(
      steps.length === 1 &&
      first.kind === "calculation" &&
      first.status === "done" &&
      first.result !== null
    ),
    sites,
  };
};
