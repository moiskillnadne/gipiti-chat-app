import {
  buildOrientationTiff,
  readOrientation,
  UPRIGHT_ORIENTATION,
} from "@/client/shared/images/metadata/exif-orientation";

const SIGNATURE_BYTES = 8;
/** Length (4) and type (4). */
const CHUNK_HEADER_BYTES = 8;
const CRC_BYTES = 4;
const CRC_POLYNOMIAL = 0xed_b8_83_20;
const EXIF_PREFIX = "Exif\0\0";

/** Ancillary chunks about colour, transparency, density and animation. */
const KEPT_ANCILLARY_CHUNKS: ReadonlySet<string> = new Set([
  "tRNS",
  "cHRM",
  "gAMA",
  "iCCP",
  "sBIT",
  "sRGB",
  "cICP",
  "mDCV",
  "cLLI",
  "pHYs",
  "bKGD",
  "hIST",
  "sPLT",
  "acTL",
  "fcTL",
  "fdAT",
]);

/** A critical chunk's type starts with an upper-case letter. */
const isKeptChunk = (type: string): boolean =>
  (type[0] >= "A" && type[0] <= "Z") || KEPT_ANCILLARY_CHUNKS.has(type);

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xff_ff_ff_ff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? CRC_POLYNOMIAL : 0);
    }
  }

  return (crc ^ 0xff_ff_ff_ff) >>> 0;
};

/** An eXIf chunk that says how to turn the picture and nothing else. */
const buildOrientationChunk = (
  orientation: number
): Uint8Array<ArrayBuffer> => {
  const tiff = buildOrientationTiff(orientation);
  const chunk = new Uint8Array(CHUNK_HEADER_BYTES + tiff.length + CRC_BYTES);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, tiff.length);
  chunk.set(new TextEncoder().encode("eXIf"), 4);
  chunk.set(tiff, CHUNK_HEADER_BYTES);
  view.setUint32(
    CHUNK_HEADER_BYTES + tiff.length,
    crc32(chunk.subarray(4, CHUNK_HEADER_BYTES + tiff.length))
  );

  return chunk;
};

/** The orientation of an eXIf payload, which some writers prefix as in JPEG. */
const readChunkOrientation = (payload: Uint8Array): number => {
  const isPrefixed = [...EXIF_PREFIX].every(
    (character, index) => payload[index] === character.charCodeAt(0)
  );

  return readOrientation(
    isPrefixed ? payload.subarray(EXIF_PREFIX.length) : payload
  );
};

/**
 * A PNG without its metadata: EXIF (only the orientation is written back),
 * text, XMP, time, unknown ancillary chunks and everything after IEND. `null`
 * when there is nothing to remove. A damaged file is cut as far as it can be
 * read. The caller has checked the signature.
 */
export const stripPng = (
  bytes: Uint8Array<ArrayBuffer>
): Uint8Array<ArrayBuffer>[] | null => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts = [bytes.subarray(0, SIGNATURE_BYTES)];
  let hasSeenExif = false;
  let hasRewritten = false;
  let offset = SIGNATURE_BYTES;

  while (offset + CHUNK_HEADER_BYTES <= bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(
      ...bytes.subarray(offset + 4, offset + CHUNK_HEADER_BYTES)
    );
    const end = Math.min(
      offset + CHUNK_HEADER_BYTES + length + CRC_BYTES,
      bytes.length
    );
    if (isKeptChunk(type)) {
      parts.push(bytes.subarray(offset, end));
    } else if (type === "eXIf" && !hasSeenExif) {
      hasSeenExif = true;
      const orientation = readChunkOrientation(
        bytes.subarray(
          offset + CHUNK_HEADER_BYTES,
          offset + CHUNK_HEADER_BYTES + length
        )
      );
      if (orientation !== UPRIGHT_ORIENTATION) {
        parts.push(buildOrientationChunk(orientation));
        hasRewritten = true;
      }
    }
    if (type === "IEND") {
      break;
    }
    offset = end;
  }

  const keptBytes = parts.reduce((total, part) => total + part.length, 0);

  return hasRewritten || keptBytes !== bytes.length ? parts : null;
};
