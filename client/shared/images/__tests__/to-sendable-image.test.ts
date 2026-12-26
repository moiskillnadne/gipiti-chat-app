import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isUnconvertedImage,
  toSendableImage,
} from "@/client/shared/images/to-sendable-image";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/attachment-limits";
import { clientLog } from "@/lib/client-logger";

vi.mock("@/lib/client-logger", () => ({ clientLog: { error: vi.fn() } }));

type FakeCanvasOptions = {
  alpha?: number;
  pngSizeBytes?: number;
  /** What the browser writes instead of the asked type. */
  writtenType?: string;
  jpegSizeBytes?: number;
};

type Encoded = {
  type: string;
  width: number;
  height: number;
  isWhiteBackground: boolean;
  quality: number;
};

const encoded: Encoded[] = [];
const canvases: Array<{ width: number; height: number }> = [];

const stubCanvas = ({
  alpha = 255,
  pngSizeBytes = 8,
  writtenType,
  jpegSizeBytes = 4,
}: FakeCanvasOptions = {}): void => {
  const createElement = () => {
    const operations: string[] = [];
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => {
        const context = {
          fillStyle: "",
          fillRect: () => operations.push(`fill ${context.fillStyle}`),
          drawImage: () => operations.push("draw"),
          getImageData: () => ({
            data: new Uint8ClampedArray([0, 0, 0, alpha]),
          }),
        };
        return context;
      },
      toBlob: (
        callback: (blob: Blob) => void,
        type: string,
        quality: number
      ) => {
        encoded.push({
          type,
          width: canvas.width,
          height: canvas.height,
          isWhiteBackground: operations[0] === "fill #ffffff",
          quality,
        });
        const sizeBytes = type === "image/png" ? pngSizeBytes : jpegSizeBytes;
        callback(
          new Blob([new Uint8Array(sizeBytes)], { type: writtenType ?? type })
        );
      },
    };
    canvases.push(canvas);
    return canvas;
  };
  vi.stubGlobal("document", { createElement });
};

const close = vi.fn();
const makeBitmap = (width = 100, height = 50) => ({ width, height, close });
const decode = vi.fn();

const makeFile = (name: string, type: string): File =>
  new File([new Uint8Array([1, 2, 3])], name, { type, lastModified: 42 });

beforeEach(() => {
  encoded.length = 0;
  canvases.length = 0;
  vi.clearAllMocks();
  decode.mockReset().mockResolvedValue(makeBitmap());
  vi.stubGlobal("createImageBitmap", decode);
  stubCanvas();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("toSendableImage", () => {
  it.each([
    ["photo.jpg", "image/jpeg"],
    ["photo.png", "image/png"],
    ["scan.pdf", "application/pdf"],
    ["odd.webp", "image/png"],
    ["notes.txt", ""],
  ])("returns %s as the same object", async (name, type) => {
    // Arrange
    const file = makeFile(name, type);

    // Act
    const result = await toSendableImage(file);

    // Assert
    expect(result).toBe(file);
    expect(decode).not.toHaveBeenCalled();
  });

  it("converts an opaque WebP to a JPEG and frees the bitmap and canvases", async () => {
    // Act
    const result = await toSendableImage(makeFile("cat.v2.webp", "image/webp"));

    // Assert
    expect(result.name).toBe("cat.v2.jpg");
    expect(result.type).toBe("image/jpeg");
    expect(result.lastModified).toBe(42);
    expect(close).toHaveBeenCalledTimes(1);
    expect(canvases.map(({ width, height }) => width + height)).toEqual([0, 0]);
  });

  it("keeps transparency as a PNG", async () => {
    // Arrange
    stubCanvas({ alpha: 0 });

    // Act
    const result = await toSendableImage(makeFile("logo.avif", "image/avif"));

    // Assert
    expect(result.name).toBe("logo.png");
    expect(result.type).toBe("image/png");
  });

  it("falls back to a JPEG on white when the PNG is too large", async () => {
    // Arrange
    stubCanvas({ alpha: 0, pngSizeBytes: MAX_ATTACHMENT_BYTES + 1 });

    // Act
    const result = await toSendableImage(makeFile("big.webp", "image/webp"));

    // Assert
    expect(result.type).toBe("image/jpeg");
    expect(encoded.map(({ type }) => type)).toEqual([
      "image/png",
      "image/jpeg",
    ]);
    expect(encoded[1].isWhiteBackground).toBe(true);
  });

  it("scales a JPEG's long side down to 3072, at quality 0.85", async () => {
    // Arrange
    decode.mockResolvedValue(makeBitmap(8000, 6000));

    // Act
    await toSendableImage(makeFile("huge.webp", "image/webp"));

    // Assert
    expect(encoded[0]).toMatchObject({
      width: 3072,
      height: 2304,
      quality: 0.85,
    });
  });

  it.each([
    ["a long screenshot", [1080, 12_000], [1080, 12_000]],
    ["a shorter long screenshot", [1080, 7900], [1080, 7900]],
    ["a panorama", [16_000, 4000], [6144, 1536]],
    ["an ordinary photo", [4032, 3024], [3072, 2304]],
    ["a tall picture past the canvas limit", [2000, 20_000], [1295, 12_952]],
  ])("sizes the JPEG of %s: %j to %j", async (_case, [width, height], sent) => {
    // Arrange
    decode.mockResolvedValue(makeBitmap(width, height));

    // Act
    await toSendableImage(makeFile("tall.webp", "image/webp"));

    // Assert
    const [sentWidth, sentHeight] = sent;
    expect(encoded[0]).toMatchObject({ width: sentWidth, height: sentHeight });
    expect(sentWidth * sentHeight).toBeLessThanOrEqual(16_777_216);
  });

  it("keeps a transparent PNG up to 4096", async () => {
    // Arrange
    stubCanvas({ alpha: 0 });
    decode.mockResolvedValue(makeBitmap(8000, 6000));

    // Act
    await toSendableImage(makeFile("huge.webp", "image/webp"));

    // Assert
    expect(encoded[0]).toMatchObject({ width: 4096, height: 3072 });
  });

  it("asks the decoder to apply the EXIF orientation", async () => {
    // Arrange
    const file = makeFile("cat.webp", "image/webp");

    // Act
    await toSendableImage(file);

    // Assert
    expect(decode).toHaveBeenCalledWith(file, {
      imageOrientation: "from-image",
    });
  });

  it("never scales a small picture up", async () => {
    // Act
    await toSendableImage(makeFile("small.webp", "image/webp"));

    // Assert
    expect(encoded[0]).toMatchObject({ width: 100, height: 50 });
  });

  it.each(["", "application/octet-stream"])(
    "goes by the .HEIC extension when the type is '%s', without an alpha probe",
    async (type) => {
      // Arrange
      stubCanvas({ alpha: 0 });

      // Act
      const result = await toSendableImage(makeFile("IMG_1.HEIC", type));

      // Assert
      expect(result.name).toBe("IMG_1.jpg");
      expect(canvases).toHaveLength(1);
    }
  );

  it("appends an extension to a name that has none", async () => {
    // Act
    const result = await toSendableImage(
      makeFile("Фото. Отпуск", "image/webp")
    );

    // Assert
    expect(result.name).toBe("Фото. Отпуск.jpg");
  });

  it("returns the original and logs once, without the name, when decoding fails", async () => {
    // Arrange
    decode.mockRejectedValue(
      new DOMException("bad image", "InvalidStateError")
    );
    const file = makeFile("secret-name.heic", "image/heic");

    // Act
    const result = await toSendableImage(file);

    // Assert
    expect(result).toBe(file);
    expect(vi.mocked(clientLog.error).mock.calls).toEqual([
      [
        "Image conversion failed",
        {
          mediaType: "image/heic",
          extension: ".heic",
          sizeBytes: 3,
          errorName: "InvalidStateError",
        },
      ],
    ]);
  });

  it("treats a blob of another type than asked as a failure", async () => {
    // Arrange
    stubCanvas({ writtenType: "image/png" });
    const file = makeFile("cat.webp", "image/webp");

    // Act
    const result = await toSendableImage(file);

    // Assert
    expect(result).toBe(file);
    expect(close).toHaveBeenCalledTimes(1);
    expect(clientLog.error).toHaveBeenCalledTimes(1);
  });

  it("converts one at a time, lets a JPEG pass, and goes on after a failure", async () => {
    // Arrange
    let rejectFirst: (error: Error) => void = vi.fn();
    decode.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirst = reject;
        })
    );
    const broken = makeFile("a.webp", "image/webp");
    const photo = makeFile("c.jpg", "image/jpeg");

    // Act
    const first = toSendableImage(broken);
    const second = toSendableImage(makeFile("b.webp", "image/webp"));
    const passed = await toSendableImage(photo);
    const decodedWhileFirstRuns = decode.mock.calls.length;
    rejectFirst(new Error("boom"));
    const results = await Promise.all([first, second]);

    // Assert
    expect(passed).toBe(photo);
    expect(decodedWhileFirstRuns).toBe(1);
    expect(results[0]).toBe(broken);
    expect(results[1].name).toBe("b.jpg");
  });

  it("gives up on a conversion that never settles and goes on to the next", async () => {
    // Arrange
    vi.useFakeTimers();
    decode.mockImplementationOnce(() => new Promise(vi.fn()));
    const stuck = makeFile("a.webp", "image/webp");

    // Act
    const first = toSendableImage(stuck);
    const second = toSendableImage(makeFile("b.webp", "image/webp"));
    await vi.advanceTimersByTimeAsync(30_000);
    const results = await Promise.all([first, second]);

    // Assert
    expect(results[0]).toBe(stuck);
    expect(results[1].name).toBe("b.jpg");
    expect(clientLog.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(clientLog.error).mock.calls[0][1]).toMatchObject({
      errorName: "ImageConversionTimeoutError",
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes the bitmap of a decode that finishes after the timeout", async () => {
    // Arrange
    vi.useFakeTimers();
    let finishDecode: (bitmap: unknown) => void = vi.fn();
    decode.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishDecode = resolve;
        })
    );
    const slow = makeFile("a.webp", "image/webp");
    const pending = toSendableImage(slow);
    await vi.advanceTimersByTimeAsync(30_000);

    // Act
    finishDecode(makeBitmap());
    await vi.runAllTimersAsync();

    // Assert
    await expect(pending).resolves.toBe(slow);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

const PHOTO_BYTES = 2_000_000;

/** The start of a JPEG with a baseline frame header of this size. */
const jpegHeader = (width: number, height: number): number[] => [
  ...[0xff, 0xd8, 0xff, 0xc0, 0, 8, 8],
  ...[Math.floor(height / 256), height % 256],
  ...[Math.floor(width / 256), width % 256, 3],
];

const makePhoto = (
  name: string,
  type: string,
  {
    sizeBytes = PHOTO_BYTES,
    width = 4032,
    height = 3024,
  }: { sizeBytes?: number; width?: number; height?: number } = {}
): File => {
  const bytes = new Uint8Array(sizeBytes);
  bytes.set(jpegHeader(width, height));

  return new File([bytes], name, { type, lastModified: 42 });
};

describe("toSendableImage with a large JPEG", () => {
  it.each([
    ["IMG_1.jpg", "image/jpeg", "IMG_1.jpg"],
    ["IMG_1.JPEG", "image/jpg", "IMG_1.JPEG"],
    ["IMG_1.jpg", "", "IMG_1.jpg"],
    ["IMG_1.jpeg", "application/octet-stream", "IMG_1.jpeg"],
    ["snapshot", "image/jpeg", "snapshot.jpg"],
  ])("re-encodes %s of type '%s'", async (name, type, sentName) => {
    // Arrange
    stubCanvas({ jpegSizeBytes: 500_000 });

    // Act
    const result = await toSendableImage(makePhoto(name, type));

    // Assert
    expect(result).toMatchObject({
      name: sentName,
      type: "image/jpeg",
      size: 500_000,
      lastModified: 42,
    });
    expect(encoded).toHaveLength(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["IMG_1.jpg", "image/jpeg", 1_500_000],
    ["shot.png", "image/png", PHOTO_BYTES],
    ["drawing.jpg", "image/png", PHOTO_BYTES],
    ["scan.pdf", "", PHOTO_BYTES],
  ])(
    "leaves %s of type '%s' and %i bytes alone",
    async (name, type, sizeBytes) => {
      // Arrange
      const file = makePhoto(name, type, { sizeBytes });

      // Act
      const result = await toSendableImage(file);

      // Assert
      expect(result).toBe(file);
      expect(decode).not.toHaveBeenCalled();
    }
  );

  it.each([
    [1_600_000, false],
    [1_600_001, true],
  ])(
    "judges a result of %i bytes (keeps the original: %s)",
    async (jpegSizeBytes, isOriginalKept) => {
      // Arrange
      stubCanvas({ jpegSizeBytes });
      const file = makePhoto("IMG_1.jpg", "image/jpeg");

      // Act
      const result = await toSendableImage(file);

      // Assert
      expect(result === file).toBe(isOriginalKept);
    }
  );

  it.each([
    ["a long screenshot", 1080, 12_000],
    ["a shorter long screenshot", 1080, 7900],
    ["a panorama", 16_000, 4000],
    ["a picture over 50 MP", 12_000, 9000],
  ])(
    "sends %s (%i x %i) as it is, without decoding",
    async (_case, width, height) => {
      // Arrange
      const file = makePhoto("IMG_1.jpg", "image/jpeg", { width, height });

      // Act
      const result = await toSendableImage(file);

      // Assert
      expect(result).toBe(file);
      expect(decode).not.toHaveBeenCalled();
      expect(clientLog.error).not.toHaveBeenCalled();
    }
  );

  it.each([
    [4032, 3024, 3072, 2304],
    [8064, 6048, 3072, 2304],
    [3000, 7500, 1536, 3840],
  ])(
    "re-encodes a %i x %i photo to %i x %i",
    async (width, height, sentWidth, sentHeight) => {
      // Arrange
      stubCanvas({ jpegSizeBytes: 500_000 });
      decode.mockResolvedValue(makeBitmap(width, height));

      // Act
      await toSendableImage(
        makePhoto("IMG_1.jpg", "image/jpeg", { width, height })
      );

      // Assert
      expect(encoded[0]).toMatchObject({
        width: sentWidth,
        height: sentHeight,
      });
    }
  );

  it("sends the original without decoding when its size cannot be read", async () => {
    // Arrange
    const file = new File([new Uint8Array(PHOTO_BYTES)], "IMG_1.jpg", {
      type: "image/jpeg",
    });

    // Act
    const result = await toSendableImage(file);

    // Assert
    expect(result).toBe(file);
    expect(decode).not.toHaveBeenCalled();
  });

  it("keeps the original, logs and does not call it unconverted when decoding fails", async () => {
    // Arrange
    decode.mockRejectedValue(new Error("boom"));
    const file = makePhoto("IMG_1.jpg", "");

    // Act
    const result = await toSendableImage(file);

    // Assert
    expect(result).toBe(file);
    expect(isUnconvertedImage(result)).toBe(false);
    expect(vi.mocked(clientLog.error).mock.calls[0][1]).toMatchObject({
      mediaType: "image/jpeg",
      sizeBytes: PHOTO_BYTES,
    });
  });
});

describe("isUnconvertedImage", () => {
  it.each([
    ["IMG_1", "image/heic", true],
    ["photo.webp", "image/webp", true],
    ["photo.heic", "", true],
    ["photo.jpg", "image/jpeg", false],
    ["scan.pdf", "application/pdf", false],
  ])("is right about %s of type '%s'", (name, type, expected) => {
    // Act
    const isUnconverted = isUnconvertedImage(makeFile(name, type));

    // Assert
    expect(isUnconverted).toBe(expected);
  });
});
