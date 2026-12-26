import type { MemoryFact } from "@/server/modules/memory/memory-fact";
import type { StoredFact } from "@/server/modules/memory/queries/list-facts";
import type { Transcript } from "@/server/modules/memory/select-transcript";

export type LostFactSplit = {
  /** What the model sees; these alone count toward the limit and duplicates. */
  shown: MemoryFact[];
  /** Deleted by code, in the transaction that moves the mark. */
  lost: StoredFact[];
  /** A source was written anew: the model reads it, however short it is. */
  hasRewrittenSource: boolean;
};

/**
 * A lost source is resolved by code: the fact goes, and the model adds it
 * again if the new text still says it. A rewritten message that this pass does
 * not reach yet keeps its fact until the pass that reads it, or a short edit
 * would be lost.
 */
export const splitLostFacts = (
  facts: readonly StoredFact[],
  { lines }: Pick<Transcript, "lines">,
  hasMore: boolean
): LostFactSplit => {
  const freshIds = new Set(
    lines.filter((line) => !line.isContext).map((line) => line.messageId)
  );
  const isRead = (fact: StoredFact): boolean =>
    fact.sourceMessageId !== null && freshIds.has(fact.sourceMessageId);
  const isLost = (fact: StoredFact): boolean =>
    fact.lostSource === "gone" ||
    (fact.lostSource === "rewritten" && (isRead(fact) || !hasMore));
  const lost = facts.filter(isLost);

  return {
    shown: facts
      .filter((fact) => !isLost(fact))
      .map(({ id, text, kind, origin }) => ({ id, text, kind, origin })),
    lost,
    hasRewrittenSource: lost.some(
      (fact) => fact.lostSource === "rewritten" && isRead(fact)
    ),
  };
};
