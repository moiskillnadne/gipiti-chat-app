/** PNG is kept large: it is mostly screenshots and drawings with small text. */
const PNG_MAX_LONG_SIDE = 4096;
/** Above the 2576 px that pictures are fitted to for Claude anyway. */
const JPEG_MAX_LONG_SIDE = 3072;
const JPEG_QUALITY = 0.85;
const ALPHA_PROBE_LONG_SIDE = 256;
const OPAQUE_ALPHA = 255;
const CHANNELS_PER_PIXEL = 4;

export type EncodedType = "image/jpeg" | "image/png";

type Size = { width: number; height: number };

export class ImageEncodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageEncodeError";
  }
}

/** Scales down to the longest side allowed; never scales up. */
const fitWithin = ({ width, height }: Size, maxLongSide: number): Size => {
  const scale = Math.min(1, maxLongSide / Math.max(width, height));

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

/** iOS keeps a canvas's memory until it is emptied. */
const releaseCanvas = (canvas: HTMLCanvasElement): void => {
  canvas.width = 0;
  canvas.height = 0;
};

const createCanvas = (
  size: Size
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } => {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) {
    releaseCanvas(canvas);
    throw new ImageEncodeError("No 2d context");
  }

  return { canvas, context };
};

/** Looks for any pixel that is not fully opaque, on a small copy. */
export const hasTransparency = (bitmap: ImageBitmap): boolean => {
  const size = fitWithin(bitmap, ALPHA_PROBE_LONG_SIDE);
  const { canvas, context } = createCanvas(size);
  try {
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const { data } = context.getImageData(0, 0, size.width, size.height);
    for (let index = 3; index < data.length; index += CHANNELS_PER_PIXEL) {
      if (data[index] < OPAQUE_ALPHA) {
        return true;
      }
    }

    return false;
  } finally {
    releaseCanvas(canvas);
  }
};

/** Draws the bitmap (on white for JPEG) and encodes it as `type`. */
export const encodeImage = async (
  bitmap: ImageBitmap,
  type: EncodedType
): Promise<Blob> => {
  const maxLongSide =
    type === "image/jpeg" ? JPEG_MAX_LONG_SIDE : PNG_MAX_LONG_SIDE;
  const size = fitWithin(bitmap, maxLongSide);
  const { canvas, context } = createCanvas(size);
  try {
    if (type === "image/jpeg") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, size.width, size.height);
    }
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, type, JPEG_QUALITY);
    });
    // A browser may silently answer with PNG for a type it cannot write.
    if (!blob || blob.type !== type) {
      throw new ImageEncodeError(`Could not encode ${type}`);
    }

    return blob;
  } finally {
    releaseCanvas(canvas);
  }
};
