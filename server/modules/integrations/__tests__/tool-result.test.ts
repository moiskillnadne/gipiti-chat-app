import { describe, expect, it } from "vitest";
import { toResultText } from "@/server/modules/integrations/tool-result";

const textOf = (part: Record<string, unknown>): string =>
  toResultText({ content: [part] } as never).text;

describe("toResultText with a link to a resource", () => {
  it("keeps the name and the address as a line", () => {
    const part = {
      type: "resource_link",
      name: "report.pdf",
      uri: "https://disk.test/d/1",
    };

    expect(textOf(part)).toBe("report.pdf: https://disk.test/d/1");
  });

  it("keeps an address without a name", () => {
    expect(textOf({ type: "resource_link", uri: "disk:/a.txt" })).toBe(
      "disk:/a.txt"
    );
  });

  it("only names a link without an address", () => {
    expect(textOf({ type: "resource_link" })).toBe(
      "[resource_link content left out]"
    );
  });
});
