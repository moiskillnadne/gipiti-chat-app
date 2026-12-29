// Plain JS (typed via JSDoc) so the hook runs on bare `node`.
import { resolve, sep } from "node:path";

/** Env files and the searches that would reach them, for `Read`, `Grep`, `Glob` and Bash. */

/**
 * @typedef {object} Folders
 * @property {string} projectDirectory Root of the checkout, which holds env files.
 * @property {string} workingDirectory Where the command runs.
 */

/**
 * @typedef {object} Violation
 * @property {string} subject What was refused.
 * @property {string} advice What to do instead.
 */

// `.env`, `.env.local`, `.env*`, `.{env,x}`, `*env*`; not `.env.example` or `process.env`.
const ENV_FILE_PATTERN =
  /(?<!\w)\.env(?!\w|\.example(?![\w.*?{[-]))|(?<![^\s/=<:@{,])\.(?:\{[^{}]{0,80}env|e[^\s/.]{0,20}[*?[{]|\?|\*)|\*\.?env|\{(?:[\w.*-]{0,20},){0,8}\.?env[,}]/i;
// A file filter that no env file matches: `*.ts`, `*.{ts,tsx}`.
export const SOURCE_FILTER_PATTERN = /\*\.(?:\{[\w,]+\}|(?!env\b)\w+)$/;
// Folders with env files that need not be above the project.
const ENV_FOLDER_PATTERN =
  /(?:\/gipiti\/app|\/admin-dashboard|\/\.claude(?:\/worktrees(?:\/[^/]+)?)?)$/;
export const ENV_FILE_VIOLATION = {
  subject: "names an env file",
  advice: "read .env.example instead",
};
export const ENV_FOLDER_VIOLATION = {
  subject: "searches a folder that holds env files",
  advice:
    "name a folder of the source code (app, server, lib) or a file filter such as *.ts",
};

/**
 * @param {string} value A path or a glob.
 * @returns {boolean}
 */
export const namesEnvFile = (value) => ENV_FILE_PATTERN.test(value);

/**
 * @param {string} path
 * @param {Folders} folders
 * @returns {boolean} Whether a search of this folder would reach env files.
 */
export const holdsEnvFiles = (path, { projectDirectory, workingDirectory }) => {
  if (HOME_FOLDER_PATTERN.test(path)) {
    return true;
  }

  const folder = resolve(workingDirectory, path);
  const parent = folder.endsWith(sep) ? folder : `${folder}${sep}`;

  return (
    `${resolve(projectDirectory)}${sep}`.startsWith(parent) ||
    ENV_FOLDER_PATTERN.test(folder)
  );
};

/**
 * @param {readonly string[]} args
 * @param {ReadonlySet<string>} valueOptions Options whose value is the next argument.
 * @returns {{ options: Array<[string, string]>, positionals: string[] }}
 */
const parseArguments = (args, valueOptions) => {
  /** @type {Array<[string, string]>} */
  const options = [];
  /** @type {string[]} */
  const positionals = [];

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];

    if (!argument.startsWith("-") || argument === "-") {
      positionals.push(argument);
    } else if (valueOptions.has(argument)) {
      options.push([argument, args[index + 1] ?? ""]);
      index += 1;
    } else {
      const [name, ...value] = argument.split("=");
      options.push([name, value.join("=")]);
    }
  }

  return { options, positionals };
};

const SHORT_OPTIONS_PATTERN = /^-[A-Za-z.]+$/;
const RG_HIDDEN_PATTERN = /^(--hidden|--no-ignore.*|--unrestricted)$/;
const GREP_RECURSIVE_PATTERN = /^(--recursive|--dereference-recursive)$/;
const HOME_FOLDER_PATTERN = /^(?:~|\$\{?(?:HOME|PWD)\}?)\/?$/;
const PATTERN_OPTION_PATTERN = /^(-e|-f|--regexp|--file|--files)$/;
const FILTER_OPTION_PATTERN = /^(-g|-t|--glob|--type|--include)$/;
const TYPE_OPTION_PATTERN = /^(-t|--type)$/;
const NOT_A_FILE_OPTION_PATTERN = /^(-e|--regexp|--exclude)$/;
const HIDDEN_MARK_PATTERN = /[u.]/;
const RECURSIVE_MARK_PATTERN = /[rR]/;
const SEARCH_VALUE_OPTIONS = new Set(
  "-e -f -m -A -B -C -d -g -t -T -M --regexp --file --glob --iglob --type --include --exclude".split(
    " "
  )
);

/**
 * `grep` and `rg`: the pattern is not a file name, and a wide search must not reach env files.
 * @param {string} program
 * @param {readonly string[]} args
 * @param {Folders} folders
 * @returns {{ violation?: Violation, fileArguments: string[] }}
 */
export const inspectSearch = (program, args, folders) => {
  const isRipgrep = program === "rg";
  const { options, positionals } = parseArguments(args, SEARCH_VALUE_OPTIONS);
  const hasPatternOption = options.some(([name]) =>
    PATTERN_OPTION_PATTERN.test(name)
  );
  const paths = hasPatternOption ? positionals : positionals.slice(1);
  const filters = options.filter(([name]) => FILTER_OPTION_PATTERN.test(name));
  const reachesHidden = options.some(([name, value]) => {
    const isCluster = SHORT_OPTIONS_PATTERN.test(name);

    return isRipgrep
      ? RG_HIDDEN_PATTERN.test(name) ||
          (isCluster && HIDDEN_MARK_PATTERN.test(name))
      : GREP_RECURSIVE_PATTERN.test(name) ||
          (isCluster && RECURSIVE_MARK_PATTERN.test(name)) ||
          value === "recurse";
  });
  const isFiltered =
    filters.length > 0 &&
    filters.every(
      ([name, value]) =>
        TYPE_OPTION_PATTERN.test(name) || SOURCE_FILTER_PATTERN.test(value)
    );
  const searched = paths.length > 0 ? paths : ["."];
  const isWide =
    (reachesHidden || program === "rgrep") &&
    !isFiltered &&
    searched.some((path) => holdsEnvFiles(path, folders));

  return {
    violation: isWide ? ENV_FOLDER_VIOLATION : undefined,
    fileArguments: [
      ...paths,
      ...options
        .filter(([name]) => !NOT_A_FILE_OPTION_PATTERN.test(name))
        .map(([, value]) => value),
    ],
  };
};
