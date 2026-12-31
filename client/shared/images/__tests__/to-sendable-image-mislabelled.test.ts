import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isUnconvertedImage,
  toSendableImage,
} from "@/client/shared/images/to-sendable-image";

vi.mock("@/lib/client-logger", () => ({ clientLog: { error: vi.fn() } }));

const toBytes = (text: string): number[] =>
  [...text].map((character) => character.charCodeAt(0));

/** An ISO-BMFF `ftyp` box: the major brand, then the compatible ones. */
const ftyp = (major: string, ...compatible: string[]): number[] => [
  ...[0, 0, 0, 16 + compatible.length * 4],
  ...toBytes(`ftyp${major}`),
  ...[0, 0, 0, 0],
  ...toBytes(compatible.join("")),
];

const CAMERA_FILES: [string, number[], string][] = [
  ["HEIC", ftyp("heic", "mif1", "heic"), "image/heic"],
  ["HEIF", ftyp("mif1"), "image/heif"],
  ["HEIC under mif1", ftyp("mif1", "heic"), "image/heic"],
  ["AVIF", ftyp("avif", "mif1", "miaf"), "image/avif"],
  ["little-endian TIFF", [...toBytes("II*"), 0], "image/tiff"],
  ["big-endian TIFF", [...toBytes("MM"), 0, 42], "image/tiff"],
];

const LABELS: [string, string][] = [
  ["photo.jpg", "image/jpeg"],
  ["photo.png", "image/png"],
  ["photo.jpg", ""],
];

const SIZES = [1000, 1_600_000];

const CASES = CAMERA_FILES.flatMap(([format, header, realType]) =>
  LABELS.flatMap(([name, type]) =>
    SIZES.map((size) => ({ format, header, realType, name, type, size }))
  )
);

const makeFile = (
  header: number[],
  name: string,
  type: string,
  size = 1000
): File => {
  const bytes = new Uint8Array(size);
  bytes.set(header);

  return new File([bytes], name, { type, lastModified: 42 });
};

const decode = vi.fn();

const stubCanvas = (): void => {
  const context = {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 255]) }),
  };
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => context,
      toBlob: (callback: (blob: Blob) => void, type: string) =>
        callback(new Blob([new Uint8Array(4)], { type })),
    }),
  });
};

beforeEach(() => {
  decode.mockReset().mockResolvedValue({ width: 4, height: 3, close: vi.fn() });
  vi.stubGlobal("createImageBitmap", decode);
  stubCanvas();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("toSendableImage with a camera format under another name", () => {
  it.each(CASES)(
    "converts a $format named $name of type '$type', $size bytes",
    async ({ header, realType, name, type, size }) => {
      // Act
      const result = await toSendableImage(makeFile(header, name, type, size));

      // Assert
      expect(result).toMatchObject({
        name: "photo.jpg",
        type: "image/jpeg",
        size: 4,
      });
      expect(decode.mock.calls[0][0].type).toBe(realType);
    }
  );

  it.each(CASES)(
    "sends a $format named $name of type '$type', $size bytes, as what it is when it cannot be decoded",
    async ({ header, realType, name, type, size }) => {
      // Arrange
      decode.mockRejectedValue(new Error("no decoder"));
      const file = makeFile(header, name, type, size);

      // Act
      const result = await toSendableImage(file);

      // Assert
      expect(result).toMatchObject({
        name,
        type: realType,
        size,
        lastModified: 42,
      });
      expect(isUnconvertedImage(result)).toBe(true);
    }
  );

  it.each([
    ["scan.pdf", "application/pdf", toBytes("%PDF-1.7")],
    ["notes.txt", "text/plain", toBytes("II is a numeral")],
    ["clip.mp4", "video/mp4", ftyp("isom", "isom", "mp41")],
  ])("leaves %s alone", async (name, type, header) => {
    // Arrange
    const file = makeFile(header, name, type);

    // Act
    const result = await toSendableImage(file);

    // Assert
    expect(result).toBe(file);
    expect(decode).not.toHaveBeenCalled();
  });

  it("sends a file whose first bytes cannot be read as before", async () => {
    // Arrange
    const file = makeFile(ftyp("heic"), "photo.jpg", "image/jpeg");
    vi.spyOn(file, "slice").mockImplementation(() => {
      throw new DOMException("gone", "NotReadableError");
    });

    // Act
    const result = await toSendableImage(file);

    // Assert
    expect(result).toBe(file);
  });

  it("does not hold back the next file while a header is stuck", async () => {
    // Arrange
    const stuck = makeFile(ftyp("heic"), "cloud.jpg", "image/jpeg");
    const header = stuck.slice(0, 256);
    vi.spyOn(header, "arrayBuffer").mockReturnValue(
      new Promise<ArrayBuffer>(() => {
        // Left pending.
      })
    );
    vi.spyOn(stuck, "slice").mockReturnValue(header);
    toSendableImage(stuck);

    // Act
    const next = await toSendableImage(
      makeFile(ftyp("avif"), "next.jpg", "image/jpeg")
    );

    // Assert
    expect(next.type).toBe("image/jpeg");
    expect(decode).toHaveBeenCalledTimes(1);
  });
});

describe("toSendableImage when the metadata cannot be removed", () => {
  it("rejects rather than sending the original", async () => {
    // Arrange
    const file = makeFile([0xff, 0xd8, 0xff], "photo.jpg", "image/jpeg");
    vi.spyOn(file, "arrayBuffer").mockRejectedValue(new RangeError("memory"));

    // Act
    const result = toSendableImage(file);

    // Assert
    await expect(result).rejects.toThrow("memory");
  });
});
