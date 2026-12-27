import { describe, expect, it } from "vitest";

import type {
  MemoriesDto,
  MemoryFactDto,
  ProjectDto,
} from "@/client/shared/api/types";
import { messages } from "@/lib/i18n/dictionary";
import { createTranslator } from "@/lib/i18n/format";

import { formatFactDate } from "../model/fact-date";
import { describeFactSource } from "../model/fact-source";
import {
  countFactText,
  isSavableFactText,
  normalizeFactText,
} from "../model/fact-text";
import { buildMemoryList, hasOwnMemory } from "../model/list-rows";
import {
  getMemoryHref,
  MEMORY_PROJECTS_HREF,
  readMemorySelection,
} from "../model/scope";

const NOW = new Date("2026-12-26T12:00:00.000Z");

const t = createTranslator(messages, "memory");

const fact = (overrides: Partial<MemoryFactDto> = {}): MemoryFactDto => ({
  id: "f1",
  text: "Text",
  kind: "fact",
  origin: "user",
  sourceChat: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-12T10:00:00.000Z",
  ...overrides,
});

describe("the text of a fact", () => {
  it("is counted in code points after normalising", () => {
    expect(countFactText("  a\n\tb  ")).toBe(3);
    expect(countFactText("😀😀")).toBe(2);
    expect(normalizeFactText("a\u0000 b")).toBe("a b");
  });

  it("can be saved from 1 to 240 characters", () => {
    expect(isSavableFactText("   ")).toBe(false);
    expect(isSavableFactText("a".repeat(240))).toBe(true);
    expect(isSavableFactText("a".repeat(241))).toBe(false);
  });

  it.each([".", " ; ! ", "\u200b\u200c"])("says nothing: %j", (text) => {
    expect(isSavableFactText(text)).toBe(false);
  });
});

describe("the date of a fact", () => {
  it("is the day and month in Moscow time, joined", () => {
    expect(formatFactDate("2026-12-11T22:00:00.000Z", NOW, "сегодня")).toBe(
      "12\u00a0декабря"
    );
  });

  it("says today for today in Moscow", () => {
    expect(formatFactDate("2026-12-25T22:00:00.000Z", NOW, "сегодня")).toBe(
      "сегодня"
    );
  });

  it("names another year", () => {
    expect(formatFactDate("2025-12-12T10:00:00.000Z", NOW, "сегодня")).toBe(
      "12\u00a0декабря\u00a02025"
    );
  });
});

describe("the source of a fact", () => {
  it("names the chat, the user or a deleted chat", () => {
    const chat = { id: "c1", title: "План" };

    expect(
      describeFactSource(fact({ origin: "chat", sourceChat: chat }), NOW, t)
    ).toBe("Из чата «План», 12\u00a0декабря");
    expect(describeFactSource(fact(), NOW, t)).toBe(
      "Записано вами, 12\u00a0декабря"
    );
    expect(describeFactSource(fact({ origin: "chat" }), NOW, t)).toBe(
      "Из удалённого чата, 12\u00a0декабря"
    );
  });
});

describe("the number of facts in words", () => {
  it.each([
    [0, "0 фактов"],
    [1, "1 факт"],
    [2, "2 факта"],
    [5, "5 фактов"],
    [11, "11 фактов"],
    [21, "21 факт"],
  ])("%i", (count, text) => {
    expect(t("factCount", { count })).toBe(text);
  });
});

describe("the selection in the address", () => {
  it.each([
    [{}, { view: "account", projectId: null }],
    [{ view: "something" }, { view: "account", projectId: null }],
    [{ view: "projects" }, { view: "projects", projectId: null }],
    [{ project: "ABC" }, { view: "project", projectId: "abc" }],
    [
      { project: "abc", view: "projects" },
      { view: "project", projectId: "abc" },
    ],
  ])("reads %o", (params, selection) => {
    expect(readMemorySelection(params)).toEqual(selection);
  });

  it("takes the old ?scope=account address for the account memory", () => {
    const oldQuery: Record<string, string> = { scope: "account" };

    expect(readMemorySelection(oldQuery)).toEqual({
      view: "account",
      projectId: null,
    });
  });

  it("names no memory when the project is given twice", () => {
    expect(readMemorySelection({ project: ["a", "b"] })).toBeNull();
  });

  it("builds the addresses inside the account", () => {
    expect(getMemoryHref(null)).toBe("/account/memory");
    expect(getMemoryHref("abc")).toBe("/account/memory?project=abc");
    expect(MEMORY_PROJECTS_HREF).toBe("/account/memory?view=projects");
  });
});

describe("the list of memories", () => {
  const memories: MemoriesDto = {
    account: { isEnabled: true, factCount: 5 },
    projects: [
      { projectId: "p1", isEnabled: true, factCount: 2 },
      { projectId: "unknown", isEnabled: true, factCount: 1 },
    ],
  };
  const projects = [{ id: "p1", name: "One" }] as ProjectDto[];

  it("shows the open memory as the screen has it", () => {
    const list = buildMemoryList(memories, projects, {
      projectId: "p1",
      isEnabled: false,
      factCount: 1,
    });

    expect(list.account).toEqual({ isEnabled: true, factCount: 5 });
    expect(list.rows).toEqual([
      { project: projects[0], isEnabled: false, factCount: 1 },
    ]);
  });
});

describe("a project with a memory of its own", () => {
  const project = { id: "p1", name: "One" } as ProjectDto;

  it.each([
    [0, true, false],
    [1, true, true],
    [0, false, true],
  ])("%i facts, enabled %s: %s", (factCount, isEnabled, expected) => {
    expect(hasOwnMemory({ project, factCount, isEnabled })).toBe(expected);
  });
});
