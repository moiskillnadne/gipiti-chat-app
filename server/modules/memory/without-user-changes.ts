import { MAX_FACTS_PER_PROJECT } from "@/server/modules/memory/memory-config";
import type { MemoryFact } from "@/server/modules/memory/memory-fact";
import type { StoredFact } from "@/server/modules/memory/queries/list-facts";
import {
  type AcceptedOperation,
  toComparableFact,
} from "@/server/modules/memory/validate-operations";

export type LostFact = Pick<
  StoredFact,
  "id" | "lostSource" | "text" | "origin"
>;

type Changes = {
  operations: readonly AcceptedOperation[];
  lostFacts: readonly LostFact[];
};

type ShownFact = Pick<MemoryFact, "id" | "text" | "origin">;

/**
 * What is left of a pass's answer after the user wrote while the model was
 * asked. Dropped: a change of a fact the user has changed, moved or deleted, a
 * text such a fact had when the model saw it, a text the memory holds by now
 * and additions that no longer fit. The rest is written and the mark moves:
 * reading the same messages again could bring back what the user removed.
 *
 * Not seen: a fact the user both added and removed while the model was asked
 * leaves no trace, so an addition saying the same is written.
 */
export const withoutUsersChanges = ({
  operations,
  lostFacts,
  shownFacts,
  current,
}: Changes & {
  /** The facts the model was shown. */
  shownFacts: readonly ShownFact[];
  /** The facts of the memory now. */
  current: readonly StoredFact[];
}): Changes => {
  const now = new Map(current.map((fact) => [fact.id, fact]));
  const changed = [...shownFacts, ...lostFacts].filter(
    ({ id, text, origin }) => {
      const fact = now.get(id);
      return fact?.text !== text || fact.origin !== origin;
    }
  );
  const changedIds = new Set(changed.map(({ id }) => id));
  const removedTexts = new Set(
    changed.map(({ text }) => toComparableFact(text))
  );
  const keptLost = lostFacts.filter(({ id }) => !changedIds.has(id));
  const lostIds = new Set(keptLost.map(({ id }) => id));
  const stored = new Map(
    current
      .filter(({ id }) => !lostIds.has(id))
      .map(({ id, text }) => [id, toComparableFact(text)])
  );

  const kept = operations.filter((operation) => {
    if (operation.op !== "add" && changedIds.has(operation.factId)) {
      return false;
    }
    if (operation.op === "remove") {
      stored.delete(operation.factId);
      return true;
    }
    const text = toComparableFact(operation.text);
    const target = operation.op === "update" ? operation.factId : null;
    const isStored = [...stored].some(
      ([id, other]) => id !== target && other === text
    );
    if (removedTexts.has(text) || isStored) {
      return false;
    }
    if (operation.op === "add" && stored.size >= MAX_FACTS_PER_PROJECT) {
      return false;
    }
    stored.set(target ?? `added:${text}`, text);
    return true;
  });

  return { operations: kept, lostFacts: keptLost };
};
