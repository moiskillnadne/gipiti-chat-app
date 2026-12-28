import { describe, expect, it } from "vitest";
import {
  getIntegrationProvider,
  INTEGRATION_PROVIDER_IDS,
} from "@/server/modules/integrations/catalog";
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

/** Descriptions close to the vendors', which name many of the query's words. */
const DESCRIPTIONS: Readonly<Record<string, string>> = {
  UpdateIssue:
    "Update an issue's title, description, properties, or relationships, or snooze it in triage.",
  BulkUpdateIssue:
    "Apply the same update to multiple issues at once, such as changing their state, assigning or closing them, or marking them done.",
  UpdateIssueLabel: "Update an issue label: change its name or color.",
  UpdateIssueView: "Update a saved view of issues.",
  CreateIssue: "Create a new issue in a team, and set its state or assignee.",
  CreateIssueLabel: "Create a new label for issues.",
  ListIssues: "List issues, to find those of a state, assignee or project.",
  PostComment: "Post a comment on an issue, document or project.",
  SearchEntities: "Search for issues, projects, documents and users.",
  search_threads: "Lists email threads that match a search query.",
  get_thread: "Gets one email thread with its messages.",
  send_message: "Sends an email message.",
  reply: "Replies to an email message in its thread.",
  forward: "Forwards an email message to other recipients.",
  list_labels: "Lists the labels of the mailbox.",
  create_draft: "Creates a new email draft.",
  create_event: "Creates a new calendar event.",
  update_event: "Updates an existing event, for example its time.",
  delete_event: "Deletes an event from the calendar.",
  list_events: "Lists calendar events.",
};

const describedAs = (names: string[]) =>
  names.map((name) => tool(name, DESCRIPTIONS[name] ?? ""));

const ALL_LINEAR = describedAs([
  ...LINEAR.map(({ name }) => name),
  "SearchEntities",
]);

const ALL_GOOGLE = describedAs([
  ...GOOGLE.map(({ name }) => name),
  "reply",
  "forward",
  "list_labels",
]);

describe("rankTools with everyday words", () => {
  it.each([
    ["change issue state", "UpdateIssue"],
    ["move issue to Todo", "UpdateIssue"],
    ["mark task done", "UpdateIssue"],
    ["assign issue", "UpdateIssue"],
    ["close issue", "UpdateIssue"],
    ["update issue status", "UpdateIssue"],
    ["create task", "CreateIssue"],
    ["add comment", "PostComment"],
    ["remove the issue", "DeleteIssue"],
    ["create comment", "PostComment"],
    ["create comment on issue", "PostComment"],
  ])("Linear: %j gives %s", (query, expected) => {
    expect(rankTools(ALL_LINEAR, query)[0]?.name).toBe(expected);
  });

  // The same words are no verbs further on; the list tool comes last here.
  it.each([
    ["list new issues", "ListIssues"],
    ["list issues assigned to me", "ListIssues"],
    ["list closed issues", "ListIssues"],
    ["list new events", "list_events"],
  ])("lists for %j", (query, expected) => {
    const all = [...ALL_LINEAR, ...ALL_GOOGLE];
    const listLast = [
      ...all.filter(({ name }) => name !== expected),
      ...all.filter(({ name }) => name === expected),
    ];

    expect(rankTools(listLast, query)[0]?.name).toBe(expected);
  });

  it("Linear: getting an issue offers the tool that reads one", () => {
    const names = rankTools(ALL_LINEAR, "get issue")
      .slice(0, 6)
      .map(({ name }) => name);

    expect(names).toContain("RetrieveEntities");
  });

  it("Linear: finding an issue offers a search", () => {
    const names = rankTools(ALL_LINEAR, "find issue")
      .slice(0, 3)
      .map(({ name }) => name);

    expect(
      names.some((name) => ["SearchEntities", "ListIssues"].includes(name))
    ).toBe(true);
  });

  it.each([
    ["reply to email", "reply"],
    ["answer the mail", "reply"],
    ["search for emails", "search_threads"],
    ["reschedule event", "update_event"],
    ["create event", "create_event"],
  ])("Google: %j gives %s", (query, expected) => {
    expect(rankTools(ALL_GOOGLE, query)[0]?.name).toBe(expected);
  });

  it.each([
    ["for", "forward"],
    ["mark", "markdown"],
  ])("does not read %j as the start of %j", (word, name) => {
    const tools = [tool("other"), tool(name)];

    expect(rankTools(tools, word)[0]?.name).toBe("other");
  });
});

/** Yandex Disk's names, the reads first as its guide lists them. */
const DISK = [
  "disk.search_items",
  "disk.list_recent_items",
  "disk.list_shared_disks",
  "disk.list_trash_items",
  "disk.get_item",
  "disk.get_download_url",
  "disk.get_public_item_permissions",
  "disk.search_photos",
  "disk.create_folder",
  "disk.create_file",
  "disk.copy_item",
  "disk.move_item",
  "disk.update_public_item_permissions",
  "disk.delete_item",
  "disk.create_public_link",
].map((name) => tool(name));

const DISK_WORDS = getIntegrationProvider("yandex_disk").searchWords;

const rankDisk = (tools: typeof DISK, query: string) =>
  rankTools(tools, query, DISK_WORDS);

describe("rankTools with dotted names", () => {
  it.each([
    ["search files", "disk.search_items"],
    ["find photos", "disk.search_photos"],
    ["create folder", "disk.create_folder"],
    ["share file link", "disk.create_public_link"],
    ["share folder", "disk.create_public_link"],
    ["move file", "disk.move_item"],
    ["move folder", "disk.move_item"],
    ["copy file", "disk.copy_item"],
    ["delete file", "disk.delete_item"],
    ["recent files", "disk.list_recent_items"],
    ["shared disks", "disk.list_shared_disks"],
    ["download file", "disk.get_download_url"],
    ["get download link", "disk.get_download_url"],
    ["disk.get_item", "disk.get_item"],
    ["DISK.CREATE_FILE", "disk.create_file"],
  ])("Disk: %j gives %s", (query, expected) => {
    expect(rankDisk([...DISK].reverse(), query)[0]?.name).toBe(expected);
  });

  it("Disk: finding my files offers the search", () => {
    const names = rankDisk(DISK, "find my files")
      .slice(0, 6)
      .map(({ name }) => name);

    expect(names).toContain("disk.search_items");
  });
});

describe("the words of one service", () => {
  it("Disk: renaming a file offers the move first", () => {
    expect(rankDisk([...DISK].reverse(), "rename file")[0]?.name).toBe(
      "disk.move_item"
    );
  });

  it("are Yandex Disk's and YouGile's alone", () => {
    const withWords = INTEGRATION_PROVIDER_IDS.filter(
      (id) => getIntegrationProvider(id).searchWords
    );

    expect(withWords).toEqual(["yougile", "yandex_disk"]);
  });

  it.each(["file", "folder", "link", "download", "share", "rename"])(
    "do not change another service's ranking for %j",
    (query) => {
      const tools = ["other", "get_item", "get_url", "public_link", "move"].map(
        (name) => tool(name)
      );
      const named = tools.filter(({ name }) => name.split("_").includes(query));

      expect(rankTools(tools, query)).toEqual([
        ...named,
        ...tools.filter((entry) => !named.includes(entry)),
      ]);
    }
  );
});

/** YouGile's names in the server's order: the reads, then the changes. */
const YOUGILE = [
  "crm_directory_get",
  "crm_directory_list",
  "crm_get_deal",
  "crm_list_activities",
  "crm_list_funnels",
  "crm_search_deals",
  "get_current_ui_state",
  "get_event_history",
  "get_group_chat_messages",
  "get_personal_chat_messages",
  "get_project_tree",
  "get_summary_tasks",
  "get_task_data",
  "get_task_history",
  "get_task_subtasks",
  "grep_company_entities",
  "kb_get_page",
  "kb_list_pages",
  "list_departments",
  "list_group_chats",
  "list_stickers",
  "list_summaries",
  "list_users",
  "open_task",
  "query_tasks",
  "read_attachment",
  "search_tasks",
  "add_task_without_board",
  "change_object_lifecycle",
  "change_task_subtasks",
  "create_board",
  "create_column",
  "create_new_subtask",
  "create_project",
  "create_sticker",
  "crm_activity",
  "crm_directory_write",
  "crm_write_deal",
  "duplicate_object",
  "kb_write_page",
  "manage_tasks",
  "send_chat_message",
  "set_assigned",
  "set_checklist",
  "set_deadline",
  "set_sticker",
  "update_structure",
].map((name) => tool(name));

const rankYougile = (query: string): string[] =>
  rankTools(YOUGILE, query, getIntegrationProvider("yougile").searchWords)
    .slice(0, 6)
    .map(({ name }) => name);

describe("rankTools with YouGile's names", () => {
  it.each([
    [
      "list tasks in inbox column of a board",
      ["search_tasks", "get_project_tree"],
    ],
    [
      "list my tasks, projects and boards",
      ["search_tasks", "get_project_tree"],
    ],
    ["my tasks", ["search_tasks"]],
    ["assign task to user", ["set_assigned", "list_users"]],
    ["find deals", ["crm_search_deals"]],
  ])("offers for %j the tools %j", (query, expected) => {
    expect(rankYougile(query)).toEqual(expect.arrayContaining(expected));
  });

  it.each([
    ["list projects", "get_project_tree"],
    ["list boards and columns", "get_project_tree"],
    ["create task", "manage_tasks"],
    ["move task to another column", "manage_tasks"],
    ["mark task as done", "manage_tasks"],
    ["update task", "manage_tasks"],
    ["delete task", "change_object_lifecycle"],
    ["archive project", "change_object_lifecycle"],
    ["assign task to user", "set_assigned"],
    ["add comment to task", "send_chat_message"],
    ["send message", "send_chat_message"],
    ["task details", "get_task_data"],
    ["rename board", "update_structure"],
    ["create board", "create_board"],
    ["set deadline", "set_deadline"],
    ["find employees", "list_users"],
  ])("puts first for %j the tool %s", (query, expected) => {
    expect(rankYougile(query)[0]).toBe(expected);
  });
});
