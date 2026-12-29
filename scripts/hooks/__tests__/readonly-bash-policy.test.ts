import { describe, expect, it } from "vitest";

import { findBashViolation } from "../readonly-bash-policy.mjs";

const FOLDERS = {
  projectDirectory: "/home/u/gipiti/app",
  workingDirectory: "/home/u/gipiti/app",
};

const isAllowed = (command: string): boolean =>
  findBashViolation(command, FOLDERS) === undefined;

describe("refused commands", () => {
  it.each([
    // Database clients, wherever a command starts.
    "psql -c 'select 1'",
    "/usr/local/bin/PSQL",
    'p"s"ql x',
    "ps\\ql",
    "pg_dump gipiti",
    "pg_restore dump",
    "ls && psql x",
    "ls; psql x",
    "false || psql x",
    "cat f | psql",
    "echo $(psql x)",
    'echo "$(psql x)"',
    "echo `psql x`",
    "env X=1 psql",
    "PGHOST=x psql",
    "npx neon@latest cs",
    "pnpm exec psql",
    "neon connection-string",
    "neon branches delete x",
    "neonctl projects list",
    "/usr/bin/neon api x",
    "for b in a b; do neon branches delete $b; done",
    "timeout 60 psql",
    "ls | xargs -n 1 neon branches delete",
    "bash -c 'psql x'",
    "eval 'neon cs'",
    "find server -exec psql {} +",
    "cat <<E\n'\nE\npsql x",
    "bash <<E\npsql x\nE",
    "bash <<'E'\nneon cs\nE",
    "cat <<'E' | sh\npsql x\nE",
    "cat <<E\n$(psql x)\nE",
    "cat <<'E' > f\nit's\nE\npsql x",
    "python3 - <<'PY'\nopen('.env').read()\nPY",
    "node <<'E'\nprocess.env.DATABASE_URL\nE",
    "# note\npsql",
    // Vercel outside its reading subcommands.
    "vercel",
    "vercel --prod",
    "vercel pull",
    "vercel env pull",
    "vercel env ls",
    "vercel env add X",
    "vercel env run -- x",
    "vercel rollback",
    "vercel flags set x",
    "vercel --cwd . env pull",
    "vc --scope team --debug env pull",
    "vercel \\\n env   pull .env.tmp",
    "pnpm vercel deploy",
    // Project scripts and builds.
    "npx tsx scripts/add-tokens.ts u 1",
    "tsx server/db/migrate",
    "node scripts/x.mjs",
    "./scripts/run.sh",
    "npx tsx --env-file-if-exists=x scripts/a.ts",
    "pnpm build",
    "pnpm run db:migrate",
    "pnpm db:push",
    "pnpm prompts:sync",
    "pnpm drizzle-kit push",
    "npx next build",
    // git and gh.
    "git push",
    "git -C /x push",
    "git commit -m x",
    "git --no-pager checkout main",
    "git reset --hard",
    "git stash",
    "git clean -fd",
    "gh pr merge 1",
    "gh pr close 1",
    "gh -R o/r pr merge 1",
    "gh api -X DELETE x",
    "gh api --method=POST x",
    "gh api -XPATCH x",
    "gh api x -f a=b",
    // The environment and the connection strings.
    "printenv",
    "printenv | sort",
    "env",
    "env | grep KEY",
    "set",
    "export -p",
    "echo $DATABASE_URL",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell syntax, not a template
    "echo ${DIRECT_URL}",
    "node -e 'process.env.POSTGRES_URL'",
    `node -e 'process.env["TEST_POSTGRES_URL"]'`,
    // Env files.
    "cat .env",
    "cat '.env.local'",
    "source ./.env.production",
    "grep KEY ../app/.env.local",
    "grep -e KEY .env",
    "cat<.env",
    "cat .env*",
    "cat .env.*",
    "cat .en?",
    "cat .*",
    "cat .{env,x}.local",
    "cat .??v.local",
    "cat .env.example.local",
    "cat .env.example .env",
    "node --env-file=.env.local x",
    "git show HEAD:.env",
    "jq . .env",
    "sed -n 1p .env",
    // Searches that reach env files.
    "grep -r POSTGRES .",
    "grep -rn KEY",
    "grep -rn KEY 2>/dev/null",
    "grep -R KEY ..",
    "grep -r KEY ~",
    "cd server && cd .. && grep -r KEY .",
    "rg --hidden KEY",
    "rg -uu KEY",
    "rg --no-ignore KEY ../admin-dashboard",
    "find . -type f -exec cat {} +",
    "find . -name '*env*' -exec cat {} +",
    // Unreadable.
    "echo 'open",
  ])("refuses %j", (command) => {
    expect(isAllowed(command)).toBe(false);
  });
});

describe("allowed commands", () => {
  it.each([
    "vercel logs --query DrizzleQueryError --since 1d",
    "vercel logs --query psql",
    'vercel logs --since 1h | grep -E "ERROR|timeout"',
    "for d in 25 26; do vercel logs --since $d --json 2>/dev/null | jq -r '.message' | sort | uniq -c; done",
    "S=/tmp/x; cd /y && vercel logs --environment production > $S/a 2>&1",
    "vercel inspect x",
    "vercel ls",
    "vercel flags list",
    "vercel whoami",
    "vercel --cwd . logs",
    "git log --oneline -S POSTGRES_URL -- drizzle.config.ts",
    "git log -S POSTGRES_URL",
    "git log -- drizzle.config.ts",
    "git -C /x log -1",
    "gh pr view 512 --json title,body",
    "gh api repos/o/r/pulls",
    "gh api -X GET search/issues -f q=x",
    "rg drizzle server/db",
    'rg -n "vercel logs|neon branch" docs',
    "rg KEY",
    "rg --hidden KEY server",
    "grep -rn 'process.env.AUTH_SECRET' app",
    "grep -r KEY . --include='*.ts'",
    "cd server && grep -rn KEY .",
    "grep -c neon f.log",
    "grep '\\.env' .gitignore",
    "jq '.env' f2",
    "jq '.e[0]' f",
    "vercel logs --json | jq '.environment'",
    "sed 's/.*error//' f.log",
    "awk '{print $1}' f",
    "cat .env.example",
    "cat lib/environment.ts",
    "ls -la && git log --oneline",
    "set -o pipefail; vercel logs",
    "find app -name '*.ts' -exec cat {} +",
    "pnpm test:unit",
    "cat > /tmp/q.txt <<'E'\nit's fine\nE",
    "cat > a.mjs <<'EOF'\npsql and .env are only text here\nEOF",
    "python3 - <<'PY'\nprint('git push')\nPY",
    "vercel flags evaluations --help",
  ])("allows %j", (command) => {
    expect(isAllowed(command)).toBe(true);
  });
});

describe("long commands", () => {
  it.each([
    ["dashes", "-".repeat(50_000)],
    [
      "short options",
      `grep -${"r".repeat(50_000)}! x f; rg -${"u".repeat(50_000)}! x`,
    ],
    ["dots and stars", ".e".repeat(20_000)],
    ["braces", `cat ${"{".repeat(20_000)}`],
    ["brace lists", `cat ${"{a,".repeat(10_000)}`],
    ["dollar signs", `echo ${"${".repeat(20_000)}`],
    ["assignments", `${"a=1 ".repeat(5000)}ls`],
    ["separators", ";".repeat(50_000)],
    ["heredocs", "cat <<E\n".repeat(2000)],
  ])("checks %s within 100 ms", (_name, command) => {
    const startedAt = performance.now();

    isAllowed(command);

    expect(performance.now() - startedAt).toBeLessThan(100);
  });
});
