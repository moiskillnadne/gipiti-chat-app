import { describe, expect, it, vi } from "vitest";
import { selectFoundTools } from "@/server/modules/integrations/find-tools";

vi.mock("@/server/modules/integrations/queries/connections", () => ({}));
vi.mock("@/server/modules/integrations/run-on-connection", () => ({}));

const tool = (name: string, schemaChars: number) => ({
  name,
  description: "",
  inputSchema: { description: "x".repeat(schemaChars) },
  isWrite: false,
});

const namesOf = (tools: { name: string }[]): string[] =>
  tools.map(({ name }) => name);

describe("selectFoundTools", () => {
  it("takes the first tool however large", () => {
    expect(
      namesOf(selectFoundTools([tool("big", 39_000), tool("small", 10)]))
    ).toEqual(["big"]);
  });

  it("skips one that does not fit and takes smaller ones after it", () => {
    const ranked = [
      tool("first", 10_000),
      tool("big", 20_000),
      tool("small", 1000),
    ];

    expect(namesOf(selectFoundTools(ranked))).toEqual(["first", "small"]);
  });

  it("takes six at most", () => {
    const ranked = Array.from({ length: 9 }, (_, index) =>
      tool(`t${index}`, 1)
    );

    expect(selectFoundTools(ranked)).toHaveLength(6);
  });
});
