"use client";

import {
  Calculator,
  FileText,
  Globe,
  MessageSquareText,
  MessagesSquare,
  Plug,
  Search,
  TriangleAlert,
  Wrench,
} from "lucide-react";

import type { AnswerStep } from "@/lib/messages/answer-steps/types";
import { cn } from "@/lib/utils";

import { ThoughtDot } from "./chain-row";

const ICONS = {
  search: Search,
  page: Globe,
  file: FileText,
  calculation: Calculator,
  service: Plug,
  tool: Wrench,
  chatSearch: MessagesSquare,
  chatRead: MessageSquareText,
} as const;

/** A dot for a thought, the tool's icon for an action. */
export function StepMark({ step }: { step: AnswerStep }) {
  if (step.kind === "thought") {
    return <ThoughtDot isActive={step.status === "active"} />;
  }
  const isMissed = step.status === "failed" || step.status === "refused";
  const Icon = isMissed ? TriangleAlert : ICONS[step.kind];

  return (
    <Icon
      className={cn(
        "size-4 text-ink-3",
        step.status === "failed" && "text-danger-ink",
        step.status === "refused" && "text-warn-ink"
      )}
      strokeWidth={1.8}
    />
  );
}
