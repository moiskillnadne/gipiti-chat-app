import { describe, expect, it } from "vitest";
import { groupSteps } from "../group-steps";
import { build, calculation, search, thought, tool } from "./fixtures";

const searches = (count: number) =>
  Array.from({ length: count }, (_value, index) =>
    search(`запрос ${index}`, [])
  );

const shape = (parts: Parameters<typeof build>[0], isStreaming = false) =>
  groupSteps(build(parts, { isStreaming })).map((item) =>
    item.type === "group" ? item.steps.length : item.step.status
  );

describe("groupSteps", () => {
  it("shows up to eight steps one by one", () => {
    expect(shape(searches(8))).toHaveLength(8);
  });

  it("folds equal neighbours above eight steps", () => {
    const items = groupSteps(
      build([...searches(7), calculation("1", 1), calculation("2", 2)])
    );

    expect(items).toMatchObject([
      { type: "group", label: { key: "group.searches", values: { count: 7 } } },
      {
        type: "group",
        label: { key: "group.calculations", values: { count: 2 } },
      },
    ]);
  });

  it("never hides a failed, refused or active step in a group", () => {
    const failed = tool("webSearch", { query: "x" }, { error: "x" });
    const refused = tool(
      "webSearch",
      { query: "x" },
      { error: "x", refusalReason: "balance" }
    );
    const active = tool("webSearch", { query: "x" });

    const items = shape(
      [...searches(3), failed, ...searches(3), refused, active],
      true
    );

    expect(items).toEqual([3, "failed", 3, "refused", "active"]);
  });

  it("does not fold thoughts", () => {
    const titles = thought(
      Array.from({ length: 9 }, (_value, index) => `Шаг ${index}`).join("\n")
    );

    const items = groupSteps(build([titles], { areThoughtTitles: true }));

    expect(items).toHaveLength(9);
  });

  it("folds calls to one service apart from another's", () => {
    const call = (service: string) =>
      tool("callIntegrationTool", { service }, {});

    const items = shape([
      ...Array.from({ length: 5 }, () => call("linear")),
      ...Array.from({ length: 4 }, () => call("gmail")),
    ]);

    expect(items).toEqual([5, 4]);
  });

  it("keeps a group's key when parallel searches end out of order", () => {
    const running = tool("webSearch", { query: "x" });
    const finished = searches(9);
    const options = { isStreaming: true };

    const whileRunning = groupSteps(build([running, ...finished], options));
    const whenDone = groupSteps(
      build(
        [
          { ...search("x", []), toolCallId: "first" } as typeof running,
          ...finished,
        ],
        options
      )
    );

    expect(whileRunning.map((item) => item.type)).not.toContain("group");
    expect(whenDone).toMatchObject([
      { type: "group", key: "group-tool-first" },
    ]);
  });

  it("folds what came before a running search", () => {
    const items = shape(
      [...searches(8), tool("webSearch", { query: "x" })],
      true
    );

    expect(items).toEqual([8, "active"]);
  });

  it("keeps a group's key as it grows", () => {
    const parts = searches(10);

    const [before] = groupSteps(build(parts.slice(0, 9)));
    const [after] = groupSteps(build(parts));

    expect(before.type === "group" && before.key).toBe(
      after.type === "group" && after.key
    );
  });
});
