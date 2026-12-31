import { beforeEach, describe, expect, it, vi } from "vitest";

import { removeImageMetadata } from "@/client/shared/images/metadata/remove-image-metadata";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/attachment-limits";
import { clientLog } from "@/lib/client-logger";

import {
  findPersonalStrings,
  makePicture,
  readFixture,
  withPersonalData,
} from "./helpers";

vi.mock("@/lib/client-logger", () => ({ clientLog: { error: vi.fn() } }));

const toFile = (
  bytes: Uint8Array,
  name = "IMG_1.jpg",
  type = "image/jpeg"
): File => new File([new Uint8Array(bytes)], name, { type, lastModified: 42 });

const readBytes = async (file: File): Promise<Buffer> =>
  Buffer.from(await file.arrayBuffer());

beforeEach(() => {
  vi.clearAllMocks();
});

describe("removeImageMetadata", () => {
  it.each(["jpeg", "webp"] as const)(
    "tells a %s named .png by its first bytes",
    async (format) => {
      // Arrange
      const bytes = await withPersonalData(makePicture())
        .toFormat(format)
        .toBuffer();

      // Act
      const result = await removeImageMetadata(
        toFile(bytes, "shot.png", "image/png")
      );

      // Assert
      expect(findPersonalStrings(bytes)).not.toEqual([]);
      expect(findPersonalStrings(await readBytes(result))).toEqual([]);
      expect(result).toMatchObject({ name: "shot.png", type: "image/png" });
    }
  );

  it.each([
    ["a PDF", Buffer.from("%PDF-1.7 Moscow")],
    ["an empty file", Buffer.alloc(0)],
    ["a GIF", Buffer.from("GIF89a hello")],
    ["another RIFF file", Buffer.from("RIFF\x04\0\0\0WAVE")],
  ])("returns %s as the same object", async (_case, bytes) => {
    // Arrange
    const file = toFile(bytes);

    // Act
    const result = await removeImageMetadata(file);

    // Assert
    expect(result).toBe(file);
  });

  it.each(["jpeg", "png", "webp"] as const)(
    "returns a %s with nothing to remove as the same object",
    async (format) => {
      // Arrange
      const file = toFile(await makePicture().toFormat(format).toBuffer());

      // Act
      const result = await removeImageMetadata(file);

      // Assert
      expect(result).toBe(file);
    }
  );

  it("does not read a file far over the upload limit", async () => {
    // Arrange
    const file = toFile(readFixture("gps-rotated.jpg"));
    Object.defineProperty(file, "size", {
      value: 5 * MAX_ATTACHMENT_BYTES + 1,
    });
    const read = vi.spyOn(file, "arrayBuffer");

    // Act
    const result = await removeImageMetadata(file);

    // Assert
    expect(result).toBe(file);
    expect(read).not.toHaveBeenCalled();
  });

  it("rejects a recognised picture it cannot read, and logs without its name", async () => {
    // Arrange
    const file = toFile(readFixture("gps-rotated.jpg"), "secret-name.jpg");
    vi.spyOn(file, "arrayBuffer").mockRejectedValue(
      new DOMException("gone", "NotReadableError")
    );

    // Act
    const result = removeImageMetadata(file);

    // Assert
    await expect(result).rejects.toMatchObject({ name: "NotReadableError" });
    expect(vi.mocked(clientLog.error).mock.calls).toEqual([
      [
        "Image metadata removal failed",
        {
          format: "jpeg",
          sizeBytes: file.size,
          errorName: "NotReadableError",
        },
      ],
    ]);
  });

  it("returns a file whose first bytes cannot be read", async () => {
    // Arrange
    const file = toFile(readFixture("gps-rotated.jpg"));
    vi.spyOn(file, "slice").mockImplementation(() => {
      throw new DOMException("gone", "NotReadableError");
    });

    // Act
    const result = await removeImageMetadata(file);

    // Assert
    expect(result).toBe(file);
    expect(vi.mocked(clientLog.error).mock.calls[0][1]).toMatchObject({
      format: "unknown",
    });
  });
});
