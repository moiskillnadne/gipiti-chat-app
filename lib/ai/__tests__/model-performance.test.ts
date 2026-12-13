import { describe, expect, it } from "vitest";
import { isOldModelVersion } from "@/lib/ai/model-lineage";
import {
  getAnswerSeconds,
  getModelPerformance,
  getPriceLevel,
  getSpeedLevel,
  getTypicalAnswerUsd,
  TEXT_MODEL_PERFORMANCE,
  TEXT_MODEL_POPULARITY,
} from "@/lib/ai/model-performance";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import { getModelKind } from "@/lib/model-picker/picker-rows";

const pickableTextIds = pickableChatModels
  .map((model) => model.id)
  .filter((modelId) => getModelKind(modelId) === "text");

const currentTextIds = pickableTextIds.filter(
  (modelId) => !isOldModelVersion(modelId)
);

describe("text model performance data", () => {
  it("has an entry for every pickable text model", () => {
    const missing = pickableTextIds.filter(
      (modelId) => getModelPerformance(modelId) === undefined
    );

    expect(missing).toEqual([]);
  });

  it("has performance only for pickable text models", () => {
    const unexpected = Object.keys(TEXT_MODEL_PERFORMANCE).filter(
      (modelId) => !pickableTextIds.includes(modelId)
    );

    expect(unexpected).toEqual([]);
  });

  it("lists no model twice in the popularity order", () => {
    expect(new Set(TEXT_MODEL_POPULARITY).size).toBe(
      TEXT_MODEL_POPULARITY.length
    );
  });

  it("lists every current pickable text model in the popularity order", () => {
    const missing = currentTextIds.filter(
      (modelId) => !TEXT_MODEL_POPULARITY.includes(modelId)
    );

    expect(missing).toEqual([]);
  });

  it("lists only current pickable text models in the popularity order", () => {
    const unexpected = TEXT_MODEL_POPULARITY.filter(
      (modelId) => !currentTextIds.includes(modelId)
    );

    expect(unexpected).toEqual([]);
  });

  it("returns undefined for an unknown model", () => {
    expect(getModelPerformance("toString")).toBeUndefined();
  });
});

describe("getSpeedLevel", () => {
  it.each([
    [3, 3],
    [3.01, 2],
    [5, 2],
    [5.01, 1],
    [8, 1],
    [8.01, 0],
  ])("maps %s seconds to %s bolts", (seconds, expectedLevel) => {
    expect(getSpeedLevel(seconds)).toBe(expectedLevel);
  });
});

describe("getPriceLevel", () => {
  it.each([
    [0.0012, 0],
    [0.001_25, 1],
    [0.0074, 1],
    [0.0075, 2],
    [0.0187, 2],
    [0.018_75, 3],
  ])("maps $%s to %s coins", (usd, expectedLevel) => {
    expect(getPriceLevel(usd)).toBe(expectedLevel);
  });
});

describe("answer time and price of real models", () => {
  it("computes the time to a typical answer", () => {
    const performance = getModelPerformance("deepseek-v4.1-flash-1017");
    if (!performance) {
      throw new Error("missing performance");
    }

    expect(getAnswerSeconds(performance)).toBeCloseTo(0.131 + 800 / 603, 5);
  });

  it("computes the cost of a typical answer", () => {
    const performance = getModelPerformance("opus-5.5");
    if (!performance) {
      throw new Error("missing performance");
    }

    expect(getTypicalAnswerUsd(performance)).toBeCloseTo(0.024, 6);
  });

  it("rates the fast cheap DeepSeek model at 3 bolts and 0 coins", () => {
    const performance = getModelPerformance("deepseek-v4.1-flash-1017");
    if (!performance) {
      throw new Error("missing performance");
    }

    expect(getSpeedLevel(getAnswerSeconds(performance))).toBe(3);
    expect(getPriceLevel(getTypicalAnswerUsd(performance))).toBe(0);
  });

  it("rates Opus 5.5 at 3 coins", () => {
    const performance = getModelPerformance("opus-5.5");
    if (!performance) {
      throw new Error("missing performance");
    }

    expect(getPriceLevel(getTypicalAnswerUsd(performance))).toBe(3);
  });
});
