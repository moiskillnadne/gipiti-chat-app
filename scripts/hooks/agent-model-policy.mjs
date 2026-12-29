// Plain JS (typed via JSDoc) so the hook runs on bare `node` — no tsx startup on every spawn.
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

/**
 * @typedef {object} AgentSpawnRequest
 * @property {string} [subagentType] `subagent_type` of the Agent call; absent means general-purpose.
 * @property {string} [model] `model` of the Agent call; it overrides the agent's frontmatter.
 */

/**
 * @typedef {object} AgentSpawnDecision
 * @property {boolean} isAllowed
 * @property {string} [reason] Why the call is refused, written for the orchestrating model.
 */

const MODEL_FAMILIES = ["fable", "mythos", "opus", "sonnet", "haiku"];
const GENERAL_PURPOSE_AGENT = "general-purpose";
const FORK_AGENT = "fork";
const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---/;

/**
 * Model family of an alias or a full id: `sonnet` and `claude-sonnet-5-5` are both `sonnet`.
 * @param {string} modelName
 * @returns {string}
 */
export const toModelFamily = (modelName) => {
  const normalizedName = modelName.trim().toLowerCase();

  return (
    MODEL_FAMILIES.find((family) => normalizedName.includes(family)) ??
    normalizedName
  );
};

/**
 * Reads one scalar field of a YAML frontmatter block (`model: opus`).
 * @param {string} frontmatter
 * @param {string} fieldName
 * @returns {string | undefined}
 */
const readFrontmatterField = (frontmatter, fieldName) => {
  const fieldMatch = frontmatter.match(
    new RegExp(`^${fieldName}:[ \\t]*(\\S[^\\r\\n]*)$`, "m")
  );

  return fieldMatch?.[1].trim().replace(/^["']|["']$/g, "");
};

/**
 * Agent name → model, from the frontmatter of `*.md` files in an agents folder.
 * An agent without a `model` field is listed with `undefined`.
 * @param {string} agentsDirectory
 * @returns {Map<string, string | undefined>}
 */
export const readAgentModels = (agentsDirectory) => {
  /** @type {Map<string, string | undefined>} */
  const agentModels = new Map();
  const agentFileNames = readdirSync(agentsDirectory).filter((fileName) =>
    fileName.endsWith(".md")
  );

  for (const fileName of agentFileNames) {
    const fileContent = readFileSync(join(agentsDirectory, fileName), "utf8");
    const frontmatter = fileContent.match(FRONTMATTER_PATTERN)?.[1] ?? "";
    const agentName =
      readFrontmatterField(frontmatter, "name") ?? basename(fileName, ".md");

    agentModels.set(agentName, readFrontmatterField(frontmatter, "model"));
  }

  return agentModels;
};

/**
 * Lists the project agents for a refusal message: `coder (sonnet), review (opus)`.
 * @param {ReadonlyMap<string, string | undefined>} agentModels
 * @returns {string}
 */
const describeProjectAgents = (agentModels) =>
  [...agentModels]
    .map(
      ([agentName, agentModel]) => `${agentName} (${agentModel ?? "default"})`
    )
    .join(", ");

/**
 * Decides whether an Agent call may run. The model of a role lives in the agent's
 * definition (`.claude/agents/*.md`), never in the call, so a role always runs on the same
 * model whatever the orchestrating session runs on.
 * @param {AgentSpawnRequest} request
 * @param {ReadonlyMap<string, string | undefined>} agentModels
 * @returns {AgentSpawnDecision}
 */
export const decideAgentSpawn = ({ subagentType, model }, agentModels) => {
  const agentType = subagentType?.trim() || GENERAL_PURPOSE_AGENT;
  const projectAgents = describeProjectAgents(agentModels);

  if (agentType === GENERAL_PURPOSE_AGENT) {
    return {
      isAllowed: false,
      reason: `general-purpose subagents are not used in this repo. Use a project agent: ${projectAgents} (coder writes code, scout searches, analyst reads production data and logs, review critiques, tester checks the running app, designer draws screens, manager runs an approved plan).`,
    };
  }

  if (agentType === FORK_AGENT) {
    return {
      isAllowed: false,
      reason: `forks run on the main session's model, which is not pinned. Brief a project agent instead: ${projectAgents}.`,
    };
  }

  if (!model) {
    return { isAllowed: true };
  }

  if (!agentModels.has(agentType)) {
    return {
      isAllowed: false,
      reason: `do not pass "model" for ${agentType}: it runs on its own definition or the configured subagent default. Drop the "model" parameter.`,
    };
  }

  const definedModel = agentModels.get(agentType);

  if (definedModel && toModelFamily(definedModel) === toModelFamily(model)) {
    return { isAllowed: true };
  }

  return {
    isAllowed: false,
    reason: `${agentType} is pinned to ${definedModel ?? "the default subagent model"} in .claude/agents/${agentType}.md; the call asked for ${model}. Drop the "model" parameter. To change the role's model, ask the user to edit that file.`,
  };
};
