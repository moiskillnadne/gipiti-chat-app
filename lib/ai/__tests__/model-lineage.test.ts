import { describe, expect, it } from "vitest";

import {
  getSuccessorId,
  isOldModelVersion,
  MODEL_SUCCESSORS,
} from "@/lib/ai/model-lineage";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import { getModelKind } from "@/lib/model-picker/picker-rows";

const pickableIds = new Set(pickableChatModels.map((model) => model.id));

describe("MODEL_SUCCESSORS", () => {
  it("names only pickable models as old versions", () => {
    const unknownKeys = Object.keys(MODEL_SUCCESSORS).filter(
      (modelId) => !pickableIds.has(modelId)
    );

    expect(unknownKeys).toEqual([]);
  });

  it("names only pickable models as successors", () => {
    const unknownValues = Object.values(MODEL_SUCCESSORS).filter(
      (modelId) => !pickableIds.has(modelId)
    );

    expect(unknownValues).toEqual([]);
  });

  it("never points an old model at another old model", () => {
    const chained = Object.values(MODEL_SUCCESSORS).filter((modelId) =>
      isOldModelVersion(modelId)
    );

    expect(chained).toEqual([]);
  });

  it("keeps an old model and its successor in the same kind", () => {
    const mismatched = Object.entries(MODEL_SUCCESSORS).filter(
      ([oldId, newId]) => getModelKind(oldId) !== getModelKind(newId)
    );

    expect(mismatched).toEqual([]);
  });

  it("never makes a model its own successor", () => {
    const selfReferences = Object.entries(MODEL_SUCCESSORS).filter(
      ([oldId, newId]) => oldId === newId
    );

    expect(selfReferences).toEqual([]);
  });
});

describe("getSuccessorId and isOldModelVersion", () => {
  it("returns the successor of an old model", () => {
    expect(getSuccessorId("opus-5")).toBe("opus-5.6");
    expect(isOldModelVersion("opus-5")).toBe(true);
  });

  it.each([
    ["seedance-2.5", "seedance-2.6"],
    ["seedance-2.0", "seedance-2.6"],
    ["seedance-2.5-flash", "seedance-2.6-flash"],
    ["seedance-2.0-fast", "seedance-2.6-flash"],
  ])("replaces %s with %s", (oldId, newId) => {
    expect(getSuccessorId(oldId)).toBe(newId);
  });

  it("keeps Kling 3.0 current next to the Kling 4.5 preview", () => {
    expect(isOldModelVersion("kling-v3.0-t2v")).toBe(false);
    expect(isOldModelVersion("kling-4.5")).toBe(false);
    expect(getSuccessorId("kling-v2.6-t2v")).toBe("kling-v3.0-t2v");
  });

  it("returns undefined for a current model", () => {
    expect(getSuccessorId("opus-5.6")).toBeUndefined();
    expect(isOldModelVersion("opus-5.6")).toBe(false);
  });

  it("does not read inherited object keys", () => {
    expect(isOldModelVersion("constructor")).toBe(false);
    expect(isOldModelVersion("toString")).toBe(false);
  });
});
