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
};

type Encoded = {
  type: string;
  width: number;
  height: number;
  isWhiteBackground: boolean;
};

const encoded: Encoded[] = [];
const canvases: Array<{ width: number; height: number }> = [];

const stubCanvas = ({
  alpha = 255,
  pngSizeBytes = 8,
  writtenType,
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
      toBlob: (callback: (blob: Blob) => void, type: string) => {
        encoded.push({
          type,
          width: canvas.width,
          height: canvas.height,
          isWhiteBackground: operations[0] === "fill #ffffff",
        });
        const sizeBytes = type === "image/png" ? pngSizeBytes : 4;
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

  it("scales the long side down to 4096", async () => {
    // Arrange
    decode.mockResolvedValue(makeBitmap(8000, 6000));

    // Act
    await toSendableImage(makeFile("huge.webp", "image/webp"));

    // Assert
    expect(encoded[0]).toMatchObject({ width: 4096, height: 3072 });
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
