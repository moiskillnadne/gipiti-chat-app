import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/client/shared/api/orpc-client";
import {
  mapWithConcurrency,
  UPLOAD_CONCURRENCY,
  uploadFile,
  uploadFiles,
} from "@/client/shared/api/upload-file";

vi.mock("@/client/shared/api/orpc-client", () => ({
  api: { uploads: { start: vi.fn(), complete: vi.fn() } },
}));

const startUpload = vi.mocked(api.uploads.start);
const completeUpload = vi.mocked(api.uploads.complete);

const UPLOAD_ID = "6f1b6a0e-0c4e-4d4e-9b8a-0a5f6f4a9c11";
const STORE_REQUEST = {
  method: "PUT",
  url: "https://store.example.test/u/user/upload/photo.png",
  headers: {
    authorization: "Bearer client-token",
    "x-api-version": "7",
    "x-content-type": "image/png",
  },
};

const startedUpload = (uploadId = UPLOAD_ID) => ({
  id: uploadId,
  status: "pending",
  mediaType: "image/png",
  maxSizeBytes: 10_000_000,
  expiresAt: "2030-01-01T00:00:00.000Z",
  upload: STORE_REQUEST,
});

const completedUpload = (uploadId = UPLOAD_ID) => ({
  id: uploadId,
  status: "ready",
  url: "https://store.example.test/u/user/upload/photo.png",
  name: "photo.png",
  mediaType: "image/png",
  sizeBytes: 3,
  isTruncated: false,
});

const makeFile = (name = "photo.png"): File =>
  new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });

const abortError = (): DOMException =>
  new DOMException("The operation was aborted.", "AbortError");

const storeAnswers = (status: number) =>
  vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }));

describe("uploadFile", () => {
  beforeEach(() => {
    startUpload.mockReset();
    completeUpload.mockReset();
    startUpload.mockResolvedValue(startedUpload() as never);
    completeUpload.mockResolvedValue(completedUpload() as never);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts the upload, sends the bytes as the server said, then completes", async () => {
    // Arrange
    const fetchSpy = storeAnswers(200);
    vi.stubGlobal("fetch", fetchSpy);
    const file = makeFile();

    // Act
    const result = await uploadFile(file, { purpose: "chat_attachment" });

    // Assert
    expect(startUpload).toHaveBeenCalledWith(
      {
        purpose: "chat_attachment",
        filename: "photo.png",
        sizeBytes: 3,
        mediaType: "image/png",
      },
      { signal: undefined }
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe(STORE_REQUEST.url);
    expect(init?.method).toBe("PUT");
    expect(init?.headers).toEqual(STORE_REQUEST.headers);
    expect(init?.body).toBe(file);
    expect(init?.credentials).toBe("omit");
    expect(completeUpload).toHaveBeenCalledWith(
      { uploadId: UPLOAD_ID },
      { signal: undefined }
    );
    expect(result).toEqual({
      status: "ready",
      file: {
        uploadId: UPLOAD_ID,
        url: "https://store.example.test/u/user/upload/photo.png",
        name: "photo.png",
        mediaType: "image/png",
        sizeBytes: 3,
        isTruncated: false,
      },
    });
  });

  it("leaves the media type out when the device reports none", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(200));
    const file = new File(["# notes"], "notes.md");

    // Act
    await uploadFile(file, { purpose: "project_file" });

    // Assert
    expect(startUpload.mock.calls[0][0]).toMatchObject({
      purpose: "project_file",
      mediaType: undefined,
    });
  });

  it.each([
    ["an HTTP error", 403],
    ["a server error", 500],
  ])(
    "completes after the store answers with %s, and complete decides",
    async (_label, status) => {
      // Arrange
      vi.stubGlobal("fetch", storeAnswers(status));

      // Act
      const result = await uploadFile(makeFile(), {
        purpose: "chat_attachment",
      });

      // Assert
      expect(completeUpload).toHaveBeenCalledTimes(1);
      expect(result.status).toBe("ready");
    }
  );

  it("completes after a network error of the PUT", async () => {
    // Arrange
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch"))
    );

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
    });

    // Assert
    expect(completeUpload).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("ready");
  });

  it("reports 409 upload_not_found after a failed PUT as a failed upload and keeps the PUT's status", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(403));
    const conflict = new ORPCError("CONFLICT", {
      status: 409,
      data: { reason: "upload_not_found" },
    });
    completeUpload.mockRejectedValue(conflict);

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
    });

    // Assert
    expect(result).toEqual({
      status: "failed",
      error: conflict,
      put: { kind: "sent", status: 403 },
    });
  });

  it("keeps a network failure of the PUT in the result of a failed upload", async () => {
    // Arrange
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch"))
    );
    completeUpload.mockRejectedValue(
      new ORPCError("CONFLICT", { data: { reason: "upload_not_found" } })
    );

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
    });

    // Assert
    expect(result).toMatchObject({
      status: "failed",
      put: { kind: "network_error" },
    });
  });

  it("never retries the PUT, even when it failed", async () => {
    // Arrange
    const fetchSpy = storeAnswers(500);
    vi.stubGlobal("fetch", fetchSpy);
    completeUpload.mockRejectedValue(new ORPCError("CONFLICT"));

    // Act
    await uploadFile(makeFile(), { purpose: "chat_attachment" });

    // Assert
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("returns a refusal of the start as a failure without sending bytes", async () => {
    // Arrange
    const fetchSpy = storeAnswers(200);
    vi.stubGlobal("fetch", fetchSpy);
    const refusal = new ORPCError("PAYLOAD_TOO_LARGE", {
      status: 413,
      data: { reason: "file_too_large", maxSizeBytes: 10_485_760 },
    });
    startUpload.mockRejectedValue(refusal);

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
    });

    // Assert
    expect(result).toEqual({ status: "failed", error: refusal, put: null });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(completeUpload).not.toHaveBeenCalled();
  });

  it("returns a refusal of complete as a failure", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(200));
    const refusal = new ORPCError("BAD_REQUEST", {
      status: 400,
      data: { reason: "empty_file" },
    });
    completeUpload.mockRejectedValue(refusal);

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
    });

    // Assert
    expect(result).toEqual({
      status: "failed",
      error: refusal,
      put: { kind: "sent", status: 200 },
    });
  });

  it("cancels the PUT and skips complete when the signal aborts", async () => {
    // Arrange
    const controller = new AbortController();
    const fetchSpy = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(abortError()));
        })
    );
    vi.stubGlobal("fetch", fetchSpy);

    // Act
    const pending = uploadFile(makeFile(), {
      purpose: "chat_attachment",
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    controller.abort();
    const result = await pending;

    // Assert
    expect(result).toEqual({ status: "aborted" });
    expect(completeUpload).not.toHaveBeenCalled();
  });

  it("reports an abort of the start as aborted", async () => {
    // Arrange
    const fetchSpy = storeAnswers(200);
    vi.stubGlobal("fetch", fetchSpy);
    startUpload.mockRejectedValue(abortError());

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
    });

    // Assert
    expect(result).toEqual({ status: "aborted" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports an abort of complete as aborted", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(200));
    completeUpload.mockRejectedValue(abortError());

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
    });

    // Assert
    expect(result).toEqual({ status: "aborted" });
  });
});

describe("mapWithConcurrency", () => {
  it("never runs more than the limit at once and keeps the order of the results", async () => {
    // Arrange
    let inFlight = 0;
    let peak = 0;
    const items = Array.from({ length: 10 }, (_, index) => index);

    // Act
    const results = await mapWithConcurrency(items, 3, async (item) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5 * (10 - item)));
      inFlight -= 1;

      return item * 2;
    });

    // Assert
    expect(peak).toBe(3);
    expect(results).toEqual(items.map((item) => item * 2));
  });

  it("resolves to an empty list for no items", async () => {
    // Act
    const results = await mapWithConcurrency(
      [],
      3,
      async (item: number) => item
    );

    // Assert
    expect(results).toEqual([]);
  });
});

describe("uploadFiles", () => {
  beforeEach(() => {
    startUpload.mockReset();
    completeUpload.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uploads with a concurrency of three and reports each file as it settles", async () => {
    // Arrange
    let inFlight = 0;
    let peak = 0;
    startUpload.mockImplementation((async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;

      return startedUpload();
    }) as never);
    completeUpload.mockResolvedValue(completedUpload() as never);
    vi.stubGlobal("fetch", storeAnswers(200));
    const files = Array.from({ length: 8 }, (_, index) =>
      makeFile(`photo-${index}.png`)
    );
    const settledNames: string[] = [];

    // Act
    const results = await uploadFiles(files, {
      purpose: "chat_attachment",
      onSettled: (file) => settledNames.push(file.name),
    });

    // Assert
    expect(UPLOAD_CONCURRENCY).toBe(3);
    expect(peak).toBeLessThanOrEqual(UPLOAD_CONCURRENCY);
    expect(results).toHaveLength(8);
    expect(settledNames.toSorted()).toEqual(
      files.map((file) => file.name).toSorted()
    );
  });

  it("marks the files that have not started as aborted once the signal aborts", async () => {
    // Arrange
    const controller = new AbortController();
    controller.abort();
    const files = [makeFile("a.png"), makeFile("b.png")];

    // Act
    const results = await uploadFiles(files, {
      purpose: "chat_attachment",
      signal: controller.signal,
    });

    // Assert
    expect(results).toEqual([{ status: "aborted" }, { status: "aborted" }]);
    expect(startUpload).not.toHaveBeenCalled();
  });
});
