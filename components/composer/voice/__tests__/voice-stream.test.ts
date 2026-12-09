import { beforeEach, describe, expect, it, vi } from "vitest";

import { consumeTranscriptionStream } from "@/components/composer/voice/voice-stream";

const mocks = vi.hoisted(() => ({
  createGateway: vi.fn(),
  streamTranscription: vi.fn(),
}));

vi.mock("ai", () => ({
  createGateway: mocks.createGateway,
  streamTranscription: mocks.streamTranscription,
}));

const run = (gatewayBaseUrl?: string): Promise<void> =>
  consumeTranscriptionStream({
    session: {
      token: "vcst_test",
      model: "model",
      sampleRateHz: 24_000,
      gatewayBaseUrl,
    },
    audio: new ReadableStream<Uint8Array>(),
    abortSignal: new AbortController().signal,
    onOpen: vi.fn(),
    onSocketOpen: vi.fn(),
    onTranscriptEvent: vi.fn(),
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createGateway.mockReturnValue({
    transcription: vi.fn(() => "transcription-model"),
  });
  mocks.streamTranscription.mockReturnValue({
    fullStream: (async function* emptyStream() {
      // no parts
    })(),
  });
});

describe("consumeTranscriptionStream", () => {
  it("passes the front's base URL to the gateway when the session has one", async () => {
    // Act
    await run("https://front.test/_ai-gateway/v4/ai");

    // Assert
    expect(mocks.createGateway).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: "vcst_test",
        baseURL: "https://front.test/_ai-gateway/v4/ai",
      })
    );
  });

  it("leaves baseURL out when the session has none", async () => {
    // Act
    await run();

    // Assert
    const options = mocks.createGateway.mock.calls[0][0] as object;
    expect(options).not.toHaveProperty("baseURL");
  });
});
