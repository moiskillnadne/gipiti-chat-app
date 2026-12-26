import { describe, expect, it } from "vitest";
import type { ProjectDto } from "@/client/shared/api/types";
import { getFirstLetter } from "@/components/projects/model/first-letter";
import {
  addProject,
  parseSortOrder,
  patchProject,
  removeProject,
  splitIntoSections,
} from "@/components/projects/model/list";
import { FILLED_TEMPLATES } from "@/components/projects/model/templates";
import messages from "@/messages/ru.json" with { type: "json" };

const PLACEHOLDER_REGEX = /\[[^\]]+\]/;

const buildProject = (overrides: Partial<ProjectDto>): ProjectDto => ({
  id: "id",
  name: "name",
  description: null,
  swatch: null,
  contextEntries: [],
  instructions: "",
  isDefault: false,
  isArchived: false,
  pinned: false,
  usageCount: 0,
  chatCount: 0,
  fileCount: 0,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  lastActivityAt: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

const older = buildProject({ id: "older", name: "Ананас", pinned: true });
const newer = buildProject({
  id: "newer",
  name: "Яблоко",
  lastActivityAt: "2026-12-20T00:00:00.000Z",
});
const middle = buildProject({
  id: "middle",
  name: "Банан",
  lastActivityAt: "2026-12-10T00:00:00.000Z",
});

const ids = (projects: ProjectDto[]): string[] =>
  projects.map((project) => project.id);

describe("splitIntoSections", () => {
  it("puts the pinned apart and orders the rest by last activity", () => {
    const sections = splitIntoSections([older, middle, newer], "activity");

    expect(ids(sections.pinned)).toEqual(["older"]);
    expect(ids(sections.recent)).toEqual(["newer", "middle"]);
  });

  it("orders by name in the Russian alphabet", () => {
    const sections = splitIntoSections([newer, middle], "name");

    expect(ids(sections.recent)).toEqual(["middle", "newer"]);
  });
});

describe("parseSortOrder", () => {
  it.each([
    ["name", "name"],
    ["activity", "activity"],
    ["junk", "activity"],
    [null, "activity"],
  ])("reads %s as %s", (stored, expected) => {
    expect(parseSortOrder(stored)).toBe(expected);
  });
});

describe("list updaters", () => {
  it("patches, removes and adds a project", () => {
    expect(patchProject([older], "older", { pinned: false })?.[0].pinned).toBe(
      false
    );
    expect(removeProject([older, newer], "older")).toEqual([newer]);
    expect(addProject([older], newer)).toEqual([newer, older]);
  });

  it("leaves a list that is not loaded as it is", () => {
    expect(patchProject(undefined, "older", {})).toBeUndefined();
    expect(removeProject(undefined, "older")).toBeUndefined();
    expect(addProject(undefined, newer)).toBeUndefined();
  });
});

describe("getFirstLetter", () => {
  it.each([
    ["курсовая", "К"],
    ["  ёлка", "Ё"],
    ["👨‍👩‍👧 семья", "👨‍👩‍👧"],
    ["", "#"],
    ["   ", "#"],
  ])("takes the first grapheme of %j", (name, expected) => {
    expect(getFirstLetter(name)).toBe(expected);
  });
});

describe("template instructions", () => {
  it.each(FILLED_TEMPLATES.map((template) => template.id))(
    "%s has 3 to 6 short lines with places to fill in",
    (id) => {
      const { instructions } = messages.projects.redesign.templates[id];
      const lines = instructions.split("\n");

      expect(lines.length).toBeGreaterThanOrEqual(3);
      expect(lines.length).toBeLessThanOrEqual(6);
      expect(instructions).toMatch(PLACEHOLDER_REGEX);
    }
  );
});
