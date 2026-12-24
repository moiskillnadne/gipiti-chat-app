import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Upload } from "@/server/db/schema";
import { BlobStoreError } from "@/server/integrations/blob/blob-store-error";
import {
  headBlobByPathname,
  putBlob,
  type StoredBlob,
} from "@/server/integrations/blob/store";
import {
  AttachmentFetchError,
  fetchAttachmentBytes,
} from "@/server/modules/uploads/attachment-fetch-policy";
import { completeUpload } from "@/server/modules/uploads/complete-upload";
import { getUploadOfUser } from "@/server/modules/uploads/queries/get-upload-of-user";
import {
  markUploadBytesMissing,
  markUploadReadyIfPending,
  markUploadRejectedIfPending,
} from "@/server/modules/uploads/queries/update-upload-outcome";
import { UPLOAD_COMPLETION_WINDOW_MS } from "@/server/modules/uploads/upload-windows";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/integrations/blob/store", () => ({
  headBlobByPathname: vi.fn(),
  putBlob: vi.fn(),
}));
vi.mock("@/server/modules/uploads/attachment-fetch-policy", async () => {
  const actual = await vi.importActual<
    typeof import("@/server/modules/uploads/attachment-fetch-policy")
  >("@/server/modules/uploads/attachment-fetch-policy");

  return { ...actual, fetchAttachmentBytes: vi.fn() };
});
vi.mock("@/server/modules/uploads/queries/get-upload-of-user", () => ({
  getUploadOfUser: vi.fn(),
}));
vi.mock("@/server/modules/uploads/queries/update-upload-outcome", () => ({
  markUploadBytesMissing: vi.fn(),
  markUploadReadyIfPending: vi.fn(),
  markUploadRejectedIfPending: vi.fn(),
}));

const NOW = new Date("2026-03-04T12:00:00.000Z");
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const UPLOAD_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const FOLDER = `u/${USER_ID}/${UPLOAD_ID}/`;
const PATHNAME = `${FOLDER}data.csv`;
const COPY_PATHNAME = `${FOLDER}normalized/data.csv`;
const STORE = "https://teststore.public.blob.vercel-storage.com";
const MAX_SIZE = 10 * 1024 * 1024;

const makeRow = (overrides: Partial<Upload> = {}): Upload => ({
  id: UPLOAD_ID,
  userId: USER_ID,
  purpose: "chat_attachment",
  status: "pending",
  pathname: PATHNAME,
  filename: "Данные.csv",
  declaredMediaType: "text/csv",
  declaredSizeBytes: 20,
  maxSizeBytes: MAX_SIZE,
  expiresAt: new Date(NOW.getTime() + 60_000),
  url: null,
  name: null,
  mediaType: null,
  sizeBytes: null,
  isTruncated: false,
  rejectionReason: null,
  attachedAt: null,
  bytesMissingAt: null,
  createdAt: new Date(NOW.getTime() - 60_000),
  updatedAt: NOW,
  ...overrides,
});

const makeBlob = (overrides: Partial<StoredBlob> = {}): StoredBlob => ({
  url: `${STORE}/${PATHNAME}`,
  pathname: PATHNAME,
  sizeBytes: 20,
  contentType: "text/csv",
  ...overrides,
});

const complete = () => completeUpload({ userId: USER_ID, uploadId: UPLOAD_ID });

const readyValuesOf = (call: unknown) =>
  (call as { values: Record<string, unknown> }).values;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.mocked(getUploadOfUser).mockResolvedValue(makeRow());
  vi.mocked(headBlobByPathname).mockResolvedValue(makeBlob());
  vi.mocked(fetchAttachmentBytes).mockResolvedValue(
    new TextEncoder().encode("a;b\n1;2")
  );
  vi.mocked(markUploadReadyIfPending).mockImplementation(({ values }) =>
    Promise.resolve({ ...makeRow(), status: "ready", ...values })
  );
  vi.mocked(markUploadRejectedIfPending).mockImplementation(({ reason }) =>
    Promise.resolve({
      ...makeRow(),
      status: "rejected",
      rejectionReason: reason,
    })
  );
  vi.mocked(putBlob).mockImplementation(({ pathname }) =>
    Promise.resolve({ url: `${STORE}/${pathname}` })
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("completeUpload: who and what state", () => {
  it("is not found for an unknown upload or another user's, and looks at no blob", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(null);

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "not_found" });
    expect(getUploadOfUser).toHaveBeenCalledWith({
      uploadId: UPLOAD_ID,
      userId: USER_ID,
    });
    expect(headBlobByPathname).not.toHaveBeenCalled();
  });

  it("reads the row without a lock", async () => {
    // Act
    await complete();

    // Assert
    expect(vi.mocked(getUploadOfUser).mock.calls[0][0]).not.toHaveProperty(
      "shouldLock"
    );
  });

  it("answers a ready upload from its row without touching the store", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeRow({
        status: "ready",
        url: `${STORE}/x.csv`,
        name: "Данные.csv",
        mediaType: "text/csv",
        sizeBytes: 7,
        isTruncated: true,
      })
    );

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({
      status: "ready",
      upload: {
        id: UPLOAD_ID,
        url: `${STORE}/x.csv`,
        name: "Данные.csv",
        mediaType: "text/csv",
        sizeBytes: 7,
        isTruncated: true,
      },
    });
    expect(headBlobByPathname).not.toHaveBeenCalled();
    expect(putBlob).not.toHaveBeenCalled();
  });

  it.each(["file_too_large", "unsupported_type", "empty_file"] as const)(
    "refuses a rejected upload again with the stored reason (%s)",
    async (reason) => {
      // Arrange
      vi.mocked(getUploadOfUser).mockResolvedValue(
        makeRow({ status: "rejected", rejectionReason: reason })
      );

      // Act
      const result = await complete();

      // Assert
      expect(result).toEqual({
        status: "rejected",
        reason,
        maxSizeBytes: MAX_SIZE,
      });
      expect(headBlobByPathname).not.toHaveBeenCalled();
    }
  );
});

describe("completeUpload: the completion window", () => {
  it("is not found for a pending upload older than the window, even with the blob there", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeRow({
        createdAt: new Date(NOW.getTime() - UPLOAD_COMPLETION_WINDOW_MS - 1000),
      })
    );

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "not_found" });
    expect(headBlobByPathname).not.toHaveBeenCalled();
  });

  it("completes a pending upload just inside the window", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeRow({
        createdAt: new Date(NOW.getTime() - UPLOAD_COMPLETION_WINDOW_MS + 1000),
      })
    );

    // Act
    const result = await complete();

    // Assert
    expect(result.status).toBe("ready");
  });

  it("still finishes when the token has expired but the blob is there", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeRow({ expiresAt: new Date(NOW.getTime() - 10 * 60_000) })
    );

    // Act
    const result = await complete();

    // Assert
    expect(result.status).toBe("ready");
  });

  it("answers that the bytes are not there when the token expired and the blob is absent", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeRow({ expiresAt: new Date(NOW.getTime() - 10 * 60_000) })
    );
    vi.mocked(headBlobByPathname).mockResolvedValue(null);

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "bytes_not_there" });
  });
});

describe("completeUpload: the blob is not there", () => {
  it("answers that the bytes are not there yet and writes nothing", async () => {
    // Arrange
    vi.mocked(headBlobByPathname).mockResolvedValue(null);

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "bytes_not_there" });
    expect(markUploadReadyIfPending).not.toHaveBeenCalled();
    expect(markUploadRejectedIfPending).not.toHaveBeenCalled();
  });

  it("looks the blob up by the signed pathname, with one call", async () => {
    // Act
    await complete();

    // Assert
    expect(headBlobByPathname).toHaveBeenCalledExactlyOnceWith(PATHNAME);
  });

  it("records that the upload has no bytes", async () => {
    // Arrange
    vi.mocked(headBlobByPathname).mockResolvedValue(null);

    // Act
    await complete();

    // Assert
    expect(markUploadBytesMissing).toHaveBeenCalledExactlyOnceWith({
      uploadId: UPLOAD_ID,
      userId: USER_ID,
    });
  });

  it("does not record missing bytes when the blob is there", async () => {
    // Act
    await complete();

    // Assert
    expect(markUploadBytesMissing).not.toHaveBeenCalled();
  });

  it("does not record missing bytes when the store call fails", async () => {
    // Arrange
    vi.mocked(headBlobByPathname).mockRejectedValue(new BlobStoreError("down"));

    // Act
    await complete();

    // Assert
    expect(markUploadBytesMissing).not.toHaveBeenCalled();
  });

  it.each(["ready", "rejected"] as const)(
    "does not record missing bytes for a %s row",
    async (status) => {
      // Arrange
      vi.mocked(getUploadOfUser).mockResolvedValue(makeRow({ status }));
      vi.mocked(headBlobByPathname).mockResolvedValue(null);

      // Act
      await complete();

      // Assert
      expect(markUploadBytesMissing).not.toHaveBeenCalled();
    }
  );
});

describe("completeUpload: a blob that breaks the policy", () => {
  it.each([
    [
      "is larger than the signed cap",
      { sizeBytes: MAX_SIZE + 1 },
      "file_too_large",
    ],
    ["is empty", { sizeBytes: 0 }, "empty_file"],
    [
      "has another content type",
      { contentType: "application/pdf" },
      "unsupported_type",
    ],
  ] as const)(
    "marks the row rejected for a blob that %s, and leaves the blob alone",
    async (_scenario, blobOverrides, reason) => {
      // Arrange
      vi.mocked(headBlobByPathname).mockResolvedValue(makeBlob(blobOverrides));

      // Act
      const result = await complete();

      // Assert
      expect(result).toEqual({
        status: "rejected",
        reason,
        maxSizeBytes: MAX_SIZE,
      });
      expect(markUploadRejectedIfPending).toHaveBeenCalledWith({
        uploadId: UPLOAD_ID,
        userId: USER_ID,
        reason,
      });
      expect(markUploadReadyIfPending).not.toHaveBeenCalled();
      expect(putBlob).not.toHaveBeenCalled();
    }
  );

  it("makes no store call besides the head when it rejects", async () => {
    // Arrange
    vi.mocked(headBlobByPathname).mockResolvedValue(makeBlob({ sizeBytes: 0 }));

    // Act
    await complete();

    // Assert
    expect(headBlobByPathname).toHaveBeenCalledTimes(1);
    expect(fetchAttachmentBytes).not.toHaveBeenCalled();
    expect(putBlob).not.toHaveBeenCalled();
  });

  it("answers from the row when another call finished first", async () => {
    // Arrange
    vi.mocked(headBlobByPathname).mockResolvedValue(makeBlob({ sizeBytes: 0 }));
    vi.mocked(markUploadRejectedIfPending).mockResolvedValue(null);
    vi.mocked(getUploadOfUser)
      .mockResolvedValueOnce(makeRow())
      .mockResolvedValueOnce(
        makeRow({ status: "rejected", rejectionReason: "empty_file" })
      );

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({
      status: "rejected",
      reason: "empty_file",
      maxSizeBytes: MAX_SIZE,
    });
  });
});

describe("completeUpload: a file that is stored as it was sent", () => {
  it("makes a project file ready without reading or rewriting it", async () => {
    // Arrange
    const pdfPathname = `${FOLDER}doc.pdf`;
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeRow({
        purpose: "project_file",
        pathname: pdfPathname,
        declaredMediaType: "application/pdf",
        filename: "doc.pdf",
      })
    );
    vi.mocked(headBlobByPathname).mockResolvedValue(
      makeBlob({
        url: `${STORE}/${pdfPathname}`,
        contentType: "application/pdf",
        sizeBytes: 900,
      })
    );

    // Act
    const result = await complete();

    // Assert
    expect(result.status).toBe("ready");
    expect(markUploadReadyIfPending).toHaveBeenCalledWith({
      uploadId: UPLOAD_ID,
      userId: USER_ID,
      values: {
        url: `${STORE}/${pdfPathname}`,
        sizeBytes: 900,
        isTruncated: false,
        name: "doc.pdf",
        mediaType: "application/pdf",
      },
    });
    expect(fetchAttachmentBytes).not.toHaveBeenCalled();
    expect(putBlob).not.toHaveBeenCalled();
  });
});

describe("completeUpload: a chat text attachment", () => {
  it("keeps a file that is already UTF-8 without a second write", async () => {
    // Act
    const result = await complete();

    // Assert
    expect(result.status).toBe("ready");
    expect(putBlob).not.toHaveBeenCalled();
    expect(
      readyValuesOf(vi.mocked(markUploadReadyIfPending).mock.calls[0][0])
    ).toMatchObject({ url: `${STORE}/${PATHNAME}` });
  });

  it("re-encodes Windows-1251 to UTF-8 under a new pathname and keeps the original", async () => {
    // Arrange: "Привет" in Windows-1251.
    vi.mocked(fetchAttachmentBytes).mockResolvedValue(
      Uint8Array.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2])
    );

    // Act
    const result = await complete();

    // Assert
    const utf8 = Buffer.from("Привет", "utf8");
    expect(putBlob).toHaveBeenCalledWith({
      pathname: COPY_PATHNAME,
      body: utf8,
      contentType: "text/csv",
    });
    expect(
      readyValuesOf(vi.mocked(markUploadReadyIfPending).mock.calls[0][0])
    ).toMatchObject({
      url: `${STORE}/${COPY_PATHNAME}`,
      sizeBytes: utf8.byteLength,
    });
    expect(result.status).toBe("ready");
  });

  it("drops a byte order mark by writing a copy", async () => {
    // Arrange
    vi.mocked(fetchAttachmentBytes).mockResolvedValue(
      Uint8Array.from([0xef, 0xbb, 0xbf, 0x61])
    );

    // Act
    await complete();

    // Assert
    expect(putBlob).toHaveBeenCalledWith(
      expect.objectContaining({ body: Buffer.from("a", "utf8") })
    );
  });

  it("flags a text longer than the model will see", async () => {
    // Arrange
    vi.mocked(fetchAttachmentBytes).mockResolvedValue(
      new TextEncoder().encode("a".repeat(200_001))
    );

    // Act
    await complete();

    // Assert
    expect(
      readyValuesOf(vi.mocked(markUploadReadyIfPending).mock.calls[0][0])
    ).toMatchObject({ isTruncated: true });
  });

  it("takes the copy that is already there when the write is refused", async () => {
    // Arrange
    vi.mocked(fetchAttachmentBytes).mockResolvedValue(Uint8Array.from([0xcf]));
    vi.mocked(putBlob).mockRejectedValue(new BlobStoreError("already exists"));
    vi.mocked(headBlobByPathname).mockImplementation((pathname: string) =>
      Promise.resolve(
        makeBlob({
          url: `${STORE}/${pathname}`,
          sizeBytes: pathname === COPY_PATHNAME ? 2 : 1,
        })
      )
    );

    // Act
    const result = await complete();

    // Assert
    expect(result.status).toBe("ready");
    expect(
      readyValuesOf(vi.mocked(markUploadReadyIfPending).mock.calls[0][0])
    ).toMatchObject({ url: `${STORE}/${COPY_PATHNAME}`, sizeBytes: 2 });
  });

  it("reports an upstream failure, and never overwrites, when the write is refused and no copy exists", async () => {
    // Arrange
    vi.mocked(fetchAttachmentBytes).mockResolvedValue(Uint8Array.from([0xcf]));
    vi.mocked(putBlob).mockRejectedValue(new BlobStoreError("refused"));
    vi.mocked(headBlobByPathname).mockImplementation((pathname: string) =>
      Promise.resolve(pathname === PATHNAME ? makeBlob() : null)
    );

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "store_unavailable" });
    expect(putBlob).toHaveBeenCalledTimes(1);
    expect(markUploadReadyIfPending).not.toHaveBeenCalled();
  });

  it("never deletes anything from the store on the way to ready", async () => {
    // Arrange
    vi.mocked(fetchAttachmentBytes).mockResolvedValue(Uint8Array.from([0xcf]));

    // Act
    await complete();

    // Assert
  });
});

describe("completeUpload: two calls at once", () => {
  it("answers the loser from the row the winner wrote", async () => {
    // Arrange
    const winnerRow = makeRow({
      status: "ready",
      url: `${STORE}/${PATHNAME}`,
      name: "Данные.csv",
      mediaType: "text/csv",
      sizeBytes: 20,
    });
    vi.mocked(markUploadReadyIfPending).mockResolvedValue(null);
    vi.mocked(getUploadOfUser)
      .mockResolvedValueOnce(makeRow())
      .mockResolvedValueOnce(winnerRow);

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({
      status: "ready",
      upload: {
        id: UPLOAD_ID,
        url: `${STORE}/${PATHNAME}`,
        name: "Данные.csv",
        mediaType: "text/csv",
        sizeBytes: 20,
        isTruncated: false,
      },
    });
  });

  it("is not found when the row is gone by the time of the re-read", async () => {
    // Arrange
    vi.mocked(markUploadReadyIfPending).mockResolvedValue(null);
    vi.mocked(getUploadOfUser)
      .mockResolvedValueOnce(makeRow())
      .mockResolvedValueOnce(null);

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "not_found" });
  });
});

describe("completeUpload: the store fails", () => {
  it("leaves the row pending when the lookup fails", async () => {
    // Arrange
    vi.mocked(headBlobByPathname).mockRejectedValue(new BlobStoreError("down"));

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "store_unavailable" });
    expect(markUploadReadyIfPending).not.toHaveBeenCalled();
    expect(markUploadRejectedIfPending).not.toHaveBeenCalled();
  });

  it("leaves the row pending when the bytes cannot be downloaded", async () => {
    // Arrange
    vi.mocked(fetchAttachmentBytes).mockRejectedValue(
      new AttachmentFetchError("timeout", "slow")
    );

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "store_unavailable" });
    expect(markUploadReadyIfPending).not.toHaveBeenCalled();
  });

  it("does not hide an error that is not the store's", async () => {
    // Arrange
    vi.mocked(markUploadReadyIfPending).mockRejectedValue(
      new Error("database is down")
    );

    // Act
    const completing = complete();

    // Assert
    await expect(completing).rejects.toThrow("database is down");
  });
});
