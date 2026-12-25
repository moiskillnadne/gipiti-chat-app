import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { transcribeRecording } from "@/server/integrations/gateway-stt/transcribe";

const mocks = vi.hoisted(() => ({
  transcribe: vi.fn(),
  createGateway: vi.fn(),
  defaultTranscription: vi.fn(() => "default-model"),
}));

vi.mock("server-only", () => ({}));
vi.mock("ai", () => ({
  transcribe: mocks.transcribe,
  createGateway: mocks.createGateway,
  gateway: { transcription: mocks.defaultTranscription },
}));

const WAV = new Uint8Array([1, 2, 3]);
const run = () => transcribeRecording({ modelId: "model", wav: WAV });

describe("transcribeRecording", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("AI_GATEWAY_STT_API_KEY", "stt-key");
    vi.stubEnv("AI_GATEWAY_API_KEY", "general-key");
    mocks.createGateway.mockReturnValue({
      transcription: () => "keyed-model",
    });
    mocks.transcribe.mockResolvedValue({ text: "привет" });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("uses the dictation's gateway key", async () => {
    const result = await run();

    expect(result).toEqual({ status: "transcribed", text: "привет" });
    expect(mocks.createGateway).toHaveBeenCalledWith({ apiKey: "stt-key" });
    expect(mocks.transcribe).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "keyed-model",
        audio: WAV,
        abortSignal: expect.any(AbortSignal),
      })
    );
  });

  it("falls back to the SDK's default gateway without a key", async () => {
    vi.stubEnv("AI_GATEWAY_STT_API_KEY", "");
    vi.stubEnv("AI_GATEWAY_API_KEY", "");

    await run();

    expect(mocks.createGateway).not.toHaveBeenCalled();
    expect(mocks.defaultTranscription).toHaveBeenCalledWith("model");
  });

  it("answers an empty text when nothing was recognised", async () => {
    mocks.transcribe.mockRejectedValue(
      Object.assign(new Error("none"), {
        name: "AI_NoTranscriptGeneratedError",
      })
    );

    const result = await run();

    expect(result).toEqual({ status: "transcribed", text: "" });
  });

  it("fails, without a throw, when the gateway does", async () => {
    vi.spyOn(console, "error").mockImplementation(vi.fn());
    mocks.transcribe.mockRejectedValue(new Error("boom"));

    const result = await run();

    expect(result).toEqual({ status: "failed" });
  });
});
