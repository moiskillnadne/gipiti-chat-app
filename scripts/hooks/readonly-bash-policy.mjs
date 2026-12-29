// Plain JS (typed via JSDoc) so the hook runs on bare `node`.
import { basename, resolve } from "node:path";

import {
  ENV_FILE_VIOLATION,
  ENV_FOLDER_VIOLATION,
  holdsEnvFiles,
  inspectSearch,
  namesEnvFile,
  SOURCE_FILTER_PATTERN,
} from "./readonly-env-files.mjs";
import {
  ShellSyntaxError,
  splitShellCommands,
} from "./readonly-shell-words.mjs";

/**
 * Bash part of the read-only hook: env files, secrets and programs that write.
 *
 * Cannot catch: a name built at run time, a program that opens an env file itself (a script
 * in another folder, `cp -r`, `tar`), or a variable already exported to another program.
 */

/** @typedef {import("./readonly-env-files.mjs").Folders} Folders */
/** @typedef {import("./readonly-env-files.mjs").Violation} Violation */

// A variable being read, not the bare name of one (`git log -S POSTGRES_URL` passes).
const DATABASE_VARIABLE_PATTERN =
  /(?:\$\{?[!#]?|process\.env(?:\.|\[\W?)|os\.environ\W{1,8})\w*?(?:DATABASE_URL|DIRECT_URL|POSTGRES_URL)/i;
const SCRIPT_PATH_PATTERN = /(?:^|\/)(?:scripts|server\/db)(?:\/|$)/;
// Package scripts that write, or that run a file of `scripts/` or `server/db/`.
const WRITING_PACKAGE_SCRIPT_PATTERN =
  /^(?:db|api|check|prompts|memory|models|build)(?::.*)?$/;

const JQ_PAIR_OPTION_PATTERN = /^--(arg|argjson)$/;
const HELP_PATTERN = /^(--help|-h)$/;
const VERSION_PATTERN = /^(--version|-v)$/;
const LIST_ACTION_PATTERN = /^(list|ls)$/;
const CLOSING_PR_ACTION_PATTERN = /^(merge|close)$/;
const GH_METHOD_PATTERN = /^(-X|--method)/;
const GH_METHOD_PREFIX_PATTERN = /^(-X|--method)=?/;
const GH_BODY_PATTERN = /^(-f|-F|--field|--raw-field|--input)/;
const DATABASE_PROGRAM_PATTERN =
  /^(psql|pg_dump|pg_dumpall|pg_restore|neon|neonctl)$/;
const DECLARE_PROGRAM_PATTERN = /^(export|declare|typeset)$/;
const PRINT_OPTION_PATTERN = /^-[px]+$/;
const SCRIPT_RUNNER_PATTERN = /^(tsx|ts-node|node|bun|bash|sh|zsh|source|\.)$/;
const VERSION_SUFFIX_PATTERN = /(?<=.)@.*$/;
const ASSIGNMENT_PATTERN = /^[A-Za-z_]\w*\+?=/;
const WRAPPER_ARGUMENT_PATTERN = /^(\d+[smhd]?|[A-Za-z_]\w*=.*)$/;
const PACKAGE_RUN_PATTERN = /^(exec|dlx|x|run|run-script)$/;
const SEARCH_PROGRAM_PATTERN = /^(grep|egrep|fgrep|rgrep|rg)$/;
const TEXT_PROGRAM_PATTERN = /^(jq|sed|awk)$/;
const QUERY_OPTION_PATTERN = /^(-q|--query)$/;
const SHELL_PATTERN = /^(bash|sh|zsh|eval)$/;
const FIND_EXEC_PATTERN = /^-(exec|execdir|ok|okdir)$/;
const DATABASE_ADVICE = "query the database with the Neon run_sql tool instead";
const DATABASE_VARIABLE_VIOLATION = {
  subject: "reads a database connection string",
  advice: DATABASE_ADVICE,
};
const TEXT_COPY_PATTERN = /^(cat|tee)$/;
const SUBSTITUTION_PATTERN = /(?:\$\(|`)([^)`\n]*)/g;
const READ_ONLY_ADVICE =
  "only read, and report the change to the one who asked";

/**
 * @param {readonly string[]} args
 * @returns {string[]} Arguments of `jq`, `sed` or `awk` without the program text.
 */
const withoutProgramText = (args) => {
  let start = 0;

  while (args[start]?.startsWith("-")) {
    start += JQ_PAIR_OPTION_PATTERN.test(args[start]) ? 3 : 1;
  }

  return [...args.slice(0, start), ...args.slice(start + 1)];
};

/**
 * @param {readonly string[]} args
 * @param {ReadonlySet<string>} valueOptions
 * @returns {string[]} The arguments from the subcommand on, global options skipped.
 */
const fromSubcommand = (args, valueOptions) => {
  let start = 0;

  while (args[start]?.startsWith("-")) {
    start += valueOptions.has(args[start]) ? 2 : 1;
  }

  return args.slice(start);
};

const VERCEL_VALUE_OPTIONS = new Set(
  "--cwd --scope -S --team -T --token -t --global-config -Q --local-config -A --project".split(
    " "
  )
);
const VERCEL_READING = new Set(
  "logs inspect list ls whoami metrics help".split(" ")
);
const GIT_VALUE_OPTIONS = new Set(["-C", "-c", "--git-dir", "--work-tree"]);
const GIT_WRITING = new Set(
  "push commit checkout switch restore reset stash clean".split(" ")
);

/**
 * @param {readonly string[]} args
 * @returns {boolean}
 */
const isReadingVercelCall = (args) => {
  const [subcommand, action] = fromSubcommand(args, VERCEL_VALUE_OPTIONS);

  // Help only prints; after `--` the flag belongs to another program.
  if (
    args.some((argument) => HELP_PATTERN.test(argument)) &&
    !args.includes("--")
  ) {
    return true;
  }

  if (subcommand === undefined) {
    return args.some((argument) => VERSION_PATTERN.test(argument));
  }

  return (
    VERCEL_READING.has(subcommand) ||
    (subcommand === "flags" && LIST_ACTION_PATTERN.test(action))
  );
};

/**
 * @param {readonly string[]} args
 * @returns {boolean}
 */
const isWritingGhCall = (args) => {
  const [group, action] = fromSubcommand(args, new Set(["-R", "--repo"]));

  if (group !== "api") {
    return group === "pr" && CLOSING_PR_ACTION_PATTERN.test(action);
  }

  const methodIndex = args.findIndex((argument) =>
    GH_METHOD_PATTERN.test(argument)
  );
  const method =
    args[methodIndex]?.replace(GH_METHOD_PREFIX_PATTERN, "") ||
    args[methodIndex + 1];

  if (methodIndex >= 0) {
    return method?.toUpperCase() !== "GET";
  }

  // Without a method, `gh api` sends a POST as soon as it has a field or a body.
  return args.some((argument) => GH_BODY_PATTERN.test(argument));
};

/**
 * @param {string} program
 * @param {readonly string[]} args
 * @returns {Violation | undefined} For a program that writes or shows secrets.
 */
const findProgramViolation = (program, args) => {
  if (DATABASE_PROGRAM_PATTERN.test(program)) {
    return { subject: `runs ${program}`, advice: DATABASE_ADVICE };
  }

  const isDump =
    program === "printenv" ||
    (program === "set" && args.length === 0) ||
    (DECLARE_PROGRAM_PATTERN.test(program) &&
      args.every((argument) => PRINT_OPTION_PATTERN.test(argument)));

  if (isDump) {
    return {
      subject: "prints the environment variables",
      advice: "read .env.example instead",
    };
  }

  const isWriting =
    ((program === "vercel" || program === "vc") &&
      !isReadingVercelCall(args)) ||
    (program === "git" &&
      GIT_WRITING.has(fromSubcommand(args, GIT_VALUE_OPTIONS)[0])) ||
    (program === "gh" && isWritingGhCall(args)) ||
    program === "drizzle-kit" ||
    (program === "next" && args[0] === "build") ||
    (SCRIPT_RUNNER_PATTERN.test(program) &&
      args.some((argument) => SCRIPT_PATH_PATTERN.test(argument)));

  if (isWriting) {
    return {
      subject: `runs a ${program} command that can change something`,
      advice: READ_ONLY_ADVICE,
    };
  }
};

const KEYWORDS = new Set([
  "do",
  "then",
  "else",
  "elif",
  "if",
  "while",
  "until",
  "!",
  "{",
]);
const WRAPPERS = new Set(
  "sudo time command exec nohup nice xargs timeout stdbuf env npx bunx".split(
    " "
  )
);
const WRAPPER_VALUE_OPTIONS = new Set(
  "-u -I -n -P -L -p -s -k --package --signal".split(" ")
);
const PACKAGE_MANAGERS = new Set(["pnpm", "npm", "yarn", "bun"]);
const PACKAGE_VALUE_OPTIONS = new Set([
  "-C",
  "--dir",
  "--filter",
  "-F",
  "--prefix",
]);

/**
 * @param {string} word
 * @returns {string} `/usr/bin/neon` and `neon@latest` are both `neon`.
 */
const toProgramName = (word) =>
  basename(word).replace(VERSION_SUFFIX_PATTERN, "").toLowerCase() || word;

/**
 * Looks through keywords, assignments, wrappers and package managers for the program.
 * @param {readonly string[]} words
 * @returns {{ violation?: Violation, program: string, args: string[] }}
 */
const unwrapCommand = (words) => {
  let rest = [...words];

  while (rest.length > 0) {
    const first = rest[0];
    const name = toProgramName(first);

    if (KEYWORDS.has(name) || ASSIGNMENT_PATTERN.test(first)) {
      // In place: a copy per word would make a long command quadratic.
      rest.shift();
    } else if (WRAPPERS.has(name)) {
      rest = fromSubcommand(rest.slice(1), WRAPPER_VALUE_OPTIONS);

      while (WRAPPER_ARGUMENT_PATTERN.test(rest[0] ?? "")) {
        rest = fromSubcommand(rest.slice(1), WRAPPER_VALUE_OPTIONS);
      }

      if (name === "env" && rest.length === 0) {
        return { program: "printenv", args: [] };
      }
    } else if (PACKAGE_MANAGERS.has(name)) {
      rest = fromSubcommand(rest.slice(1), PACKAGE_VALUE_OPTIONS);

      if (PACKAGE_RUN_PATTERN.test(rest[0] ?? "")) {
        rest = fromSubcommand(rest.slice(1), PACKAGE_VALUE_OPTIONS);
      }

      if (WRITING_PACKAGE_SCRIPT_PATTERN.test(rest[0] ?? "")) {
        const violation = {
          subject: `runs the package script ${rest[0]}`,
          advice: READ_ONLY_ADVICE,
        };

        return { violation, program: name, args: rest };
      }
    } else {
      // A script run by its path keeps the path, so that `./scripts/x.sh` is seen.
      return SCRIPT_PATH_PATTERN.test(first)
        ? { program: "sh", args: rest }
        : { program: name, args: rest.slice(1) };
    }
  }

  return { program: "", args: [] };
};

/**
 * @param {readonly string[]} words
 * @param {Folders} folders
 * @returns {Violation | undefined}
 */
const findCommandViolation = (words, folders) => {
  const { violation: wrapperViolation, program, args } = unwrapCommand(words);
  let violation = wrapperViolation ?? findProgramViolation(program, args);
  let fileArguments = [...args];

  if (SEARCH_PROGRAM_PATTERN.test(program)) {
    const search = inspectSearch(program, args, folders);
    violation ??= search.violation;
    fileArguments = search.fileArguments;
  } else if (TEXT_PROGRAM_PATTERN.test(program)) {
    fileArguments = withoutProgramText(args);
  } else if (program === "vercel" || program === "vc") {
    fileArguments = args.filter(
      (_, index) => !QUERY_OPTION_PATTERN.test(args[index - 1] ?? "")
    );
  } else if (SHELL_PATTERN.test(program)) {
    const inline =
      program === "eval" ? args.join(" ") : args[args.indexOf("-c") + 1];

    if (inline && (program === "eval" || args.includes("-c"))) {
      violation ??= findScriptViolation(inline, folders);
    }
  } else if (program === "find") {
    const execIndex = args.findIndex((argument) =>
      FIND_EXEC_PATTERN.test(argument)
    );
    const roots = args.slice(
      0,
      args.findIndex((argument) => argument.startsWith("-"))
    );
    const isFiltered = args.some(
      (argument, index) =>
        args[index - 1] === "-name" && SOURCE_FILTER_PATTERN.test(argument)
    );

    if (execIndex >= 0) {
      violation ??= findCommandViolation(args.slice(execIndex + 1), folders);

      if (
        !isFiltered &&
        (roots.length > 0 ? roots : ["."]).some((root) =>
          holdsEnvFiles(root, folders)
        )
      ) {
        violation ??= ENV_FOLDER_VIOLATION;
      }
    }
  }

  if (violation) {
    return violation;
  }

  return fileArguments.some(namesEnvFile) ? ENV_FILE_VIOLATION : undefined;
};

/**
 * @param {import("./readonly-shell-words.mjs").Heredoc} heredoc
 * @param {string} program The program that reads it.
 * @param {Folders} folders
 * @returns {Violation | undefined}
 */
const findHeredocViolation = ({ body, isQuoted }, program, folders) => {
  if (SHELL_PATTERN.test(program)) {
    return findScriptViolation(body, folders);
  }

  // The shell runs the substitutions of an unquoted body, whoever reads it.
  if (!isQuoted) {
    for (const [, inline] of body.matchAll(SUBSTITUTION_PATTERN)) {
      const violation = findScriptViolation(inline, folders);

      if (violation) {
        return violation;
      }
    }

    if (DATABASE_VARIABLE_PATTERN.test(body)) {
      return DATABASE_VARIABLE_VIOLATION;
    }
  }

  // `cat` and `tee` only copy text; an interpreter may open what the body names.
  if (!TEXT_COPY_PATTERN.test(program)) {
    if (DATABASE_VARIABLE_PATTERN.test(body)) {
      return DATABASE_VARIABLE_VIOLATION;
    }

    return namesEnvFile(body) ? ENV_FILE_VIOLATION : undefined;
  }
};

/**
 * @param {string} script
 * @param {Folders} folders
 * @returns {Violation | undefined}
 */
const findScriptViolation = (script, folders) => {
  let { workingDirectory } = folders;
  const commands = splitShellCommands(script);
  // `cat <<E | bash`: a shell with nothing to run reads what the script feeds it.
  const hasBareShell = commands.some(
    ({ words }) => words.length === 1 && SHELL_PATTERN.test(words[0])
  );

  for (const { words, redirects, heredocs } of commands) {
    if (
      [...words, ...redirects].some((word) =>
        DATABASE_VARIABLE_PATTERN.test(word)
      )
    ) {
      return DATABASE_VARIABLE_VIOLATION;
    }

    if (redirects.some(namesEnvFile)) {
      return ENV_FILE_VIOLATION;
    }

    const here = { ...folders, workingDirectory };
    let violation = findCommandViolation(words, here);

    for (const heredoc of heredocs) {
      violation ??= findHeredocViolation(
        heredoc,
        hasBareShell ? "sh" : unwrapCommand(words).program,
        here
      );
    }

    if (violation) {
      return violation;
    }

    if (words[0] === "cd") {
      workingDirectory = resolve(workingDirectory, words[1] ?? ".");
    }
  }
};

/**
 * @param {string} command
 * @param {Folders} folders
 * @returns {Violation | undefined} Why the Bash command is refused.
 */
export const findBashViolation = (command, folders) => {
  try {
    return findScriptViolation(command, folders);
  } catch (error) {
    if (!(error instanceof ShellSyntaxError)) {
      throw error;
    }

    return {
      subject: `has ${error.message}`,
      advice: "send a command with closed quotes",
    };
  }
};
