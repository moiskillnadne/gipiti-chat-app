import { spawnSync } from "node:child_process";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { decideReadonlyAccess } from "../readonly-access-policy.mjs";

const isSqlAllowed = (sql: unknown, tool = "run_sql"): boolean =>
  decideReadonlyAccess({
    toolName: `mcp__neon-readonly__${tool}`,
    toolInput: { sql },
  }).isAllowed;

describe("Neon tools", () => {
  it.each([
    "describe_table_schema",
    "get_database_tables",
    "list_slow_queries",
    "search_docs",
    "get_doc",
  ])("allows %s", (tool) => {
    expect(
      decideReadonlyAccess({
        toolName: `mcp__neon-readonly__${tool}`,
        toolInput: {},
      }).isAllowed
    ).toBe(true);
  });

  it.each([
    "run_sql_transaction",
    "delete_project",
    "create_branch",
    "prepare_database_migration",
    "get_connection_string",
    "a_tool_added_tomorrow",
  ])("refuses %s and names the allowed ones", (tool) => {
    const decision = decideReadonlyAccess({
      toolName: `mcp__Neon__${tool}`,
      toolInput: { sql: "SELECT 1" },
    });

    expect(decision.isAllowed).toBe(false);
    expect(decision.reason).toContain("run_sql");
  });

  it.each(["run_sql", "explain_sql_statement"])(
    "checks the SQL of %s",
    (tool) => {
      expect(isSqlAllowed("SELECT 1", tool)).toBe(true);
      expect(isSqlAllowed("DELETE FROM users", tool)).toBe(false);
    }
  );

  it.each([undefined, null, 42, ["SELECT 1"]])(
    "refuses a %o sql field",
    (sql) => {
      expect(isSqlAllowed(sql)).toBe(false);
    }
  );

  it("refuses a call without any input", () => {
    expect(
      decideReadonlyAccess({ toolName: "mcp__Neon__run_sql" }).isAllowed
    ).toBe(false);
  });
});

describe("Neon server names", () => {
  it.each(["mcp__Neon__", "mcp__neon-readonly__", "mcp__NEON_prod__"])(
    "covers %s",
    (prefix) => {
      expect(
        decideReadonlyAccess({ toolName: `${prefix}delete_project` }).isAllowed
      ).toBe(false);
    }
  );
});

const PROJECT = "/home/u/gipiti/app";

const isFileCallAllowed = (toolName: string, toolInput: object): boolean =>
  decideReadonlyAccess({ toolName, toolInput, projectDirectory: PROJECT })
    .isAllowed;

describe("Read, Grep and Glob", () => {
  it.each([
    ["Read", { file_path: `${PROJECT}/.env.local` }],
    ["Read", { file_path: "../admin-dashboard/.env" }],
    ["Read", {}],
    ["Grep", { pattern: "KEY", path: ".env" }],
    ["Grep", { pattern: "KEY", path: "lib", glob: ".env*" }],
    ["Grep", { pattern: "KEY" }],
    ["Grep", { pattern: "KEY", path: PROJECT }],
    ["Grep", { pattern: "KEY", path: "/home/u" }],
    ["Grep", { pattern: "KEY", path: "../admin-dashboard" }],
    ["Grep", { pattern: "KEY", glob: "*" }],
    ["Glob", { pattern: "**/.env*" }],
    ["Glob", { pattern: "**/*.env" }],
    ["Glob", { pattern: "*", path: "a/.env.local" }],
    ["Read", { file_path: `${PROJECT}/.mcp.json` }],
    ["Read", { file_path: "/home/u/.claude.json" }],
    ["Read", { file_path: "/home/u/.aws/credentials" }],
    ["Read", { file_path: "/home/u/.netrc" }],
    ["Read", { file_path: `${PROJECT}/.ru-smoke-auth/state.json` }],
    ["Grep", { pattern: "x", path: "auth.json" }],
    ["Glob", { pattern: "**/credentials.json" }],
    ["Grep", { pattern: "x", path: "$APP/server" }],
  ])("refuses %s %o", (toolName, toolInput) => {
    expect(isFileCallAllowed(toolName, toolInput)).toBe(false);
  });

  it.each([
    ["Read", { file_path: `${PROJECT}/.env.example` }],
    ["Read", { file_path: `${PROJECT}/lib/environment.ts` }],
    ["Grep", { pattern: "process\\.env", path: "server" }],
    ["Grep", { pattern: ".env", path: `${PROJECT}/lib` }],
    ["Grep", { pattern: "KEY", glob: "*.{ts,tsx}" }],
    ["Grep", { pattern: "KEY", type: "ts" }],
    ["Glob", { pattern: "**/*.ts" }],
    ["Glob", { pattern: ".env.example" }],
  ])("allows %s %o", (toolName, toolInput) => {
    expect(isFileCallAllowed(toolName, toolInput)).toBe(true);
  });
});

describe("other tools", () => {
  it.each(["WebFetch", "mcp__Vercel__get_runtime_logs"])(
    "allows %s",
    (toolName) => {
      expect(decideReadonlyAccess({ toolName, toolInput: {} }).isAllowed).toBe(
        true
      );
    }
  );

  it.each([undefined, "", 7])("refuses a %o tool name", (toolName) => {
    expect(decideReadonlyAccess({ toolName }).isAllowed).toBe(false);
  });
});

describe("guard-readonly-access entry", () => {
  const runHook = (input: string): number | null =>
    spawnSync(
      process.execPath,
      [join(__dirname, "..", "guard-readonly-access.mjs")],
      { input, encoding: "utf8" }
    ).status;

  it("exits 0 for an allowed call", () => {
    expect(
      runHook('{"tool_name":"Read","tool_input":{"file_path":"/p/a.ts"}}')
    ).toBe(0);
  });

  it.each([
    ["a refused call", '{"tool_name":"Bash","tool_input":{"command":"psql"}}'],
    ["unreadable input", "not json"],
    ["empty input", ""],
    ["a null payload", "null"],
    ["an unknown shape", '{"name":"Bash"}'],
    [
      "a Read of an env file",
      '{"tool_name":"Read","tool_input":{"file_path":"/p/.env"}}',
    ],
  ])("exits 2 for %s", (_name, input) => {
    expect(runHook(input)).toBe(2);
  });
});
