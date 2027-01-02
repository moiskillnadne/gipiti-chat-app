import type { PastChat } from "@/lib/messages/past-chat-output";
import type { AnswerStep } from "./types";

export type StepChats = {
  /** The chats this search was the first to find. */
  chats: PastChat[];
  /** Chats of this search that an earlier one already shows. */
  repeatedCount: number;
};

/** Gives each found chat to the first search that found it; by step key. */
export const assignChats = (
  steps: readonly AnswerStep[]
): ReadonlyMap<string, StepChats> => {
  const seenIds = new Set<string>();
  const byStep = new Map<string, StepChats>();

  for (const step of steps) {
    if (step.kind !== "chatSearch" || step.chats.length === 0) {
      continue;
    }
    const chats = step.chats.filter(({ id }) => !seenIds.has(id));
    for (const { id } of chats) {
      seenIds.add(id);
    }
    byStep.set(step.key, {
      chats,
      repeatedCount: step.chats.length - chats.length,
    });
  }

  return byStep;
};
