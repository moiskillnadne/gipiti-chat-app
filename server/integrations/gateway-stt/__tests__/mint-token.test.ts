import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mintSttToken } from "@/server/integrations/gateway-stt/mint-token";

const { getToken, createGateway } = vi.hoisted(() => ({
  getToken: vi.fn(),
  createGateway: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("ai-v7", () => ({
  createGateway,
}));

const NEVER_SETTLES = (): void => {
  // The executor never calls resolve or reject.
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-03-04T05:06:07.000Z") });
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
  createGateway.mockReturnValue({ experimental_transcription: { getToken } });
  vi.stubEnv("AI_GATEWAY_STT_API_KEY", "stt-key");
  vi.stubEnv("AI_GATEWAY_API_KEY", "general-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("mintSttToken key resolution", () => {
  it("builds the provider with the dedicated key when both are set", async () => {
    // Arrange
    getToken.mockResolvedValue({ token: "vcst_abc", url: "wss://x" });

    // Act
    await mintSttToken({ modelId: "m/x", ttlSeconds: 60 });

    // Assert
    expect(createGateway).toHaveBeenCalledWith({ apiKey: "stt-key" });
  });

  it("falls back to the general key when the dedicated one is unset", async () => {
    // Arrange
    vi.stubEnv("AI_GATEWAY_STT_API_KEY", "");
    getToken.mockResolvedValue({ token: "vcst_abc", url: "wss://x" });

    // Act
    await mintSttToken({ modelId: "m/x", ttlSeconds: 60 });

    // Assert
    expect(createGateway).toHaveBeenCalledWith({ apiKey: "general-key" });
  });

  it("treats whitespace-only keys as unset", async () => {
    // Arrange
    vi.stubEnv("AI_GATEWAY_STT_API_KEY", "   ");
    vi.stubEnv("AI_GATEWAY_API_KEY", "\t ");

    // Act
    const result = await mintSttToken({ modelId: "m/x", ttlSeconds: 60 });

    // Assert
    expect(result).toEqual({ status: "not_configured" });
    expect(createGateway).not.toHaveBeenCalled();
  });

  it("answers not_configured without calling the gateway when no key is set", async () => {
    // Arrange
    vi.stubEnv("AI_GATEWAY_STT_API_KEY", "");
    vi.stubEnv("AI_GATEWAY_API_KEY", "");

    // Act
    const result = await mintSttToken({ modelId: "m/x", ttlSeconds: 60 });

    // Assert
    expect(result).toEqual({ status: "not_configured" });
    expect(createGateway).not.toHaveBeenCalled();
    expect(getToken).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      "[gateway-stt] neither AI_GATEWAY_STT_API_KEY nor AI_GATEWAY_API_KEY is set; voice dictation cannot mint tokens"
    );
  });
});

describe("mintSttToken", () => {
  it("returns the token, url and expiry the gateway gave", async () => {
    // Arrange
    getToken.mockResolvedValue({
      token: "vcst_abc",
      url: "wss://gateway.example.test/stt",
      expiresAt: 1_800_000_000,
    });

    // Act
    const result = await mintSttToken({ modelId: "m/x", ttlSeconds: 60 });

    // Assert
    expect(getToken).toHaveBeenCalledWith({
      model: "m/x",
      expiresAfterSeconds: 60,
    });
    expect(result).toEqual({
      status: "minted",
      token: "vcst_abc",
      url: "wss://gateway.example.test/stt",
      expiresAt: new Date(1_800_000_000_000),
    });
  });

  it("falls back to now plus the ttl when the gateway gives no expiry", async () => {
    // Arrange
    getToken.mockResolvedValue({ token: "vcst_abc", url: "wss://x" });

    // Act
    const result = await mintSttToken({ modelId: "m/x", ttlSeconds: 60 });

    // Assert
    expect(result).toMatchObject({
      status: "minted",
      expiresAt: new Date("2026-03-04T05:07:07.000Z"),
    });
  });

  it("answers failed, without the token in the log, when the gateway throws", async () => {
    // Arrange
    getToken.mockRejectedValue(new Error("gateway down"));

    // Act
    const result = await mintSttToken({ modelId: "m/x", ttlSeconds: 60 });

    // Assert
    expect(result).toEqual({ status: "failed" });
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("answers failed after 5 seconds without an answer", async () => {
    // Arrange
    getToken.mockReturnValue(new Promise<never>(NEVER_SETTLES));

    // Act
    const pending = mintSttToken({ modelId: "m/x", ttlSeconds: 60 });
    await vi.advanceTimersByTimeAsync(5001);

    // Assert
    await expect(pending).resolves.toEqual({ status: "failed" });
  });

  it("ignores a gateway rejection that arrives after the timeout fired", async () => {
    // Arrange
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    let rejectLate: ((reason: Error) => void) | undefined;
    getToken.mockReturnValue(
      new Promise<never>((_resolve, reject) => {
        rejectLate = reject;
      })
    );

    // Act
    const pending = mintSttToken({ modelId: "m/x", ttlSeconds: 60 });
    await vi.advanceTimersByTimeAsync(5001);
    const result = await pending;
    rejectLate?.(new Error("too late"));
    await vi.advanceTimersByTimeAsync(10);
    await Promise.resolve();

    // Assert
    process.off("unhandledRejection", unhandled);
    expect(result).toEqual({ status: "failed" });
    expect(unhandled).not.toHaveBeenCalled();
  });
});
