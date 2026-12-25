import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/client/shared/api/orpc-client";
import {
  mapWithConcurrency,
  UPLOAD_CONCURRENCY,
  uploadFile,
  uploadFiles,
} from "@/client/shared/api/upload-file";
import { clientLog } from "@/lib/client-logger";

vi.mock("@/lib/client-logger", () => ({ clientLog: { error: vi.fn() } }));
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
    vi.mocked(clientLog.error).mockReset();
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
    // An untyped copy of the bytes: the browser then adds no Content-Type.
    expect(init?.body).toBeInstanceOf(Blob);
    expect((init?.body as Blob).type).toBe("");
    expect((init?.body as Blob).size).toBe(file.size);
    expect(init?.credentials).toBe("omit");
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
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

  it("sends the PUT once without a fallback URL, even when it failed", async () => {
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

const noSleep = vi.fn<(delayMs: number) => Promise<void>>(() =>
  Promise.resolve()
);
const fastTiming = { sleep: noSleep };

describe("uploadFile retries of complete", () => {
  beforeEach(() => {
    startUpload.mockReset();
    completeUpload.mockReset();
    noSleep.mockClear();
    vi.mocked(clientLog.error).mockReset();
    startUpload.mockResolvedValue(startedUpload() as never);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("retries complete after a store failure, with the backoff, and never the PUT", async () => {
    // Arrange
    const fetchSpy = storeAnswers(200);
    vi.stubGlobal("fetch", fetchSpy);
    completeUpload
      .mockRejectedValueOnce(new ORPCError("UPSTREAM_ERROR", { status: 502 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(completedUpload() as never);

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    expect(result.status).toBe("ready");
    expect(completeUpload).toHaveBeenCalledTimes(3);
    expect(noSleep.mock.calls.map(([delay]) => delay)).toEqual([500, 1500]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("gives up after three attempts", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(200));
    completeUpload.mockRejectedValue(
      new ORPCError("UPSTREAM_ERROR", { status: 502 })
    );

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    expect(result.status).toBe("failed");
    expect(completeUpload).toHaveBeenCalledTimes(3);
  });

  it("retries a 409 upload_not_found after a PUT that answered 2xx", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(200));
    completeUpload
      .mockRejectedValueOnce(
        new ORPCError("CONFLICT", { data: { reason: "upload_not_found" } })
      )
      .mockResolvedValueOnce(completedUpload() as never);

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    expect(result.status).toBe("ready");
    expect(completeUpload).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 409 after a failed PUT", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(403));
    completeUpload.mockRejectedValue(
      new ORPCError("CONFLICT", { data: { reason: "upload_not_found" } })
    );

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    expect(result.status).toBe("failed");
    expect(completeUpload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["BAD_REQUEST", 400],
    ["PAYLOAD_TOO_LARGE", 413],
    ["UNSUPPORTED_MEDIA_TYPE", 415],
    ["NOT_FOUND", 404],
  ])("does not retry a %s refusal", async (code, status) => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(200));
    completeUpload.mockRejectedValue(new ORPCError(code, { status }));

    // Act
    await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    expect(completeUpload).toHaveBeenCalledTimes(1);
  });

  it("stops retrying when the signal aborts during the backoff", async () => {
    // Arrange
    const controller = new AbortController();
    vi.stubGlobal("fetch", storeAnswers(200));
    completeUpload.mockRejectedValue(
      new ORPCError("UPSTREAM_ERROR", { status: 502 })
    );
    const abortingSleep = vi.fn(async () => controller.abort());

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      signal: controller.signal,
      timing: { sleep: abortingSleep },
    });

    // Assert
    expect(result).toEqual({ status: "aborted" });
    expect(completeUpload).toHaveBeenCalledTimes(1);
  });
});

describe("uploadFile PUT timeout and logging", () => {
  beforeEach(() => {
    startUpload.mockReset();
    completeUpload.mockReset();
    noSleep.mockClear();
    vi.mocked(clientLog.error).mockReset();
    startUpload.mockResolvedValue(startedUpload() as never);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("cuts a PUT that takes too long and goes on to complete", async () => {
    // Arrange
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason)
            );
          })
      )
    );
    completeUpload.mockRejectedValue(
      new ORPCError("CONFLICT", { data: { reason: "upload_not_found" } })
    );

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: { ...fastTiming, putTimeoutMs: 5 },
    });

    // Assert
    expect(completeUpload).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      status: "failed",
      put: { kind: "timeout" },
    });
  });

  it("logs a failed upload once, with the PUT outcome and no name, URL or token", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(403));
    completeUpload.mockRejectedValue(
      new ORPCError("CONFLICT", { data: { reason: "upload_not_found" } })
    );

    // Act
    await uploadFile(makeFile("secret-name.png"), {
      purpose: "project_file",
      timing: fastTiming,
    });

    // Assert
    expect(clientLog.error).toHaveBeenCalledTimes(1);
    const [, context] = vi.mocked(clientLog.error).mock.calls[0];
    expect(context).toEqual({
      purpose: "project_file",
      target: "store",
      put: { kind: "sent", status: 403 },
      attempts: 1,
      errorCode: "CONFLICT",
      sizeBytes: 3,
      mediaType: "image/png",
    });
    expect(JSON.stringify(context)).not.toContain("secret-name");
    expect(JSON.stringify(context)).not.toContain("store.example.test");
    expect(JSON.stringify(context)).not.toContain("client-token");
  });

  it("logs target same_origin when the bytes went to this site's front", async () => {
    // Arrange
    vi.stubGlobal("window", {
      location: { origin: "https://gipiti.ru" },
    });
    startUpload.mockResolvedValue({
      ...startedUpload(),
      upload: {
        ...STORE_REQUEST,
        url: "https://gipiti.ru/_blob-upload/u/user/upload/photo.png",
      },
    } as never);
    vi.stubGlobal("fetch", storeAnswers(403));
    completeUpload.mockRejectedValue(
      new ORPCError("CONFLICT", { data: { reason: "upload_not_found" } })
    );

    // Act
    await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    const [, context] = vi.mocked(clientLog.error).mock.calls[0];
    expect(context).toMatchObject({ target: "same_origin" });
    expect(JSON.stringify(context)).not.toContain("gipiti.ru");
  });

  it("logs target store when the page is on another origin than the store URL", async () => {
    // Arrange
    vi.stubGlobal("window", { location: { origin: "https://gipiti.ru" } });
    startUpload.mockResolvedValue({
      ...startedUpload(),
      upload: {
        ...STORE_REQUEST,
        url: "https://blob.vercel-storage.com/u/user/upload/photo.png",
      },
    } as never);
    vi.stubGlobal("fetch", storeAnswers(403));
    completeUpload.mockRejectedValue(
      new ORPCError("CONFLICT", { data: { reason: "upload_not_found" } })
    );

    // Act
    await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    const [, context] = vi.mocked(clientLog.error).mock.calls[0];
    expect(context).toMatchObject({ target: "store" });
  });

  it("logs a network error of the PUT", async () => {
    // Arrange
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch"))
    );
    completeUpload.mockRejectedValue(
      new ORPCError("CONFLICT", { data: { reason: "upload_not_found" } })
    );

    // Act
    await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    expect(clientLog.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(clientLog.error).mock.calls[0][1]).toMatchObject({
      put: { kind: "network_error" },
    });
  });

  it("does not log a ready upload, even after a failed PUT", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(500));
    completeUpload.mockResolvedValue(completedUpload() as never);

    // Act
    const result = await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    expect(result.status).toBe("ready");
    expect(clientLog.error).not.toHaveBeenCalled();
  });

  it("does not log a failure that is not about the PUT", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswers(200));
    completeUpload.mockRejectedValue(new ORPCError("BAD_REQUEST"));

    // Act
    await uploadFile(makeFile(), {
      purpose: "chat_attachment",
      timing: fastTiming,
    });

    // Assert
    expect(clientLog.error).not.toHaveBeenCalled();
  });
});

const FRONT_URL = "https://gipiti.ru/_blob-upload/u/user/upload/photo.png";

const startedBehindFront = (expiresAt = "2030-01-01T00:00:00.000Z") => ({
  ...startedUpload(),
  expiresAt,
  upload: {
    ...STORE_REQUEST,
    url: FRONT_URL,
    fallbackUrl: STORE_REQUEST.url,
  },
});

const notFound = () =>
  new ORPCError("CONFLICT", { data: { reason: "upload_not_found" } });

/** One answer per attempt: a status, or a network failure. */
const storeAnswersInTurn = (...answers: Array<number | "network">) => {
  const fetchSpy = vi.fn<typeof fetch>();
  for (const answer of answers) {
    if (answer === "network") {
      fetchSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    } else {
      fetchSpy.mockResolvedValueOnce(new Response(null, { status: answer }));
    }
  }

  return fetchSpy;
};

const putUrls = (fetchSpy: ReturnType<typeof storeAnswersInTurn>) =>
  fetchSpy.mock.calls.map(([url]) => url);

describe("uploadFile with a fallback URL", () => {
  beforeEach(() => {
    startUpload.mockReset();
    completeUpload.mockReset();
    noSleep.mockClear();
    vi.mocked(clientLog.error).mockReset();
    startUpload.mockResolvedValue(startedBehindFront() as never);
    completeUpload.mockResolvedValue(completedUpload() as never);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const upload = (
    timing: Parameters<typeof uploadFile>[1]["timing"] = fastTiming,
    signal?: AbortSignal
  ) => uploadFile(makeFile(), { purpose: "chat_attachment", timing, signal });

  it("tries the front, the front after a second, then the store's URL", async () => {
    // Arrange
    const fetchSpy = storeAnswersInTurn("network", 503, 200);
    vi.stubGlobal("fetch", fetchSpy);

    // Act
    const result = await upload();

    // Assert
    expect(putUrls(fetchSpy)).toEqual([
      FRONT_URL,
      FRONT_URL,
      STORE_REQUEST.url,
    ]);
    expect(noSleep.mock.calls.map(([delay]) => delay)).toEqual([1000]);
    for (const [, init] of fetchSpy.mock.calls) {
      expect(init?.headers).toEqual(STORE_REQUEST.headers);
      expect(init?.credentials).toBe("omit");
    }
    expect(result.status).toBe("ready");
  });

  it.each([403, 404, 408, 429, 500, 502])(
    "repeats the PUT after %i",
    async (status) => {
      // Arrange
      const fetchSpy = storeAnswersInTurn(status, 200);
      vi.stubGlobal("fetch", fetchSpy);

      // Act
      await upload();

      // Assert
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    }
  );

  it.each([200, 400, 401, 409, 413, 415])(
    "does not repeat the PUT after %i",
    async (status) => {
      // Arrange
      const fetchSpy = storeAnswersInTurn(status);
      vi.stubGlobal("fetch", fetchSpy);

      // Act
      await upload();

      // Assert
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    }
  );

  it("does not repeat a PUT that timed out", async () => {
    // Arrange
    const fetchSpy = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason)
          );
        })
    );
    vi.stubGlobal("fetch", fetchSpy);

    // Act
    await upload({ ...fastTiming, putTimeoutMs: 5 });

    // Assert
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("cuts the attempt to the store's URL by its own, shorter timeout", async () => {
    // Arrange
    const fetchSpy = storeAnswersInTurn("network", "network");
    fetchSpy.mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason)
          );
        })
    );
    vi.stubGlobal("fetch", fetchSpy);
    completeUpload.mockRejectedValue(new ORPCError("BAD_REQUEST"));

    // Act
    const result = await upload({ ...fastTiming, fallbackTimeoutMs: 5 });

    // Assert
    expect(result).toMatchObject({ put: { kind: "timeout" } });
  });

  it("starts no repeated attempt at or after the expiry", async () => {
    // Arrange
    const expiresAt = "2026-01-01T00:15:00.000Z";
    startUpload.mockResolvedValue(startedBehindFront(expiresAt) as never);
    const fetchSpy = storeAnswersInTurn(503);
    vi.stubGlobal("fetch", fetchSpy);

    // Act
    await upload({ ...fastTiming, now: () => Date.parse(expiresAt) });

    // Assert
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(completeUpload).toHaveBeenCalledTimes(1);
  });

  it("stops when the signal aborts during the wait", async () => {
    // Arrange
    const controller = new AbortController();
    const fetchSpy = storeAnswersInTurn(503);
    vi.stubGlobal("fetch", fetchSpy);
    const abortingSleep = vi.fn(async () => controller.abort());

    // Act
    const result = await upload({ sleep: abortingSleep }, controller.signal);

    // Assert
    expect(result).toEqual({ status: "aborted" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(completeUpload).not.toHaveBeenCalled();
  });

  it("asks complete again when a refusal follows a lost answer", async () => {
    // Arrange: the first PUT was written, the second is refused as a rewrite.
    vi.stubGlobal("fetch", storeAnswersInTurn("network", 400));
    completeUpload
      .mockRejectedValueOnce(notFound())
      .mockResolvedValueOnce(completedUpload() as never);

    // Act
    const result = await upload();

    // Assert
    expect(completeUpload).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("ready");
  });

  it("asks complete once when every attempt was refused outright", async () => {
    // Arrange
    vi.stubGlobal("fetch", storeAnswersInTurn(403, 403, 403));
    completeUpload.mockRejectedValue(notFound());

    // Act
    await upload();

    // Assert
    expect(completeUpload).toHaveBeenCalledTimes(1);
  });

  it("logs the number of attempts and where the last one went, without URLs", async () => {
    // Arrange
    vi.stubGlobal("window", { location: { origin: "https://gipiti.ru" } });
    vi.stubGlobal("fetch", storeAnswersInTurn(403, 403, 403));
    completeUpload.mockRejectedValue(notFound());

    // Act
    await upload();

    // Assert
    expect(clientLog.error).toHaveBeenCalledTimes(1);
    const [, context] = vi.mocked(clientLog.error).mock.calls[0];
    expect(context).toMatchObject({ attempts: 3, target: "store" });
    expect(JSON.stringify(context)).not.toContain("https://");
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

  it("sends the prepared file and reports it beside the picked one", async () => {
    // Arrange
    startUpload.mockResolvedValue(startedUpload() as never);
    completeUpload.mockResolvedValue(completedUpload() as never);
    vi.stubGlobal("fetch", storeAnswers(200));
    const picked = makeFile("photo.webp");
    const prepared = makeFile("photo.jpg");
    const onSettled = vi.fn();

    // Act
    await uploadFiles([picked], {
      purpose: "chat_attachment",
      prepareFile: async () => prepared,
      onSettled,
    });

    // Assert
    expect(startUpload.mock.calls[0][0]).toMatchObject({
      filename: "photo.jpg",
    });
    const [file, result, sentFile] = onSettled.mock.calls[0];
    expect(file).toBe(picked);
    expect(sentFile).toBe(prepared);
    expect(result.status).toBe("ready");
  });

  it("uploads nothing when the signal aborts while a file is prepared", async () => {
    // Arrange
    const controller = new AbortController();

    // Act
    const results = await uploadFiles([makeFile()], {
      purpose: "chat_attachment",
      signal: controller.signal,
      prepareFile: (file) => {
        controller.abort();
        return Promise.resolve(file);
      },
    });

    // Assert
    expect(results).toEqual([{ status: "aborted" }]);
    expect(startUpload).not.toHaveBeenCalled();
  });

  it("settles a file as failed when preparing it rejects", async () => {
    // Arrange
    const failure = new Error("boom");
    const onSettled = vi.fn();

    // Act
    const results = await uploadFiles([makeFile()], {
      purpose: "chat_attachment",
      prepareFile: () => Promise.reject(failure),
      onSettled,
    });

    // Assert
    expect(results).toEqual([{ status: "failed", error: failure, put: null }]);
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(startUpload).not.toHaveBeenCalled();
  });
});
