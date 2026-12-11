import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VideoGenSetting } from "@/lib/ai/models";
import type { ChatMessage } from "@/lib/types";
import type { ChatTurnContext, StreamWriter } from "../context";
import { createTurnAbort } from "../turn-abort";

const {
  generateVideoMock,
  streamTextMock,
  uploadGeneratedVideoMock,
  saveDocumentMock,
  chargeUsageSafeMock,
  fetchAttachmentBytesMock,
} = vi.hoisted(() => ({
  fetchAttachmentBytesMock: vi.fn(),
  generateVideoMock: vi.fn(),
  streamTextMock: vi.fn(),
  uploadGeneratedVideoMock: vi.fn(),
  saveDocumentMock: vi.fn(),
  chargeUsageSafeMock: vi.fn(),
}));

vi.mock("ai", () => ({
  experimental_generateVideo: generateVideoMock,
  streamText: streamTextMock,
}));
vi.mock("@ai-sdk/gateway", () => ({
  gateway: {
    videoModel: (modelId: string) => ({ modelId }),
    languageModel: (modelId: string) => ({ modelId }),
  },
}));
vi.mock("@/lib/ai/media-upload", () => ({
  uploadGeneratedVideo: uploadGeneratedVideoMock,
}));
vi.mock("@/server/modules/uploads/attachment-fetch-policy", () => ({
  fetchAttachmentBytes: fetchAttachmentBytesMock,
}));
vi.mock("@/lib/db/query/document/save-document", () => ({
  saveDocument: saveDocumentMock,
}));
vi.mock("@/app/(chat)/api/chat/_lib/charge", () => ({
  chargeUsageSafe: chargeUsageSafeMock,
}));

import { runVideoGeneration } from "../handlers/video-generation";

const IMAGE_URL = "https://store.public.blob.vercel-storage.com/seed.png";
const VIDEO_BYTES = new Uint8Array([1, 2, 3]);
const IMAGE_BYTES = new Uint8Array([9, 9]);

type BuildContextOptions = {
  model: string;
  setting?: VideoGenSetting;
  hasImage?: boolean;
};

const buildContext = ({
  model,
  setting,
  hasImage,
}: BuildContextOptions): ChatTurnContext =>
  ({
    userId: "user-1",
    chatId: "chat-1",
    model,
    message: {
      id: "message-1",
      role: "user",
      parts: [
        { type: "text", text: "a fox running" },
        ...(hasImage
          ? [{ type: "file", mediaType: "image/png", url: IMAGE_URL }]
          : []),
      ],
    } as ChatMessage,
    videoGenSetting: setting,
    turnAbort: createTurnAbort(),
  }) as unknown as ChatTurnContext;

const buildWriter = () => {
  const write = vi.fn();
  return { writer: { write } as unknown as StreamWriter, write };
};

const mediaParts = (write: ReturnType<typeof vi.fn>) =>
  write.mock.calls
    .map(([part]) => part as { type: string; data?: Record<string, unknown> })
    .filter((part) => part.type === "data-mediaGeneration")
    .map((part) => part.data ?? {});

type StreamPart = Record<string, unknown>;

// The SDK's stream is an async iterable; `before` runs when the loop starts.
const streamOf = (parts: StreamPart[], before?: () => void) => ({
  stream: (async function* () {
    await Promise.resolve();
    before?.();
    for (const part of parts) {
      yield part;
    }
  })(),
});

const videoFile = (mediaType = "video/mp4"): StreamPart => ({
  type: "file",
  file: { mediaType, uint8Array: VIDEO_BYTES },
});

const finishStep = (cost?: string): StreamPart => ({
  type: "finish-step",
  providerMetadata: cost === undefined ? undefined : { gateway: { cost } },
});

describe("runVideoGeneration resolution", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    generateVideoMock.mockResolvedValue({
      video: { uint8Array: VIDEO_BYTES },
      providerMetadata: { gateway: { cost: "0.25" } },
    });
    uploadGeneratedVideoMock.mockResolvedValue("https://blob.example/v.mp4");
    saveDocumentMock.mockResolvedValue([]);
    chargeUsageSafeMock.mockResolvedValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  it.each(["happywan", "happywan-prime"])(
    "sends 480P on text-to-video for %s",
    async (model) => {
      await runVideoGeneration(buildContext({ model }), buildWriter().writer);

      const call = generateVideoMock.mock.calls[0][0];
      expect(call.resolution).toBe("480P");
      expect(call.aspectRatio).toBe("16:9");
      expect(call.prompt).toBe("a fox running");
    }
  );

  it.each(["happywan", "happywan-prime"])(
    "sends 480P on image-to-video for %s and leaves the ratio to the image",
    async (model) => {
      await runVideoGeneration(
        buildContext({ model, hasImage: true }),
        buildWriter().writer
      );

      const call = generateVideoMock.mock.calls[0][0];
      expect(call.resolution).toBe("480P");
      expect(call).not.toHaveProperty("aspectRatio");
      expect(call.prompt).toEqual({ image: IMAGE_URL, text: "a fox running" });
    }
  );

  it.each(["wan-v3.0-video", "flux-3.1-video", "flux-3-video"])(
    "sends no resolution for %s",
    async (model) => {
      await runVideoGeneration(buildContext({ model }), buildWriter().writer);

      expect(generateVideoMock.mock.calls[0][0]).not.toHaveProperty(
        "resolution"
      );
    }
  );

  it("sends no resolution for FLUX 3.1 Video image-to-video either", async () => {
    await runVideoGeneration(
      buildContext({ model: "flux-3.1-video", hasImage: true }),
      buildWriter().writer
    );

    expect(generateVideoMock.mock.calls[0][0]).not.toHaveProperty("resolution");
  });

  it("still takes Veo's resolution from the setting", async () => {
    await runVideoGeneration(
      buildContext({ model: "veo-3.1", setting: { resolution: "1080p" } }),
      buildWriter().writer
    );

    expect(generateVideoMock.mock.calls[0][0].resolution).toBe("1080p");
  });
});

describe("runVideoGeneration through a language model (Gemini Omni)", () => {
  const model = "gemini-omni-1.2-flash";

  beforeEach(() => {
    vi.resetAllMocks();
    uploadGeneratedVideoMock.mockResolvedValue("https://blob.example/v.mp4");
    saveDocumentMock.mockResolvedValue([]);
    chargeUsageSafeMock.mockResolvedValue(undefined);
    fetchAttachmentBytesMock.mockResolvedValue(IMAGE_BYTES);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.spyOn(console, "info").mockReturnValue(undefined);
  });

  it("asks for one user turn: text plus the length and ratio suffix", async () => {
    streamTextMock.mockReturnValue(streamOf([videoFile(), finishStep("0.5")]));

    await runVideoGeneration(
      buildContext({
        model,
        setting: { duration: "4", aspectRatio: "9:16" },
      }),
      buildWriter().writer
    );

    expect(generateVideoMock).not.toHaveBeenCalled();
    const call = streamTextMock.mock.calls[0][0];
    expect(call.model).toEqual({ modelId: "google/gemini-omni-1.2-flash" });
    expect(call.messages).toEqual([
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "a fox running\n\nGenerate a 4 second 9:16 video. The video must be exactly 4 seconds long in 9:16 aspect ratio; ignore any other length or aspect ratio mentioned above.",
          },
        ],
      },
    ]);
  });

  it("sends no system instructions (the gateway refuses them) and caps no output tokens", async () => {
    streamTextMock.mockReturnValue(streamOf([videoFile(), finishStep("0.5")]));

    await runVideoGeneration(
      buildContext({ model, setting: { duration: "8", aspectRatio: "16:9" } }),
      buildWriter().writer
    );

    const call = streamTextMock.mock.calls[0][0];
    expect(call).not.toHaveProperty("instructions");
    expect(call).not.toHaveProperty("system");
    expect(call).not.toHaveProperty("maxOutputTokens");
    expect(call.messages[0].content[0].text).toContain("exactly 8 seconds");
  });

  it("attaches the current message's image and drops the ratio from the prompt", async () => {
    streamTextMock.mockReturnValue(streamOf([videoFile(), finishStep("0.5")]));

    await runVideoGeneration(
      buildContext({ model, setting: { duration: "4" }, hasImage: true }),
      buildWriter().writer
    );

    const [turn] = streamTextMock.mock.calls[0][0].messages;
    expect(turn.content).toEqual([
      {
        type: "text",
        text: "a fox running\n\nGenerate a 4 second video. The video must be exactly 4 seconds long; ignore any other length mentioned above.",
      },
      { type: "image", image: IMAGE_BYTES, mediaType: "image/png" },
    ]);
    expect(fetchAttachmentBytesMock).toHaveBeenCalledWith(IMAGE_URL, {
      signal: expect.any(AbortSignal),
    });
  });

  it("does not hand the user's stop signal to the model call", async () => {
    const ctx = buildContext({ model });
    streamTextMock.mockReturnValue(streamOf([videoFile(), finishStep("0.5")]));

    await runVideoGeneration(ctx, buildWriter().writer);

    expect(streamTextMock.mock.calls[0][0].abortSignal).not.toBe(
      ctx.turnAbort.signal
    );
  });

  it("uploads, charges once and leaves the length off the done card", async () => {
    streamTextMock.mockReturnValue(streamOf([videoFile(), finishStep("0.56")]));
    const { writer, write } = buildWriter();

    await runVideoGeneration(buildContext({ model }), writer);

    expect(uploadGeneratedVideoMock).toHaveBeenCalledWith(VIDEO_BYTES);
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.56, modelId: model }),
      expect.any(String)
    );
    const done = mediaParts(write).at(-1);
    expect(done?.status).toBe("done");
    expect(done).not.toHaveProperty("durationSeconds");
  });

  it("keeps a reasoning-file video when no file part arrives", async () => {
    streamTextMock.mockReturnValue(
      streamOf([
        {
          type: "reasoning-file",
          file: { mediaType: "video/mp4", uint8Array: VIDEO_BYTES },
        },
        finishStep("0.5"),
      ])
    );

    await runVideoGeneration(buildContext({ model }), buildWriter().writer);

    expect(uploadGeneratedVideoMock).toHaveBeenCalledWith(VIDEO_BYTES);
  });

  it("ignores a file part that is not a video and still charges the reported cost", async () => {
    streamTextMock.mockReturnValue(
      streamOf([videoFile("image/png"), finishStep("0.3")])
    );
    const { writer, write } = buildWriter();

    await runVideoGeneration(buildContext({ model }), writer);

    expect(uploadGeneratedVideoMock).not.toHaveBeenCalled();
    expect(saveDocumentMock).not.toHaveBeenCalled();
    expect(mediaParts(write).at(-1)?.status).toBe("error");
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.3 }),
      expect.any(String)
    );
  });

  it("charges the reported cost of a text-only answer, without a file", async () => {
    streamTextMock.mockReturnValue(
      streamOf([{ type: "text-delta", text: "I cannot" }, finishStep("0.04")])
    );

    await runVideoGeneration(buildContext({ model }), buildWriter().writer);

    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.04 }),
      expect.any(String)
    );
  });

  it("charges even when the upload fails afterwards", async () => {
    streamTextMock.mockReturnValue(streamOf([videoFile(), finishStep("0.56")]));
    uploadGeneratedVideoMock.mockRejectedValue(new Error("blob down"));
    const { writer, write } = buildWriter();

    await runVideoGeneration(buildContext({ model }), writer);

    expect(mediaParts(write).at(-1)?.status).toBe("error");
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.56 }),
      expect.any(String)
    );
  });

  it("charges the reported cost when the stream fails after the step finished", async () => {
    streamTextMock.mockReturnValue({
      stream: (async function* () {
        await Promise.resolve();
        yield finishStep("0.2");
        throw new Error("stream broke");
      })(),
    });

    await runVideoGeneration(buildContext({ model }), buildWriter().writer);

    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.2 }),
      expect.any(String)
    );
  });

  it("charges nothing for an answer that reported no cost", async () => {
    streamTextMock.mockReturnValue(
      streamOf([{ type: "text-delta", text: "x" }])
    );

    await runVideoGeneration(buildContext({ model }), buildWriter().writer);

    expect(chargeUsageSafeMock).not.toHaveBeenCalled();
  });

  it("stops before the finish-step: stopped card at once, read to the end, charged once", async () => {
    const ctx = buildContext({ model });
    streamTextMock.mockReturnValue(
      streamOf([videoFile(), finishStep("0.56")], () =>
        ctx.turnAbort.requestAbort()
      )
    );
    const { writer, write } = buildWriter();

    await runVideoGeneration(ctx, writer);

    expect(
      mediaParts(write)
        .map((part) => part.status)
        .at(-1)
    ).toBe("stopped");
    expect(ctx.turnOutcome).toBe("aborted");
    // The clip was not fully here when the stop came: not delivered.
    expect(uploadGeneratedVideoMock).not.toHaveBeenCalled();
    expect(saveDocumentMock).not.toHaveBeenCalled();
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.56 }),
      expect.any(String)
    );
  });

  it("charges nothing for a stop when the read ends with no reported cost", async () => {
    const ctx = buildContext({ model });
    streamTextMock.mockReturnValue(
      streamOf([videoFile()], () => ctx.turnAbort.requestAbort())
    );
    const { writer, write } = buildWriter();

    await runVideoGeneration(ctx, writer);

    expect(mediaParts(write).at(-1)?.status).toBe("stopped");
    expect(chargeUsageSafeMock).not.toHaveBeenCalled();
  });

  it("stops after the finish-step with a cost and no file: stopped card, charged once", async () => {
    const ctx = buildContext({ model });
    streamTextMock.mockReturnValue({
      stream: (async function* () {
        await Promise.resolve();
        yield finishStep("0.3");
        ctx.turnAbort.requestAbort();
      })(),
    });
    const { writer, write } = buildWriter();

    await runVideoGeneration(ctx, writer);

    expect(mediaParts(write).at(-1)?.status).toBe("stopped");
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.3 }),
      expect.any(String)
    );
  });

  it("delivers and charges once a clip that fully arrived before the stop", async () => {
    const ctx = buildContext({ model });
    streamTextMock.mockReturnValue(streamOf([videoFile(), finishStep("0.5")]));
    uploadGeneratedVideoMock.mockImplementation(() => {
      ctx.turnAbort.requestAbort();
      return Promise.resolve("https://blob.example/v.mp4");
    });
    const { writer, write } = buildWriter();

    await runVideoGeneration(ctx, writer);

    expect(mediaParts(write).at(-1)?.status).toBe("done");
    expect(saveDocumentMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
    expect(chargeUsageSafeMock).toHaveBeenCalledWith(
      expect.objectContaining({ usdCost: 0.5 }),
      expect.any(String)
    );
  });

  it("warns once when the reported cost is above the estimate", async () => {
    streamTextMock.mockReturnValue(streamOf([videoFile(), finishStep("1.8")]));

    await runVideoGeneration(buildContext({ model }), buildWriter().writer);

    const calls = vi
      .mocked(console.warn)
      .mock.calls.filter(([message]) =>
        String(message).includes("omni cost above the estimate")
      );
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toMatchObject({
      chatId: "chat-1",
      modelId: model,
      costUsd: 1.8,
      estimatedCostUsd: 1.5,
    });
  });

  it("does not warn when the cost is within the estimate, or after a stop within it", async () => {
    const ctx = buildContext({ model });
    streamTextMock.mockReturnValue(
      streamOf([videoFile(), finishStep("0.56")], () =>
        ctx.turnAbort.requestAbort()
      )
    );

    await runVideoGeneration(ctx, buildWriter().writer);

    expect(
      vi
        .mocked(console.warn)
        .mock.calls.some(([message]) =>
          String(message).includes("omni cost above the estimate")
        )
    ).toBe(false);
  });

  it("warns after a stop too when the cost is above the estimate", async () => {
    const ctx = buildContext({ model });
    streamTextMock.mockReturnValue(
      streamOf([videoFile(), finishStep("1.6")], () =>
        ctx.turnAbort.requestAbort()
      )
    );

    await runVideoGeneration(ctx, buildWriter().writer);

    expect(console.warn).toHaveBeenCalledWith(
      "[video-generation] omni cost above the estimate",
      expect.objectContaining({ costUsd: 1.6 })
    );
    expect(chargeUsageSafeMock).toHaveBeenCalledTimes(1);
  });

  it("abandons a read that outlives the deadline and charges nothing when no cost was seen", async () => {
    vi.useFakeTimers();
    try {
      streamTextMock.mockImplementation(
        ({ abortSignal }: { abortSignal: AbortSignal }) => ({
          stream: (async function* () {
            await new Promise<void>((resolve) =>
              abortSignal.addEventListener("abort", () => resolve())
            );
            yield await Promise.resolve({ type: "text-delta", text: "" });
          })(),
        })
      );
      const { writer, write } = buildWriter();

      const running = runVideoGeneration(buildContext({ model }), writer);
      await vi.advanceTimersByTimeAsync(600_000);
      await running;

      expect(mediaParts(write).at(-1)?.status).toBe("error");
      expect(chargeUsageSafeMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
