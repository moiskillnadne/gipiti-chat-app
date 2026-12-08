---
date: 2026-12-08
status: done
---

# Pin subagent models in the repo

## Goal

Multi-agent work in this repo always runs each role on its intended model, whatever the
orchestrating session runs on (often Fable) and whatever the orchestrator writes in a call:
the coder on Sonnet, the critic on Opus, code search on Haiku. A token-usage review of
2026-12-06..08 showed the main session on Fable at 53% of spend, Explore subagents started on
Opus, and `general-purpose` subagents starting at ~103k tokens of context against ~43k for an
agent with a short tool list.

## Files

- `.claude/agents/coder.md` (new): writes code from a brief; `model: sonnet`, short tool list.
- `.claude/agents/scout.md` (new): read-only code search; `model: haiku`.
- `.claude/agents/review.md`: unchanged (`model: opus`).
- `scripts/hooks/agent-model-policy.mjs` (new): pure policy, reads agent frontmatter.
- `scripts/hooks/guard-agent-model.mjs` (new): `PreToolUse` hook on `Agent|Task`.
- `scripts/hooks/__tests__/agent-model-policy.test.ts` (new).
- `.claude/settings.json`: the hook, and `env.CLAUDE_CODE_SUBAGENT_MODEL = "sonnet"` (the model of
  built-in agents started without one).
- `CLAUDE.md`: a short "Subagents" section.
- `.gitignore`: `!.claude/agents/`, so the agents reach git and every worktree (`.claude/*` is
  ignored; `review.md` had been force-added).

## Policy (enforced by the hook)

1. `subagent_type` missing or `general-purpose`: refused; use `coder` or `scout`.
2. `fork`: refused; a fork always runs on the main session's model.
3. A `model` in the call: allowed only when it names the same family as the `model` of the
   agent's definition in `.claude/agents/`; on any other agent (built-ins, agents of other
   folders) every `model` is refused, so they run on their own definition or the default.
4. Everything else passes. A hook failure fails open (exit 1), like `protect.mjs`.

## Order

Plan, agents, policy + tests, hook, settings, CLAUDE.md, memory note; then `pnpm check`.

## Risks

- Workflow scripts start agents without the Agent tool; the hook may not see them.
- Agent definitions and settings `env` are read at session start: open sessions keep the old ones.
- To use another model for a role, change the agent's frontmatter (one place), not the call.

## Verification

- Unit tests of the policy (`pnpm test:unit`), and the hook run by hand on sample inputs.
- `pnpm check`.
- In a new session: start `scout` and `coder` and read the model in their `.meta.json` /
  transcript (`message.model`).
