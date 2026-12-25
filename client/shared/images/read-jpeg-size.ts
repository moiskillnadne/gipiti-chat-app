/** As stored in the file: an EXIF rotation may show the sides swapped. */
export type JpegSize = { width: number; height: number };

const MARKER_PREFIX = 0xff;
const START_OF_IMAGE = 0xd8;
const END_OF_IMAGE = 0xd9;
const START_OF_SCAN = 0xda;
const TEMPORARY_MARKER = 0x01;
const FIRST_RESTART_MARKER = 0xd0;
/** `FF C0..CF` are frame headers, except these three (tables and extensions). */
const FIRST_FRAME_MARKER = 0xc0;
const LAST_FRAME_MARKER = 0xcf;
const NOT_FRAME_MARKERS: ReadonlySet<number> = new Set([0xc4, 0xc8, 0xcc]);
/** Length (2), precision (1), height (2), width (2). */
const FRAME_HEADER_BYTES = 7;

const isFrameMarker = (marker: number): boolean =>
  marker >= FIRST_FRAME_MARKER &&
  marker <= LAST_FRAME_MARKER &&
  !NOT_FRAME_MARKERS.has(marker);

/** A marker that has no length and no payload. */
const isStandaloneMarker = (marker: number): boolean =>
  marker === TEMPORARY_MARKER ||
  (marker >= FIRST_RESTART_MARKER && marker <= START_OF_IMAGE);

const readUint16 = (bytes: Uint8Array, offset: number): number =>
  bytes[offset] * 256 + bytes[offset + 1];

/**
 * The size in a JPEG's frame header (SOF), found by walking its segments, so
 * the frame header of an EXIF thumbnail, which lies inside an APPn segment, is
 * never read. `bytes` may be only the start of the file. `null` when it is not
 * a JPEG, is malformed, or has no frame header within `bytes`.
 */
export const readJpegSize = (bytes: Uint8Array): JpegSize | null => {
  if (bytes[0] !== MARKER_PREFIX || bytes[1] !== START_OF_IMAGE) {
    return null;
  }
  let offset = 2;
  while (bytes[offset] === MARKER_PREFIX) {
    // Any number of fill bytes may precede a marker.
    while (bytes[offset] === MARKER_PREFIX) {
      offset += 1;
    }
    const marker = bytes[offset];
    offset += 1;
    if (isStandaloneMarker(marker)) {
      continue;
    }
    const hasNoFrameAhead = marker === END_OF_IMAGE || marker === START_OF_SCAN;
    if (hasNoFrameAhead || offset + 2 > bytes.length) {
      return null;
    }
    const length = readUint16(bytes, offset);
    if (isFrameMarker(marker)) {
      if (offset + FRAME_HEADER_BYTES > bytes.length) {
        return null;
      }
      const height = readUint16(bytes, offset + 3);
      const width = readUint16(bytes, offset + 5);

      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (length < 2) {
      return null;
    }
    offset += length;
  }

  return null;
};
