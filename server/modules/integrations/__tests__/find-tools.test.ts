import { describe, expect, it, vi } from "vitest";
import {
  findTools,
  selectFoundTools,
} from "@/server/modules/integrations/find-tools";

const mocks = vi.hoisted(() => ({
  getConnectionOfUser: vi.fn(),
  saveTools: vi.fn(),
  runOnConnection: vi.fn(),
}));

vi.mock("@/server/modules/integrations/queries/connections", () => ({
  getConnectionOfUser: mocks.getConnectionOfUser,
  saveTools: mocks.saveTools,
}));
vi.mock("@/server/modules/integrations/run-on-connection", () => ({
  runOnConnection: mocks.runOnConnection,
}));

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

describe("findTools", () => {
  it("reads again a list made by the first version of the rules", async () => {
    // Arrange: fresh by its age, stored as a change by the old rules.
    mocks.getConnectionOfUser.mockResolvedValue({
      id: "connection-1",
      provider: "yandex_disk",
      status: "active",
      tools: [{ ...tool("disk.search_items", 1), isWrite: true }],
      toolsReadAt: new Date(),
      toolsRulesVersion: 1,
    });
    mocks.runOnConnection.mockResolvedValue([{ name: "disk.search_items" }]);

    // Act
    const found = await findTools({
      userId: "user-1",
      provider: "yandex_disk",
      query: "search files",
    });

    // Assert
    expect(found.tools[0]?.needsConfirmation).toBe(false);
    expect(mocks.saveTools).toHaveBeenCalledOnce();
  });
});
