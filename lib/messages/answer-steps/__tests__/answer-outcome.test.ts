import { describe, expect, it } from "vitest";
import { INTEGRATION_BALANCE_ERROR } from "@/lib/ai/tools/integration-balance-error";
import { getAnswerOutcome } from "../answer-outcome";
import {
  build,
  calculation,
  pageRead,
  refusedSearch,
  search,
  thought,
  tool,
} from "./fixtures";

const outcomeOf = (parts: Parameters<typeof build>[0]) =>
  getAnswerOutcome(build(parts));

const failedSearch = () => tool("webSearch", { query: "курс" }, { error: "x" });
const refusedFile = () =>
  tool(
    "readProjectFile",
    { file: "a.txt" },
    { error: "x", refusalReason: "balance" }
  );

describe("getAnswerOutcome", () => {
  it("returns nothing without a thought or a step", () => {
    expect(outcomeOf([])).toBeNull();
  });

  it("puts the search first and counts sites once", () => {
    const outcome = outcomeOf([
      thought("Мысль"),
      search("курс", ["a.ru", "b.ru"]),
      search("ставка", ["b.ru", "c.ru"]),
      pageRead("https://d.ru/"),
      calculation("2 + 2", 4),
    ]);

    expect(outcome).toMatchObject({
      message: { key: "outcome.searchedSites", values: { count: 4 } },
      tone: "normal",
      warning: null,
    });
    expect(outcome?.sites).toHaveLength(4);
  });

  it.each([
    [
      "a page",
      [pageRead("https://d.ru/"), calculation("1 + 1", 2)],
      { key: "outcome.pageRead", values: { domain: "d.ru" } },
    ],
    [
      "one page read twice",
      [pageRead("https://d.ru/x"), pageRead("http://www.d.ru/x/#a")],
      { key: "outcome.pageRead", values: { domain: "d.ru" } },
    ],
    [
      "two files",
      [
        tool("readProjectFile", {}, { fileName: "a.txt" }),
        tool("readProjectFile", {}, { fileName: "b.txt" }),
      ],
      { key: "outcome.filesRead", values: { count: 2 } },
    ],
    [
      "two calculations",
      [calculation("1 + 1", 2), calculation("2 + 2", 4)],
      { key: "outcome.calculatedTimes", values: { count: 2 } },
    ],
    [
      "one service asked twice",
      [
        tool("findIntegrationTools", { service: "linear" }, {}),
        tool("callIntegrationTool", { service: "linear" }, {}),
      ],
      { key: "outcome.serviceCalled", values: { service: "Linear" } },
    ],
    ["thoughts alone", [thought("Мысль")], { key: "outcome.thought" }],
  ])("sums up %s", (_name, parts, message) => {
    expect(outcomeOf(parts)?.message).toMatchObject(message);
  });

  it.each([
    ["search switched off", [refusedSearch("disabled")], "outcome.searchOff"],
    [
      "no balance for any search",
      [refusedSearch("balance")],
      "outcome.noBalanceForSearch",
    ],
    ["every search failed", [failedSearch()], "outcome.searchFailed"],
    [
      "a refused file, never called a search",
      [refusedFile()],
      "outcome.noBalanceForFile",
    ],
    [
      "a failed calculation after a thought",
      [thought("Мысль"), tool("calculator", {}, { error: "x" })],
      "outcome.calculationFailed",
    ],
  ])("warns about %s", (_name, parts, key) => {
    expect(outcomeOf(parts)).toMatchObject({
      message: { key },
      tone: "warning",
      warning: null,
    });
  });

  it("does not claim there was no internet when a linked page was read", () => {
    const outcome = outcomeOf([
      refusedSearch("disabled"),
      pageRead("https://d.ru/"),
    ]);

    expect(outcome?.message.key).toBe("outcome.pageRead");
  });

  it("adds a second line when the balance covered only some lookups", () => {
    const outcome = outcomeOf([
      search("курс", ["a.ru"]),
      refusedSearch("balance"),
    ]);

    expect(outcome).toMatchObject({
      message: { key: "outcome.searchedSites" },
      warning: { key: "outcome.noBalanceForSome" },
    });
  });

  const refusedCall = () =>
    tool(
      "callIntegrationTool",
      { service: "linear" },
      { error: INTEGRATION_BALANCE_ERROR }
    );

  it("says a service was refused for balance", () => {
    expect(outcomeOf([refusedCall()])).toMatchObject({
      message: { key: "outcome.noBalanceForService" },
      warning: null,
    });
    expect(
      outcomeOf([
        tool("findIntegrationTools", { service: "linear" }, {}),
        refusedCall(),
      ])
    ).toMatchObject({
      message: { key: "outcome.serviceCalled" },
      warning: { key: "outcome.noBalanceForSome" },
    });
  });

  it.each([
    [
      "a failed search and a refused page",
      [
        failedSearch(),
        tool(
          "extractUrl",
          { urls: ["https://a.ru/"] },
          { error: "x", refusalReason: "balance", results: [] }
        ),
      ],
    ],
    [
      "a failed search, a calculation and a refused file",
      [failedSearch(), calculation("1 + 1", 2), refusedFile()],
    ],
  ])("keeps the balance line after %s", (_name, parts) => {
    expect(outcomeOf(parts)).toMatchObject({
      message: { key: "outcome.searchFailed" },
      tone: "warning",
      warning: { key: "outcome.noBalanceForSome" },
    });
  });

  it("stays normal when one step among good ones failed", () => {
    const outcome = outcomeOf([search("курс", []), failedSearch()]);

    expect(outcome).toMatchObject({
      message: { key: "outcome.searched" },
      tone: "normal",
    });
  });

  it("names a stopped search", () => {
    const outcome = outcomeOf([tool("webSearch", { query: "курс" })]);

    expect(outcome?.message.key).toBe("outcome.searchUnfinished");
  });

  it("opens nothing for one successful calculation alone", () => {
    expect(outcomeOf([calculation("2 + 2", 4)])).toMatchObject({
      message: { key: "outcome.calculated", values: { result: "4" } },
      hasDetails: false,
    });
    expect(
      outcomeOf([thought("Мысль"), calculation("2 + 2", 4)])?.hasDetails
    ).toBe(true);
  });
});
