"use client";

import type { ChatMessage } from "@/lib/types";

import { AnswerSteps } from "./answer-steps";

const NO_PARTS: ChatMessage["parts"] = [];

/** The line of an answer whose message has not arrived yet. */
export function ThinkingLine() {
  return (
    <AnswerSteps isLoading isPlaceholder parts={NO_PARTS} runParts={NO_PARTS} />
  );
}
