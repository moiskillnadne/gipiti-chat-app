import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Upload } from "@/server/db/schema";
import { BlobStoreError } from "@/server/integrations/blob/blob-store-error";
import {
  deleteBlobByUrl,
  deleteBlobsByPrefix,
  findBlobByPathname,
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
  markUploadReady,
  markUploadRejected,
} from "@/server/modules/uploads/queries/update-upload-outcome";

vi.mock("server-only", () => ({}));

const transactionHandle = vi.hoisted(() => ({ name: "transaction" }));

vi.mock("@/server/db/connection", () => ({
  db: {
    transaction: vi.fn(async (work: (tx: unknown) => Promise<unknown>) =>
      work(transactionHandle)
    ),
  },
}));
vi.mock("@/server/integrations/blob/store", () => ({
  findBlobByPathname: vi.fn(),
  putBlob: vi.fn(),
  deleteBlobByUrl: vi.fn(),
  deleteBlobsByPrefix: vi.fn(),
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
  markUploadReady: vi.fn(),
  markUploadRejected: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const UPLOAD_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const FOLDER = `u/${USER_ID}/${UPLOAD_ID}/`;
const PATHNAME = `${FOLDER}data.csv`;
const COPY_PATHNAME = `${FOLDER}normalized/data.csv`;
const STORE = "https://teststore.public.blob.vercel-storage.com";
const MAX_SIZE = 10 * 1024 * 1024;
const LONG_AGO = new Date("2020-01-01T00:00:00.000Z");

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
  expiresAt: new Date(Date.now() + 60_000),
  url: null,
  name: null,
  mediaType: null,
  sizeBytes: null,
  isTruncated: false,
  rejectionReason: null,
  createdAt: new Date(),
  updatedAt: new Date(),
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

const readyRowOf = (row: Upload, values: Record<string, unknown>): Upload =>
  ({ ...row, status: "ready", ...values }) as Upload;

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.mocked(getUploadOfUser).mockResolvedValue(makeRow());
  vi.mocked(findBlobByPathname).mockResolvedValue(makeBlob());
  vi.mocked(fetchAttachmentBytes).mockResolvedValue(
    new TextEncoder().encode("a;b\n1;2")
  );
  vi.mocked(markUploadReady).mockImplementation(async ({ values }) =>
    readyRowOf(makeRow(), values)
  );
  vi.mocked(markUploadRejected).mockResolvedValue(makeRow());
  vi.mocked(putBlob).mockImplementation(async ({ pathname }) => ({
    url: `${STORE}/${pathname}`,
  }));
});

describe("completeUpload: who and what state", () => {
  it("is not found for an unknown upload or another user's, and looks at no blob", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(null);

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "not_found" });
    expect(getUploadOfUser).toHaveBeenCalledWith(
      { uploadId: UPLOAD_ID, userId: USER_ID, shouldLock: true },
      transactionHandle
    );
    expect(findBlobByPathname).not.toHaveBeenCalled();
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
    expect(findBlobByPathname).not.toHaveBeenCalled();
    expect(putBlob).not.toHaveBeenCalled();
  });

  it("refuses a rejected upload again with the stored reason", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeRow({ status: "rejected", rejectionReason: "file_too_large" })
    );

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({
      status: "rejected",
      reason: "file_too_large",
      maxSizeBytes: MAX_SIZE,
    });
    expect(findBlobByPathname).not.toHaveBeenCalled();
  });
});

describe("completeUpload: the blob is not there", () => {
  it("answers that the bytes are not there yet and writes nothing", async () => {
    // Arrange
    vi.mocked(findBlobByPathname).mockResolvedValue(null);

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "bytes_not_there" });
    expect(markUploadReady).not.toHaveBeenCalled();
    expect(markUploadRejected).not.toHaveBeenCalled();
  });

  it("treats a blob stored under a random suffix as not there, never as ready", async () => {
    // Arrange: the integration compares the URL with the one the signed
    // pathname gets and answers null for a suffixed blob.
    vi.mocked(findBlobByPathname).mockResolvedValue(null);

    // Act
    const result = await complete();

    // Assert
    expect(result.status).toBe("bytes_not_there");
    expect(markUploadReady).not.toHaveBeenCalled();
  });

  it("still finishes when the token has expired but the blob is there", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeRow({ expiresAt: LONG_AGO })
    );

    // Act
    const result = await complete();

    // Assert
    expect(result.status).toBe("ready");
  });

  it("answers that the bytes are not there when the token expired and the blob is absent", async () => {
    // Arrange
    vi.mocked(getUploadOfUser).mockResolvedValue(
      makeRow({ expiresAt: LONG_AGO })
    );
    vi.mocked(findBlobByPathname).mockResolvedValue(null);

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "bytes_not_there" });
  });
});

describe("completeUpload: a blob that breaks the policy", () => {
  it.each([
    [
      "is larger than the signed cap",
      { sizeBytes: MAX_SIZE + 1 },
      "file_too_large",
    ],
    [
      "has another content type",
      { contentType: "application/pdf" },
      "unsupported_type",
    ],
    ["is empty", { sizeBytes: 0 }, "unsupported_type"],
  ] as const)(
    "deletes the folder and rejects a blob that %s",
    async (_scenario, blobOverrides, reason) => {
      // Arrange
      vi.mocked(findBlobByPathname).mockResolvedValue(makeBlob(blobOverrides));

      // Act
      const result = await complete();

      // Assert
      expect(result).toEqual({
        status: "rejected",
        reason,
        maxSizeBytes: MAX_SIZE,
      });
      expect(deleteBlobsByPrefix).toHaveBeenCalledWith(FOLDER);
      expect(markUploadRejected).toHaveBeenCalledWith(
        { uploadId: UPLOAD_ID, reason },
        transactionHandle
      );
      expect(markUploadReady).not.toHaveBeenCalled();
    }
  );

  it("keeps the row pending when the blob cannot be deleted", async () => {
    // Arrange
    vi.mocked(findBlobByPathname).mockResolvedValue(
      makeBlob({ sizeBytes: MAX_SIZE + 1 })
    );
    vi.mocked(deleteBlobsByPrefix).mockRejectedValue(
      new BlobStoreError("down")
    );

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "store_unavailable" });
    expect(markUploadRejected).not.toHaveBeenCalled();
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
    vi.mocked(findBlobByPathname).mockResolvedValue(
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
    expect(markUploadReady).toHaveBeenCalledWith(
      {
        uploadId: UPLOAD_ID,
        values: {
          url: `${STORE}/${pdfPathname}`,
          sizeBytes: 900,
          isTruncated: false,
          name: "doc.pdf",
          mediaType: "application/pdf",
        },
      },
      transactionHandle
    );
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
    expect(deleteBlobByUrl).not.toHaveBeenCalled();
    expect(markUploadReady).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({ url: `${STORE}/${PATHNAME}` }),
      }),
      transactionHandle
    );
  });

  it("re-encodes Windows-1251 to UTF-8 under a new pathname and deletes the original", async () => {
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
    expect(deleteBlobByUrl).toHaveBeenCalledWith(`${STORE}/${PATHNAME}`);
    expect(markUploadReady).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({
          url: `${STORE}/${COPY_PATHNAME}`,
          sizeBytes: utf8.byteLength,
        }),
      }),
      transactionHandle
    );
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
    expect(markUploadReady).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({ isTruncated: true }),
      }),
      transactionHandle
    );
  });

  it("uses the copy that an interrupted call already wrote", async () => {
    // Arrange
    vi.mocked(findBlobByPathname).mockImplementation(async (pathname) =>
      pathname === COPY_PATHNAME
        ? makeBlob({ url: `${STORE}/${COPY_PATHNAME}`, sizeBytes: 5 })
        : null
    );

    // Act
    const result = await complete();

    // Assert
    expect(result.status).toBe("ready");
    expect(putBlob).not.toHaveBeenCalled();
    expect(markUploadReady).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({ url: `${STORE}/${COPY_PATHNAME}` }),
      }),
      transactionHandle
    );
  });

  it("takes the copy another call wrote when the write is refused", async () => {
    // Arrange
    vi.mocked(fetchAttachmentBytes).mockResolvedValue(Uint8Array.from([0xcf]));
    vi.mocked(putBlob).mockRejectedValue(new BlobStoreError("already exists"));
    vi.mocked(findBlobByPathname).mockImplementation(async (pathname) =>
      makeBlob({
        url: `${STORE}/${pathname}`,
        sizeBytes: pathname === COPY_PATHNAME ? 2 : 1,
      })
    );

    // Act
    const result = await complete();

    // Assert
    expect(result.status).toBe("ready");
    expect(markUploadReady).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({
          url: `${STORE}/${COPY_PATHNAME}`,
          sizeBytes: 2,
        }),
      }),
      transactionHandle
    );
  });

  it("reports an upstream failure, and never overwrites, when the write is refused and no copy exists", async () => {
    // Arrange
    vi.mocked(fetchAttachmentBytes).mockResolvedValue(Uint8Array.from([0xcf]));
    vi.mocked(putBlob).mockRejectedValue(new BlobStoreError("refused"));
    vi.mocked(findBlobByPathname).mockImplementation(async (pathname) =>
      pathname === PATHNAME ? makeBlob() : null
    );

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "store_unavailable" });
    expect(putBlob).toHaveBeenCalledTimes(1);
    expect(deleteBlobByUrl).not.toHaveBeenCalled();
    expect(markUploadReady).not.toHaveBeenCalled();
  });
});

describe("completeUpload: the store fails", () => {
  it("leaves the row pending when the lookup fails", async () => {
    // Arrange
    vi.mocked(findBlobByPathname).mockRejectedValue(new BlobStoreError("down"));

    // Act
    const result = await complete();

    // Assert
    expect(result).toEqual({ status: "store_unavailable" });
    expect(markUploadReady).not.toHaveBeenCalled();
    expect(markUploadRejected).not.toHaveBeenCalled();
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
    expect(markUploadReady).not.toHaveBeenCalled();
  });

  it("does not hide an error that is not the store's", async () => {
    // Arrange
    vi.mocked(markUploadReady).mockRejectedValue(new Error("database is down"));

    // Act
    const completing = complete();

    // Assert
    await expect(completing).rejects.toThrow("database is down");
  });
});
