import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deleteBlobsByPrefix } from "@/server/integrations/blob/store";
import {
  CLEANUP_TIME_BUDGET_MS,
  cleanupStaleUploads,
} from "@/server/modules/uploads/cleanup-stale-uploads";
import {
  deleteUploadRow,
  listStaleUploadIds,
  lockStaleUpload,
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
  deleteBlobsByPrefix: vi.fn(),
}));
vi.mock("@/server/modules/uploads/queries/stale-uploads", () => ({
  listStaleUploadIds: vi.fn(),
  lockStaleUpload: vi.fn(),
  deleteUploadRow: vi.fn(),
}));

const NOW = new Date("2026-03-10T12:00:00.000Z");
const CUTOFFS = {
  pendingBefore: new Date("2026-03-10T11:00:00.000Z"),
  rejectedBefore: new Date("2026-03-09T12:00:00.000Z"),
};
const USER_ID = "user-1";

const staleRow = (id: string) => ({ id, userId: USER_ID }) as never;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.mocked(lockStaleUpload).mockImplementation(({ uploadId }) =>
    Promise.resolve(staleRow(uploadId))
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("cleanupStaleUploads", () => {
  it("looks for pending uploads older than an hour and rejected ones older than a day", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds).mockResolvedValue([]);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 0, skipped: 0 });
    expect(listStaleUploadIds).toHaveBeenCalledWith(
      { cutoffs: CUTOFFS, limit: 200 },
      expect.anything()
    );
  });

  it("deletes the blobs of the upload's folder, then the row", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds)
      .mockResolvedValueOnce(["up-1"])
      .mockResolvedValue([]);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 1, skipped: 0 });
    expect(lockStaleUpload).toHaveBeenCalledWith(
      { uploadId: "up-1", cutoffs: CUTOFFS },
      transactionHandle
    );
    expect(deleteBlobsByPrefix).toHaveBeenCalledWith(`u/${USER_ID}/up-1/`);
    expect(deleteUploadRow).toHaveBeenCalledWith(
      { uploadId: "up-1" },
      transactionHandle
    );
  });

  it("takes batch after batch until nothing is left", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds)
      .mockResolvedValueOnce(["a", "b"])
      .mockResolvedValueOnce(["c"])
      .mockResolvedValue([]);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 3, skipped: 0 });
    expect(listStaleUploadIds).toHaveBeenCalledTimes(3);
  });

  it("stops taking batches when the time budget is spent", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds).mockResolvedValue(["a"]);
    vi.mocked(deleteBlobsByPrefix).mockImplementation(() => {
      vi.advanceTimersByTime(CLEANUP_TIME_BUDGET_MS);
      return Promise.resolve(1);
    });

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 1, skipped: 0 });
    expect(listStaleUploadIds).toHaveBeenCalledTimes(1);
  });

  it("skips a row that is locked or no longer stale and touches no blob", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds).mockResolvedValue(["up-1"]);
    vi.mocked(lockStaleUpload).mockResolvedValue(null);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 0, skipped: 1 });
    expect(deleteBlobsByPrefix).not.toHaveBeenCalled();
    expect(deleteUploadRow).not.toHaveBeenCalled();
    expect(listStaleUploadIds).toHaveBeenCalledTimes(1);
  });

  it("keeps the row and goes on with the next one when the store fails", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds)
      .mockResolvedValueOnce(["up-1", "up-2"])
      .mockResolvedValue([]);
    vi.mocked(deleteBlobsByPrefix)
      .mockRejectedValueOnce(new Error("store down"))
      .mockResolvedValueOnce(0);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 1, skipped: 1 });
    expect(deleteUploadRow).toHaveBeenCalledTimes(1);
    expect(deleteUploadRow).toHaveBeenCalledWith(
      { uploadId: "up-2" },
      transactionHandle
    );
    expect(console.error).toHaveBeenCalled();
  });

  it("ends the run when a whole batch failed, instead of taking it again", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds).mockResolvedValue(["up-1"]);
    vi.mocked(deleteBlobsByPrefix).mockRejectedValue(new Error("store down"));

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 0, skipped: 1 });
    expect(listStaleUploadIds).toHaveBeenCalledTimes(1);
  });

  it("deletes a row whose blobs are already gone", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds)
      .mockResolvedValueOnce(["up-1"])
      .mockResolvedValue([]);
    vi.mocked(deleteBlobsByPrefix).mockResolvedValue(0);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result.deleted).toBe(1);
  });
});
