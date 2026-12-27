import { describe, expect, it } from "vitest";
import { rankTools } from "@/server/modules/integrations/rank-tools";

const tool = (name: string, description = "") => ({
  name,
  description,
  inputSchema: {},
  isWrite: false,
});

const TOOLS = [
  tool("list_labels", "Lists the labels"),
  tool("search_threads", "Finds email threads by a query"),
  tool("CreateIssue", "Creates an issue"),
  tool("get_thread", "Reads one thread"),
];

describe("rankTools", () => {
  it.each([
    ["search emails", "search_threads"],
    ["create issues", "CreateIssue"],
    ["read a thread", "get_thread"],
  ])("puts the tool for %j first", (query, expected) => {
    expect(rankTools(TOOLS, query)[0]?.name).toBe(expected);
  });

  it("keeps every tool and the server's order when nothing matches", () => {
    expect(rankTools(TOOLS, "погода").map(({ name }) => name)).toEqual(
      TOOLS.map(({ name }) => name)
    );
  });
});

/** The real names, in an order that does not help the ranking. */
const LINEAR = [
  "ListIssueLabels",
  "ListIssueTemplates",
  "ListIssueViews",
  "ListIssues",
  "CreateIssueLabel",
  "CreateIssueView",
  "CreateIssue",
  "UpdateIssueLabel",
  "UpdateIssueView",
  "BulkUpdateIssue",
  "UpdateIssue",
  "MergeIssueLabels",
  "DeleteIssue",
  "RestoreIssue",
  "RetrieveEntities",
  "PostComment",
  "UpdateProjectUpdate",
  "CreateProject",
  "UpdateProject",
].map((name) => tool(name));

const GOOGLE = [
  "create_draft",
  "send_message",
  "get_thread",
  "search_threads",
  "delete_event",
  "update_event",
  "create_event",
  "list_events",
].map((name) => tool(name));

describe("rankTools with the vendors' names", () => {
  it.each([
    ["update issue status", "UpdateIssue"],
    ["update issue", "UpdateIssue"],
    ["create issue", "CreateIssue"],
    ["list issues in In Progress state", "ListIssues"],
    ["update issue label", "UpdateIssueLabel"],
    ["delete issue", "DeleteIssue"],
    ["post a comment", "PostComment"],
    ["update project", "UpdateProject"],
    ["create project", "CreateProject"],
    ["retrieve entities", "RetrieveEntities"],
    ["updateissueview", "UpdateIssueView"],
  ])("Linear: %j gives %s", (query, expected) => {
    expect(rankTools(LINEAR, query)[0]?.name).toBe(expected);
  });

  it.each([
    ["search emails", "search_threads"],
    ["get email thread", "get_thread"],
    ["send an email message", "send_message"],
    ["create a draft", "create_draft"],
    ["list calendar events", "list_events"],
    ["create event", "create_event"],
    ["update event time", "update_event"],
    ["delete event", "delete_event"],
  ])("Google: %j gives %s", (query, expected) => {
    expect(rankTools(GOOGLE, query)[0]?.name).toBe(expected);
  });
});
