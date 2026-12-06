import { describe, expect, it } from "vitest";

import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";

import {
  adoptConcurrentPin,
  type ChatModelState,
  decideTurnModel,
} from "../turn-model";

const TEXT_MODEL_ID = DEFAULT_CHAT_MODEL;
const OTHER_TEXT_MODEL_ID = "gpt-6-sol";
const IMAGE_MODEL_ID = "flux-2-max";
const OTHER_IMAGE_MODEL_ID = "flux-3-image-klein";
const HIDDEN_MODEL_ID = "sonar-pro";
const RETIRED_MODEL_ID = "gpt-5";

const chatState = (overrides: Partial<ChatModelState>): ChatModelState => ({
  modelId: null,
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
    expect(decision).toEqual({
      status: "run",
      modelId: IMAGE_MODEL_ID,
      pin: null,
    });
  });

  it("keeps the pinned model of a chat when the request names the same one", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ modelId: TEXT_MODEL_ID }),
    });

    // Assert
    expect(decision).toEqual({
      status: "run",
      modelId: TEXT_MODEL_ID,
      pin: null,
    });
  });

  it("keeps the pinned model over another model of the same mode and pins nothing", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ modelId: OTHER_TEXT_MODEL_ID }),
    });

    // Assert
    expect(decision).toEqual({
      status: "run",
      modelId: OTHER_TEXT_MODEL_ID,
      pin: null,
    });
  });

  it("keeps the pinned model of a chat that has no messages yet", () => {
    // Arrange: a chat just created by another turn has its model and no answer
    const chat = chatState({ modelId: OTHER_IMAGE_MODEL_ID });

    // Act
    const decision = decideTurnModel({
      requestedModelId: IMAGE_MODEL_ID,
      chat,
    });

    // Assert
    expect(decision).toEqual({
      status: "run",
      modelId: OTHER_IMAGE_MODEL_ID,
      pin: null,
    });
  });

  it("derives the model of a legacy chat from its last answer and pins it", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ lastAssistantModelId: OTHER_TEXT_MODEL_ID }),
    });

    // Assert
    expect(decision).toEqual({
      status: "run",
      modelId: OTHER_TEXT_MODEL_ID,
      pin: { expectedModelId: null },
    });
  });

  it("refuses a request of another mode than the pinned model's", () => {
    expect(
      decideTurnModel({
        requestedModelId: TEXT_MODEL_ID,
        chat: chatState({ modelId: IMAGE_MODEL_ID }),
      })
    ).toEqual({ status: "mode_conflict", chatModelId: IMAGE_MODEL_ID });
    expect(
      decideTurnModel({
        requestedModelId: IMAGE_MODEL_ID,
        chat: chatState({ modelId: TEXT_MODEL_ID }),
      })
    ).toEqual({ status: "mode_conflict", chatModelId: TEXT_MODEL_ID });
  });

  it("refuses a request of another mode than the derived model's", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: TEXT_MODEL_ID,
      chat: chatState({ lastAssistantModelId: IMAGE_MODEL_ID }),
    });

    // Assert
    expect(decision).toEqual({
      status: "mode_conflict",
      chatModelId: IMAGE_MODEL_ID,
    });
  });

  it.each([
    ["hidden", HIDDEN_MODEL_ID],
    ["retired", RETIRED_MODEL_ID],
  ])(
    "rebinds a chat whose pinned model is %s to the request's model, whatever its mode",
    (_label, unusableModelId) => {
      // Act
      const decision = decideTurnModel({
        requestedModelId: IMAGE_MODEL_ID,
        chat: chatState({ modelId: unusableModelId }),
      });

      // Assert
      expect(decision).toEqual({
        status: "run",
        modelId: IMAGE_MODEL_ID,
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
      status: "run",
      modelId: TEXT_MODEL_ID,
      pin: { expectedModelId: null },
    });
  });

  it("rebinds a chat with nothing to derive a model from to the request's model", () => {
    // Act
    const decision = decideTurnModel({
      requestedModelId: IMAGE_MODEL_ID,
      chat: chatState({}),
    });

    // Assert
    expect(decision).toEqual({
      status: "run",
      modelId: IMAGE_MODEL_ID,
      pin: { expectedModelId: null },
    });
  });
});

describe("adoptConcurrentPin", () => {
  it("adopts the winner's model when it answers in the same mode", () => {
    expect(
      adoptConcurrentPin({
        ownModelId: TEXT_MODEL_ID,
        currentModelId: OTHER_TEXT_MODEL_ID,
      })
    ).toBe(OTHER_TEXT_MODEL_ID);
  });

  it("adopts the winner's image model for an image turn", () => {
    expect(
      adoptConcurrentPin({
        ownModelId: IMAGE_MODEL_ID,
        currentModelId: OTHER_IMAGE_MODEL_ID,
      })
    ).toBe(OTHER_IMAGE_MODEL_ID);
  });

  it("answers null when the winner's model answers in another mode", () => {
    expect(
      adoptConcurrentPin({
        ownModelId: TEXT_MODEL_ID,
        currentModelId: IMAGE_MODEL_ID,
      })
    ).toBeNull();
  });

  it.each([HIDDEN_MODEL_ID, RETIRED_MODEL_ID, null])(
    "answers null when the winner's model is %s",
    (currentModelId) => {
      expect(
        adoptConcurrentPin({ ownModelId: TEXT_MODEL_ID, currentModelId })
      ).toBeNull();
    }
  );
});
