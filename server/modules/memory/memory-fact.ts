export const FACT_KINDS = [
  "goal",
  "decision",
  "constraint",
  "preference",
  "person",
  "fact",
] as const;

export type FactKind = (typeof FACT_KINDS)[number];

/** A stored fact as the extraction sees it. */
export type MemoryFact = {
  id: string;
  text: string;
  kind: FactKind;
  /** "user": written or edited by the user, never changed by the extraction. */
  origin: "chat" | "user";
  /** The message the fact came from was deleted or rewritten. */
  hasLostSource: boolean;
};

export type ReferencedFact = MemoryFact & { ref: string };

/** The short ids (`f1`..) the model sees, in the order the caller gives. */
export const toReferencedFacts = (
  facts: readonly MemoryFact[]
): ReferencedFact[] =>
  facts.map((fact, index) => ({ ...fact, ref: `f${index + 1}` }));
