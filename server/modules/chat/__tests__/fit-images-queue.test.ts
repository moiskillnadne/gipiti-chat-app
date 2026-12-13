import type { FilePart, ModelMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchAttachmentBytes } from "@/server/modules/uploads/attachment-fetch-policy";

import { fitImagesForModel } from "../fit-images-for-model";
import { resetImageFitCache } from "../image-fit-cache";

vi.mock(
  "@/server/modules/uploads/attachment-fetch-policy",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/server/modules/uploads/attachment-fetch-policy")
      >();
    return { ...original, fetchAttachmentBytes: vi.fn() };
  }
);

// The sharp queue is always full: every image that needs work is skipped.
vi.mock("@/server/modules/chat/concurrency", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/server/modules/chat/concurrency")>();
  return {
    ...original,
    createSemaphore: () => ({
      run: () => Promise.reject(new original.SemaphoreFullError()),
      isFull: () => true,
    }),
  };
});

const fetchMock = vi.mocked(fetchAttachmentBytes);

const urlPart = (name: string): FilePart => ({
  type: "file",
  mediaType: "image/png",
  data: {
    type: "url",
    url: new URL(`https://abc.public.blob.vercel-storage.com/${name}`),
  },
});

describe("fitImagesForModel with a full sharp queue", () => {
  beforeEach(() => {
    resetImageFitCache();
    fetchMock.mockReset();
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  it("keeps every URL, downloads nothing and warns once", async () => {
    const messages: ModelMessage[] = [
      {
        role: "user",
        content: [urlPart("a.png"), urlPart("b.png"), urlPart("c.png")],
      },
    ];

    const result = await fitImagesForModel(messages, {
      modelId: "sonnet-5.5",
      chatId: "chat-1",
    });

    expect(result).toBe(messages);
    expect(fetchMock).not.toHaveBeenCalled();
    const busyCalls = vi
      .mocked(console.warn)
      .mock.calls.filter(
        ([message]) => message === "[chat-images] fitting is busy"
      );
    expect(busyCalls).toHaveLength(1);
    expect(busyCalls[0]?.[1]).toMatchObject({ skipped: 3 });
  });
});
