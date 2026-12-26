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

type Kept = {
  operations: AcceptedOperation[];
  /** An update or addition was left out, and not for lack of room. */
  hasLostContent: boolean;
};

/**
 * What is left of a pass's answer after the user wrote while the model was
 * asked. Dropped: a change of a fact the user has changed, moved or deleted, a
 * text such a fact had when the model saw it, a text the memory holds by now
 * and additions that no longer fit. The rest is written and the mark moves:
 * reading the same messages again could bring back what the user removed.
 *
 * A removal may be half of a merge ("remove A, rewrite B as A and B"), so once
 * an update or addition is lost, the model's removals go too. An update whose
 * new text the user has typed as a fact of their own becomes the removal of
 * its target.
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
  const remaining = current.filter(({ id }) => !lostIds.has(id));
  const typedTexts = new Set(
    remaining
      .filter(({ origin }) => origin === "user")
      .map(({ text }) => toComparableFact(text))
  );

  const keep = (proposed: readonly AcceptedOperation[]): Kept => {
    const stored = new Map(
      remaining.map(({ id, text }) => [id, toComparableFact(text)])
    );
    const kept: AcceptedOperation[] = [];
    let hasLostContent = false;

    for (const operation of proposed) {
      if (operation.op !== "add" && changedIds.has(operation.factId)) {
        hasLostContent ||= operation.op === "update";
        continue;
      }
      if (operation.op === "remove") {
        stored.delete(operation.factId);
        kept.push(operation);
        continue;
      }
      const text = toComparableFact(operation.text);
      const target = operation.op === "update" ? operation.factId : null;
      const isStored = [...stored].some(
        ([id, other]) => id !== target && other === text
      );
      if (removedTexts.has(text) || isStored) {
        // The user has said it themself: the old wording has no more use.
        if (target && typedTexts.has(text)) {
          stored.delete(target);
          kept.push({ op: "remove", factId: target });
        } else {
          hasLostContent = true;
        }
        continue;
      }
      if (operation.op === "add" && stored.size >= MAX_FACTS_PER_PROJECT) {
        continue;
      }
      stored.set(target ?? `added:${text}`, text);
      kept.push(operation);
    }

    return { operations: kept, hasLostContent };
  };

  const first = keep(operations);
  // Judged again without them: what they made room for may not fit now.
  const judged = first.hasLostContent
    ? keep(operations.filter(({ op }) => op !== "remove"))
    : first;

  return { operations: judged.operations, lostFacts: keptLost };
};
