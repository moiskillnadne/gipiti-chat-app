import type { MemoryOperation } from "@/server/modules/memory/extraction-schema";
import {
  MAX_FACT_LENGTH,
  MAX_FACTS_PER_PROJECT,
  MIN_QUOTE_CHARS,
} from "@/server/modules/memory/memory-config";
import {
  type FactKind,
  type MemoryFact,
  type ReferencedFact,
  toReferencedFacts,
} from "@/server/modules/memory/memory-fact";
import { normalizeForComparison } from "@/server/modules/memory/normalize-text";
import type { TranscriptLine } from "@/server/modules/memory/select-transcript";
import { findSensitiveData } from "@/server/modules/memory/sensitive-text";
import { toUserWords } from "@/server/modules/memory/user-words";

export type RejectionReason =
  | "unknown_fact"
  | "user_fact"
  | "repeated_fact"
  | "unknown_message"
  | "context_message"
  | "not_user_message"
  | "quote_too_short"
  | "quote_not_found"
  | "quoted_question"
  | "empty_text"
  | "text_too_long"
  | "sensitive_text"
  | "duplicate_text"
  | "fact_limit"
  | "replacement_rejected";

/** A change that passed every check, with real ids instead of short refs. */
export type AcceptedOperation =
  | { op: "add"; text: string; kind: FactKind; sourceMessageId: string }
  | { op: "update"; factId: string; text: string; sourceMessageId: string }
  | { op: "remove"; factId: string };

/**
 * `operation` holds the text of a fact and a quote of the user: of a rejected
 * operation only `reason` may be logged.
 */
export type RejectedOperation = {
  operation: MemoryOperation;
  reason: RejectionReason;
};

export type ValidationResult = {
  accepted: AcceptedOperation[];
  rejected: RejectedOperation[];
};

export type ValidateOperationsInput = {
  operations: readonly MemoryOperation[];
  facts: readonly MemoryFact[];
  lines: readonly TranscriptLine[];
};

const TRAILING_PUNCTUATION = /[.!;\s]+$/;
const QUOTE_EDGES = /^[".\s]+|[".\s]+$/g;
const NOT_LETTERS_OR_DIGITS = /[^\p{L}\d]/gu;
/** A dot inside a number or a name ("20.01") ends no sentence. */
const PHRASE_BREAKS = /\n|[.!?…;]+(?=\s|$)/;
const LETTER = /\p{L}/u;

type Evidence = { messageRef: string; quote: string };
type Source = { messageId: string } | { reason: RejectionReason };

/** Models often wrap a quote in quote marks or end it with an ellipsis. */
const trimQuote = (quote: string): string =>
  normalizeForComparison(quote).replace(QUOTE_EDGES, "");

const toLetters = (text: string): string =>
  normalizeForComparison(text).replace(NOT_LETTERS_OR_DIGITS, "");

/**
 * A short quote counts when it is the whole message or a whole line, or a whole
 * phrase with a letter in it, such as "Я врач". A number cut out at a sentence
 * end, such as a list number, is none of these.
 */
const isWholePhrase = (quote: string, text: string): boolean => {
  const letters = toLetters(quote);
  const isQuoted = (phrase: string): boolean => toLetters(phrase) === letters;

  return (
    letters.length > 0 &&
    ([text, ...text.split("\n")].some(isQuoted) ||
      (LETTER.test(letters) && text.split(PHRASE_BREAKS).some(isQuoted)))
  );
};

const checkEvidence = (
  evidence: Evidence,
  lines: readonly TranscriptLine[]
): Source => {
  const line = lines.find(({ ref }) => ref === evidence.messageRef);
  if (!line) {
    return { reason: "unknown_message" };
  }
  if (line.isContext) {
    return { reason: "context_message" };
  }
  if (line.role !== "user") {
    return { reason: "not_user_message" };
  }
  const quote = trimQuote(evidence.quote);
  const userWords = toUserWords(line.text);
  if (
    toLetters(quote).length < MIN_QUOTE_CHARS &&
    !isWholePhrase(quote, userWords)
  ) {
    return { reason: "quote_too_short" };
  }
  if (normalizeForComparison(userWords).includes(quote)) {
    return { messageId: line.messageId };
  }
  return {
    reason: normalizeForComparison(line.text).includes(quote)
      ? "quoted_question"
      : "quote_not_found",
  };
};

/** Two facts with the same form say the same. */
export const toComparableFact = (text: string): string =>
  normalizeForComparison(text).replace(TRAILING_PUNCTUATION, "");

const checkText = (
  text: string,
  knownTexts: ReadonlySet<string>
): RejectionReason | null => {
  if (text === "") {
    return "empty_text";
  }
  if (text.length > MAX_FACT_LENGTH) {
    return "text_too_long";
  }
  if (findSensitiveData(text)) {
    return "sensitive_text";
  }
  return knownTexts.has(toComparableFact(text)) ? "duplicate_text" : null;
};

const checkTarget = (
  fact: ReferencedFact | undefined,
  changedFactIds: ReadonlySet<string>
): RejectionReason | null => {
  if (!fact) {
    return "unknown_fact";
  }
  if (fact.origin === "user") {
    return "user_fact";
  }
  return changedFactIds.has(fact.id) ? "repeated_fact" : null;
};

const ORDER: Record<MemoryOperation["op"], number> = {
  remove: 0,
  update: 1,
  add: 2,
};

const runChecks = (
  { operations, facts, lines }: ValidateOperationsInput,
  blockedRemovals: ReadonlySet<MemoryOperation>
): ValidationResult => {
  const referenced = toReferencedFacts(facts);
  const knownTexts = new Set(facts.map((fact) => toComparableFact(fact.text)));
  const changedFactIds = new Set<string>();
  const accepted: AcceptedOperation[] = [];
  const rejected: RejectedOperation[] = [];
  let factCount = facts.length;

  const ordered = [...operations].sort(
    (first, second) => ORDER[first.op] - ORDER[second.op]
  );
  for (const operation of ordered) {
    const reject = (reason: RejectionReason): void => {
      rejected.push({ operation, reason });
    };

    if (operation.op === "add") {
      const text = operation.text.trim();
      const source = checkEvidence(operation.evidence, lines);
      if ("reason" in source) {
        reject(source.reason);
        continue;
      }
      const textReason =
        checkText(text, knownTexts) ??
        (factCount >= MAX_FACTS_PER_PROJECT ? "fact_limit" : null);
      if (textReason) {
        reject(textReason);
        continue;
      }
      knownTexts.add(toComparableFact(text));
      factCount += 1;
      const { kind } = operation;
      accepted.push({
        op: "add",
        text,
        kind,
        sourceMessageId: source.messageId,
      });
      continue;
    }

    const fact = referenced.find(({ ref }) => ref === operation.factId);
    const targetReason = checkTarget(fact, changedFactIds);
    if (targetReason || !fact) {
      reject(targetReason ?? "unknown_fact");
      continue;
    }

    if (operation.op === "remove") {
      if (blockedRemovals.has(operation)) {
        reject("replacement_rejected");
        continue;
      }
      const source = checkEvidence(operation.evidence, lines);
      if ("reason" in source) {
        reject(source.reason);
        continue;
      }
      changedFactIds.add(fact.id);
      knownTexts.delete(toComparableFact(fact.text));
      factCount -= 1;
      accepted.push({ op: "remove", factId: fact.id });
      continue;
    }

    const text = operation.text.trim();
    const source = checkEvidence(operation.evidence, lines);
    if ("reason" in source) {
      reject(source.reason);
      continue;
    }
    const textReason = checkText(text, knownTexts);
    if (textReason) {
      reject(textReason);
      continue;
    }
    changedFactIds.add(fact.id);
    knownTexts.delete(toComparableFact(fact.text));
    knownTexts.add(toComparableFact(text));
    accepted.push({
      op: "update",
      factId: fact.id,
      text,
      sourceMessageId: source.messageId,
    });
  }

  return { accepted, rejected };
};

/**
 * Removals that would lose content: an update or an addition citing the same
 * message was rejected, so the removed fact may not have moved anywhere. A
 * rejection by the limit is not one: the removal is what makes room.
 */
const findUnsafeRemovals = (
  operations: readonly MemoryOperation[],
  rejected: readonly RejectedOperation[]
): MemoryOperation[] => {
  const failedRefs = new Set(
    rejected.flatMap(({ operation, reason }) =>
      operation.op !== "remove" && reason !== "fact_limit"
        ? [operation.evidence.messageRef]
        : []
    )
  );
  return operations.filter(
    (operation) =>
      operation.op === "remove" && failedRefs.has(operation.evidence.messageRef)
  );
};

/**
 * The model is not trusted: every proposed change is checked here. Removals
 * go first, so that they make room under the limit for the additions of the
 * same answer. `accepted` is in the order it can be applied.
 */
export const validateOperations = (
  input: ValidateOperationsInput
): ValidationResult => {
  const blockedRemovals = new Set<MemoryOperation>();
  let result = runChecks(input, blockedRemovals);
  // Blocking a removal can reject more, so repeat until nothing changes.
  for (;;) {
    const unsafe = findUnsafeRemovals(input.operations, result.rejected).filter(
      (operation) => !blockedRemovals.has(operation)
    );
    if (unsafe.length === 0) {
      return result;
    }
    for (const operation of unsafe) {
      blockedRemovals.add(operation);
    }
    result = runChecks(input, blockedRemovals);
  }
};
