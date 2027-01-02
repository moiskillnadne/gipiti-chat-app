# How a feature gets built by agents

The path of a feature from "I want X" to production, who does what, and what an agent may decide
without the owner. The roles are in `.claude/agents/`. Facts about the code are not here: they live in
the nested `CLAUDE.md` of each area.

## The path

1. **Study.** `scout` reads the code, `analyst` the production logs and data, read-only.
2. **Questions.** One batch, after the study, each with a recommended answer.
3. **Design.** `designer` draws variants when there is a new or visibly changed screen. The owner picks.
4. **Plan.** Streams, files, risks, checks. The owner approves it.
5. **Build.** `manager` runs in the background: `coder` ⇄ `review` ⇄ `tester` → PR → CI → merge →
   `tester` on production with the flag off (nothing old broke) → the flag on for the owner only →
   `tester` again in the owner's session, if there is one.
6. **Launch.** The owner tries it on a phone and says to turn it on for everyone.
7. **Afterwards.** Logs a day later, then the old code and the flag are removed.

Steps 1 to 4 and 6 belong to the main session, because only it can ask the owner. The skill
`.claude/skills/feature/SKILL.md` (`/feature`) leads it through them.

## Size

| Size | Sign | Path |
| --- | --- | --- |
| Small | one PR, no new screen | `coder` → `review` → PR, run by the main session |
| Medium | one or two PRs, or a new screen | the whole path, one or two streams |
| Large | three PRs or more | the whole path, a base stream and parallel ones |

An agent spends about 70 000 tokens before its first step, so a small change takes the short path.

## Streams

- A stream is one PR with its own list of files. Two streams never own one file.
- Shared files belong to a base stream that is merged first: `server/db/schema.ts` and migrations,
  `server/flags.ts` and the flags route, `messages/*.json`, `core/analytics/events.ts`, the v1 contract
  and its snapshot, `package.json`, the root `CLAUDE.md`. A later stream that still needs one of them
  waits for the stream that has it.
- A migration is a PR of its own, before the base stream, so the owner's yes is asked once and early.
  Streams that need its tables wait for it. The others start at once.
- A `coder` that needs a file outside its list stops and asks. The manager moves the file or orders the
  streams.
- At most three `coder` agents at once. With more than five the owner's Mac overloads and
  timing tests fail.
- Each stream has its own worktree (`isolation: "worktree"`) and, for integration tests, its own local
  database `gipiti_<stream>_test`, because those tests truncate tables.
- `tester` works for one stream at a time: the browser pane and port 3010 are shared.
- Every PR goes against `main`, never against another PR's branch.

## The loop of a stream

1. `coder` implements, runs `pnpm check`, commits to its branch and names what needs a live check.
2. `review` reads the diff. Critical, High and Medium go back to the same `coder`. Low is fixed when it
   is cheap.
3. `tester` checks the running app when behaviour or a screen changed.
4. A fix after `tester` is read by `review` again, only the new part.
5. Three rounds without a clean result stop the stream, and so do three red CI runs in a row. The owner
   gets the question, the others go on.
6. An agent that does not answer within 20 minutes after being asked is counted as failed: one
   replacement starts on the same branch. If that fails too, the stream stops.

A disputed finding is not dropped by the manager: `coder` or `review` proves it with code or a test, or
the owner decides.

## Merging

The manager opens the PR (labels are added after opening, or CI starts twice), waits for CI with
`gh pr checks <n> --watch`, and merges with
`gh pr merge <n> --squash --match-head-commit <sha>` when all of this is true:

- every check of the PR is green, or skipped by its own rule, on the last commit, not only the four
  that GitHub requires. `Characterization diff guard` and `API breaking changes` are not required by
  GitHub, and red there stops the merge too. The labels `characterization-change` and
  `api-unreleased-change` are added only after the owner's yes;
- the task and the plan do not say "do not merge";
- `review` has no open Critical, High or Medium;
- `tester` said "ok", or nothing needed a live check;
- the PR is not on the list below.

**Prepared by the manager, merged by the main session after the owner's yes to that PR:** money (billing, payments, subscription,
prices, bonuses, referrals), sign-in and sessions, a DB migration, a legal text, security and access
rules. The owner's approval of the plan is not this yes. Streams that do not depend on it go
on. Before each merge the manager checks `gh pr diff <n> --name-only` against this list again,
whatever the plan said. In doubt, the PR is on the list.

- GitHub does not require a fresh branch, so two green PRs can break `main` together. Merge `main` into
  the branch first when files next to yours changed there.
- After each merge wait for CI on `main` and for the production deploy to end, before the clean-up and the
  report. While `main` or production is broken,
  the only PR that may be merged is the one that repairs it. If your merge caused it, tell the main
  session at once and open a revert PR of that merge (`git revert <sha>`), which passes the same
  checks. If the broken change is on the list above, or already ran a migration, the owner decides. A
  run on `main` that a newer merge cancelled is not a failure: look at the newest run.
- A red check: find the cause, then send it to `coder`. A rerun without a cause is not a fix.
- After the merge remove the worktree of that PR if it is clean, no session or agent uses it
  (`git worktree list` shows no lock) and this run created it. Never use `--force`. Delete the
  local branches this run made for it, `worktree-agent-*` included. Then bring the main
  checkout up to date with
  `git pull --ff-only`. Local files that block it are left alone and reported.

## Flags

A new feature is created off. The manager may turn it on for the owner's account only. Turning it on
for everyone is done by the main session after the owner says so. Old code and the flag are removed
in a separate PR after that.

Launch date (owner, 2027-01-02): a feature that is not about money goes to everyone the day it is
ready. Never plan or advise "not before the new edition takes effect" for it. By clause 18.1 of the
offer only changes about money (prices, payment, charges, balance, subscription, top-ups, bonuses,
referrals, refunds) wait 7 days; the rest takes effect on publication, so such an edition is dated the
day it is published. The new 18.1 itself binds existing users from 2027-01-09. Turning a flag on for
everyone still needs the owner's yes.

## State file

`.claude/runs/<plan slug>/state.md` in the main checkout, not in git. The manager rewrites it after every
change of state, so another manager can continue after a restart:

- the plan's path and the time of the last change;
- per stream: branch, worktree, PR, round, state (`waiting`, `coding`, `review`, `testing`, `ci`,
  `needs owner`, `merged`, `stopped`), the ids of its agents;
- what waits for the owner;
- decisions taken on the way and where the work departed from the plan.

The outcome goes into the plan file in the last PR, with `status: done`.

## Talking to the owner

- The manager writes to the main session with `SendMessage` to `main` only when the owner is needed,
  when a stream stops, or when something reached production. Not for progress: that is in the state
  file.
- A question carries the choice, the recommended answer and what happens without an answer.
- The main session passes answers back with `SendMessage`. An answer covers the question asked and
  nothing more.
- A PR from the "owner's yes" list is never merged by the manager. The manager hands over the PR number
  and the checked commit. After the owner's yes in the chat the main session merges it with the same
  command, then tells the manager, which goes on with the deploy check.
- Asked "how is it going", the main session reads the state file and answers in a few lines.
