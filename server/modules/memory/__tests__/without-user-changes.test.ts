import { describe, expect, it, vi } from "vitest";

import type { StoredFact } from "@/server/modules/memory/queries/list-facts";
import type { AcceptedOperation } from "@/server/modules/memory/validate-operations";
import { withoutUsersChanges } from "@/server/modules/memory/without-user-changes";

vi.mock("@/server/db/connection", () => ({ db: {} }));

const fact = (
  id: string,
  text = `Fact ${id}`,
  origin: StoredFact["origin"] = "chat"
): StoredFact => ({
  id,
  text,
  origin,
  kind: "fact",
  sourceMessageId: null,
  lostSource: null,
});

const add = (text: string): AcceptedOperation => ({
  op: "add",
  text,
  kind: "fact",
  sourceMessageId: "m1",
});

const update = (factId: string, text: string): AcceptedOperation => ({
  op: "update",
  factId,
  text,
  sourceMessageId: "m1",
});

const remove = (factId: string): AcceptedOperation => ({
  op: "remove",
  factId,
});

const run = (
  operations: AcceptedOperation[],
  shownFacts: StoredFact[],
  current: StoredFact[],
  lostFacts: StoredFact[] = []
) => withoutUsersChanges({ operations, shownFacts, current, lostFacts });

describe("what is left of an answer after the user wrote", () => {
  const a = fact("a");
  const b = fact("b");

  it("is all of it when nothing it depends on changed", () => {
    const operations = [remove("a"), update("b", "New"), add("Other")];

    expect(run(operations, [a, b], [a, b]).operations).toEqual(operations);
  });

  it.each([
    ["deleted", [a]],
    ["changed", [a, fact("b", "Mine", "user")]],
  ])("keeps both halves of a merge when B was %s", (_name, current) => {
    const merge = [remove("a"), update("b", "A and B"), add("Other")];

    expect(run(merge, [a, b], current).operations).toEqual([add("Other")]);
  });

  it("removes the target whose new text the user has typed", () => {
    const typed = fact("c", "Due in March", "user");

    expect(
      run([update("b", "Due in March.")], [b], [b, typed]).operations
    ).toEqual([remove("b")]);
  });

  it("drops an addition of a deleted fact's text and keeps the rest", () => {
    expect(run([add("Fact a"), add("Other")], [a], []).operations).toEqual([
      add("Other"),
    ]);
  });

  it("drops an addition over the limit, and only that", () => {
    const shown = Array.from({ length: 39 }, (_, index) => fact(`f${index}`));
    const typed = fact("typed", "Typed", "user");

    expect(
      run([remove("f0"), add("One"), add("Two")], shown, [...shown, typed])
        .operations
    ).toEqual([remove("f0"), add("One")]);
  });

  it("leaves a lost fact the user took over alone", () => {
    const lost = { ...fact("x"), lostSource: "gone" as const };

    expect(
      run([add("Fact x")], [], [fact("x", "Fact x", "user")], [lost])
    ).toEqual({ operations: [], lostFacts: [] });
  });
});
