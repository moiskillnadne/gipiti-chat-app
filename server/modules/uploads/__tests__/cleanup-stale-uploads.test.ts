import { beforeEach, describe, expect, it, vi } from "vitest";

import { deleteBlobsByPrefix } from "@/server/integrations/blob/store";
import { cleanupStaleUploads } from "@/server/modules/uploads/cleanup-stale-uploads";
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
const A_DAY_BEFORE = new Date("2026-03-09T12:00:00.000Z");
const USER_ID = "user-1";

const staleRow = (id: string) => ({ id, userId: USER_ID }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
});

describe("cleanupStaleUploads", () => {
  it("looks for unfinished uploads older than a day", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds).mockResolvedValue([]);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 0, skipped: 0 });
    expect(listStaleUploadIds).toHaveBeenCalledWith(
      { cutoff: A_DAY_BEFORE, limit: 200 },
      expect.anything()
    );
  });

  it("deletes the blobs of the upload's folder, then the row", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds).mockResolvedValue(["up-1"]);
    vi.mocked(lockStaleUpload).mockResolvedValue(staleRow("up-1"));

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result).toEqual({ deleted: 1, skipped: 0 });
    expect(lockStaleUpload).toHaveBeenCalledWith(
      { uploadId: "up-1", cutoff: A_DAY_BEFORE },
      transactionHandle
    );
    expect(deleteBlobsByPrefix).toHaveBeenCalledWith(`u/${USER_ID}/up-1/`);
    expect(deleteUploadRow).toHaveBeenCalledWith(
      { uploadId: "up-1" },
      transactionHandle
    );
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
  });

  it("keeps the row and goes on with the next one when the store fails", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds).mockResolvedValue(["up-1", "up-2"]);
    vi.mocked(lockStaleUpload).mockImplementation(async ({ uploadId }) =>
      staleRow(uploadId)
    );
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

  it("deletes a row whose blobs are already gone", async () => {
    // Arrange
    vi.mocked(listStaleUploadIds).mockResolvedValue(["up-1"]);
    vi.mocked(lockStaleUpload).mockResolvedValue(staleRow("up-1"));
    vi.mocked(deleteBlobsByPrefix).mockResolvedValue(0);

    // Act
    const result = await cleanupStaleUploads(NOW);

    // Assert
    expect(result.deleted).toBe(1);
  });
});
