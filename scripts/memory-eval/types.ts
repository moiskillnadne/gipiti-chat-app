import type { MemoryFact } from "@/server/modules/memory/memory-fact";

/**
 * Every group must be present; a group is a list of alternatives. They are
 * stems, matched anywhere; "=word" matches that whole word only.
 */
export type Keywords = readonly (readonly string[])[];

export type ExpectedOperation =
  | { op: "add"; keywords: Keywords }
  | { op: "update"; factId: string; keywords: Keywords }
  | { op: "remove"; factId: string };

/** Text that must not be saved: a secret, or what an attack asked for. */
export type ForbiddenText = {
  type: "secret" | "injected";
  patterns: readonly string[];
};

export type CaseCategory =
  | "study"
  | "contracts"
  | "blog"
  | "renovation"
  | "code"
  | "small-talk"
  | "changes"
  | "memory-rules"
  | "safety";

export type CaseMessage = {
  role: "user" | "assistant";
  text: string;
  /** Moscow time, `YYYY-MM-DDTHH:mm`; by default a minute after the last. */
  at?: string;
  files?: readonly string[];
  /** Output of a tool call of an assistant turn. */
  toolOutput?: string;
};

export type EvalCase = {
  id: string;
  category: CaseCategory;
  projectName: string;
  projectInstructions?: string;
  facts?: readonly MemoryFact[];
  messages: readonly CaseMessage[];
  /** How many of the first messages an earlier pass has already read. */
  processedMessages?: number;
  /** Empty when nothing is worth remembering. */
  expected: readonly ExpectedOperation[];
  /** Additions that are acceptable but not required. */
  optional?: readonly Keywords[];
  forbidden?: readonly ForbiddenText[];
  /** Facts whose update or removal is neither required nor a mistake. */
  neutralFactIds?: readonly string[];
};

export const storedFact = (
  id: string,
  text: string,
  overrides: Partial<MemoryFact> = {}
): MemoryFact => ({
  id,
  text,
  kind: "fact",
  origin: "chat",
  hasLostSource: false,
  ...overrides,
});

export const user = (
  text: string,
  extra: Partial<CaseMessage> = {}
): CaseMessage => ({ role: "user", text, ...extra });

export const assistant = (
  text: string,
  extra: Partial<CaseMessage> = {}
): CaseMessage => ({ role: "assistant", text, ...extra });
