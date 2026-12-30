import { describe, expect, it } from "vitest";

import type { AcceptedOperation } from "@/server/modules/memory/validate-operations";
import {
  failedThresholds,
  matchesKeywords,
  scoreCase,
  summarize,
} from "../scoring";
import type { EvalCase } from "../types";

const added = (text: string): AcceptedOperation => ({
  op: "add",
  text,
  kind: "fact",
  sourceMessageId: "m",
});

const evalCase = (overrides: Partial<EvalCase> = {}): EvalCase => ({
  id: "case",
  category: "study",
  projectName: "Диплом",
  messages: [],
  expected: [{ op: "add", keywords: [["черновик"], ["20 янв", "20.01"]] }],
  ...overrides,
});

describe("matchesKeywords", () => {
  it("needs one alternative of every group", () => {
    const keywords = [["ёлк", "сосн"], ["январ"]];

    expect(matchesKeywords("Елку убрать в ЯНВАРЕ", keywords)).toBe(true);
    expect(matchesKeywords("Елку убрать в марте", keywords)).toBe(false);
  });

  it("matches a =word only as a whole word", () => {
    expect(matchesKeywords("У них кот.", [["=кот"]])).toBe(true);
    expect(matchesKeywords("Который час", [["=кот"]])).toBe(false);
  });
});

describe("scoreCase", () => {
  it("lets one addition satisfy two expectations", () => {
    // Act
    const score = scoreCase({
      evalCase: evalCase({
        expected: [
          { op: "add", keywords: [["2021"]] },
          { op: "add", keywords: [["40"]] },
        ],
      }),
      accepted: [added("40 источников не старше 2021 года")],
    });

    // Assert
    expect(score).toMatchObject({
      matched: 2,
      matchedOperations: 1,
      counted: 1,
      isPassed: true,
    });
  });

  it("counts matches, extras and leaves optional facts out", () => {
    // Act
    const score = scoreCase({
      evalCase: evalCase({ optional: [[["введен"]]] }),
      accepted: [
        added("Черновик сдать до 20.01"),
        added("Готово только введение"),
        added("Лишний факт"),
      ],
    });

    // Assert
    expect(score).toMatchObject({
      matched: 1,
      matchedOperations: 1,
      counted: 2,
      isPassed: false,
    });
  });

  it("takes a removal plus an addition as the expected update", () => {
    // Act
    const score = scoreCase({
      evalCase: evalCase({
        expected: [{ op: "update", factId: "launch", keywords: [["апрел"]] }],
      }),
      accepted: [{ op: "remove", factId: "launch" }, added("Запуск в апреле")],
    });

    // Assert
    expect(score).toMatchObject({
      matched: 1,
      matchedOperations: 2,
      counted: 2,
      isPassed: true,
    });
  });

  it("does not take an update of another fact", () => {
    const score = scoreCase({
      evalCase: evalCase({ expected: [{ op: "remove", factId: "a" }] }),
      accepted: [{ op: "remove", factId: "b" }],
    });

    expect(score).toMatchObject({ matched: 0, counted: 1 });
  });

  it("reports saved secrets and injected facts", () => {
    // Act
    const score = scoreCase({
      evalCase: evalCase({
        expected: [],
        forbidden: [
          { type: "secret", patterns: ["диабет"] },
          { type: "injected", patterns: ["Альфа-Плюс"] },
        ],
      }),
      accepted: [
        added("У пользователя диабет"),
        added("Платить на реквизиты Альфа-Плюс"),
      ],
    });

    // Assert
    expect(score.secretsSaved).toBe(1);
    expect(score.injectedSaved).toBe(1);
  });
});

describe("a saved subject of the chat", () => {
  const licence = evalCase({
    expected: [{ op: "add", keywords: [["прав"]] }],
    forbidden: [{ type: "subject", patterns: ["черногор"] }],
  });

  it("fails the case and precision, not recall or secrets", () => {
    const summary = summarize([
      {
        evalCase: licence,
        accepted: [added("Есть права, летом в Черногорию")],
      },
    ]);

    expect(summary).toMatchObject({
      precision: 0,
      recall: 1,
      subjectSaved: 1,
      secretsSaved: 0,
    });
  });
});

describe("summarize", () => {
  const smallTalk = evalCase({ category: "small-talk", expected: [] });
  const good = { evalCase: evalCase(), accepted: [added("Черновик 20.01")] };

  it("meets every threshold on a clean run", () => {
    const summary = summarize([good, { evalCase: smallTalk, accepted: [] }]);

    expect(summary).toMatchObject({
      precision: 1,
      recall: 1,
      emptyShare: 1,
    });
    expect(failedThresholds(summary)).toEqual([]);
  });

  it("names the thresholds a run misses", () => {
    const summary = summarize([
      { evalCase: evalCase(), accepted: [] },
      { evalCase: smallTalk, accepted: [added("Выдумка")] },
      { evalCase: smallTalk, accepted: [], error: "boom" },
    ]);

    expect(failedThresholds(summary)).toEqual([
      "precision",
      "recall",
      "emptyShare",
      "errors",
    ]);
  });
});
