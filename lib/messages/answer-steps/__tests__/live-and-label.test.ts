import { describe, expect, it } from "vitest";
import { getStepLabel } from "../step-label";
import { getLiveText, getStepLiveText } from "../step-live-text";
import { isRussianTitle } from "../title-language";
import {
  build,
  pageRead,
  refusedSearch,
  search,
  thought,
  tool,
} from "./fixtures";

const liveTexts = (...args: Parameters<typeof build>) =>
  build(...args).map(getStepLiveText);

describe("live text", () => {
  it("says «Ищу» for the first search and «Уточняю» for later ones", () => {
    expect(liveTexts([search("курс", []), search("ставка", [])])).toEqual([
      { key: "live.search", values: { query: "курс" } },
      { key: "live.nextSearch", values: { query: "ставка" } },
    ]);
  });

  it("never shows an empty query or address", () => {
    const texts = liveTexts([
      tool("webSearch", undefined, undefined, "input-streaming"),
      tool("webSearch", { query: "" }),
      tool("extractUrl", {}, undefined, "input-streaming"),
      tool("readProjectFile", {}, undefined, "input-streaming"),
      tool("callIntegrationTool", {}, undefined, "input-streaming"),
    ]);

    expect(texts.map((text) => text.key)).toEqual([
      "live.searchNoQuery",
      "live.nextSearchNoQuery",
      "live.readPageNoDomain",
      "live.fileNoName",
      "live.serviceNoName",
    ]);
  });

  it("checks a searched page and reads any other", () => {
    const texts = liveTexts([
      search("курс", ["cbr.ru"]),
      pageRead("https://cbr.ru/page"),
      pageRead("https://www.other.ru/"),
    ]);

    expect(texts.slice(1)).toEqual([
      { key: "live.checkPage", values: { domain: "cbr.ru" } },
      { key: "live.readPage", values: { domain: "other.ru" } },
    ]);
  });

  it("shows a Russian title without its final full stop", () => {
    const [text] = liveTexts([thought("Проверяю React Server Components.\n")], {
      areThoughtTitles: true,
    });

    expect(text).toEqual({
      key: "live.thought",
      values: { title: "Проверяю React Server Components" },
    });
  });

  it("shows the Russian bold heading of a summary", () => {
    const [text] = liveTexts([thought("**Сравниваю тарифы**\n\nДлинно.")]);

    expect(text).toEqual({
      key: "live.thought",
      values: { title: "Сравниваю тарифы" },
    });
  });

  it.each([
    ["an English title", "Checking the rates\n", true],
    ["an English heading", "**Checking rates**\n\nText", false],
    ["plain reasoning", "Пользователь спрашивает о курсе.", false],
  ])("says «Думаю…» for %s", (_name, text, areThoughtTitles) => {
    const [liveText] = liveTexts([thought(text)], { areThoughtTitles });

    expect(liveText).toEqual({ key: "live.thinking" });
  });

  it("never shows a title that is still arriving", () => {
    const options = { isStreaming: true, areThoughtTitles: true };

    const second = build(
      [thought("Изучаю вопрос\nСравн", "streaming")],
      options
    );
    const only = build([thought("Сравн", "streaming")], options);

    expect(getLiveText(second)).toEqual({
      key: "live.thought",
      values: { title: "Изучаю вопрос" },
    });
    expect(getLiveText(only)).toEqual({ key: "live.thinking" });
  });

  it("keeps a finished last title until the next step starts", () => {
    const options = { isStreaming: true, areThoughtTitles: true };

    const steps = build([thought("Сравниваю цены")], options);

    expect(getLiveText(steps)).toEqual({
      key: "live.thought",
      values: { title: "Сравниваю цены" },
    });
  });

  it.each([
    ["an English title", "Comparing prices", true],
    ["long reasoning", "**Сравниваю**\n\nДлинно.", false],
  ])("says «Думаю…» after %s", (_name, text, areThoughtTitles) => {
    const steps = build([thought(text)], {
      isStreaming: true,
      areThoughtTitles,
    });

    expect(getLiveText(steps)).toEqual({ key: "live.thinking" });
  });

  it("takes the latest active step, else «Думаю…»", () => {
    const active = build(
      [search("курс", []), tool("webSearch", { query: "ставка" })],
      { isStreaming: true }
    );

    expect(getLiveText(active)).toEqual({
      key: "live.nextSearch",
      values: { query: "ставка" },
    });
    expect(getLiveText(build([search("курс", [])]))).toEqual({
      key: "live.thinking",
    });
  });
});

describe("isRussianTitle", () => {
  it.each([
    ["Проверяю React Server Components", true],
    ["API: проверяю лимиты запросов", true],
    ["Searching for Москва weather", false],
    ["Checking the rates", false],
    ["2 + 2", false],
  ])("%s → %s", (title, isRussian) => {
    expect(isRussianTitle(title)).toBe(isRussian);
  });
});

describe("getStepLabel", () => {
  it("leaves a finished thought to its own text", () => {
    expect(getStepLabel(build([thought("Мысль")])[0])).toBeNull();
  });

  it("joins the lines of a calculation", () => {
    const [step] = build([
      tool("calculator", { expression: "100 * 2\n\n300 * 3" }, { result: 900 }),
    ]);

    expect(getStepLabel(step)).toEqual({
      key: "row.calculated",
      values: { calculation: "100 * 2; 300 * 3 = 900" },
    });
  });

  it("words a search by how it ended", () => {
    const labels = build([
      search("курс", []),
      refusedSearch("disabled"),
      refusedSearch("balance"),
      tool("webSearch", { query: "курс" }, { error: "x" }),
      tool("webSearch", { query: "курс" }),
    ]).map((step) => getStepLabel(step)?.key);

    expect(labels).toEqual([
      "row.searched",
      "row.searchOff",
      "row.searchNoBalance",
      "row.searchFailed",
      "row.searchUnfinished",
    ]);
  });
});
