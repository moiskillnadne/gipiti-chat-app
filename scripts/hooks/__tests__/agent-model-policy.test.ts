import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  decideAgentSpawn,
  readAgentModels,
  toModelFamily,
} from "../agent-model-policy.mjs";

const AGENT_MODELS: ReadonlyMap<string, string | undefined> = new Map([
  ["coder", "sonnet"],
  ["review", "opus"],
  ["scout", "haiku"],
  ["helper", undefined],
]);

const isAllowed = (subagentType?: string, model?: string): boolean =>
  decideAgentSpawn({ subagentType, model }, AGENT_MODELS).isAllowed;

describe("toModelFamily", () => {
  it("maps aliases and full ids to the same family", () => {
    expect(toModelFamily("sonnet")).toBe("sonnet");
    expect(toModelFamily("claude-sonnet-5-5")).toBe("sonnet");
    expect(toModelFamily(" Claude-Opus-5-5 ")).toBe("opus");
    expect(toModelFamily("claude-fable-5-2")).toBe("fable");
  });

  it("keeps an unknown name as it is", () => {
    expect(toModelFamily("inherit")).toBe("inherit");
  });
});

describe("decideAgentSpawn", () => {
  it("allows a project agent called without a model", () => {
    expect(isAllowed("coder")).toBe(true);
    expect(isAllowed("helper")).toBe(true);
  });

  it("allows a model that matches the agent's definition", () => {
    expect(isAllowed("coder", "sonnet")).toBe(true);
    expect(isAllowed("review", "claude-opus-5-5")).toBe(true);
  });

  it("refuses a model that differs from the agent's definition", () => {
    const decision = decideAgentSpawn(
      { subagentType: "coder", model: "fable" },
      AGENT_MODELS
    );

    expect(decision.isAllowed).toBe(false);
    expect(decision.reason).toContain(".claude/agents/coder.md");
  });

  it("refuses any model for a project agent without one in its definition", () => {
    expect(isAllowed("helper", "opus")).toBe(false);
  });

  it("refuses general-purpose agents, named or by default", () => {
    expect(isAllowed("general-purpose")).toBe(false);
    expect(isAllowed(undefined)).toBe(false);
    expect(isAllowed("  ")).toBe(false);
  });

  it("refuses forks, which run on the main session's model", () => {
    expect(isAllowed("fork")).toBe(false);
  });

  it("allows other agents without a model and refuses them with one", () => {
    expect(isAllowed("Explore")).toBe(true);
    expect(isAllowed("Explore", "opus")).toBe(false);
  });

  it("names the project agents in a refusal", () => {
    const decision = decideAgentSpawn({ subagentType: "fork" }, AGENT_MODELS);

    expect(decision.reason).toContain("coder (sonnet)");
    expect(decision.reason).toContain("helper (default)");
  });
});

describe("readAgentModels", () => {
  let agentsDirectory = "";

  beforeEach(() => {
    agentsDirectory = mkdtempSync(join(tmpdir(), "agents-"));
  });

  afterEach(() => {
    rmSync(agentsDirectory, { recursive: true, force: true });
  });

  it("reads name and model from the frontmatter of markdown files", () => {
    writeFileSync(
      join(agentsDirectory, "coder.md"),
      "---\nname: coder\ndescription: >\n  model: wrong\ntools: Read\nmodel: sonnet\n---\nBody model: fable\n"
    );
    writeFileSync(
      join(agentsDirectory, "file-name.md"),
      '---\nmodel: "opus"\n---\n'
    );
    writeFileSync(
      join(agentsDirectory, "no-model.md"),
      "---\nname: bare\n---\n"
    );
    writeFileSync(join(agentsDirectory, "notes.txt"), "model: haiku");

    expect(readAgentModels(agentsDirectory)).toEqual(
      new Map([
        ["coder", "sonnet"],
        ["file-name", "opus"],
        ["bare", undefined],
      ])
    );
  });
});
