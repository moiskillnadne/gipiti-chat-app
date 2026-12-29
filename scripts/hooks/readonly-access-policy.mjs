// Plain JS (typed via JSDoc) so the hook runs on bare `node` — no tsx startup on every call.
import { findBashViolation } from "./readonly-bash-policy.mjs";
import {
  ENV_FOLDER_VIOLATION,
  findFileViolation,
  holdsEnvFiles,
} from "./readonly-env-files.mjs";
import { findSqlViolation } from "./readonly-sql-policy.mjs";

/**
 * Policy of the read-only hook (`guard-readonly-access.mjs`): may this tool call run, for an
 * agent that only reads the production database?
 *
 * The second layer: the analyst's Neon server is itself read-only. What the text checks
 * cannot catch is listed in `readonly-sql-policy.mjs`,
 * `readonly-bash-policy.mjs` and `readonly-env-files.mjs`.
 */

/**
 * @typedef {object} ToolCall
 * @property {unknown} [toolName]
 * @property {unknown} [toolInput]
 * @property {string} [projectDirectory] Root of the checkout; the process folder by default.
 * @property {string} [workingDirectory] Where the call runs; the project root by default.
 */

/**
 * @typedef {object} AccessDecision
 * @property {boolean} isAllowed
 * @property {string} [reason] Why the call is refused, written for the calling model.
 */

/** @typedef {import("./readonly-env-files.mjs").Folders} Folders */

// Any Neon server: `mcp__Neon__*`, `mcp__neon-readonly__*`.
const NEON_TOOL_PATTERN = /^mcp__neon[\w-]*?__(.*)$/i;
const SQL_TOOLS = new Set(["run_sql", "explain_sql_statement"]);
const READING_TOOLS = new Set([
  ...SQL_TOOLS,
  "describe_table_schema",
  "get_database_tables",
  "list_slow_queries",
  "search_docs",
  "get_doc",
]);
// Longer inputs are refused: a hook that runs out of time lets the call through.
const INPUT_LENGTH_LIMIT = 100_000;

const FILE_FILTER_PATTERN = /\.(\{[\w,]+\}|\w+)$/;
/**
 * @param {string} reason
 * @returns {AccessDecision}
 */
const refuse = (reason) => ({ isAllowed: false, reason });

/**
 * @param {unknown} toolInput
 * @param {string} fieldName
 * @returns {string | undefined} The field, when it is a text of a checkable length.
 */
const readText = (toolInput, fieldName) => {
  const value = /** @type {Record<string, unknown> | undefined} */ (
    toolInput
  )?.[fieldName];

  return typeof value === "string" && value.length <= INPUT_LENGTH_LIMIT
    ? value
    : undefined;
};

/**
 * @param {string} toolName Neon tool name without the server prefix.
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

  const sql = readText(toolInput, "sql");

  if (sql === undefined) {
    return refuse(
      `Refused ${toolName} without a short text "sql" field: pass the query in "sql".`
    );
  }

  const violation = findSqlViolation(sql);

  return violation
    ? refuse(
        `Refused SQL with ${violation}: send one read-only SELECT instead.`
      )
    : { isAllowed: true };
};

/**
 * @param {unknown} toolInput
 * @param {Folders} folders
 * @returns {AccessDecision}
 */
const decideBashCall = (toolInput, folders) => {
  const command = readText(toolInput, "command");

  if (command === undefined) {
    return refuse(
      'Refused a Bash call without a short text "command" field: pass the command in it.'
    );
  }

  const violation = findBashViolation(command, folders);

  return violation
    ? refuse(
        `Refused a command that ${violation.subject}: ${violation.advice}.`
      )
    : { isAllowed: true };
};

/**
 * `Read`, `Grep` and `Glob`.
 * @param {"Read" | "Grep" | "Glob"} toolName
 * @param {unknown} toolInput
 * @param {Folders} folders
 * @returns {AccessDecision}
 */
const decideFileCall = (toolName, toolInput, folders) => {
  const requiredField = toolName === "Read" ? "file_path" : "pattern";

  if (readText(toolInput, requiredField) === undefined) {
    return refuse(
      `Refused ${toolName} without a text "${requiredField}" field: pass it.`
    );
  }

  // The pattern of `Grep` is a text to find, not a file name.
  const fileFields = [
    "file_path",
    "path",
    "glob",
    ...(toolName === "Glob" ? ["pattern"] : []),
  ];
  const input = /** @type {Record<string, unknown>} */ (toolInput);
  const values = fileFields.filter((field) => input[field] !== undefined);
  const isUnreadable = values.some(
    (field) => readText(input, field) === undefined
  );

  if (isUnreadable) {
    return refuse(
      `Refused ${toolName} with a path that is not a short text: pass one path.`
    );
  }

  const violation = values
    .map((field) => findFileViolation(readText(input, field) ?? ""))
    .find(Boolean);

  if (violation) {
    return refuse(
      `Refused a call that ${violation.subject}: ${violation.advice}.`
    );
  }

  const glob = readText(input, "glob");
  const isFiltered =
    input.type !== undefined || FILE_FILTER_PATTERN.test(glob ?? "");
  const path = readText(input, "path") ?? ".";

  if (toolName === "Grep" && !isFiltered && holdsEnvFiles(path, folders)) {
    return refuse(
      `Refused a Grep that ${ENV_FOLDER_VIOLATION.subject}: ${ENV_FOLDER_VIOLATION.advice}.`
    );
  }

  return { isAllowed: true };
};

/**
 * Decides whether a tool call of a read-only agent may run.
 * @param {ToolCall} call
 * @returns {AccessDecision}
 */
export const decideReadonlyAccess = ({
  toolName,
  toolInput,
  projectDirectory = process.cwd(),
  workingDirectory = projectDirectory,
}) => {
  if (typeof toolName !== "string" || toolName === "") {
    return refuse(
      "Refused a call without a tool name: call a tool by its name."
    );
  }

  const neonTool = toolName.match(NEON_TOOL_PATTERN)?.[1];

  if (neonTool !== undefined) {
    return decideNeonCall(neonTool, toolInput);
  }

  const folders = { projectDirectory, workingDirectory };

  if (toolName === "Read" || toolName === "Grep" || toolName === "Glob") {
    return decideFileCall(toolName, toolInput, folders);
  }

  return toolName === "Bash"
    ? decideBashCall(toolInput, folders)
    : { isAllowed: true };
};
