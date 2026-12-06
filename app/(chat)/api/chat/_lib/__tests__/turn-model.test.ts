import { describe, expect, it } from "vitest";

import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";

import {
  adoptConcurrentPin,
  type ChatModelState,
  decideTurnModel,
  needsChatModelFacts,
} from "../turn-model";

const TEXT_MODEL_ID = DEFAULT_CHAT_MODEL;
const OTHER_TEXT_MODEL_ID = "gpt-6-sol";
const IMAGE_MODEL_ID = "flux-2-max";
const OTHER_IMAGE_MODEL_ID = "flux-3-image-klein";
const HIDDEN_MODEL_ID = "sonar-pro";
const RETIRED_MODEL_ID = "gpt-5";

const chatState = (overrides: Partial<ChatModelState>): ChatModelState => ({
  modelId: null,
  hasMessages: true,
  lastAssistantModelId: null,
  ...overrides,
});

describe("decideTurnModel", () => {
  it("takes the request's model for a new chat and pins nothing", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: IMAGE_MODEL_ID,
      chat: null,
    });

    // Assert
    expect(decision).toEqual({ modelId: IMAGE_MODEL_ID, pin: null });
  });

  it("takes the request's model for a chat without messages and pins it over another", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ hasMessages: false, modelId: IMAGE_MODEL_ID }),
    });

    // Assert
    expect(decision).toEqual({
      modelId: TEXT_MODEL_ID,
      pin: { expectedModelId: IMAGE_MODEL_ID },
    });
  });

  it("does not pin a chat without messages that already holds the request's model", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ hasMessages: false, modelId: TEXT_MODEL_ID }),
    });

    // Assert
    expect(decision).toEqual({ modelId: TEXT_MODEL_ID, pin: null });
  });

  it("pins a chat without messages and without a model to the request's model", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ hasMessages: false }),
    });

    // Assert
    expect(decision).toEqual({
      modelId: TEXT_MODEL_ID,
      pin: { expectedModelId: null },
    });
  });

  it("keeps the pinned model of a chat with messages whatever the request says", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ modelId: IMAGE_MODEL_ID }),
    });

    // Assert
    expect(decision).toEqual({ modelId: IMAGE_MODEL_ID, pin: null });
  });

  it("prefers the pinned model over the model of the last assistant answer", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({
        modelId: OTHER_TEXT_MODEL_ID,
        lastAssistantModelId: IMAGE_MODEL_ID,
      }),
    });

    // Assert
    expect(decision).toEqual({ modelId: OTHER_TEXT_MODEL_ID, pin: null });
  });

  it("derives the model of a legacy chat from its last answer and pins it", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ lastAssistantModelId: OTHER_TEXT_MODEL_ID }),
    });

    // Assert
    expect(decision).toEqual({
      modelId: OTHER_TEXT_MODEL_ID,
      pin: { expectedModelId: null },
    });
  });

  it.each([
    ["hidden", HIDDEN_MODEL_ID],
    ["retired", RETIRED_MODEL_ID],
  ])(
    "rebinds a chat whose pinned model is %s to the request's model",
    (_label, unusableModelId) => {
      // Act
      const decision = decideTurnModel({
        requestedModelId: TEXT_MODEL_ID,
        chat: chatState({
          modelId: unusableModelId,
          lastAssistantModelId: OTHER_TEXT_MODEL_ID,
        }),
      });

      // Assert
      expect(decision).toEqual({
        modelId: TEXT_MODEL_ID,
        pin: { expectedModelId: unusableModelId },
      });
    }
  );

  it("rebinds a legacy chat whose last answer came from an unusable model", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ lastAssistantModelId: RETIRED_MODEL_ID }),
    });

    // Assert
    expect(decision).toEqual({
      modelId: TEXT_MODEL_ID,
      pin: { expectedModelId: null },
    });
  });

  it("rebinds a legacy chat with messages but no recorded answer to the request's model", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: IMAGE_MODEL_ID,
      chat: chatState({}),
    });

    // Assert
    expect(decision).toEqual({
      modelId: IMAGE_MODEL_ID,
      pin: { expectedModelId: null },
    });
  });
});

describe("needsChatModelFacts", () => {
  it("is false when the chat is pinned to a usable model equal to the request's", () => {
    expect(needsChatModelFacts(TEXT_MODEL_ID, TEXT_MODEL_ID)).toBe(false);
  });

  it("is true when the pinned model differs from the request's", () => {
    expect(needsChatModelFacts(IMAGE_MODEL_ID, TEXT_MODEL_ID)).toBe(true);
  });

  it("is true for a chat that is not pinned", () => {
    expect(needsChatModelFacts(null, TEXT_MODEL_ID)).toBe(true);
  });

  it.each([HIDDEN_MODEL_ID, RETIRED_MODEL_ID])(
    "is true when the pinned model %s is unusable, even if the request names it",
    (unusableModelId) => {
      expect(needsChatModelFacts(unusableModelId, unusableModelId)).toBe(true);
    }
  );
});

describe("adoptConcurrentPin", () => {
  it("adopts the winner's model when it answers in the same mode", () => {
    // Act
    const modelId = adoptConcurrentPin({
      ownModelId: TEXT_MODEL_ID,
      currentModelId: OTHER_TEXT_MODEL_ID,
    });

    // Assert
    expect(modelId).toBe(OTHER_TEXT_MODEL_ID);
  });

  it("adopts the winner's image model for an image turn", () => {
    expect(
      adoptConcurrentPin({
        ownModelId: IMAGE_MODEL_ID,
        currentModelId: OTHER_IMAGE_MODEL_ID,
      })
    ).toBe(OTHER_IMAGE_MODEL_ID);
  });

  it("keeps its own model when the winner's model answers in another mode", () => {
    expect(
      adoptConcurrentPin({
        ownModelId: TEXT_MODEL_ID,
        currentModelId: IMAGE_MODEL_ID,
      })
    ).toBe(TEXT_MODEL_ID);
  });

  it.each([HIDDEN_MODEL_ID, RETIRED_MODEL_ID, null])(
    "keeps its own model when the winner's model is %s",
    (currentModelId) => {
      expect(
        adoptConcurrentPin({ ownModelId: TEXT_MODEL_ID, currentModelId })
      ).toBe(TEXT_MODEL_ID);
    }
  );
});
