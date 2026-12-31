import {
  buildOrientationTiff,
  readOrientation,
  UPRIGHT_ORIENTATION,
} from "@/client/shared/images/metadata/exif-orientation";

const MARKER_PREFIX = 0xff;
const STUFFED_BYTE = 0x00;
const TEMPORARY_MARKER = 0x01;
/** `FF 02..BF` are reserved: inside a scan they are damaged data. */
const FIRST_RESERVED_MARKER = 0x02;
const LAST_RESERVED_MARKER = 0xbf;
const FIRST_RESTART_MARKER = 0xd0;
const LAST_RESTART_MARKER = 0xd7;
const START_OF_IMAGE = 0xd8;
const END_OF_IMAGE = 0xd9;
const START_OF_SCAN = 0xda;
const FIRST_APP_MARKER = 0xe0;
const EXIF_MARKER = 0xe1;
const ICC_MARKER = 0xe2;
const ADOBE_MARKER = 0xee;
const LAST_APP_MARKER = 0xef;
const COMMENT_MARKER = 0xfe;
/** Marker (2) and length (2). */
const SEGMENT_HEADER_BYTES = 4;

const EXIF_SIGNATURE = "Exif\0\0";
/** The only application segments a picture needs to look right. */
const KEPT_APP_SIGNATURES: ReadonlyMap<number, string> = new Map([
  [FIRST_APP_MARKER, "JFIF\0"],
  [ICC_MARKER, "ICC_PROFILE\0"],
  [ADOBE_MARKER, "Adobe"],
]);

const hasSignature = (payload: Uint8Array, signature: string): boolean =>
  [...signature].every(
    (character, index) => payload[index] === character.charCodeAt(0)
  );

const isRestartMarker = (marker: number): boolean =>
  marker >= FIRST_RESTART_MARKER && marker <= LAST_RESTART_MARKER;

/** A marker that has no length and no payload. */
const isStandaloneMarker = (marker: number): boolean =>
  marker === TEMPORARY_MARKER ||
  marker === START_OF_IMAGE ||
  isRestartMarker(marker);

const isKeptSegment = (marker: number, payload: Uint8Array): boolean => {
  if (marker === COMMENT_MARKER) {
    return false;
  }
  if (marker < FIRST_APP_MARKER || marker > LAST_APP_MARKER) {
    return true;
  }
  const signature = KEPT_APP_SIGNATURES.get(marker);

  return signature !== undefined && hasSignature(payload, signature);
};

/** Whether `FF` followed by this byte belongs to the entropy-coded data. */
const isScanData = (next: number): boolean =>
  next === STUFFED_BYTE ||
  isRestartMarker(next) ||
  (next >= FIRST_RESERVED_MARKER && next <= LAST_RESERVED_MARKER);

/** Where the entropy-coded data that starts at `start` ends. */
const findScanEnd = (bytes: Uint8Array, start: number): number => {
  let position = bytes.indexOf(MARKER_PREFIX, start);
  while (position !== -1 && position + 1 < bytes.length) {
    const next = bytes[position + 1];
    const isFill = next === MARKER_PREFIX;
    if (!(isFill || isScanData(next))) {
      return position;
    }
    position = bytes.indexOf(MARKER_PREFIX, position + (isFill ? 1 : 2));
  }

  return bytes.length;
};

/** An EXIF segment that says how to turn the picture and nothing else. */
const buildOrientationSegment = (
  orientation: number
): Uint8Array<ArrayBuffer> => {
  const tiff = buildOrientationTiff(orientation);
  const length = 2 + EXIF_SIGNATURE.length + tiff.length;

  return new Uint8Array([
    MARKER_PREFIX,
    EXIF_MARKER,
    Math.floor(length / 256),
    length % 256,
    ...new TextEncoder().encode(EXIF_SIGNATURE),
    ...tiff,
  ]);
};

/**
 * A JPEG without its metadata: EXIF (only the orientation is written back),
 * XMP, IPTC, comments, vendor blocks and everything after the end of the first
 * picture, where phones put a second one or a video. The picture itself and the
 * colour profile are the same bytes. `null` when there is nothing to remove. A
 * damaged file is cut as far as it can be read.
 */
export const stripJpeg = (
  bytes: Uint8Array<ArrayBuffer>
): Uint8Array<ArrayBuffer>[] | null => {
  if (bytes[0] !== MARKER_PREFIX || bytes[1] !== START_OF_IMAGE) {
    return null;
  }
  const parts = [bytes.subarray(0, 2)];
  let hasSeenExif = false;
  let hasRewritten = false;
  let offset = 2;

  while (offset < bytes.length) {
    const markerStart = bytes.indexOf(MARKER_PREFIX, offset);
    if (markerStart === -1) {
      // No marker ahead: the file is cut short, keep what is left.
      parts.push(bytes.subarray(offset));
      break;
    }
    // Junk and fill bytes before the marker are left behind.
    offset = markerStart;
    while (bytes[offset + 1] === MARKER_PREFIX) {
      offset += 1;
    }
    const marker = bytes[offset + 1];
    if (marker === undefined) {
      break;
    }
    if (marker === STUFFED_BYTE || isStandaloneMarker(marker)) {
      if (marker !== STUFFED_BYTE) {
        parts.push(bytes.subarray(offset, offset + 2));
      }
      offset += 2;
      continue;
    }
    if (marker === END_OF_IMAGE) {
      parts.push(bytes.subarray(offset, offset + 2));
      break;
    }
    const length = (bytes[offset + 2] ?? 0) * 256 + (bytes[offset + 3] ?? 0);
    const end = Math.min(
      offset + Math.max(SEGMENT_HEADER_BYTES, 2 + length),
      bytes.length
    );
    const payload = bytes.subarray(offset + SEGMENT_HEADER_BYTES, end);

    if (marker === START_OF_SCAN) {
      const scanEnd = findScanEnd(bytes, end);
      parts.push(bytes.subarray(offset, scanEnd));
      offset = scanEnd;
      continue;
    }
    if (isKeptSegment(marker, payload)) {
      parts.push(bytes.subarray(offset, end));
    } else if (
      !hasSeenExif &&
      marker === EXIF_MARKER &&
      hasSignature(payload, EXIF_SIGNATURE)
    ) {
      hasSeenExif = true;
      const orientation = readOrientation(
        payload.subarray(EXIF_SIGNATURE.length)
      );
      if (orientation !== UPRIGHT_ORIENTATION) {
        parts.push(buildOrientationSegment(orientation));
        hasRewritten = true;
      }
    }
    offset = end;
  }

  const keptBytes = parts.reduce((total, part) => total + part.length, 0);

  return hasRewritten || keptBytes !== bytes.length ? parts : null;
};
