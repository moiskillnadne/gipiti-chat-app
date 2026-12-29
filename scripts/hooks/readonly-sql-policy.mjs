// Plain JS (typed via JSDoc) so the hook runs on bare `node`.

/**
 * SQL part of the read-only hook: is this one statement that only reads?
 *
 * Cannot catch: a user-defined or extension function (or a view calling one) that writes.
 * Every pattern here must stay linear: a hook that times out lets the call through.
 */

/**
 * @typedef {object} SqlToken
 * @property {"word" | "quoted" | "string" | "symbol"} kind
 * @property {string} text Lower case for words and quoted identifiers, empty for strings.
 */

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
// Besides writes and server files: `query_to_xml`, `ts_stat`, `ts_rewrite`, `crosstab` and
// `connectby` run SQL given as a string, which the word checks never see.
const SIDE_EFFECT_FUNCTION_PATTERN =
  /^(nextval|setval|set_config|pg_terminate_backend|pg_cancel_backend|pg_(try_)?advisory_\w*lock\w*|pg_notify|pg_sleep\w*|dblink\w*|lo_\w+|lowrite|pg_read_file|pg_read_binary_file|pg_ls_\w+|query_to_xml\w*|ts_stat|ts_rewrite|pg_stat_\w*reset\w*|pg_reload_conf|pg_rotate_logfile|pg_switch_wal|pg_promote|pg_create_\w+|pg_drop_replication_slot|pg_replication_\w+|pg_logical_\w+|gin_clean_pending_list|brin_(de)?summarize_\w+|crosstab\w*|connectby|http(_\w+)?|(un)?schedule\w*|pg_\w*replication_slot\w*|pg_wal_replay_\w+|pg_start_backup|pg_stop_backup|pg_backup_\w+|pg_(clear|restore)_\w*stats)$/;
// Postgres cuts names to this length; it also bounds the cost of the pattern above.
const NAME_LENGTH_LIMIT = 63;

// Postgres lexing. Its whitespace is ASCII only: any other character is part of a name.
const WHITESPACE_PATTERN = /[ \t\n\r\f\v]+/y;
const LINE_COMMENT_PATTERN = /--[^\n\r]*/y;
const WORD_PATTERN = /[A-Za-z_\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*/y;
// A number, or a parameter such as `$1`.
const NUMBER_PATTERN = /\$[0-9]+|[0-9]+(\.[0-9]*)?/y;
// What may stand before `.name` when that is a call of `name`: `(..)` or `$1`.
const FIELD_CALL_TARGET_PATTERN = /^(\)|\$\d)/;
const DOLLAR_QUOTE_PATTERN =
  /\$([A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/y;
// A string goes on after a line break, and keeps its escape rules when it does.
const STRING_CONTINUATION_PATTERN =
  /[ \t\f\v]*(?:--[^\n\r]*)?[\n\r](?:[ \t\n\r\f\v]|--[^\n\r]*[\n\r])*'/y;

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
const checkStatement = (sql) => {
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

    const isName = kind === "word" || kind === "quoted";
    // `(..).nextval` and `$1.nextval` call the function without parentheses after its name.
    const isFieldCall =
      tokens[index - 1]?.text === "." &&
      FIELD_CALL_TARGET_PATTERN.test(tokens[index - 2]?.text);
    const isCall = isName && (nextText === "(" || isFieldCall);

    if (
      isCall &&
      SIDE_EFFECT_FUNCTION_PATTERN.test(text.slice(0, NAME_LENGTH_LIMIT))
    ) {
      return `a call of ${text}, which has side effects`;
    }
  }
};

/**
 * @param {string} sql
 * @returns {string | undefined} Why the SQL is refused; undefined when it is one read.
 */
export const findSqlViolation = (sql) => {
  try {
    return checkStatement(sql);
  } catch (error) {
    if (!(error instanceof SqlSyntaxError)) {
      throw error;
    }

    return error.message;
  }
};
