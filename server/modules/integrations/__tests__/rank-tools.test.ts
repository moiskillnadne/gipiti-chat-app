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
