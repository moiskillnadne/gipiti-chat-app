---
name: feature
description: >
  Takes a wish for a new GIPITI feature from one sentence to an approved plan and then to production:
  studies the code, logs and data, asks the owner one batch of questions, gets screens drawn and chosen,
  writes the plan and hands it to the manager agent. Use when the owner types /feature or says they want a new feature or a redesigned
  screen in the GIPITI app ("хочу фичу", "давай сделаем фичу", "хочу добавить в приложение", "хочу
  переделать экран"). Not for a bug fix, a question or a discussion, a log review, a small text or style
  change, turning on a finished feature, adding a model, a blog article, or work in the admin dashboard.
---

# Feature

The owner says what they want in one sentence. You get it to an approved plan with as little of their time as
possible, then hand it over. Read `docs/agents/workflow.md` first: sizes, streams and the merge rules are
there. This skill covers the steps that only the main session can do, because only it can ask the owner.

Speak Russian with the owner. Keep the whole way visible in the task list: study, questions, design, plan, build,
launch.

## 0. Size

Say in one line which size it is and which path follows. If it is small (one PR, no new screen), skip
steps 1 to 5: ask only if the wish can be read in two ways, write a short plan first when more than two
files change (`CLAUDE.md`), then brief `coder`, then `review`, open the PR, merge it and check production
by the rule in `CLAUDE.md`. Money, sign-in,
migrations, legal texts and access rules still wait for the owner's yes.

Look for the same work first: other sessions, open PRs, worktrees, `docs/plans/`.

## 1. Study

Start these at once, in one message, each with a narrow question:

- `scout`: where this lives in the code, what exists already, what a change would touch.
- `analyst`: who would use it and how many, what they do today instead, errors around it. Skip it when no
  number would change the decision. Pass it the Neon project id from the memory notes.
- `web-fetch` or a web search: only when an outside service or a rule matters.

Read the nested `CLAUDE.md` of the areas yourself. Then write `.claude/runs/<slug>/brief.md` in the main
checkout: the wish in the owner's words, the facts found with their sources, what is still open.

## 2. Questions

Ask once, after the study, with `AskUserQuestion`: at most four questions, only those whose answer changes
what gets built. Each has two to four real options, the recommended one first, and says what follows from
it. Never ask what the code or the data can answer. Decide the small things yourself and list them in the
plan. A second round is allowed only if an answer opened something new.

Things worth asking: who it is for, what it must not do, what it costs the user, what happens to existing
data, what counts as success.

## 3. Design

Skip it when no screen changes visibly. Otherwise start `designer` with the brief, the owner's references and the
number of variants (three unless told otherwise). Show the owner the link with one or two sentences per
variant and your recommendation.

- The owner's comments on the canvas come to this session. Pass them on to the same `designer` with `SendMessage`,
  word for word.
- Go on only after the owner has named the variant. "Нравится" about one detail is not a choice.
- Ask `designer` for the list for the plan: states, components, texts, motion.

## 4. Plan

Enter plan mode and write the plan in Russian. It holds: why, what is built and what is not, the decisions
taken, the chosen screens with the link, the streams with the files each one owns, the migration and other
PRs that need the owner's yes, the flag, risks, how it is checked, how it is launched and what is removed later.
Approval through `ExitPlanMode` saves it to `docs/plans/`.

The plan is committed to a public repository: no account ids, no revenue or balance figures, no log
lines. Write "about a third of active users", and leave the exact numbers in `brief.md`.

## 5. Build

Start `manager` in the background with the path of the plan, the run folder and the decisions that are not
in the plan. Then this session is free: the owner can discuss anything here.

- A clear decision that changes this feature goes to the manager with `SendMessage` at once, and into
  the plan. A thought aloud is not a decision: ask in one line "меняем в этой фиче?". If the change adds
  a screen, a PR or anything from the "owner's yes" list, tell the manager to hold that stream, show the
  owner the changed part of the plan and wait for the yes.
- "Как дела?" is answered from `.claude/runs/<slug>/state.md` in a few lines.
- A question from the manager goes to the owner with its recommendation. The answer goes back.
- A PR that needs the owner's yes: show what it changes and what could go wrong. After the yes, merge it here with
  the command from `workflow.md` and tell the manager.
- A manager's report is a claim. Before you tell the owner that something is live, check the PR and production.
- If the manager is gone after a restart, start a new one with the same run folder.

## 6. Launch

When it is live for the owner only, give them a short list to try on their phone: what to tap, what to see.
Turn it on for everyone only after they say so, and check the flag and the logs right after.

## 7. Afterwards

- A day later: `analyst` looks at errors and use. Offer to schedule it.
- Then one PR removes the old code and the flag. Ask before removing something the owner could still want back.
- In that clean-up PR set `status: done` in the plan. Then remove the run folder.
- If the process itself got stuck somewhere, fix the role or `workflow.md` in the same PR.
