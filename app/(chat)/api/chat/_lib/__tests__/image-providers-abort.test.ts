import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/lib/types";
import type { ImageGenInput } from "../image/types";
import { createTurnAbort } from "../turn-abort";
import { buildPhotoMessages, SOURCE_IMAGE_URL } from "./fixtures/photo-message";

const { sdkGenerateImageMock, streamTextMock, isDedicatedImageModelMock } =
  vi.hoisted(() => ({
    sdkGenerateImageMock: vi.fn(),
    streamTextMock: vi.fn(),
    isDedicatedImageModelMock: vi.fn(),
  }));

vi.mock("ai", () => ({
  generateImage: sdkGenerateImageMock,
  streamText: streamTextMock,
  convertToModelMessages: vi.fn().mockResolvedValue([]),
}));
vi.mock("@ai-sdk/gateway", () => ({
  gateway: { imageModel: (modelId: string) => ({ modelId }) },
}));
vi.mock("@ai-sdk/provider", () => ({
  APICallError: { isInstance: () => false },
}));
vi.mock("@/lib/ai/media-upload", () => ({
  generateImageGenerationId: () => "generated-id",
}));
vi.mock("@/lib/ai/models", () => ({
  getDedicatedImageGatewayModelId: (modelId: string) => `gateway/${modelId}`,
  getMaxSourceImages: () => 4,
  getModelById: vi.fn(),
  getOpenAIImageGatewayModelId: (modelId: string) => modelId,
  isDedicatedImageModel: isDedicatedImageModelMock,
  isOpenAIImageModel: () => false,
}));
vi.mock("@/lib/ai/providers", () => ({
  myProvider: { languageModel: (modelId: string) => ({ modelId }) },
}));
vi.mock("@/lib/ai/recraft-client", () => ({
  generateRecraftImage: vi.fn(),
  isRecraftModel: () => false,
}));
vi.mock("@/lib/db/query/document/get-document-by-generation-id", () => ({
  getDocumentByGenerationId: vi.fn(),
}));

import { resolveImageProvider } from "../image/providers";

const buildInput = (
  abortSignal: AbortSignal,
  uiMessages: ChatMessage[] = []
): ImageGenInput => ({
  modelId: "flux-test",
  prompt: "make it blue",
  settings: undefined,
  uiMessages,
  abortSignal,
  onReasoning: vi.fn(),
});

const successResult = {
  image: { base64: "aGk=" },
  usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
  providerMetadata: undefined,
};

describe("dedicated image provider abort handling", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    isDedicatedImageModelMock.mockReturnValue(true);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Uint8Array(4), { status: 200 }))
    );
  });

  it("asks the SDK for no retries of the image request", async () => {
    sdkGenerateImageMock.mockResolvedValue(successResult);

    await resolveImageProvider("flux-test")(
      buildInput(createTurnAbort().signal)
    );

    expect(sdkGenerateImageMock.mock.calls[0][0].maxRetries).toBe(0);
  });

  it("gives the turn signal to the SDK call", async () => {
    const turnAbort = createTurnAbort();
    sdkGenerateImageMock.mockResolvedValue(successResult);

    await resolveImageProvider("flux-test")(buildInput(turnAbort.signal));

    expect(sdkGenerateImageMock.mock.calls[0][0].abortSignal).toBe(
      turnAbort.signal
    );
  });

  it("gives the turn signal to the source image download", async () => {
    const turnAbort = createTurnAbort();
    sdkGenerateImageMock.mockResolvedValue(successResult);

    await resolveImageProvider("flux-test")(
      buildInput(turnAbort.signal, buildPhotoMessages(SOURCE_IMAGE_URL))
    );

    // The download runs under a signal combining the turn signal with the
    // fetch policy's timeout, so a stop must abort it.
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    const downloadSignal = init?.signal;
    expect(url).toBe(SOURCE_IMAGE_URL);
    expect(downloadSignal?.aborted).toBe(false);

    turnAbort.requestAbort();

    expect(downloadSignal?.aborted).toBe(true);
  });

  it("does not download a source image from outside the Blob store", async () => {
    const turnAbort = createTurnAbort();
    sdkGenerateImageMock.mockResolvedValue(successResult);

    await expect(
      resolveImageProvider("flux-test")(
        buildInput(
          turnAbort.signal,
          buildPhotoMessages("http://127.0.0.1:8080/admin")
        )
      )
    ).rejects.toMatchObject({
      name: "ImageGenerationError",
      userMessage: expect.stringContaining("загрузить исходное изображение"),
    });

    expect(fetch).not.toHaveBeenCalled();
    expect(sdkGenerateImageMock).not.toHaveBeenCalled();
  });

  it("passes a stop during the source download on as a stop", async () => {
    const turnAbort = createTurnAbort();
    vi.mocked(fetch).mockImplementation(() => {
      turnAbort.requestAbort();
      return Promise.reject(turnAbort.signal.reason);
    });

    const generation = resolveImageProvider("flux-test")(
      buildInput(turnAbort.signal, buildPhotoMessages(SOURCE_IMAGE_URL))
    );

    await expect(generation).rejects.not.toMatchObject({
      name: "ImageGenerationError",
    });
    expect(sdkGenerateImageMock).not.toHaveBeenCalled();
  });

  it("passes a stop during the edit on as a stop", async () => {
    const turnAbort = createTurnAbort();
    sdkGenerateImageMock.mockImplementation(() => {
      turnAbort.requestAbort();
      return Promise.reject(turnAbort.signal.reason);
    });

    await expect(
      resolveImageProvider("flux-test")(
        buildInput(turnAbort.signal, buildPhotoMessages(SOURCE_IMAGE_URL))
      )
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(sdkGenerateImageMock).toHaveBeenCalledTimes(1);
  });
});

type StreamDelta = { type: string } & Record<string, unknown>;

const FILE_DELTA: StreamDelta = {
  type: "file",
  file: { base64: "aGk=", mediaType: "image/png" },
};
const GATEWAY_COST_USD = "0.04";
const FINISH_STEP_DELTA: StreamDelta = {
  type: "finish-step",
  providerMetadata: { gateway: { cost: GATEWAY_COST_USD } },
};

/** A `streamText` result whose stream yields `deltas`, calling `afterDelta` after each. */
const mockStreamText = (
  deltas: StreamDelta[],
  afterDelta?: (delta: StreamDelta) => void
): void => {
  streamTextMock.mockReturnValue({
    stream: (function* () {
      for (const delta of deltas) {
        yield delta;
        afterDelta?.(delta);
      }
    })(),
  });
};

describe("multimodal image provider abort handling", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    isDedicatedImageModelMock.mockReturnValue(false);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  it("asks the SDK for no retries of the multimodal request", async () => {
    mockStreamText([FILE_DELTA, FINISH_STEP_DELTA]);

    await resolveImageProvider("gemini-test")(
      buildInput(createTurnAbort().signal)
    );

    expect(streamTextMock.mock.calls[0][0].maxRetries).toBe(0);
  });

  it("rejects with the abort reason when stopped before any file arrived", async () => {
    const turnAbort = createTurnAbort();
    mockStreamText([{ type: "start" }], () => turnAbort.requestAbort());

    const generation = resolveImageProvider("gemini-test")(
      buildInput(turnAbort.signal)
    );

    const rejection = await generation.catch((error: unknown) => error);
    expect(rejection).toBe(turnAbort.signal.reason);
    expect(rejection).toMatchObject({ name: "AbortError" });
  });

  it("rejects when stopped after the file but before the step finished", async () => {
    const turnAbort = createTurnAbort();
    mockStreamText([FILE_DELTA], () => turnAbort.requestAbort());

    const generation = resolveImageProvider("gemini-test")(
      buildInput(turnAbort.signal)
    );

    await expect(generation).rejects.toMatchObject({ name: "AbortError" });
  });

  it("returns the image with its cost when the step finished without a stop", async () => {
    const turnAbort = createTurnAbort();
    mockStreamText([FILE_DELTA, FINISH_STEP_DELTA]);

    const result = await resolveImageProvider("gemini-test")(
      buildInput(turnAbort.signal)
    );

    expect(result.base64).toBe("aGk=");
    expect(result.costUsd).toBe(Number.parseFloat(GATEWAY_COST_USD));
  });

  it("still delivers the image when the stop lands after the step finished", async () => {
    const turnAbort = createTurnAbort();
    mockStreamText([FILE_DELTA, FINISH_STEP_DELTA], (delta) => {
      if (delta === FINISH_STEP_DELTA) {
        turnAbort.requestAbort();
      }
    });

    const result = await resolveImageProvider("gemini-test")(
      buildInput(turnAbort.signal)
    );

    expect(turnAbort.signal.aborted).toBe(true);
    expect(result.base64).toBe("aGk=");
    expect(result.costUsd).toBe(Number.parseFloat(GATEWAY_COST_USD));
  });
});
