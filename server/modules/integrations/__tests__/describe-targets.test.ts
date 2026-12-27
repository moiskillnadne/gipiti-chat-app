import { describe, expect, it, vi } from "vitest";
import {
  collectLinearReferences,
  describeLinearTargets,
  readLinearLabels,
} from "@/server/modules/integrations/describe-targets";

const readTool = {
  name: "RetrieveEntities",
  description: "",
  inputSchema: {},
  isWrite: false,
};

describe("collectLinearReferences", () => {
  it("collects what the arguments point at, each once", () => {
    const references = collectLinearReferences("BulkUpdateIssue", {
      issue: { id: "i1" },
      issues: [{ id: "i1" }, { id: "i2" }],
      project: { id: "p1" },
      target: { type: "Document", id: "d1" },
      assignee: { id: "u1" },
      parent: { id: "i3" },
      state: { id: "s1" },
      team: { id: "t1" },
    });

    expect(references).toEqual([
      { type: "Issue", id: "i1" },
      { type: "Issue", id: "i2" },
      { type: "Project", id: "p1" },
      { type: "Document", id: "d1" },
      { type: "User", id: "u1" },
      { type: "Issue", id: "i3" },
      { type: "WorkflowState", id: "s1" },
      { type: "Team", id: "t1" },
    ]);
  });

  it("skips an unknown target type, a parent of another thing and broken ids", () => {
    expect(
      collectLinearReferences("UpdateProject", {
        target: { type: "Comment", id: "c1" },
        parent: { id: "x1" },
        issue: { id: 5 },
        project: "p1",
        assignee: { id: "x".repeat(100) },
      })
    ).toEqual([]);
  });

  it("asks about ten things at most", () => {
    const issues = Array.from({ length: 15 }, (_, index) => ({
      id: `i${index}`,
    }));

    expect(collectLinearReferences("BulkUpdateIssue", { issues })).toHaveLength(
      10
    );
  });
});

describe("readLinearLabels", () => {
  const references = [
    { type: "Issue", id: "i1" },
    { type: "Issue", id: "ENG-2" },
    { type: "User", id: "5a1238cd-0000" },
    { type: "Project", id: "p1" },
    { type: "WorkflowState", id: "s1" },
    { type: "Team", id: "t1" },
  ];

  it("labels only what was asked, on one clean line", () => {
    const entities = [
      {
        id: "i1",
        type: "Issue",
        identifier: "ENG-1",
        title: "Fix\n\u202Ethe\u200B thing",
      },
      { id: "i2", type: "Issue", identifier: "ENG-2", title: "Second" },
      { id: "5a1238cd-0000", type: "User", name: "Ann" },
      { id: "p1", type: "Issue", name: "Wrong type" },
      // Its own `type` is not the kind of the entity.
      {
        id: "s1",
        entityName: "WorkflowState",
        type: "unstarted",
        name: "Todo",
      },
      { id: "t1", type: "Team", name: "Core" },
      { id: "other", type: "User", name: "Not asked" },
      "not an entity",
    ];

    expect(readLinearLabels(entities, references)).toEqual({
      i1: "ENG-1 · Fix the thing",
      "ENG-2": "ENG-2 · Second",
      "5a1238cd-0000": "Ann (5a1238cd…)",
      s1: "Todo",
      t1: "Core",
    });
  });

  it("ignores a name without a letter or a digit", () => {
    const entities = [
      { id: "s1", type: "WorkflowState", name: " \u2014 " },
      { id: "i1", type: "Issue", identifier: "ENG-1", title: "..." },
    ];

    expect(readLinearLabels(entities, references)).toEqual({});
  });

  it("bounds a long name", () => {
    const entities = [{ id: "t1", type: "Team", name: "x".repeat(500) }];

    expect(readLinearLabels(entities, references).t1).toHaveLength(161);
  });
});

describe("describeLinearTargets", () => {
  const input = {
    toolName: "UpdateIssue",
    toolArguments: { issue: { id: "i1" } },
  };

  it("reads nothing without the read tool or without ids", async () => {
    const read = vi.fn();

    expect(await describeLinearTargets({ ...input, tools: [], read })).toEqual(
      {}
    );
    expect(
      await describeLinearTargets({
        ...input,
        toolArguments: {},
        tools: [readTool],
        read,
      })
    ).toEqual({});
    expect(read).not.toHaveBeenCalled();
  });

  it("gives no labels for a refusal of the service", async () => {
    const read = vi.fn().mockResolvedValue({
      isError: true,
      content: [{ type: "text", text: "not allowed" }],
    });

    expect(
      await describeLinearTargets({ ...input, tools: [readTool], read })
    ).toEqual({});
    expect(read).toHaveBeenCalledWith("RetrieveEntities", {
      entities: [{ type: "Issue", id: "i1" }],
    });
  });

  it("reads the block with the entities, whatever stands beside it", async () => {
    const entities = [
      { id: "i1", type: "Issue", identifier: "ENG-1", title: "First" },
    ];
    const read = vi.fn().mockResolvedValue({
      content: [
        { type: "text", text: "Note: one entity was read." },
        { type: "text", text: '{"other":1}' },
        { type: "text", text: JSON.stringify({ entities }) },
        { type: "text", text: "Another note." },
      ],
    });

    expect(
      await describeLinearTargets({ ...input, tools: [readTool], read })
    ).toEqual({ i1: "ENG-1 · First" });
  });
});
