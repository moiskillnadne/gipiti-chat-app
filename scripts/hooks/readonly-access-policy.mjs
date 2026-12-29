// Plain JS (typed via JSDoc) so the hook runs on bare `node` — no tsx startup on every call.

/**
 * Policy of the read-only hook (`guard-readonly-access.mjs`): may this tool call run, for an
 * agent that only reads the production database?
 *
 * Cannot catch: a user-defined or extension function (or a view calling one) that writes; a
 * Bash command that builds a refused name at run time or reaches a secret without naming it.
 */

/**
 * @typedef {object} ToolCall
 * @property {unknown} [toolName]
 * @property {unknown} [toolInput]
 */

/**
 * @typedef {object} AccessDecision
 * @property {boolean} isAllowed
 * @property {string} [reason] Why the call is refused, written for the calling model.
 */

/**
 * @typedef {object} SqlToken
 * @property {"word" | "quoted" | "string" | "symbol"} kind
 * @property {string} text Lower case for words and quoted identifiers, empty for strings.
 */

const NEON_TOOL_PATTERN = /^mcp__neon__(.*)$/i;
const SQL_TOOLS = new Set(["run_sql", "explain_sql_statement"]);
const READING_TOOLS = new Set([
  ...SQL_TOOLS,
  "describe_table_schema",
  "get_database_tables",
  "list_slow_queries",
  "search_docs",
  "get_doc",
]);

const FIRST_WORDS = new Set([
  "select",
  "with",
  "explain",
  "show",
  "table",
  "values",
]);
const FORBIDDEN_WORDS = new Set(
  `insert update delete merge truncate alter drop create grant revoke copy call do set reset
  begin commit rollback vacuum analyze analyse reindex refresh lock listen notify into prepare
  execute deallocate`.split(/\s+/)
);
const EXPLAIN_OPTION_WORDS = new Set(["analyze", "analyse", "verbose"]);
// Besides writes and server files: `query_to_xml`, `ts_stat` and `ts_rewrite` run SQL given
// as a string, which the word checks never see.
const SIDE_EFFECT_FUNCTION_PATTERN =
  /^(nextval|setval|set_config|pg_terminate_backend|pg_cancel_backend|pg_(try_)?advisory_\w*lock\w*|pg_notify|pg_sleep\w*|dblink\w*|lo_\w+|lowrite|pg_read_file|pg_read_binary_file|pg_ls_\w+|query_to_xml\w*|ts_stat|ts_rewrite|pg_stat_\w*reset\w*|pg_reload_conf|pg_rotate_logfile|pg_switch_wal|pg_promote|pg_create_\w+|pg_drop_replication_slot|pg_replication_\w+|pg_logical_\w+)$/;

// Postgres lexing. Its whitespace is ASCII only: any other character is part of a name.
const WHITESPACE_PATTERN = /[ \t\n\r\f\v]+/y;
const LINE_COMMENT_PATTERN = /--[^\n\r]*/y;
const WORD_PATTERN = /[A-Za-z_\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*/y;
const NUMBER_PATTERN = /[0-9]+(\.[0-9]*)?/y;
const DOLLAR_QUOTE_PATTERN =
  /\$([A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/y;
// A string goes on after a line break, and keeps its escape rules when it does.
const STRING_CONTINUATION_PATTERN =
  /(?:[ \t\f\v]|--[^\n\r]*)*[\n\r](?:[ \t\n\r\f\v]|--[^\n\r]*[\n\r])*'/y;

class SqlSyntaxError extends Error {}

/**
 * @param {RegExp} pattern A sticky pattern.
 * @param {string} text
 * @param {number} position
 * @returns {string | undefined}
 */
const matchAt = (pattern, text, position) => {
  pattern.lastIndex = position;

  return pattern.exec(text)?.[0];
};

/**
 * @param {string} sql
 * @param {number} start Position of the opening `/*`.
 * @returns {number} Position after the closing mark; block comments nest.
 */
const skipBlockComment = (sql, start) => {
  let depth = 0;
  let position = start;

  while (position < sql.length) {
    const pair = sql.slice(position, position + 2);

    if (pair === "/*" || pair === "*/") {
      depth += pair === "/*" ? 1 : -1;
      position += 2;
    } else {
      position += 1;
    }

    if (depth === 0) {
      return position;
    }
  }

  throw new SqlSyntaxError("an unterminated comment");
};

/**
 * @param {string} sql
 * @param {number} start Position of the opening quote.
 * @param {boolean} hasBackslashEscapes True for `E'..'`.
 * @returns {number} Position after the closing quote; a doubled quote stays inside.
 */
const skipQuoted = (sql, start, hasBackslashEscapes) => {
  const quote = sql[start];
  let position = start + 1;

  while (position < sql.length) {
    if (hasBackslashEscapes && sql[position] === "\\") {
      position += 2;
    } else if (sql[position] !== quote) {
      position += 1;
    } else if (sql[position + 1] === quote) {
      position += 2;
    } else {
      return position + 1;
    }
  }

  throw new SqlSyntaxError("an unterminated string or quoted name");
};

/**
 * @param {string} sql
 * @param {number} start Position of the opening quote.
 * @returns {number} Position after an `E'..'` string and all of its continuations.
 */
const skipEscapeString = (sql, start) => {
  let end = skipQuoted(sql, start, true);
  let continuation = matchAt(STRING_CONTINUATION_PATTERN, sql, end);

  while (continuation) {
    end = skipQuoted(sql, end + continuation.length - 1, true);
    continuation = matchAt(STRING_CONTINUATION_PATTERN, sql, end);
  }

  return end;
};

/**
 * Splits SQL into tokens without comments; the content of strings is dropped.
 * @param {string} sql
 * @returns {SqlToken[]}
 */
const tokenizeSql = (sql) => {
  /** @type {SqlToken[]} */
  const tokens = [];
  let position = 0;

  while (position < sql.length) {
    const character = sql[position];
    const skipped =
      matchAt(WHITESPACE_PATTERN, sql, position) ??
      matchAt(LINE_COMMENT_PATTERN, sql, position);
    const dollarQuote = matchAt(DOLLAR_QUOTE_PATTERN, sql, position);
    const word = matchAt(WORD_PATTERN, sql, position);

    if (skipped) {
      position += skipped.length;
    } else if (sql.startsWith("/*", position)) {
      position = skipBlockComment(sql, position);
    } else if (character === "'") {
      position = skipQuoted(sql, position, false);
      tokens.push({ kind: "string", text: "" });
    } else if (character === '"') {
      const end = skipQuoted(sql, position, false);
      const name = sql.slice(position + 1, end - 1).replaceAll('""', '"');
      tokens.push({ kind: "quoted", text: name.toLowerCase() });
      position = end;
    } else if (dollarQuote) {
      const closing = sql.indexOf(dollarQuote, position + dollarQuote.length);

      if (closing === -1) {
        throw new SqlSyntaxError("an unterminated dollar quote");
      }

      tokens.push({ kind: "string", text: "" });
      position = closing + dollarQuote.length;
    } else if (word?.toLowerCase() === "e" && sql[position + 1] === "'") {
      position = skipEscapeString(sql, position + 1);
      tokens.push({ kind: "string", text: "" });
    } else if (
      word?.toLowerCase() === "u" &&
      sql.startsWith('&"', position + 1)
    ) {
      throw new SqlSyntaxError('a name written with unicode escapes (U&"..")');
    } else if (word) {
      tokens.push({ kind: "word", text: word.toLowerCase() });
      position += word.length;
    } else {
      const number = matchAt(NUMBER_PATTERN, sql, position);
      tokens.push({ kind: "symbol", text: number ?? character });
      position += number?.length ?? 1;
    }
  }

  return tokens;
};

/**
 * @param {readonly SqlToken[]} tokens
 * @returns {number} Index of the first token after `EXPLAIN` and its options, else 0.
 */
const findExplainOptionsEnd = (tokens) => {
  if (tokens[0]?.text !== "explain") {
    return 0;
  }

  let end = 1;
  const isOptionList =
    tokens[1]?.text === "(" && !FIRST_WORDS.has(tokens[2]?.text);

  if (isOptionList) {
    // The values of EXPLAIN options are never parenthesised.
    const closing = tokens.findIndex((token) => token.text === ")");

    return closing === -1 ? 0 : closing + 1;
  }

  while (EXPLAIN_OPTION_WORDS.has(tokens[end]?.text)) {
    end += 1;
  }

  return end;
};

/**
 * @param {string} sql
 * @returns {string | undefined} What makes the SQL more than one read; undefined if nothing.
 */
const findSqlViolation = (sql) => {
  if (sql.includes("\0")) {
    return "a null character";
  }

  const tokens = tokenizeSql(sql);

  if (tokens.at(-1)?.text === ";") {
    tokens.pop();
  }

  if (tokens.some((token) => token.kind === "symbol" && token.text === ";")) {
    return "more than one statement";
  }

  const firstToken = tokens.find((token) => token.text !== "(");

  if (firstToken?.kind !== "word" || !FIRST_WORDS.has(firstToken.text)) {
    return "a statement that does not start with a reading word";
  }

  const explainOptionsEnd = findExplainOptionsEnd(tokens);

  for (const [index, { kind, text }] of tokens.entries()) {
    const nextText = tokens[index + 1]?.text;
    const isExplainOption =
      index < explainOptionsEnd && EXPLAIN_OPTION_WORDS.has(text);

    if (kind === "word" && FORBIDDEN_WORDS.has(text) && !isExplainOption) {
      return `the word "${text}"`;
    }

    if (
      kind === "word" &&
      text === "for" &&
      (nextText === "share" ||
        (nextText === "key" && tokens[index + 2]?.text === "share"))
    ) {
      return "a row lock (FOR SHARE)";
    }

    const isCall = (kind === "word" || kind === "quoted") && nextText === "(";

    if (isCall && SIDE_EFFECT_FUNCTION_PATTERN.test(text)) {
      return `a call of ${text}, which has side effects`;
    }
  }
};

/**
 * @param {string} reason
 * @returns {AccessDecision}
 */
const refuse = (reason) => ({ isAllowed: false, reason });

/**
 * @param {string} toolName Neon tool name without the `mcp__Neon__` prefix.
 * @param {unknown} toolInput
 * @returns {AccessDecision}
 */
const decideNeonCall = (toolName, toolInput) => {
  if (!READING_TOOLS.has(toolName)) {
    return refuse(
      `Refused the Neon tool ${toolName}, which is not on the read-only list: use ${[...READING_TOOLS].join(", ")}.`
    );
  }

  if (!SQL_TOOLS.has(toolName)) {
    return { isAllowed: true };
  }

  const sql = /** @type {{ sql?: unknown } | undefined} */ (toolInput)?.sql;

  if (typeof sql !== "string") {
    return refuse(
      `Refused ${toolName} without a text "sql" field: pass the query in "sql".`
    );
  }

  try {
    const violation = findSqlViolation(sql);

    return violation
      ? refuse(
          `Refused SQL with ${violation}: send one read-only SELECT instead.`
        )
      : { isAllowed: true };
  } catch (error) {
    if (!(error instanceof SqlSyntaxError)) {
      throw error;
    }

    return refuse(
      `Refused SQL with ${error.message}: send one plain read-only SELECT instead.`
    );
  }
};

const DATABASE_ADVICE = "query the database with the Neon run_sql tool instead";

/** @type {ReadonlyArray<{ pattern: RegExp, subject: string, advice: string }>} */
const BASH_RULES = [
  {
    pattern: /psql|pg_dump|pg_restore|neonctl|\bneon(@\S+)?\s+sql\b/i,
    subject: "a database client",
    advice: DATABASE_ADVICE,
  },
  {
    pattern: /DATABASE_URL|DIRECT_URL|POSTGRES_URL/i,
    subject: "a database connection string",
    advice: DATABASE_ADVICE,
  },
  {
    pattern: /drizzle|db:migrate|db:push/i,
    subject: "drizzle or a migration command",
    advice:
      "read the schema with the Read tool or the Neon describe_table_schema tool instead",
  },
  {
    pattern: /\b(vercel|vc)(@\S+)?\s+env\s+pull\b/i,
    subject: "a download of the environment variables",
    advice: "read the variable names in .env.example instead",
  },
  {
    // `.env`, `.env.local`, `.env*`, `.en?` — but not `.env.example` or `process.env`.
    pattern:
      /(?<!\w)\.env(?!\w|\.example(?![\w.*?-]))|(?<![^\s/=<])\.en?[*?[]/i,
    subject: "an env file",
    advice: "read .env.example instead",
  },
];

/**
 * @param {unknown} toolInput
 * @returns {AccessDecision}
 */
const decideBashCall = (toolInput) => {
  const command = /** @type {{ command?: unknown } | undefined} */ (toolInput)
    ?.command;

  if (typeof command !== "string") {
    return refuse(
      'Refused a Bash call without a text "command" field: pass the command in it.'
    );
  }

  // As the shell reads it: joined lines, no quotes or escapes (`p"s"ql` is `psql`).
  const plainCommand = command.replaceAll("\\\n", "").replaceAll(/["'\\]/g, "");
  const rule = BASH_RULES.find(({ pattern }) => pattern.test(plainCommand));

  return rule
    ? refuse(`Refused a command that mentions ${rule.subject}: ${rule.advice}.`)
    : { isAllowed: true };
};

/**
 * Decides whether a tool call of a read-only agent may run.
 * @param {ToolCall} call
 * @returns {AccessDecision}
 */
export const decideReadonlyAccess = ({ toolName, toolInput }) => {
  if (typeof toolName !== "string" || toolName === "") {
    return refuse(
      "Refused a call without a tool name: call a tool by its name."
    );
  }

  const neonTool = toolName.match(NEON_TOOL_PATTERN)?.[1];

  if (neonTool !== undefined) {
    return decideNeonCall(neonTool, toolInput);
  }

  return toolName === "Bash" ? decideBashCall(toolInput) : { isAllowed: true };
};
