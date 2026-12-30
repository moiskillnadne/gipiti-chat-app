import { describe, expect, it } from "vitest";
import { INTEGRATION_BALANCE_ERROR } from "@/lib/ai/tools/integration-balance-error";
import { assignSites } from "../assign-sites";
import { getStepLabel } from "../step-label";
import {
  build,
  pageRead,
  refusedSearch,
  search,
  thought,
  tool,
} from "./fixtures";

describe("buildAnswerSteps", () => {
  it("keeps a long reasoning of many lines as one thought", () => {
    const steps = build([thought("Сначала одно.\nПотом другое.\n\nИтог.")]);

    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ kind: "thought", isTitle: false });
  });

  it("makes each non-empty line of titled reasoning its own thought", () => {
    const steps = build([thought("Изучаю вопрос\n\nСравниваю цены.\n")], {
      areThoughtTitles: true,
    });

    expect(steps.map((step) => step.kind === "thought" && step.text)).toEqual([
      "Изучаю вопрос",
      "Сравниваю цены.",
    ]);
  });

  it("marks only the last title of a streaming thought as active", () => {
    const steps = build([thought("Первое\nВторое\n", "streaming")], {
      isStreaming: true,
      areThoughtTitles: true,
    });

    expect(steps.map((step) => step.status)).toEqual(["done", "active"]);
  });

  it("does not read the cut-off input of a half-streamed call", () => {
    const [step] = build(
      [tool("webSearch", { query: "кур" }, undefined, "input-streaming")],
      { isStreaming: true }
    );

    expect(step).toMatchObject({ status: "active", query: null });
  });

  it("keeps a call active after a reload in the middle of it", () => {
    const [step] = build([tool("webSearch", { query: "курс" })], {
      isStreaming: true,
    });

    expect(step).toMatchObject({ status: "active", query: "курс" });
  });

  it("keeps parallel calls active together", () => {
    const steps = build(
      [
        tool("webSearch", { query: "один" }),
        tool("webSearch", { query: "два" }),
      ],
      { isStreaming: true }
    );

    expect(steps.map((step) => step.status)).toEqual(["active", "active"]);
  });

  it("shows a tool that never ran in an old message as unfinished", () => {
    const [step] = build([tool("webSearch", { query: "курс" })]);

    expect(step.status).toBe("unfinished");
  });

  it("keeps a running call active while a later thought streams", () => {
    const parts = [
      tool("webSearch", { query: "курс" }),
      thought("Дальше", "streaming"),
    ];

    const streaming = build(parts, { isStreaming: true });
    const stopped = build(parts);

    expect(streaming.map((step) => step.status)).toEqual(["active", "active"]);
    expect(stopped[0].status).toBe("unfinished");
  });

  it.each([
    ["an empty list", []],
    ["only failures", [{ url: "https://a.ru/", success: false }]],
  ])("fails a page read whose results are %s", (_name, results) => {
    const [step] = build([
      tool("extractUrl", { urls: ["https://a.ru/"] }, { results }),
    ]);

    expect(step).toMatchObject({ status: "failed", domain: "a.ru" });
  });

  it("names a read after the first page really read", () => {
    const [step] = build([
      tool(
        "extractUrl",
        { urls: ["https://a.ru/", "https://b.ru/"] },
        {
          results: [
            { url: "https://b.ru/", success: true },
            { url: "https://a.ru/", success: false },
          ],
        }
      ),
    ]);

    expect(step).toMatchObject({ status: "done", domain: "b.ru" });
  });

  it.each([null, "text"])("fails a search whose output is %j", (output) => {
    const [step] = build([tool("webSearch", { query: "курс" }, output)]);

    expect(step.status).toBe("failed");
  });

  it("knows a refused service call by its error text", () => {
    const [step] = build([
      tool(
        "callIntegrationTool",
        { service: "linear" },
        { error: INTEGRATION_BALANCE_ERROR }
      ),
    ]);

    expect(step).toMatchObject({
      status: "refused",
      refusalReason: "balance",
    });
    expect(getStepLabel(step)).toEqual({
      key: "row.serviceNoBalance",
      values: { service: "Linear" },
    });
  });

  it("gives a repeated call id its own key and keeps both sites", () => {
    const first = search("курс", ["a.ru"]);
    const second = {
      ...search("ставка", ["b.ru"]),
      toolCallId: "toolCallId" in first ? first.toolCallId : "",
    } as typeof first;

    const steps = build([first, second]);

    expect(steps[1].key).toBe(`${steps[0].key}#2`);
    expect(assignSites(steps).byStep.size).toBe(2);
  });

  it("writes a Cyrillic domain as it is read", () => {
    const steps = build([pageRead("https://www.сайт.рф/")]);

    expect(steps[0]).toMatchObject({
      domain: "сайт.рф",
      sites: [
        {
          domain: "www.xn--80aswg.xn--p1ai",
          displayDomain: "www.сайт.рф",
        },
      ],
    });
  });

  it.each([
    ["a second line", "f(x) =\n x"],
    ["a function's source", "function theTypedFn() { return fn; }"],
  ])("takes no result text from %s", (_name, result) => {
    const [step] = build([
      tool("calculator", { expression: "f(x)=x^2" }, { result }),
    ]);

    expect(step).toMatchObject({ status: "done", result: null });
  });

  it.each([
    ["Первое\nСравн", "streaming", [true, false]],
    ["Первое\nСравниваю\n", "streaming", [true, true]],
    ["Первое\nСравниваю", "done", [true, true]],
  ])("tells which titles of %j (%s) are complete", (text, state, expected) => {
    const steps = build([thought(text, state)], {
      isStreaming: true,
      areThoughtTitles: true,
    });

    expect(
      steps.map((step) => step.kind === "thought" && step.isTitleComplete)
    ).toEqual(expected);
  });

  it("marks refused and failed calls without keeping the error text", () => {
    const steps = build([
      refusedSearch("disabled"),
      tool("webSearch", { query: "курс" }, { error: "secret for the model" }),
      tool("webSearch", { query: "курс" }, undefined, "output-error"),
    ]);

    expect(steps.map((step) => step.status)).toEqual([
      "refused",
      "failed",
      "failed",
    ]);
    expect(steps[0].refusalReason).toBe("disabled");
    expect(JSON.stringify(steps)).not.toContain("secret");
  });

  it("fails a page read in which every page failed", () => {
    const url = "https://a.ru/x";
    const [step] = build([
      tool(
        "extractUrl",
        { urls: [url] },
        { results: [{ url, success: false }] }
      ),
    ]);

    expect(step).toMatchObject({
      status: "failed",
      domain: "a.ru",
      sites: [],
    });
  });

  it("knows a page found by an earlier search, however the address is written", () => {
    const steps = build([
      search("курс", ["www.cbr.ru"]),
      pageRead("http://cbr.ru/page/#rates"),
      pageRead("https://other.ru/page"),
    ]);

    expect(steps.slice(1)).toMatchObject([
      { isFromSearch: true },
      { isFromSearch: false },
    ]);
  });

  it("takes the file name from the result and hides a bare number", () => {
    const steps = build([
      tool("readProjectFile", { file: "2" }),
      tool("readProjectFile", { file: "2" }, { fileName: "план.docx" }),
    ]);

    expect(steps).toMatchObject([
      { fileName: null },
      { fileName: "план.docx" },
    ]);
  });

  it("writes a calculation the way a person does", () => {
    const [step] = build([
      tool("calculator", { expression: "150000 * 0.13" }, { result: 19_500 }),
    ]);

    expect(step).toMatchObject({
      expression: "150\u00a0000 × 0,13",
      result: "19\u00a0500",
    });
  });

  it("names a service and its action", () => {
    const [step] = build([
      tool("callIntegrationTool", { service: "linear", tool: "list_issues" }),
    ]);

    expect(step).toMatchObject({
      serviceName: "Linear",
      action: "list issues",
    });
  });

  it("never drops an unknown tool", () => {
    const [step] = build([tool("getWeather", {}, {})]);

    expect(step).toMatchObject({ kind: "tool", toolName: "get weather" });
  });

  it("keeps every key as parts are appended", () => {
    const parts = [
      thought("Первое\n"),
      search("курс", ["a.ru"]),
      thought("Второе\n"),
      search("ставка", ["b.ru"]),
    ];
    const options = { areThoughtTitles: true };

    const allKeys = build(parts, options).map((step) => step.key);

    expect(new Set(allKeys).size).toBe(allKeys.length);
    for (let length = 1; length < parts.length; length += 1) {
      const keys = build(parts.slice(0, length), options).map((s) => s.key);
      expect(keys).toEqual(allKeys.slice(0, keys.length));
    }
  });
});
