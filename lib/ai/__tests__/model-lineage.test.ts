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

  it("returns undefined for a current model", () => {
    expect(getSuccessorId("opus-5.6")).toBeUndefined();
    expect(isOldModelVersion("opus-5.6")).toBe(false);
  });

  it("does not read inherited object keys", () => {
    expect(isOldModelVersion("constructor")).toBe(false);
    expect(isOldModelVersion("toString")).toBe(false);
  });
});
