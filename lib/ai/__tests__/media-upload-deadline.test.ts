import { put } from "@vercel/blob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  uploadGeneratedImage,
  uploadGeneratedPdf,
  uploadGeneratedTxt,
  uploadGeneratedVideo,
  videoUploadTimeoutMs,
} from "@/lib/ai/media-upload";
import { BlobTimeLimitError } from "@/server/integrations/blob/blob-time-limit";

vi.mock("@vercel/blob", () => ({
  put: vi.fn(async () => ({ url: "https://blob.test/file" })),
}));
vi.mock("@/lib/ai/watermark", () => ({ applyImageWatermark: vi.fn() }));

const MEGABYTE = 1024 * 1024;

describe("writes of generated files", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // A store that never answers.
    vi.mocked(put).mockReturnValue(new Promise<never>(vi.fn()));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  const signalOfTheWrite = (): AbortSignal | undefined =>
    vi.mocked(put).mock.calls[0][2].abortSignal;

  it.each([
    ["an image", () => uploadGeneratedImage("aGk=", "image/png")],
    ["a document", () => uploadGeneratedPdf(Buffer.from("pdf"))],
    ["a text file", () => uploadGeneratedTxt("text")],
  ])("limit %s to a minute", async (_name, upload) => {
    const rejection = expect(upload()).rejects.toBeInstanceOf(
      BlobTimeLimitError
    );

    await vi.advanceTimersByTimeAsync(59_999);
    expect(signalOfTheWrite()?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await rejection;
    expect(signalOfTheWrite()?.reason).toMatchObject({ name: "AbortError" });
  });

  it("gives a video more time by its size, up to five minutes", async () => {
    const rejection = expect(
      uploadGeneratedVideo(new Uint8Array(1))
    ).rejects.toBeInstanceOf(BlobTimeLimitError);

    await vi.advanceTimersByTimeAsync(61_999);
    expect(signalOfTheWrite()?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await rejection;
    expect(videoUploadTimeoutMs(50 * MEGABYTE)).toBe(160_000);
    expect(videoUploadTimeoutMs(1000 * MEGABYTE)).toBe(300_000);
  });
});
