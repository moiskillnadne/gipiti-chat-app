import { BlobNotFoundError, del, head, list } from "@vercel/blob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BlobStoreError } from "../blob-store-error";
import {
  deleteBlobsByUrls,
  headBlobByPathname,
  putBlob,
  STORE_HEAD_TIMEOUT_MS,
  STORE_WRITE_TIMEOUT_MS,
} from "../store";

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

describe("headBlobByPathname", () => {
  it("heads the public URL the pathname gets, with one call, and never lists", async () => {
    // Act
    const blob = await headBlobByPathname(PATHNAME);

    // Assert
    expect(blob).toEqual({
      url: EXPECTED_URL,
      pathname: PATHNAME,
      sizeBytes: 5,
      contentType: "application/pdf",
    });
    expect(head).toHaveBeenCalledTimes(1);
    expect(vi.mocked(head).mock.calls[0][0]).toBe(EXPECTED_URL);
    expect(list).not.toHaveBeenCalled();
  });

  it("is null for a pathname with no blob, which is also what a suffixed blob looks like", async () => {
    // Arrange: a blob stored under a random suffix has another URL, so the
    // head of the URL this pathname gets does not find it.
    vi.mocked(head).mockRejectedValue(new BlobNotFoundError());

    // Act / Assert
    await expect(headBlobByPathname(PATHNAME)).resolves.toBeNull();
  });

  it("does not use the pathname the store reports", async () => {
    // Arrange
    vi.mocked(head).mockResolvedValue({
      url: EXPECTED_URL,
      pathname: "something/else.pdf",
      size: 5,
      contentType: "application/pdf",
    } as never);

    // Act
    const blob = await headBlobByPathname(PATHNAME);

    // Assert
    expect(blob?.pathname).toBe(PATHNAME);
  });

  it("wraps a failure of the store in a BlobStoreError", async () => {
    // Arrange
    vi.mocked(head).mockRejectedValue(new Error("503"));

    // Act
    const finding = headBlobByPathname(PATHNAME);

    // Assert
    await expect(finding).rejects.toBeInstanceOf(BlobStoreError);
  });

  it("bounds the call to 5 seconds, retries included", async () => {
    // Act
    await headBlobByPathname(PATHNAME);

    // Assert
    expect(vi.mocked(head).mock.calls[0][1]).toMatchObject({
      abortSignal: expect.any(AbortSignal),
    });
    expect(STORE_HEAD_TIMEOUT_MS).toBe(5000);
  });
});

describe("deleteBlobsByUrls", () => {
  it("deletes up to 100 URLs in one call", async () => {
    // Arrange
    const urls = Array.from(
      { length: 100 },
      (_unused, index) => `https://u/${index}`
    );

    // Act
    await deleteBlobsByUrls(urls);

    // Assert
    expect(del).toHaveBeenCalledTimes(1);
    expect(vi.mocked(del).mock.calls[0][0]).toEqual(urls);
  });

  it("splits more than 100 URLs into chunks of at most 100", async () => {
    // Arrange
    const urls = Array.from(
      { length: 250 },
      (_unused, index) => `https://u/${index}`
    );

    // Act
    await deleteBlobsByUrls(urls);

    // Assert
    const chunkSizes = vi
      .mocked(del)
      .mock.calls.map(([chunk]) => (chunk as string[]).length);
    expect(chunkSizes).toEqual([100, 100, 50]);
  });

  it("makes no call for no URLs", async () => {
    // Act
    await deleteBlobsByUrls([]);

    // Assert
    expect(del).not.toHaveBeenCalled();
  });

  it("bounds every call in time and wraps a failure", async () => {
    // Arrange
    vi.mocked(del).mockRejectedValue(new Error("503"));

    // Act
    const deleting = deleteBlobsByUrls(["https://u/1"]);

    // Assert
    await expect(deleting).rejects.toBeInstanceOf(BlobStoreError);
    expect(vi.mocked(del).mock.calls[0][1]).toMatchObject({
      abortSignal: expect.any(AbortSignal),
    });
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
      abortSignal: expect.any(AbortSignal),
    });
    expect(STORE_WRITE_TIMEOUT_MS).toBe(20_000);
  });
});
