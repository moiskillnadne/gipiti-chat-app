import { describe, expect, it, vi } from "vitest";
import { getIntegrationProvider } from "@/server/modules/integrations/catalog";
import {
  listMissingArguments,
  toIntegrationTools,
} from "@/server/modules/integrations/tool-definitions";

const linear = getIntegrationProvider("linear");
const gmail = getIntegrationProvider("gmail");

describe("toIntegrationTools", () => {
  it.each([
    ["the server says it only reads", "save_note", true, false],
    [
      "the server says it writes, whatever the name",
      "get_and_mark",
      false,
      true,
    ],
    ["a reading name without a hint", "list_issues", undefined, false],
    ["a camel-case reading name", "SearchEntities", undefined, false],
    ["an unknown name without a hint", "archive_all", undefined, true],
  ])(
    "asks for a confirmation unless it reads: %s",
    (_case, name, hint, isWrite) => {
      const [tool] = toIntegrationTools(linear, [
        {
          name,
          annotations: hint === undefined ? undefined : { readOnlyHint: hint },
        },
      ]);

      expect(tool?.isWrite).toBe(isWrite);
    }
  );

  it("removes characters a person does not see", () => {
    const [tool] = toIntegrationTools(linear, [
      {
        name: "list_issues",
        description: "List\u200B issues\u202E\u{E0041}",
        inputSchema: {
          type: "object",
          properties: { query: { description: "Te\u200Bxt" } },
        },
      },
    ]);

    expect(tool?.description).toBe("List issues");
    expect(tool?.inputSchema).toEqual({
      type: "object",
      properties: { query: { description: "Text" } },
    });
  });

  it("leaves out Gmail tools the access does not cover", () => {
    const names = [
      "search_threads",
      "get_thread",
      "create_draft",
      "send_message",
      "reply",
      "forward",
      "list_labels",
      "trash_thread",
      "label_message",
      "unlabel_thread",
      "mark_message_spam",
      "apply_sensitive_thread_label",
      "create_label",
      "create_filter",
      "update_message_labels",
    ];

    const tools = toIntegrationTools(
      gmail,
      names.map((name) => ({ name }))
    );

    expect(tools.map(({ name }) => name)).toEqual([
      "search_threads",
      "get_thread",
      "create_draft",
      "send_message",
      "reply",
      "forward",
      "list_labels",
    ]);
  });

  it("leaves out a tool with a huge schema and keeps the others", () => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);

    const tools = toIntegrationTools(linear, [
      { name: "get_big", inputSchema: { description: "x".repeat(9000) } },
      { name: "get_small" },
    ]);

    expect(tools.map(({ name }) => name)).toEqual(["get_small"]);
  });
});

describe("listMissingArguments", () => {
  it("names the required arguments a call does not have", () => {
    const tool = {
      name: "create_event",
      description: "",
      inputSchema: { type: "object", required: ["summary", "start"] },
      isWrite: true,
    };

    expect(listMissingArguments(tool, { summary: "Call" })).toEqual(["start"]);
  });
});
