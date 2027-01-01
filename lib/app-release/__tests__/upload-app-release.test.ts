import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BlobNotFoundError, head, put } from "@vercel/blob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { uploadAppRelease } from "@/scripts/upload-app-release";

vi.mock("@vercel/blob", () => ({
  BlobNotFoundError: class extends Error {},
  head: vi.fn(),
  put: vi.fn(),
}));

const CONTENT = "not really an apk";
const NAME = "gipiti-1.2.0.apk";
let folder = "";

const writeManifest = async (
  file: Record<string, unknown> = {},
  channel = "site"
): Promise<void> => {
  const manifest = {
    version: "1.2.0",
    code: 7,
    channel,
    files: [
      {
        name: NAME,
        abi: "arm64-v8a",
        bytes: CONTENT.length,
        sha256: createHash("sha256").update(CONTENT).digest("hex"),
        minSdk: 24,
        ...file,
      },
    ],
  };
  await writeFile(join(folder, "release.json"), JSON.stringify(manifest));
};

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_ABC123_secret");
  vi.mocked(head).mockRejectedValue(new BlobNotFoundError());
  folder = await mkdtemp(join(tmpdir(), "app-release-"));
  await writeFile(join(folder, NAME), CONTENT);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(folder, { recursive: true, force: true });
});

describe("uploadAppRelease", () => {
  it("uploads the file under its version, with no suffix, and gives the release", async () => {
    await writeManifest();

    const release = await uploadAppRelease(
      folder,
      new Date("2027-01-11T22:00:00Z")
    );

    expect(put).toHaveBeenCalledWith(
      `app-releases/android/1.2.0-7/${NAME}`,
      expect.anything(),
      {
        access: "public",
        addRandomSuffix: false,
        contentType: "application/vnd.android.package-archive",
        multipart: true,
      }
    );
    // Moscow is already at the next day.
    expect(release).toMatchObject({ date: "2027-01-12", notes: [] });
  });

  it.each([
    ["size", { bytes: 1 }],
    ["checksum", { sha256: "0".repeat(64) }],
  ])("uploads nothing when the %s differs", async (_name, file) => {
    await writeManifest(file);

    await expect(uploadAppRelease(folder)).rejects.toThrow(NAME);
    expect(put).not.toHaveBeenCalled();
  });

  it("takes no build of another channel", async () => {
    await writeManifest({}, "check");

    await expect(uploadAppRelease(folder)).rejects.toThrow("channel");
    expect(put).not.toHaveBeenCalled();
  });

  it("never overwrites a file of the store", async () => {
    await writeManifest();
    vi.mocked(head).mockResolvedValue({} as Awaited<ReturnType<typeof head>>);

    await expect(uploadAppRelease(folder)).rejects.toThrow(
      "already in the store"
    );
    expect(put).not.toHaveBeenCalled();
  });
});
