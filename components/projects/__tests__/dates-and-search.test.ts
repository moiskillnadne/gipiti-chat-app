import { describe, expect, it } from "vitest";
import type { ProjectDto } from "@/client/shared/api/types";
import {
  formatLongRelativeDate,
  formatShortRelativeDate,
} from "@/components/projects/model/dates";
import {
  filterProjectsByName,
  foldForSearch,
  splitByMatch,
} from "@/components/projects/model/search";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.json" with { type: "json" };

const t = createTranslator(messages, "projects.redesign");
const NOW = new Date(2026, 11, 25, 15, 0);
const at = (...parts: [number, number, number, number?, number?]): string =>
  new Date(...(parts as [number, number, number])).toISOString();

describe("formatShortRelativeDate", () => {
  it.each([
    [at(2026, 11, 25, 15, 0), "сейчас"],
    [at(2026, 11, 25, 14, 48), "12 мин"],
    [at(2026, 11, 25, 12, 0), "3 ч"],
    [at(2026, 11, 24, 23, 0), "вчера"],
    [at(2026, 11, 22, 10, 0), "22 дек"],
    [at(2026, 10, 28, 10, 0), "28 ноя"],
    [at(2026, 4, 2, 10, 0), "2 мая"],
    [at(2025, 11, 22, 10, 0), "22 дек 2025"],
  ])("formats %s as %s", (isoDate, expected) => {
    expect(formatShortRelativeDate(isoDate, NOW, t)).toBe(expected);
  });
});

describe("formatLongRelativeDate", () => {
  it("writes the month in full", () => {
    expect(formatLongRelativeDate(at(2026, 11, 17, 10, 0), NOW, t)).toBe(
      "17 декабря"
    );
    expect(formatLongRelativeDate(at(2026, 11, 24, 10, 0), NOW, t)).toBe(
      "вчера"
    );
  });
});

describe("search", () => {
  it("folds the letter case and treats ё as е without changing the length", () => {
    expect(foldForSearch("Ёлка İ")).toBe("елка İ");
  });

  it("marks every match and keeps the original letters", () => {
    expect(splitByMatch("Договор на договор", "ДОГОВОР")).toEqual([
      { start: 0, text: "Договор", isMatch: true },
      { start: 7, text: " на ", isMatch: false },
      { start: 11, text: "договор", isMatch: true },
    ]);
    expect(splitByMatch("Ещё раз", "еще")[0]).toEqual({
      start: 0,
      text: "Ещё",
      isMatch: true,
    });
  });

  it("finds projects by name and nothing for a blank query", () => {
    const projects = [
      { name: "Ёлка" },
      { name: "Дом" },
    ] as unknown as ProjectDto[];

    expect(filterProjectsByName(projects, "елк")).toEqual([projects[0]]);
    expect(filterProjectsByName(projects, "  ")).toEqual([]);
  });
});
