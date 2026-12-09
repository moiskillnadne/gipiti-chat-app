import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FRONT = "https://gipiti.ru/_ai-gateway";

const silence = (): void => {
  // intentionally empty
};

const loadModule = () =>
  import("@/server/integrations/gateway-stt/voice-front");

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("toFrontGatewayBaseUrl", () => {
  it("keeps the SDK's version path under the front for a v4 URL", async () => {
    // Arrange
    const { toFrontGatewayBaseUrl } = await loadModule();

    // Act
    const baseUrl = toFrontGatewayBaseUrl(
      "wss://ai-gateway.vercel.sh/v4/ai/transcription-model?ai-model-id=x",
      FRONT
    );

    // Assert
    expect(baseUrl).toBe("https://gipiti.ru/_ai-gateway/v4/ai");
  });

  it("follows another version of the path", async () => {
    // Arrange
    const { toFrontGatewayBaseUrl } = await loadModule();

    // Act
    const baseUrl = toFrontGatewayBaseUrl(
      "wss://ai-gateway.vercel.sh/v5/ai/transcription-model",
      FRONT
    );

    // Assert
    expect(baseUrl).toBe("https://gipiti.ru/_ai-gateway/v5/ai");
  });

  it("drops the query, which may carry the model and more", async () => {
    // Arrange
    const { toFrontGatewayBaseUrl } = await loadModule();

    // Act
    const baseUrl = toFrontGatewayBaseUrl(
      "wss://ai-gateway.vercel.sh/v4/ai/transcription-model?ai-model-id=x&t=1#h",
      FRONT
    );

    // Assert
    expect(baseUrl).toBe("https://gipiti.ru/_ai-gateway/v4/ai");
  });

  it.each([
    ["a URL not ending in /transcription-model", "wss://h.test/v4/ai/other"],
    ["garbage", "not a url"],
  ])("is null for %s and warns once", async (_case, mintedUrl) => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockImplementation(silence);
    const { toFrontGatewayBaseUrl } = await loadModule();

    // Act
    const first = toFrontGatewayBaseUrl(mintedUrl, FRONT);
    const second = toFrontGatewayBaseUrl(mintedUrl, FRONT);

    // Assert
    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("getVoiceGatewayFrontUrl", () => {
  it("reads VOICE_GATEWAY_FRONT_URL at call time", async () => {
    // Arrange
    const { getVoiceGatewayFrontUrl } = await loadModule();
    vi.stubEnv("VOICE_GATEWAY_FRONT_URL", "https://gipiti.ru/_ai-gateway/");

    // Act
    const frontUrl = getVoiceGatewayFrontUrl();

    // Assert
    expect(frontUrl).toBe(FRONT);
  });

  it("is null when the variable is unset", async () => {
    // Arrange
    vi.stubEnv("VOICE_GATEWAY_FRONT_URL", undefined);
    const { getVoiceGatewayFrontUrl } = await loadModule();

    // Act
    const frontUrl = getVoiceGatewayFrontUrl();

    // Assert
    expect(frontUrl).toBeNull();
  });
});
