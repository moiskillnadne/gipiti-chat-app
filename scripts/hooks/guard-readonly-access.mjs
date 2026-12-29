import { readFileSync } from "node:fs";

/**
 * Claude Code `PreToolUse` hook that lets an agent only read the production database (wired in
 * the `hooks` field of `.claude/agents/analyst.md`). The rules, and what they cannot catch,
 * are in `readonly-access-policy.mjs`.
 *
 * Exit 2 blocks the call and feeds stderr back to Claude; exit 0 lets it through. This hook
 * fails CLOSED: any error or unreadable input blocks the call too, so the policy is imported
 * inside the `try` (a failed static import would exit 1, which does not block).
 */

const BLOCKING_EXIT_CODE = 2;

/** @returns {Promise<void>} */
const main = async () => {
  const { decideReadonlyAccess } = await import("./readonly-access-policy.mjs");
  const { tool_name: toolName, tool_input: toolInput } = JSON.parse(
    readFileSync(0, "utf8")
  );
  const decision = decideReadonlyAccess({ toolName, toolInput });

  if (decision.isAllowed) {
    return;
  }

  console.error(decision.reason);
  process.exitCode = BLOCKING_EXIT_CODE;
};

try {
  await main();
} catch (error) {
  console.error(
    "[guard-readonly-access] Refused the call because it could not be checked, tell the owner:",
    error
  );
  process.exitCode = BLOCKING_EXIT_CODE;
}
