import { beforeEach, describe, expect, it, vi } from "vitest";

const { generateImageMock } = vi.hoisted(() => ({
  generateImageMock: vi.fn(),
}));

vi.mock("ai", () => ({ generateImage: generateImageMock }));
vi.mock("@ai-sdk/gateway", () => ({
  gateway: { imageModel: (modelId: string) => ({ modelId }) },
}));

import { generateRecraftImage } from "../recraft-client";

describe("generateRecraftImage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "dir").mockReturnValue(undefined);
    generateImageMock.mockResolvedValue({
      image: { base64: "aGk=", mediaType: "image/png" },
      usage: {},
      providerMetadata: {},
    });
  });

  it("asks the SDK for no retries, so a failed image is not paid for twice", async () => {
    await generateRecraftImage("a cat");

    expect(generateImageMock.mock.calls[0][0].maxRetries).toBe(0);
  });
});
