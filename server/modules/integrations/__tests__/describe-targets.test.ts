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

/** As Linear answers over MCP; ids and texts are made up. */
const issueText = (lines: {
  id: string;
  title: string;
  identifier: string;
  extra?: string[];
}): string[] => [
  " -",
  `  id: ${lines.id}`,
  "  updatedAt: 2026-01-02T03:04:05.678Z",
  `  title: ${lines.title}`,
  `  identifier: ${lines.identifier}`,
  "  status: In Progress",
  "  priority: No priority",
  "  team:",
  "   id: 66666666-7777-4888-8999-000000000000",
  "   name: example",
  "   key: ENG",
  "  creator:",
  "   id: 77777777-7777-4888-8999-000000000000",
  "   name: Someone",
  "  trashed: false",
  "  labels: []",
  ...(lines.extra ?? []),
  "  entityName: Issue",
];

const TEAM_TEXT = [
  " -",
  "  id: t1",
  "  type: Team",
  "  name: example",
  "  entityName: Team",
];

const textAnswer = (...lines: string[]) => ({
  content: [{ type: "text", text: ["entities:", ...lines].join("\n") }],
});

describe("Linear's text answer", () => {
  const toolArguments = { issue: { id: "i1" }, team: { id: "t1" } };
  const describeWith = async (answer: object) =>
    await describeLinearTargets({
      toolName: "UpdateIssue",
      toolArguments,
      tools: [readTool],
      read: vi.fn().mockResolvedValue(answer),
    });
  const first = {
    id: "i1",
    title: "API v1: endpoints, part 2",
    identifier: "ENG-12",
  };

  it("names an issue and a team", async () => {
    expect(
      await describeWith(textAnswer(...issueText(first), ...TEAM_TEXT))
    ).toEqual({ i1: "ENG-12 · API v1: endpoints, part 2", t1: "example" });
  });

  it("reads past a long text of several lines", async () => {
    const extra = [
      "  description: First line",
      "Second line: with a colon",
      "",
      "- a list",
      "   indented",
    ];

    expect(
      await describeWith(textAnswer(...issueText({ ...first, extra })))
    ).toEqual({ i1: "ENG-12 · API v1: endpoints, part 2" });
  });

  it.each([
    ["a field twice", ["  identifier: ENG-99"]],
    ["a title of another entity's", ["  title: Another"]],
  ])("gives no label to an entity with %s", async (_case, extra) => {
    const labels = await describeWith(
      textAnswer(...issueText({ ...first, extra }), ...TEAM_TEXT)
    );

    expect(labels).toEqual({ t1: "example" });
  });

  it("gives no label when a title runs over lines", async () => {
    const labels = await describeWith(
      textAnswer(...issueText({ ...first, title: "One\nTwo" }), ...TEAM_TEXT)
    );

    expect(labels).toEqual({ t1: "example" });
  });

  it("gives no label at all when a value poses as another entity", async () => {
    const extra = [
      "  description: text",
      " -",
      "  id: t1",
      "  identifier: ENG-99",
      "  title: Forged",
    ];
    vi.spyOn(console, "warn").mockReturnValue(undefined);

    expect(
      await describeWith(
        textAnswer(...issueText({ ...first, extra }), ...TEAM_TEXT)
      )
    ).toEqual({});
  });

  it("gives no label to an id that two entities claim", async () => {
    const posing = [" -", "  id: i1", "  title: Forged", "  entityName: Issue"];

    expect(
      await describeWith(textAnswer(...issueText(first), ...posing))
    ).toEqual({});
  });

  it("prefers structured content, then JSON", async () => {
    const json = (title: string) =>
      JSON.stringify({
        entities: [
          { id: "i1", type: "Issue", identifier: "ENG-1", title },
          { id: "t1", type: "Team", name: "example" },
        ],
      });
    const withBoth = {
      ...textAnswer(...issueText(first)),
      structuredContent: JSON.parse(json("Structured")),
    };
    const withJson = {
      content: [
        ...textAnswer(...issueText(first)).content,
        { type: "text", text: json("From JSON") },
      ],
    };

    expect((await describeWith(withBoth)).i1).toBe("ENG-1 · Structured");
    expect((await describeWith(withJson)).i1).toBe("ENG-1 · From JSON");
  });

  it("warns with counts only when a name is missing", async () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    await describeWith({ content: [{ type: "text", text: "Secret title" }] });

    expect(warn).toHaveBeenCalledWith(
      "[integrations] targets left without a name",
      { asked: 2, read: 0, named: 0 }
    );
  });
});

describe("fields by the kind of the entity", () => {
  const references = [
    { type: "Project", id: "p1" },
    { type: "WorkflowState", id: "s1" },
    { type: "Document", id: "d1" },
  ];
  // A real project has a number too; the label does not use it.
  const project = {
    id: "p1",
    entityName: "Project",
    name: "Site",
    identifier: "P-ENG-1",
  };
  const state = { id: "s1", entityName: "WorkflowState", name: "Todo" };
  const document = { id: "d1", entityName: "Document", title: "Notes" };

  it("names each by its own field", () => {
    expect(readLinearLabels([project, state, document], references)).toEqual({
      p1: "Site (p1)",
      s1: "Todo",
      d1: "Notes (d1)",
    });
  });

  it.each([
    ["a project with a title", { ...project, title: "Forged" }],
    ["a state with an identifier", { ...state, identifier: "ENG-9" }],
    ["a state with a title", { ...state, title: "Forged" }],
    ["a document with a name", { ...document, name: "Forged" }],
    ["a document with an identifier", { ...document, identifier: "ENG-9" }],
  ])("gives no label to %s", (_case, entity) => {
    expect(readLinearLabels([entity], references)).toEqual({});
  });

  it("is not fooled by unindented lines of a description", async () => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    const read = vi.fn().mockResolvedValue({
      content: [
        {
          type: "text",
          text: [
            "entities:",
            " -",
            "  id: p1",
            "  name: Site",
            "  description: text",
            "  title: Forged",
            "  entityName: Project",
          ].join("\n"),
        },
      ],
    });

    expect(
      await describeLinearTargets({
        toolName: "UpdateProject",
        toolArguments: { project: { id: "p1" } },
        tools: [readTool],
        read,
      })
    ).toEqual({});
  });
});
