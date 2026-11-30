import { BlobNotFoundError, del, head, list } from "@vercel/blob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BlobStoreError } from "../blob-store-error";
import { deleteBlobsByPrefix, findBlobByPathname, putBlob } from "../store";

vi.mock("@vercel/blob", async () => {
  const actual =
    await vi.importActual<typeof import("@vercel/blob")>("@vercel/blob");

  return {
    ...actual,
    list: vi.fn(),
    head: vi.fn(),
    del: vi.fn(),
    put: vi.fn(),
  };
});

const PATHNAME = "u/user/upload/file.pdf";
const EXPECTED_URL = `https://teststore.public.blob.vercel-storage.com/${PATHNAME}`;

const listed = (url: string) => ({
  blobs: [{ url, pathname: PATHNAME, size: 5 }],
});

beforeEach(() => {
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_teststore_secret");
  vi.mocked(head).mockResolvedValue({
    url: EXPECTED_URL,
    size: 5,
    contentType: "application/pdf",
  } as never);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("findBlobByPathname", () => {
  it("finds the blob whose URL is the one the pathname gets", async () => {
    // Arrange
    vi.mocked(list).mockResolvedValue(listed(EXPECTED_URL) as never);

    // Act
    const blob = await findBlobByPathname(PATHNAME);

    // Assert
    expect(blob).toEqual({
      url: EXPECTED_URL,
      pathname: PATHNAME,
      sizeBytes: 5,
      contentType: "application/pdf",
    });
  });

  it("does not count a blob whose URL carries a random suffix, though its pathname matches", async () => {
    // Arrange
    const suffixedUrl =
      "https://teststore.public.blob.vercel-storage.com/u/user/upload/file-Ab12Cd.pdf";
    vi.mocked(list).mockResolvedValue(listed(suffixedUrl) as never);

    // Act
    const blob = await findBlobByPathname(PATHNAME);

    // Assert
    expect(blob).toBeNull();
    expect(head).not.toHaveBeenCalled();
  });

  it("is null when the store has nothing under the pathname", async () => {
    // Arrange
    vi.mocked(list).mockResolvedValue({ blobs: [] } as never);

    // Act / Assert
    await expect(findBlobByPathname(PATHNAME)).resolves.toBeNull();
  });

  it("is null when the blob disappears between the list and the head", async () => {
    // Arrange
    vi.mocked(list).mockResolvedValue(listed(EXPECTED_URL) as never);
    vi.mocked(head).mockRejectedValue(new BlobNotFoundError());

    // Act / Assert
    await expect(findBlobByPathname(PATHNAME)).resolves.toBeNull();
  });

  it("wraps a failure of the store in a BlobStoreError", async () => {
    // Arrange
    vi.mocked(list).mockRejectedValue(new Error("503"));

    // Act
    const finding = findBlobByPathname(PATHNAME);

    // Assert
    await expect(finding).rejects.toBeInstanceOf(BlobStoreError);
  });

  it("bounds the call in time, retries included", async () => {
    // Arrange
    vi.mocked(list).mockResolvedValue({ blobs: [] } as never);

    // Act
    await findBlobByPathname(PATHNAME);

    // Assert
    expect(vi.mocked(list).mock.calls[0][0]).toMatchObject({
      abortSignal: expect.any(AbortSignal),
    });
  });
});

describe("deleteBlobsByPrefix", () => {
  it("deletes what is under the prefix in one call", async () => {
    // Arrange
    vi.mocked(list).mockResolvedValue({
      blobs: [{ url: "https://a" }, { url: "https://b" }],
    } as never);

    // Act
    const count = await deleteBlobsByPrefix("u/user/upload/");

    // Assert
    expect(count).toBe(2);
    expect(vi.mocked(del).mock.calls[0][0]).toEqual(["https://a", "https://b"]);
  });

  it("is not an error when nothing is there", async () => {
    // Arrange
    vi.mocked(list).mockResolvedValue({ blobs: [] } as never);

    // Act
    const count = await deleteBlobsByPrefix("u/user/upload/");

    // Assert
    expect(count).toBe(0);
    expect(del).not.toHaveBeenCalled();
  });
});

describe("putBlob", () => {
  it("never asks for a random suffix", async () => {
    // Arrange
    const { put } = await import("@vercel/blob");
    vi.mocked(put).mockResolvedValue({ url: EXPECTED_URL } as never);

    // Act
    await putBlob({
      pathname: PATHNAME,
      body: Buffer.from("x"),
      contentType: "text/csv",
    });

    // Assert
    expect(vi.mocked(put).mock.calls[0][2]).toMatchObject({
      access: "public",
      addRandomSuffix: false,
      contentType: "text/csv",
    });
  });
});
