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

export type RejectionReason =
  | "unknown_fact"
  | "user_fact"
  | "repeated_fact"
  | "missing_evidence"
  | "unknown_message"
  | "context_message"
  | "not_user_message"
  | "quote_too_short"
  | "quote_not_found"
  | "empty_text"
  | "text_too_long"
  | "sensitive_text"
  | "duplicate_text"
  | "fact_limit";

/** A change that passed every check, with real ids instead of short refs. */
export type AcceptedOperation =
  | { op: "add"; text: string; kind: FactKind; sourceMessageId: string }
  | { op: "update"; factId: string; text: string; sourceMessageId: string }
  | { op: "remove"; factId: string };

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

type Evidence = { messageRef: string; quote: string };
type Source = { messageId: string } | { reason: RejectionReason };

/** Models often wrap a quote in quote marks or end it with an ellipsis. */
const trimQuote = (quote: string): string =>
  normalizeForComparison(quote).replace(QUOTE_EDGES, "");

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
  if (quote.replace(NOT_LETTERS_OR_DIGITS, "").length < MIN_QUOTE_CHARS) {
    return { reason: "quote_too_short" };
  }
  return normalizeForComparison(line.text).includes(quote)
    ? { messageId: line.messageId }
    : { reason: "quote_not_found" };
};

const toComparableFact = (text: string): string =>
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

/**
 * The model is not trusted: every proposed change is checked here. Removals
 * go first, so that they make room under the limit for the additions of the
 * same answer. `accepted` is in the order it can be applied.
 */
export const validateOperations = ({
  operations,
  facts,
  lines,
}: ValidateOperationsInput): ValidationResult => {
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
      // A fact whose source message is gone needs no quote.
      if (!fact.hasLostSource) {
        const source = operation.evidence
          ? checkEvidence(operation.evidence, lines)
          : { reason: "missing_evidence" as const };
        if ("reason" in source) {
          reject(source.reason);
          continue;
        }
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
