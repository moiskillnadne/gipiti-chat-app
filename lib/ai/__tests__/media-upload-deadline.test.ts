import { put } from "@vercel/blob";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  uploadGeneratedImage,
  uploadGeneratedPdf,
  uploadGeneratedTxt,
  uploadGeneratedVideo,
  videoUploadTimeoutMs,
} from "@/lib/ai/media-upload";

vi.mock("@vercel/blob", () => ({
  put: vi.fn(async () => ({ url: "https://blob.test/file" })),
}));
vi.mock("@/lib/ai/watermark", () => ({ applyImageWatermark: vi.fn() }));

const MEGABYTE = 1024 * 1024;

describe("writes of generated files", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it.each([
    ["an image", () => uploadGeneratedImage("aGk=", "image/png")],
    ["a document", () => uploadGeneratedPdf(Buffer.from("pdf"))],
    ["a text file", () => uploadGeneratedTxt("text")],
  ])("limit %s to a minute", async (_name, upload) => {
    const timeout = vi.spyOn(AbortSignal, "timeout");

    await upload();

    expect(timeout).toHaveBeenCalledWith(60_000);
    expect(vi.mocked(put).mock.calls[0][2].abortSignal).toBeInstanceOf(
      AbortSignal
    );
  });

  it("gives a video more time by its size, up to five minutes", async () => {
    await uploadGeneratedVideo(new Uint8Array(1));

    expect(vi.mocked(put).mock.calls[0][2].abortSignal).toBeInstanceOf(
      AbortSignal
    );
    expect(videoUploadTimeoutMs(50 * MEGABYTE)).toBe(160_000);
    expect(videoUploadTimeoutMs(1000 * MEGABYTE)).toBe(300_000);
  });
});
