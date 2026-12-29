// Plain JS (typed via JSDoc) so the hook runs on bare `node`.

/** The programs a read-only agent may not run, and the reading calls of the mixed ones. */

/** @typedef {import("./readonly-env-files.mjs").Violation} Violation */

export const SCRIPT_PATH_PATTERN = /(?:^|\/)(?:scripts|server\/db)(?:\/|$)/;
const HELP_PATTERN = /^(--help|-h)$/;
const VERSION_PATTERN = /^(--version|-v)$/;
const CLOSING_PR_ACTION_PATTERN = /^(merge|close)$/;
const GH_METHOD_PATTERN = /^(-X|--method)/;
const GH_METHOD_PREFIX_PATTERN = /^(-X|--method)=?/;
const GH_BODY_PATTERN = /^(-f|-F|--field|--raw-field|--input)/;
const DATABASE_PROGRAM_PATTERN =
  /^(psql|pg_dump|pg_dumpall|pg_restore|neon|neonctl)$/;
const DECLARE_PROGRAM_PATTERN = /^(export|declare|typeset)$/;
const PRINT_OPTION_PATTERN = /^-[px]+$/;
const SCRIPT_RUNNER_PATTERN = /^(tsx|ts-node|node|bun|bash|sh|zsh|source|\.)$/;
export const DATABASE_ADVICE =
  "query the database with the Neon run_sql tool instead";
export const READ_ONLY_ADVICE =
  "only read, and report the change to the one who asked";
const REMOTE_PROGRAM_PATTERN = /^(ssh|scp|sftp|rsync)$/;

/**
 * @param {readonly string[]} args
 * @param {ReadonlySet<string>} valueOptions
 * @returns {string[]} The arguments from the subcommand on, global options skipped.
 */
export const fromSubcommand = (args, valueOptions) => {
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
const FLAGS_READING = new Set("list ls evaluations inspect".split(" "));
const FIREWALL_TRAFFIC_READING = new Set(["list", "inspect"]);
const GIT_VALUE_OPTIONS = new Set(["-C", "-c", "--git-dir", "--work-tree"]);
const GIT_WRITING = new Set(
  "push commit checkout switch restore reset stash clean".split(" ")
);

/**
 * @param {readonly string[]} args
 * @returns {boolean}
 */
const isReadingVercelCall = (args) => {
  const [subcommand, action, detail] = fromSubcommand(
    args,
    VERCEL_VALUE_OPTIONS
  );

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

  if (subcommand === "flags") {
    return FLAGS_READING.has(action);
  }

  if (subcommand === "firewall") {
    return action === "traffic" && FIREWALL_TRAFFIC_READING.has(detail);
  }

  return VERCEL_READING.has(subcommand);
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
export const findProgramViolation = (program, args) => {
  if (REMOTE_PROGRAM_PATTERN.test(program)) {
    return { subject: `runs ${program}`, advice: "use the vps-logs tools" };
  }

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
    program === "prisma" ||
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
