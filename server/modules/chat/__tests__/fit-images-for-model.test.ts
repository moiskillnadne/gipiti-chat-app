import type { FilePart, ModelMessage } from "ai";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  AttachmentFetchError,
  fetchAttachmentBytes,
} from "@/server/modules/uploads/attachment-fetch-policy";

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

const fetchMock = vi.mocked(fetchAttachmentBytes);

const HOST = "abc.public.blob.vercel-storage.com";
const FILE_NAME = "secret-holiday.png";
const BIG_URL = `https://${HOST}/u/1/big.png`;
const MEDIUM_URL = `https://${HOST}/u/1/medium.jpg`;
const BROKEN_URL = `https://${HOST}/u/1/broken.png`;

const makeImage = async (
  width: number,
  height: number,
  format: "png" | "jpeg"
): Promise<Uint8Array> => {
  const pipeline = sharp({
    create: { width, height, channels: 3, background: "#cc3366" },
  });
  return new Uint8Array(
    format === "png"
      ? await pipeline.png().toBuffer()
      : await pipeline.jpeg().toBuffer()
  );
};

const urlPart = (url: string, extra: Partial<FilePart> = {}): FilePart => ({
  type: "file",
  mediaType: "image/png",
  data: { type: "url", url: new URL(url) },
  ...extra,
});

const userMessage = (parts: FilePart[]): ModelMessage => ({
  role: "user",
  content: [{ type: "text", text: "look" }, ...parts],
});

const contentOf = (message: ModelMessage): Record<string, unknown>[] =>
  message.content as Record<string, unknown>[];

const options = { modelId: "sonnet-5.5", chatId: "chat-1" };

describe("fitImagesForModel", () => {
  beforeEach(() => {
    resetImageFitCache();
    fetchMock.mockReset();
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("downloads nothing and returns the same array for a non-Anthropic model", async () => {
    const messages = [userMessage([urlPart(BIG_URL)])];

    const result = await fitImagesForModel(messages, {
      ...options,
      modelId: "gpt-6-luna",
    });

    expect(result).toBe(messages);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the same part when the image fits", async () => {
    fetchMock.mockResolvedValue(await makeImage(100, 100, "jpeg"));
    const messages = [userMessage([urlPart(MEDIUM_URL)])];

    const result = await fitImagesForModel(messages, options);

    expect(result).toBe(messages);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps filename and providerOptions when an image is replaced", async () => {
    fetchMock.mockResolvedValue(await makeImage(300, 9000, "png"));
    const providerOptions = {
      anthropic: { cacheControl: { type: "ephemeral" } },
    };
    const messages = [
      userMessage([urlPart(BIG_URL, { filename: FILE_NAME, providerOptions })]),
    ];

    const result = await fitImagesForModel(messages, options);

    const part = contentOf(result[0])[1];
    expect(part.mediaType).toBe("image/png");
    expect(part.filename).toBe(FILE_NAME);
    expect(part.providerOptions).toEqual(providerOptions);
    expect(part.data).toMatchObject({ type: "data" });
    expect(contentOf(messages[0])[1].data).toMatchObject({ type: "url" });
  });

  it("handles an image part of an assistant message", async () => {
    fetchMock.mockResolvedValue(await makeImage(300, 9000, "png"));
    const messages: ModelMessage[] = [
      { role: "assistant", content: [urlPart(BIG_URL)] },
    ];

    const result = await fitImagesForModel(messages, options);

    expect(contentOf(result[0])[0].data).toMatchObject({ type: "data" });
  });

  it("keeps the URL and warns with the reason when the download fails", async () => {
    fetchMock.mockRejectedValue(new AttachmentFetchError("http_error", "no"));
    const messages = [userMessage([urlPart(BIG_URL)])];

    const result = await fitImagesForModel(messages, options);

    expect(result).toBe(messages);
    expect(console.warn).toHaveBeenCalledWith(
      "[chat-images] could not check an image",
      { chatId: "chat-1", model: "sonnet-5.5", reason: "http_error" }
    );
  });

  it("does not cache a failed download", async () => {
    fetchMock.mockRejectedValueOnce(new AttachmentFetchError("timeout", "no"));
    fetchMock.mockResolvedValueOnce(await makeImage(300, 9000, "png"));
    const messages = [userMessage([urlPart(BIG_URL)])];

    await fitImagesForModel(messages, options);
    const second = await fitImagesForModel(messages, options);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(contentOf(second[0])[1].data).toMatchObject({ type: "data" });
  });

  it("does not download again for a URL it has already fitted", async () => {
    fetchMock.mockResolvedValue(await makeImage(300, 9000, "png"));
    const messages = [userMessage([urlPart(BIG_URL)])];

    const first = await fitImagesForModel(messages, options);
    const second = await fitImagesForModel(messages, options);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it("replaces a too-large image of the last user message with a note and caches it", async () => {
    fetchMock.mockResolvedValue(await makeImage(15_000, 15_000, "png"));
    const messages = [userMessage([urlPart(BIG_URL, { filename: FILE_NAME })])];

    const first = await fitImagesForModel(messages, options);
    const second = await fitImagesForModel(messages, options);

    const note = contentOf(first[0])[1];
    expect(note.type).toBe("text");
    expect(note.text).toContain(`Image "${FILE_NAME}" was not passed to you`);
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("replaces undecodable bytes with a neutral note in the history", async () => {
    fetchMock.mockResolvedValue(new Uint8Array([1, 2, 3, 4]));
    const messages: ModelMessage[] = [
      userMessage([urlPart(BROKEN_URL)]),
      { role: "assistant", content: [{ type: "text", text: "ok" }] },
      { role: "user", content: [{ type: "text", text: "next" }] },
    ];

    const first = await fitImagesForModel(messages, options);
    const second = await fitImagesForModel(messages, options);

    expect(contentOf(first[0])[1].text).toBe(
      "[Image omitted: it could not be read]"
    );
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("tells the user an unreadable image of the current message could not be read", async () => {
    fetchMock.mockResolvedValue(new Uint8Array([1, 2, 3, 4]));
    const messages = [userMessage([urlPart(BROKEN_URL)])];

    const result = await fitImagesForModel(messages, options);

    expect(contentOf(result[0])[1].text).toBe(
      "[Image was not passed to you: it could not be read. Tell the user you " +
        "could not see it and suggest sending it again in another format.]"
    );
  });

  it("replaces SVG bytes over the limits with a note, whatever the declared type", async () => {
    fetchMock.mockResolvedValue(
      new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" width="9000" height="9000">' +
          '<rect width="9000" height="9000"/></svg>'
      )
    );
    const messages = [userMessage([urlPart(BROKEN_URL)])];

    const result = await fitImagesForModel(messages, options);

    expect(contentOf(result[0])[1].type).toBe("text");
  });

  it("downloads once for two concurrent calls on the same image", async () => {
    let release: (bytes: Uint8Array) => void = vi.fn();
    fetchMock.mockReturnValue(
      new Promise<Uint8Array>((resolve) => {
        release = resolve;
      })
    );
    const messages = [userMessage([urlPart(BIG_URL)])];

    const first = fitImagesForModel(messages, options);
    const second = fitImagesForModel(messages, options);
    release(await makeImage(300, 9000, "png"));
    const results = await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(contentOf(results[0][0])[1].data).toMatchObject({ type: "data" });
    expect(contentOf(results[1][0])[1].data).toMatchObject({ type: "data" });
  });

  it("caches a URL the fetch policy refuses and keeps it", async () => {
    fetchMock.mockRejectedValue(
      new AttachmentFetchError("url_not_allowed", "no")
    );
    const messages = [userMessage([urlPart(BIG_URL)])];

    const first = await fitImagesForModel(messages, options);
    const second = await fitImagesForModel(messages, options);

    expect(first).toBe(messages);
    expect(second).toBe(messages);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("leaves text parts and non-image file parts untouched", async () => {
    const pdfPart: FilePart = {
      type: "file",
      mediaType: "application/pdf",
      data: { type: "url", url: new URL(BIG_URL) },
    };
    const messages: ModelMessage[] = [
      { role: "user", content: "plain text" },
      userMessage([pdfPart]),
    ];

    const result = await fitImagesForModel(messages, options);

    expect(result).toBe(messages);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the URL, downloads nothing and does not throw when the signal is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const messages = [userMessage([urlPart(BIG_URL)])];

    const result = await fitImagesForModel(messages, {
      ...options,
      abortSignal: controller.signal,
    });

    expect(result).toBe(messages);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns within the budget and keeps the URL when a download never settles", async () => {
    fetchMock.mockReturnValue(new Promise<Uint8Array>(vi.fn()));
    const messages = [userMessage([urlPart(BIG_URL)])];
    const startedAt = Date.now();

    const result = await fitImagesForModel(messages, {
      ...options,
      budgetMs: 50,
    });

    expect(result).toBe(messages);
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(console.warn).toHaveBeenCalledWith(
      "[chat-images] fitting ran out of time",
      { chatId: "chat-1", model: "sonnet-5.5", pending: 1 }
    );
  });

  describe("above 20 image blocks", () => {
    const imageParts = (count: number): FilePart[] =>
      Array.from({ length: count }, (_, index) =>
        urlPart(`https://${HOST}/u/1/filler-${index}.png`)
      );

    it("fits a 4000x3000 JPEG to 3000 px when the request has 21 images", async () => {
      fetchMock.mockImplementation(async (url) =>
        url === MEDIUM_URL
          ? await makeImage(4000, 3000, "jpeg")
          : await makeImage(10, 10, "png")
      );
      const messages = [userMessage([urlPart(MEDIUM_URL), ...imageParts(20)])];

      const result = await fitImagesForModel(messages, options);

      const part = contentOf(result[0])[1];
      expect(part.data).toMatchObject({ type: "data" });
      const info = await sharp(
        (part.data as { data: Uint8Array }).data
      ).metadata();
      expect(Math.max(info.width ?? 0, info.height ?? 0)).toBeLessThanOrEqual(
        3000
      );
    });

    it("downloads again only images over 3000 px when the count crosses 20", async () => {
      fetchMock.mockImplementation(async (url) =>
        url === MEDIUM_URL
          ? await makeImage(4000, 3000, "jpeg")
          : await makeImage(10, 10, "png")
      );
      const fillers = imageParts(20);
      await fitImagesForModel(
        [userMessage([urlPart(MEDIUM_URL), ...fillers.slice(0, 19)])],
        options
      );
      fetchMock.mockClear();

      await fitImagesForModel(
        [userMessage([urlPart(MEDIUM_URL), ...fillers])],
        options
      );

      const fetched = fetchMock.mock.calls.map(([url]) => url);
      expect(fetched).toHaveLength(2);
      expect(fetched).toContain(MEDIUM_URL);
      expect(fetched).toContain(`https://${HOST}/u/1/filler-19.png`);
    });

    it("keeps the same JPEG as a URL with 20 images", async () => {
      fetchMock.mockImplementation(async (url) =>
        url === MEDIUM_URL
          ? await makeImage(4000, 3000, "jpeg")
          : await makeImage(10, 10, "png")
      );
      const messages = [userMessage([urlPart(MEDIUM_URL), ...imageParts(19)])];

      const result = await fitImagesForModel(messages, options);

      expect(contentOf(result[0])[1].data).toMatchObject({ type: "url" });
    });
  });

  it("logs no URL host and no file name", async () => {
    fetchMock.mockImplementation(async (url) =>
      url === BIG_URL
        ? await makeImage(300, 9000, "png")
        : new Uint8Array([1, 2, 3])
    );
    const messages = [
      userMessage([
        urlPart(BIG_URL, { filename: FILE_NAME }),
        urlPart(BROKEN_URL, { filename: FILE_NAME }),
      ]),
    ];

    await fitImagesForModel(messages, options);

    const logged = JSON.stringify(
      [console.info, console.warn, console.error].flatMap(
        (spy) => vi.mocked(spy).mock.calls
      )
    );
    expect(logged).toContain("[chat-images]");
    expect(logged).not.toContain(HOST);
    expect(logged).not.toContain("secret-holiday");
  });
});
