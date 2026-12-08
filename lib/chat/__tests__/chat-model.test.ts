import { describe, expect, it } from "vitest";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import {
  decideModelChoice,
  findLastAssistantModelId,
  isSelectableChatModel,
  resolveChatModelId,
} from "../chat-model";

const HIDDEN_MODEL_ID = "sonar-pro";
const RETIRED_MODEL_ID = "gpt-5";
const OTHER_VISIBLE_MODEL_ID = "gpt-6-sol";

describe("isSelectableChatModel", () => {
  it("accepts a visible model from the registry", () => {
    expect(isSelectableChatModel(DEFAULT_CHAT_MODEL)).toBe(true);
  });

  it("rejects a model that is in the registry but hidden in the UI", () => {
    expect(isSelectableChatModel(HIDDEN_MODEL_ID)).toBe(false);
  });

  it("rejects a retired id that is not in the registry", () => {
    expect(isSelectableChatModel(RETIRED_MODEL_ID)).toBe(false);
  });

  it("rejects an empty string", () => {
    expect(isSelectableChatModel("")).toBe(false);
  });
});

describe("findLastAssistantModelId", () => {
  it("returns null for an empty list", () => {
    expect(findLastAssistantModelId([])).toBeNull();
  });

  it("returns the model of the last assistant row", () => {
    const rows = [
      { role: "assistant", modelId: "first-model" },
      { role: "user", modelId: null },
      { role: "assistant", modelId: "second-model" },
    ];

    expect(findLastAssistantModelId(rows)).toBe("second-model");
  });

  it("skips user rows, even ones that carry a model id", () => {
    const rows = [
      { role: "assistant", modelId: "assistant-model" },
      { role: "user", modelId: "user-model" },
    ];

    expect(findLastAssistantModelId(rows)).toBe("assistant-model");
  });

  it("skips assistant rows without a model id", () => {
    const rows = [
      { role: "assistant", modelId: "older-model" },
      { role: "assistant", modelId: null },
    ];

    expect(findLastAssistantModelId(rows)).toBe("older-model");
  });

  it("returns null when no assistant row has a model id", () => {
    const rows = [
      { role: "user", modelId: null },
      { role: "assistant", modelId: null },
    ];

    expect(findLastAssistantModelId(rows)).toBeNull();
  });
});

describe("resolveChatModelId", () => {
  it("returns null when nothing is known about the chat", () => {
    expect(
      resolveChatModelId({ chatModelId: null, lastAssistantModelId: null })
    ).toBeNull();
  });

  it("returns the derived model when it is selectable", () => {
    expect(
      resolveChatModelId({
        chatModelId: null,
        lastAssistantModelId: DEFAULT_CHAT_MODEL,
      })
    ).toBe(DEFAULT_CHAT_MODEL);
  });

  it("returns null when the derived model is hidden", () => {
    expect(
      resolveChatModelId({
        chatModelId: null,
        lastAssistantModelId: HIDDEN_MODEL_ID,
      })
    ).toBeNull();
  });

  it("returns null when the derived model is retired", () => {
    expect(
      resolveChatModelId({
        chatModelId: null,
        lastAssistantModelId: RETIRED_MODEL_ID,
      })
    ).toBeNull();
  });

  it("prefers the pinned model over the derived one", () => {
    expect(
      resolveChatModelId({
        chatModelId: OTHER_VISIBLE_MODEL_ID,
        lastAssistantModelId: DEFAULT_CHAT_MODEL,
      })
    ).toBe(OTHER_VISIBLE_MODEL_ID);
  });

  it("returns null for a pinned unusable model instead of the derived one", () => {
    expect(
      resolveChatModelId({
        chatModelId: RETIRED_MODEL_ID,
        lastAssistantModelId: DEFAULT_CHAT_MODEL,
      })
    ).toBeNull();
  });
});

describe("decideModelChoice", () => {
  it("does nothing when the chosen model is already current", () => {
    expect(
      decideModelChoice({
        chosenModelId: "a",
        currentModelId: "a",
        isModelLocked: false,
      })
    ).toBe("none");
  });

  it("does nothing for the current model even while the chat is locked", () => {
    expect(
      decideModelChoice({
        chosenModelId: "a",
        currentModelId: "a",
        isModelLocked: true,
      })
    ).toBe("none");
  });

  it("selects the model in a free chat", () => {
    expect(
      decideModelChoice({
        chosenModelId: "b",
        currentModelId: "a",
        isModelLocked: false,
      })
    ).toBe("select");
  });

  it("opens a new chat when the chat is locked to another model", () => {
    expect(
      decideModelChoice({
        chosenModelId: "b",
        currentModelId: "a",
        isModelLocked: true,
      })
    ).toBe("new_chat");
  });
});
