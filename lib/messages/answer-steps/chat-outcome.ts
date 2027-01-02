import type { AnswerStepsMessageKey } from "./message-keys";
import type { AnswerStep, ChatReadStep, ChatSearchStep } from "./types";

export type ChatStep = ChatSearchStep | ChatReadStep;

/** What the looks into past chats of a message came to. */
export type ChatSummary = {
  isProject: boolean;
  /** A search found chats, or a chat was read. */
  hasChats: boolean;
  /** A search ran, and nothing was found or read in the whole answer. */
  hasFoundNothing: boolean;
  /** A read was refused for the balance and no chat was read at all. */
  isReadUnpaid: boolean;
};

const isChatStep = (step: AnswerStep): step is ChatStep =>
  step.kind === "chatSearch" || step.kind === "chatRead";

export const getChatSummary = (steps: readonly AnswerStep[]): ChatSummary => {
  const chatSteps = steps.filter(isChatStep);
  const done = chatSteps.filter((step) => step.status === "done");
  const hasRead = done.some((step) => step.kind === "chatRead");
  const hasChats =
    hasRead ||
    done.some((step) => step.kind === "chatSearch" && step.chats.length > 0);

  return {
    isProject: chatSteps.some((step) => step.scope === "project"),
    hasChats,
    hasFoundNothing: !hasChats && done.length > 0,
    isReadUnpaid:
      !hasRead &&
      chatSteps.some(
        (step) => step.kind === "chatRead" && step.refusalReason === "balance"
      ),
  };
};

/** Why no look into past chats gave anything, if there was one. */
export const getChatWarningKey = (
  steps: readonly AnswerStep[]
): AnswerStepsMessageKey | null => {
  const chatSteps = steps.filter(isChatStep);
  const { isProject } = getChatSummary(chatSteps);
  if (chatSteps.length === 0) {
    return null;
  }
  if (chatSteps.every((step) => step.refusalReason === "disabled")) {
    return isProject ? "outcome.projectChatsOff" : "outcome.chatsOff";
  }
  if (chatSteps.some((step) => step.refusalReason === "balance")) {
    return "outcome.noBalanceForChat";
  }
  if (!chatSteps.some((step) => step.status === "failed")) {
    return null;
  }
  return isProject ? "outcome.projectChatsFailed" : "outcome.chatsFailed";
};
