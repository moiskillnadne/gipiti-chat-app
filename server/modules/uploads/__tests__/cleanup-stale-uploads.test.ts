import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deleteBlobsByUrls } from "@/server/integrations/blob/store";
import {
  CLEANUP_TIME_BUDGET_MS,
  cleanupStaleUploads,
} from "@/server/modules/uploads/cleanup-stale-uploads";
import {
  deleteUploadRows,
  lockStaleUploads,
} from "@/server/modules/uploads/queries/stale-uploads";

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
  deleteBlobsByUrls: vi.fn(),
}));
vi.mock("@/server/modules/uploads/queries/stale-uploads", () => ({
  lockStaleUploads: vi.fn(),
  deleteUploadRows: vi.fn(),
}));

const NOW = new Date("2026-03-10T12:00:00.000Z");
const CUTOFFS = {
  pendingBefore: new Date("2026-03-10T11:00:00.000Z"),
  rejectedBefore: new Date("2026-03-09T12:00:00.000Z"),
};
const STORE = "https://teststore.public.blob.vercel-storage.com";

const staleRow = (id: string) =>
  ({ id, userId: "user-1", pathname: `u/user-1/${id}/${id}.csv` }) as never;

const urlsOf = (id: string): string[] => [
  `${STORE}/u/user-1/${id}/${id}.csv`,
  `${STORE}/u/user-1/${id}/normalized/${id}.csv`,
];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.resetAllMocks();
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_teststore_secret");
  vi.spyOn(console, "error").mockReturnValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("cleanupStaleUploads", () => {
  it("looks for pending uploads older than an hour and rejected ones older than a day", async () => {
    // Arrange
    vi.mocked(lockStaleUploads).mockResolvedValue([]);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 0, skipped: 0 });
    expect(lockStaleUploads).toHaveBeenCalledWith(
      { cutoffs: CUTOFFS, limit: 200 },
      transactionHandle
    );
  });

  it("deletes the two known blobs of every row of a batch in one call, then the rows", async () => {
    // Arrange
    vi.mocked(lockStaleUploads)
      .mockResolvedValueOnce([staleRow("a"), staleRow("b")])
      .mockResolvedValue([]);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 2, skipped: 0 });
    expect(deleteBlobsByUrls).toHaveBeenCalledExactlyOnceWith([
      ...urlsOf("a"),
      ...urlsOf("b"),
    ]);
    expect(deleteUploadRows).toHaveBeenCalledExactlyOnceWith(
      { uploadIds: ["a", "b"] },
      transactionHandle
    );
  });

  it("deletes the blobs before the rows", async () => {
    // Arrange
    vi.mocked(lockStaleUploads)
      .mockResolvedValueOnce([staleRow("a")])
      .mockResolvedValue([]);
    const order: string[] = [];
    vi.mocked(deleteBlobsByUrls).mockImplementation(() => {
      order.push("blobs");
      return Promise.resolve();
    });
    vi.mocked(deleteUploadRows).mockImplementation(() => {
      order.push("rows");
      return Promise.resolve();
    });

    // Act
    await cleanupStaleUploads(NOW);

    // Assert
    expect(order).toEqual(["blobs", "rows"]);
  });

  it("takes batch after batch until one is empty", async () => {
    // Arrange
    vi.mocked(lockStaleUploads)
      .mockResolvedValueOnce([staleRow("a"), staleRow("b")])
      .mockResolvedValueOnce([staleRow("c")])
      .mockResolvedValue([]);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 3, skipped: 0 });
    expect(lockStaleUploads).toHaveBeenCalledTimes(3);
  });

  it("starts no new batch once the time budget is spent", async () => {
    // Arrange
    vi.mocked(lockStaleUploads).mockResolvedValue([staleRow("a")]);
    vi.mocked(deleteBlobsByUrls).mockImplementation(() => {
      vi.advanceTimersByTime(CLEANUP_TIME_BUDGET_MS);
      return Promise.resolve();
    });

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 1, skipped: 0 });
    expect(lockStaleUploads).toHaveBeenCalledTimes(1);
  });

  it("rolls the batch back, logs and ends the run when the store fails", async () => {
    // Arrange
    vi.mocked(lockStaleUploads).mockResolvedValue([
      staleRow("a"),
      staleRow("b"),
    ]);
    vi.mocked(deleteBlobsByUrls).mockRejectedValue(new Error("store down"));

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 0, skipped: 2 });
    expect(deleteUploadRows).not.toHaveBeenCalled();
    expect(lockStaleUploads).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalled();
  });

  it("keeps what earlier batches deleted when a later batch fails", async () => {
    // Arrange
    vi.mocked(lockStaleUploads)
      .mockResolvedValueOnce([staleRow("a")])
      .mockResolvedValueOnce([staleRow("b")]);
    vi.mocked(deleteBlobsByUrls)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("store down"));

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 1, skipped: 1 });
  });
});
