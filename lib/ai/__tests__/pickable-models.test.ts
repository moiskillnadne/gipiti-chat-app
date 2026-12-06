import { describe, expect, it } from "vitest";
import { isSelectableChatModel } from "@/lib/chat/chat-model";
import { pickableChatModels } from "../pickable-models";

describe("pickableChatModels", () => {
  it("is not empty", () => {
    expect(pickableChatModels.length).toBeGreaterThan(0);
  });

  it("contains no model hidden in the UI", () => {
    const hiddenModels = pickableChatModels.filter(
      (model) => model.showInUI === false
    );

    expect(hiddenModels).toEqual([]);
  });

  it("contains only models a chat may use", () => {
    const unusableIds = pickableChatModels
      .map((model) => model.id)
      .filter((modelId) => !isSelectableChatModel(modelId));

    expect(unusableIds).toEqual([]);
  });
});
