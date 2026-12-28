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

  it.each([
    ["disk.search_items", false],
    ["disk.list_recent_items", false],
    ["disk.list_shared_disks", false],
    ["disk.list_trash_items", false],
    ["disk.get_item", false],
    ["disk.get_download_url", false],
    ["disk.get_public_item_permissions", false],
    ["disk.search_photos", false],
    ["disk.create_folder", true],
    ["disk.create_shortcut", true],
    ["disk.copy_item", true],
    ["disk.move_item", true],
    ["disk.update_public_item_permissions", true],
    ["disk.delete_item", true],
    ["disk.create_public_link", true],
    ["disk.get_or_create", true],
    ["disk.a.list_items", true],
    ["get.delete_item", true],
    ["disk.", true],
  ])(
    "judges %s by what follows the namespace: a change is %s",
    (name, isWrite) => {
      const [tool] = toIntegrationTools(getIntegrationProvider("yandex_disk"), [
        { name },
      ]);

      expect(tool?.isWrite).toBe(isWrite);
    }
  );

  it("leaves out Yandex Disk's upload address, which we never use", () => {
    const tools = toIntegrationTools(getIntegrationProvider("yandex_disk"), [
      { name: "disk.create_file" },
      { name: "disk.create_folder" },
    ]);

    expect(tools.map(({ name }) => name)).toEqual(["disk.create_folder"]);
  });

  it.each([
    ["get_event", false],
    ["getEvent", false],
    ["GetEvent", false],
    ["ListIssues", false],
    ["list_events", false],
    ["ListIssueLabels", false],
    ["RetrieveEntities", false],
    ["suggest_time", false],
    ["list_shared_disks", false],
    ["readd_item", true],
    ["listen_changes", true],
    ["finder", true],
    ["get_or_create", true],
    ["getAndDelete", true],
    ["search_replace", true],
    ["list.remove_all", true],
    ["task.delete.list", true],
    ["im.dialog.read", true],
    // Another service's namespace is not stripped.
    ["disk.search_items", true],
  ])("judges %s by its name alone: a change is %s", (name, isWrite) => {
    const [tool] = toIntegrationTools(linear, [{ name }]);

    expect(tool?.isWrite).toBe(isWrite);
  });

  it("believes the server's hint over a dotted name", () => {
    const [tool] = toIntegrationTools(getIntegrationProvider("yandex_disk"), [
      { name: "disk.search_items", annotations: { readOnlyHint: false } },
    ]);

    expect(tool?.isWrite).toBe(true);
  });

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

  it("leaves out a tool with a huge schema, names it and keeps the others", () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const longName = `get_${"a".repeat(100)}`;

    const tools = toIntegrationTools(linear, [
      { name: longName, inputSchema: { description: "x".repeat(41_000) } },
      { name: "get_large", inputSchema: { description: "x".repeat(30_000) } },
    ]);

    expect(tools.map(({ name }) => name)).toEqual(["get_large"]);
    expect(warn).toHaveBeenCalledWith("[integrations] tool left out", {
      provider: "linear",
      toolName: longName.slice(0, 64),
    });
  });

  it("keeps a description of 5000 characters whole", () => {
    const [tool] = toIntegrationTools(linear, [
      { name: "get_it", description: "x".repeat(5000) },
    ]);

    expect(tool?.description).toHaveLength(5000);
  });

  it("makes a schema smaller without dropping a property or data", () => {
    const uuid = { type: "string", format: "uuid", pattern: "^[0-9a-f]+$" };

    const [tool] = toIntegrationTools(linear, [
      {
        name: "get_it",
        inputSchema: {
          $schema: "https://json-schema.org/draft/2020-12/schema",
          type: "object",
          properties: {
            id: uuid,
            pattern: { type: "string", pattern: "^a" },
            maximum: {
              type: "integer",
              minimum: Number.MIN_SAFE_INTEGER,
              maximum: Number.MAX_SAFE_INTEGER,
            },
            $schema: { type: "string" },
            limit: { type: "integer", minimum: 1, maximum: 50 },
            any: { anyOf: [uuid], default: { $schema: "data" } },
          },
        },
      },
    ]);

    expect(tool?.inputSchema).toEqual({
      type: "object",
      properties: {
        id: { type: "string", format: "uuid" },
        pattern: { type: "string", pattern: "^a" },
        maximum: { type: "integer" },
        $schema: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 50 },
        any: {
          anyOf: [{ type: "string", format: "uuid" }],
          default: { $schema: "data" },
        },
      },
    });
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
