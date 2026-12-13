import sharp, { type Sharp } from "sharp";

export type ImageInputLimits = {
  /** Most pixels allowed on either side. */
  maxSidePx: number;
  /** Most raw bytes allowed for the file. */
  maxBytes: number;
};

/**
 * What Anthropic models accept through every gateway route: 8000 px per side,
 * and a file small enough for Bedrock. Bedrock's limit of 5 MiB is on the
 * base64 text, so its ceiling for raw bytes is 3.75 MiB; 3.5 MiB keeps a margin.
 */
export const ANTHROPIC_IMAGE_LIMITS: ImageInputLimits = {
  maxSidePx: 8000,
  maxBytes: 3_670_016,
};

/**
 * A request with more than 20 image blocks gets a stricter per-image limit;
 * 3000 px per side is the safe value in Anthropic's docs.
 */
export const ANTHROPIC_MANY_IMAGES_LIMITS: ImageInputLimits = {
  maxSidePx: 3000,
  maxBytes: ANTHROPIC_IMAGE_LIMITS.maxBytes,
};

/**
 * The long side an oversized image is shrunk to. Claude 4.7+ models process an
 * image at most 2576 px on the long edge (older ones 1568), and Anthropic
 * downscales anything larger itself, so nothing the model could see is lost.
 */
export const FIT_LONG_SIDE_PX = 2576;

/** Images with more pixels than this are not decoded (decompression bombs). */
export const MAX_INPUT_PIXELS = 200_000_000;

/**
 * The most memory a full decode may take for a source that cannot be streamed
 * or shrunk on load (an interlaced PNG, a WebP, a GIF). Measured: a 14000x14000 RGBA
 * interlaced PNG of 2 MiB on disk takes about 1 GiB to decode.
 */
export const MAX_FULL_DECODE_BYTES = 256 * 1024 * 1024;

/** Sharp decodes whatever it sniffs (SVG, TIFF, ...); only these are decoded here. */
const DECODABLE_FORMATS = new Set(["jpeg", "png", "webp", "gif"]);

const DEFAULT_CHANNELS = 4;

/** The long side never shrinks below this while trying to meet the byte limit. */
const MIN_LONG_SIDE_PX = 1024;

/** Every further attempt scales the long side by this factor. */
const SHRINK_FACTOR = 0.75;

const MAX_ATTEMPTS = 6;

const JPEG_QUALITY = 85;

const JPEG_BACKGROUND = "#ffffff";

/** What the header of an image says; read without decoding any pixels. */
export type ImageFacts = {
  width: number;
  height: number;
  /** Size of the downloaded file. */
  bytes: number;
  format: string | undefined;
  /** Memory a full decode would take. */
  decodeBytes: number;
  isProgressive: boolean;
};

export type NoteReason =
  | "too_many_pixels"
  | "unfittable"
  | "undecodable"
  | "unsupported_format";

export type FitImageResult =
  | { kind: "fits"; width: number; height: number }
  | {
      kind: "fitted";
      bytes: Uint8Array;
      mediaType: "image/jpeg" | "image/png";
      width: number;
      height: number;
      sourceWidth: number;
      sourceHeight: number;
    }
  | { kind: "unfittable"; width: number; height: number }
  | { kind: "too_many_pixels"; width: number; height: number }
  | { kind: "unsupported_format"; width: number; height: number };

type RawImage = {
  data: Buffer;
  width: number;
  height: number;
  channels: 1 | 2 | 3 | 4;
};

type EncodedImage = {
  bytes: Uint8Array;
  mediaType: "image/jpeg" | "image/png";
};

/**
 * Reads the header only (no pixels), so it is cheap and needs no queue.
 *
 * @throws when sharp cannot read the header.
 */
export const readImageFacts = async (
  bytes: Uint8Array
): Promise<ImageFacts> => {
  const metadata = await sharp(bytes, { limitInputPixels: false }).metadata();
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  const bytesPerChannel = metadata.depth === "ushort" ? 2 : 1;
  return {
    width,
    height,
    bytes: bytes.byteLength,
    format: metadata.format,
    decodeBytes:
      width *
      height *
      (metadata.channels ?? DEFAULT_CHANNELS) *
      bytesPerChannel,
    isProgressive: metadata.isProgressive ?? false,
  };
};

/**
 * What to do with an image: keep it, give up on it (with the reason), or fit
 * it. An image that already fits is kept whatever its format.
 */
export const classifySource = (
  facts: ImageFacts,
  limits: ImageInputLimits
): "fits" | "needs_fit" | Exclude<NoteReason, "unfittable" | "undecodable"> => {
  const isSmallEnough =
    facts.width <= limits.maxSidePx && facts.height <= limits.maxSidePx;
  if (isSmallEnough && facts.bytes <= limits.maxBytes) {
    return "fits";
  }
  if (!(facts.format && DECODABLE_FORMATS.has(facts.format))) {
    return "unsupported_format";
  }
  if (facts.width * facts.height > MAX_INPUT_PIXELS) {
    return "too_many_pixels";
  }
  // These cannot stream or shrink on load, so the whole image is decoded.
  // Measured at 14000x14000: WebP +780 to +920 MiB, GIF the same order,
  // interlaced PNG about 1 GiB; plain PNG +230 MiB and JPEG +90 MiB stream.
  const isDecodedWhole =
    facts.format === "gif" ||
    facts.format === "webp" ||
    (facts.format === "png" && facts.isProgressive);
  if (isDecodedWhole && facts.decodeBytes > MAX_FULL_DECODE_BYTES) {
    return "too_many_pixels";
  }
  return "needs_fit";
};

/** The long side an image that needs fitting is shrunk to. */
export const fitTargetLongSide = (
  facts: ImageFacts,
  limits: ImageInputLimits
): number =>
  Math.min(
    FIT_LONG_SIDE_PX,
    limits.maxSidePx,
    Math.max(facts.width, facts.height)
  );

const toRawImage = async (pipeline: Sharp): Promise<RawImage> => {
  const { data, info } = await pipeline.raw().toBuffer({
    resolveWithObject: true,
  });
  return {
    data,
    width: info.width,
    height: info.height,
    channels: info.channels,
  };
};

const fromRaw = (raw: RawImage): Sharp =>
  sharp(raw.data, {
    raw: { width: raw.width, height: raw.height, channels: raw.channels },
  });

/** Decodes the source once, applying its EXIF orientation, at `longSidePx`. */
const decodeAtSize = (
  bytes: Uint8Array,
  longSidePx: number
): Promise<RawImage> =>
  toRawImage(
    sharp(bytes, {
      limitInputPixels: MAX_INPUT_PIXELS,
      sequentialRead: true,
      // A JPEG whose tail is cut off is still fitted, not refused.
      failOn: "none",
    })
      .rotate()
      .resize({
        width: longSidePx,
        height: longSidePx,
        fit: "inside",
        withoutEnlargement: true,
      })
  );

const shrinkRaw = (raw: RawImage, longSidePx: number): Promise<RawImage> =>
  toRawImage(
    fromRaw(raw).resize({
      width: longSidePx,
      height: longSidePx,
      fit: "inside",
    })
  );

const encodePng = async (raw: RawImage): Promise<EncodedImage> => ({
  bytes: new Uint8Array(await fromRaw(raw).png().toBuffer()),
  mediaType: "image/png",
});

const encodeJpeg = async (raw: RawImage): Promise<EncodedImage> => ({
  bytes: new Uint8Array(
    await fromRaw(raw)
      .flatten({ background: JPEG_BACKGROUND })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer()
  ),
  mediaType: "image/jpeg",
});

/**
 * Re-encodes an image that `classifySource` called `needs_fit`. The source is
 * decoded once; later attempts shrink the decoded pixels. The output is
 * deterministic for the same bytes, so a prompt cache prefix that holds the
 * image stays stable between turns.
 *
 * @throws when sharp cannot decode the bytes.
 */
export const encodeFitted = async (
  bytes: Uint8Array,
  facts: ImageFacts,
  limits: ImageInputLimits
): Promise<Extract<FitImageResult, { kind: "fitted" | "unfittable" }>> => {
  const isPngSource = facts.format === "png";
  const minLongSidePx = Math.min(MIN_LONG_SIDE_PX, limits.maxSidePx);
  let raw = await decodeAtSize(bytes, fitTargetLongSide(facts, limits));
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const candidates = isPngSource ? [encodePng, encodeJpeg] : [encodeJpeg];
    for (const encode of candidates) {
      const encoded = await encode(raw);
      if (encoded.bytes.byteLength <= limits.maxBytes) {
        return {
          kind: "fitted",
          ...encoded,
          width: raw.width,
          height: raw.height,
          sourceWidth: facts.width,
          sourceHeight: facts.height,
        };
      }
    }
    const longSidePx = Math.max(raw.width, raw.height);
    if (longSidePx <= minLongSidePx) {
      break;
    }
    raw = await shrinkRaw(
      raw,
      Math.max(minLongSidePx, Math.floor(longSidePx * SHRINK_FACTOR))
    );
  }
  return { kind: "unfittable", width: facts.width, height: facts.height };
};

/**
 * Makes an image fit `limits`, or reports that it already does or cannot.
 * The whole flow in one call: header, classification, re-encode.
 * @throws when sharp cannot read or decode the bytes.
 */
export const fitImageBytes = async (
  bytes: Uint8Array,
  limits: ImageInputLimits
): Promise<FitImageResult> => {
  const facts = await readImageFacts(bytes);
  const decision = classifySource(facts, limits);
  if (decision === "fits") {
    return { kind: "fits", width: facts.width, height: facts.height };
  }
  if (decision !== "needs_fit") {
    return { kind: decision, width: facts.width, height: facts.height };
  }
  return encodeFitted(bytes, facts, limits);
};
