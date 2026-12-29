import { spawnSync } from "node:child_process";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { decideReadonlyAccess } from "../readonly-access-policy.mjs";

const isSqlAllowed = (sql: unknown, tool = "run_sql"): boolean =>
  decideReadonlyAccess({ toolName: `mcp__Neon__${tool}`, toolInput: { sql } })
    .isAllowed;

const isBashAllowed = (command: unknown): boolean =>
  decideReadonlyAccess({ toolName: "Bash", toolInput: { command } }).isAllowed;

describe("Neon tools", () => {
  it.each([
    "describe_table_schema",
    "get_database_tables",
    "list_slow_queries",
    "search_docs",
    "get_doc",
  ])("allows %s", (tool) => {
    expect(
      decideReadonlyAccess({ toolName: `mcp__Neon__${tool}`, toolInput: {} })
        .isAllowed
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

describe("SQL that reads", () => {
  it.each([
    ["a plain select", "SELECT * FROM users"],
    ["one trailing semicolon", "select 1;  -- done"],
    ["lower-case CTE", "with recent as (select 1) select * from recent"],
    ["parenthesised union", "(SELECT 1) UNION (SELECT 2)"],
    ["SHOW", "SHOW server_version"],
    ["TABLE", "TABLE plans"],
    ["VALUES", "VALUES (1), (2)"],
    ["names that contain keywords", "SELECT updated_at, created_at FROM t"],
    ["quoted names", 'SELECT "updatedAt", "delete", is_deleted FROM "set"'],
    ["keywords in a string", "SELECT 'drop table users; --' AS note"],
    ["a doubled quote", "SELECT 'it''s; delete'"],
    ["an escape string", "SELECT E'a\\'; delete'"],
    ["a dollar quote", "SELECT $$; delete $$, $tag$ $$ drop $tag$"],
    ["a positional parameter", "SELECT * FROM t WHERE id = $1"],
    ["keywords in comments", "SELECT 1 /* a /* delete */ drop */ -- update"],
    ["a column that looks like a function", "SELECT lo_price FROM t"],
    ["EXPLAIN", "EXPLAIN SELECT 1"],
    ["EXPLAIN ANALYZE", "EXPLAIN ANALYZE SELECT 1"],
    ["EXPLAIN ANALYZE VERBOSE", "explain analyze verbose select 1"],
    ["EXPLAIN with options", "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) TABLE t"],
  ])("allows %s", (_name, sql) => {
    expect(isSqlAllowed(sql)).toBe(true);
  });
});

describe("SQL that is refused", () => {
  it.each([
    ["an empty query", "  -- nothing"],
    ["a write", "UPDATE users SET balance = 0"],
    ["mixed letter case", "dElEtE FROM users"],
    [
      "a write in a CTE",
      "WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x",
    ],
    ["SELECT INTO", "SELECT * INTO backup FROM users"],
    ["a second statement", "SELECT 1; DROP TABLE users"],
    ["a second read", "SELECT 1; SELECT 2"],
    ["two trailing semicolons", "SELECT 1;;"],
    ["a statement after a line comment", "SELECT 1 -- x\n; DELETE FROM t"],
    ["a statement after a carriage return", "SELECT 1 --\r; DELETE FROM t"],
    ["a statement after a block comment", "SELECT 1 /* ; */ ; DELETE FROM t"],
    ["a keyword split by a comment", "DEL/**/ETE FROM t"],
    ["a comment before a write", "/* SELECT */ DELETE FROM t"],
    ["a comment mark inside a string", "SELECT '/*'; DELETE FROM t; -- */"],
    ["a backslash in a plain string", "SELECT 'a\\'; DELETE FROM t; --'"],
    ["a quote after an escape string", "SELECT E'\\\\'; DELETE FROM t"],
    [
      "a continued escape string",
      "SELECT E'a'\n'\\' ' ; DELETE FROM t; SELECT ' '",
    ],
    ["a dollar sign inside a name", "SELECT a$$; DELETE FROM t; --$$"],
    ["a statement after a dollar quote", "SELECT $$x$$; DELETE FROM t"],
    ["a non-ASCII dollar tag", "SELECT $ü$ ' $ü$; DELETE FROM t; --'"],
    ["an unterminated comment", "SELECT 1 /* /* */"],
    ["an unterminated string", "SELECT 'a"],
    ["an unterminated escape string", "SELECT E'a\\'"],
    ["an unterminated quoted name", 'SELECT "a'],
    ["an unterminated dollar quote", "SELECT $a$ x $b$"],
    ["a unicode-escaped name", 'SELECT U&"pg\\005Fsleep"(1)'],
    ["a null character", "SELECT 1\0"],
    ["FOR UPDATE", "SELECT * FROM t FOR UPDATE"],
    ["FOR NO KEY UPDATE", "SELECT * FROM t FOR NO KEY UPDATE"],
    ["FOR SHARE", "SELECT * FROM t FOR /* x */ SHARE"],
    ["FOR KEY SHARE", "SELECT * FROM t for key share"],
    ["EXPLAIN ANALYZE of a write", "EXPLAIN ANALYZE DELETE FROM t"],
    [
      "EXPLAIN options of a write",
      "EXPLAIN (ANALYZE) INSERT INTO t VALUES (1)",
    ],
    ["ANALYZE outside EXPLAIN options", "EXPLAIN SELECT 1 ANALYZE"],
    ["ANALYZE as a statement", "ANALYZE users"],
    ["SET", "SET statement_timeout = 0"],
    ["DO", "DO $$ BEGIN DELETE FROM t; END $$"],
    ["a transaction", "BEGIN"],
  ])("refuses %s", (_name, sql) => {
    expect(isSqlAllowed(sql)).toBe(false);
  });

  it.each([
    "nextval",
    "setval",
    "set_config",
    "pg_terminate_backend",
    "pg_cancel_backend",
    "pg_advisory_lock",
    "pg_try_advisory_xact_lock_shared",
    "pg_advisory_unlock_all",
    "pg_notify",
    "pg_sleep",
    "pg_sleep_for",
    "dblink_exec",
    "lo_unlink",
    "pg_read_file",
    "pg_read_binary_file",
    "pg_ls_dir",
    "query_to_xml",
    "ts_stat",
    "pg_stat_statements_reset",
  ])("refuses a call of %s, plain, qualified or quoted", (name) => {
    expect(isSqlAllowed(`SELECT ${name.toUpperCase()} /* x */ (1)`)).toBe(
      false
    );
    expect(isSqlAllowed(`SELECT pg_catalog.${name}(1)`)).toBe(false);
    expect(isSqlAllowed(`SELECT "${name}"(1)`)).toBe(false);
  });

  it("says what was refused and what to do instead", () => {
    const decision = decideReadonlyAccess({
      toolName: "mcp__Neon__run_sql",
      toolInput: { sql: "DROP TABLE users" },
    });

    expect(decision.reason).toBe(
      "Refused SQL with a statement that does not start with a reading word: send one read-only SELECT instead."
    );
  });
});

describe("Bash", () => {
  it.each([
    "psql -c 'select 1'",
    "/usr/local/bin/PSQL",
    'p"s"ql postgres://x',
    "ps\\ql",
    "pg_dump gipiti",
    "pg_restore dump",
    "echo $DATABASE_URL",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell syntax, not a template
    "echo ${DIRECT_URL}",
    "node -e 'process.env.POSTGRES_URL'",
    "pnpm drizzle-kit push",
    "pnpm db:migrate",
    "pnpm db:push",
    "npx neon sql 'select 1'",
    "neonctl projects list",
    "vercel env pull",
    "vercel \\\n env   pull .env.tmp",
    "cat .env",
    "cat '.env.local'",
    "source ./.env.production",
    "grep KEY ../app/.env.local",
    "cat<.env",
    "cat .env*",
    "cat .env.*",
    "cat .en?",
    "cat .env.example.local",
    "cat .env.example .env",
  ])("refuses %s", (command) => {
    expect(isBashAllowed(command)).toBe(false);
  });

  it.each([
    "vercel logs --since 1h | grep ERROR",
    "cat .env.example",
    'grep -r "process.env.AUTH_SECRET" app',
    "ls -la && git log --oneline",
    "cat lib/environment.ts",
    "grep -E 'a.*b' file.log",
    "vercel env ls",
  ])("allows %s", (command) => {
    expect(isBashAllowed(command)).toBe(true);
  });

  it("refuses a call without a text command", () => {
    expect(isBashAllowed(undefined)).toBe(false);
    expect(isBashAllowed(["ls"])).toBe(false);
  });
});

describe("other tools", () => {
  it.each(["Read", "Grep", "mcp__Vercel__get_runtime_logs"])(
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
    expect(runHook('{"tool_name":"Read","tool_input":{}}')).toBe(0);
  });

  it.each([
    ["a refused call", '{"tool_name":"Bash","tool_input":{"command":"psql"}}'],
    ["unreadable input", "not json"],
    ["empty input", ""],
    ["a null payload", "null"],
    ["an unknown shape", '{"name":"Bash"}'],
  ])("exits 2 for %s", (_name, input) => {
    expect(runHook(input)).toBe(2);
  });
});
