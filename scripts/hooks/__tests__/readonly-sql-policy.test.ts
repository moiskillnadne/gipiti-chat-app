import { describe, expect, it } from "vitest";

import { findSqlViolation } from "../readonly-sql-policy.mjs";

const isSqlAllowed = (sql: string): boolean =>
  findSqlViolation(sql) === undefined;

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
});

describe("more functions and call forms", () => {
  it.each([
    "gin_clean_pending_list",
    "brin_summarize_new_values",
    "brin_desummarize_range",
    "crosstab3",
    "connectby",
    "http",
    "http_post",
    "schedule",
    "schedule_in_database",
    "unschedule",
    "pg_copy_physical_replication_slot",
    "pg_wal_replay_pause",
    "pg_start_backup",
    "pg_backup_stop",
    "pg_clear_relation_stats",
    "pg_restore_attribute_stats",
  ])("refuses a call of %s", (name) => {
    expect(isSqlAllowed(`SELECT ${name}(1)`)).toBe(false);
  });

  it.each([
    "SELECT ('s'::text).nextval",
    "SELECT ('s').\"nextval\"",
    "SELECT $1.nextval",
  ])("refuses the field form in %s", (sql) => {
    expect(isSqlAllowed(sql)).toBe(false);
  });

  it("allows a column with the name of a function", () => {
    expect(isSqlAllowed("SELECT t.schedule, t.http FROM t")).toBe(true);
  });
});

describe("long inputs", () => {
  it.each([
    ["a continued string before dashes", `SELECT E'%\n%' ${"-".repeat(5000)}`],
    ["dashes after a line break", `SELECT E'a'\n${"-".repeat(5000)}`],
    ["comment lines after a string", `SELECT E'a'\n${"--\n".repeat(5000)}x`],
    ["blanks after a string", `SELECT E'a'${" ".repeat(50_000)}x`],
    ["blank lines after a string", `SELECT E'a'${" \n".repeat(20_000)}x`],
    ["open block comments", `SELECT ${"/*".repeat(20_000)}`],
    ["dollar signs", `SELECT ${"$a".repeat(20_000)}`],
    ["quotes", `SELECT ${"'".repeat(50_001)}`],
    ["a long name", `SELECT pg_advisory_${"lock".repeat(10_000)}ü(1)`],
  ])("checks %s within 100 ms", (_name, sql) => {
    const startedAt = performance.now();

    findSqlViolation(sql);

    expect(performance.now() - startedAt).toBeLessThan(100);
  });
});
