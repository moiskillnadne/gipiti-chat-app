import { describe, expect, it, vi } from "vitest";

import type { DatabaseExecutor } from "@/server/db/connection";
import { findOrphanBlobs } from "@/server/modules/uploads/find-orphan-blobs";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));

const STORE_HOST = "abc123.public.blob.vercel-storage.com";
const NOW = new Date("2027-03-01T00:00:00Z");
const LONG_AGO = new Date("2027-01-01T00:00:00Z");

/** A database that refers to no file. */
const emptyDatabase = {
  execute: vi.fn().mockResolvedValue([]),
  select: () => ({ from: () => Promise.resolve([]) }),
} as unknown as DatabaseExecutor;

const blobAt = (pathname: string) => ({
  url: `https://${STORE_HOST}/${pathname}`,
  size: 100,
  uploadedAt: LONG_AGO,
});

describe("findOrphanBlobs", () => {
  it("leaves the Android app's releases out, though nothing refers to them", async () => {
    // Arrange
    const release = blobAt("app-releases/android/1.0.0-1/gipiti-1.0.0.apk");
    const leftover = blobAt("u/1/2/old.png");

    // Act
    const report = await findOrphanBlobs({
      database: emptyDatabase,
      storeHost: STORE_HOST,
      listPage: () => Promise.resolve({ blobs: [release, leftover] }),
      now: NOW,
    });

    // Assert
    expect(report.orphans).toEqual([leftover]);
    expect(report).toMatchObject({ scannedCount: 1, scannedBytes: 100 });
  });
});
