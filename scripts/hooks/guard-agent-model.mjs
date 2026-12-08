import { readFileSync } from "node:fs";
import { join } from "node:path";

import { decideAgentSpawn, readAgentModels } from "./agent-model-policy.mjs";

/**
 * Claude Code `PreToolUse` hook for the Agent tool (wired in `.claude/settings.json`).
 * Keeps every subagent role on the model of its definition in `.claude/agents/*.md`:
 * refuses general-purpose agents, forks, and a `model` in the call that differs from the
 * definition (`agent-model-policy.mjs`).
 *
 * Exit 2 blocks the call and feeds stderr back to Claude; exit 0 lets it through.
 * Workflow scripts start agents without the Agent tool, so they are not covered.
 */

/**
 * @typedef {object} AgentHookInput
 * @property {string} [cwd]
 * @property {{ subagent_type?: string, model?: string }} [tool_input]
 */

const BLOCKING_EXIT_CODE = 2;

/** @returns {AgentHookInput} */
const readHookInput = () => {
  /** @type {unknown} */
  const parsedInput = JSON.parse(readFileSync(0, "utf8"));

  if (typeof parsedInput !== "object" || parsedInput === null) {
    throw new Error("Hook input is not a JSON object");
  }

  return /** @type {AgentHookInput} */ (parsedInput);
};

/** @returns {void} */
const main = () => {
  const { cwd, tool_input: toolInput } = readHookInput();
  const projectDirectory =
    process.env.CLAUDE_PROJECT_DIR ?? cwd ?? process.cwd();
  const agentModels = readAgentModels(
    join(projectDirectory, ".claude", "agents")
  );
  const decision = decideAgentSpawn(
    { subagentType: toolInput?.subagent_type, model: toolInput?.model },
    agentModels
  );

  if (decision.isAllowed) {
    return;
  }

  console.error(`Agent call blocked: ${decision.reason}`);
  process.exit(BLOCKING_EXIT_CODE);
};

try {
  main();
} catch (error) {
  // Exit 1 = non-blocking hook error: shown to the user, the call is NOT blocked (fails open).
  console.error("[guard-agent-model] Failed to check the Agent call:", error);
  process.exit(1);
}
