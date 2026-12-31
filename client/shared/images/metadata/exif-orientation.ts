/** The orientation of a picture that needs no rotation. */
export const UPRIGHT_ORIENTATION = 1;
const LAST_ORIENTATION = 8;

const LITTLE_ENDIAN_MARK = 0x49; // "II"
const BIG_ENDIAN_MARK = 0x4d; // "MM"
const TIFF_MAGIC = 42;
const TIFF_HEADER_BYTES = 8;
const ORIENTATION_TAG = 0x01_12;
const SHORT_TYPE = 3;
const ENTRY_BYTES = 12;
/** Header, entry count, one entry, offset of the next IFD. */
const ORIENTATION_TIFF_BYTES = TIFF_HEADER_BYTES + 2 + ENTRY_BYTES + 4;

/**
 * The orientation (tag 0x0112 of IFD0) in a TIFF block, as EXIF stores it.
 * 1 when the block is malformed, has no such tag or a value outside 1..8.
 */
export const readOrientation = (tiff: Uint8Array): number => {
  const [byteOrder, secondByteOrder] = tiff;
  const isKnownOrder =
    byteOrder === LITTLE_ENDIAN_MARK || byteOrder === BIG_ENDIAN_MARK;
  if (
    tiff.length < TIFF_HEADER_BYTES ||
    !isKnownOrder ||
    secondByteOrder !== byteOrder
  ) {
    return UPRIGHT_ORIENTATION;
  }
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const isLittleEndian = byteOrder === LITTLE_ENDIAN_MARK;
  const directory = view.getUint32(4, isLittleEndian);
  if (
    view.getUint16(2, isLittleEndian) !== TIFF_MAGIC ||
    directory + 2 > tiff.length
  ) {
    return UPRIGHT_ORIENTATION;
  }
  const entryCount = view.getUint16(directory, isLittleEndian);
  for (let index = 0; index < entryCount; index += 1) {
    const entry = directory + 2 + index * ENTRY_BYTES;
    if (entry + ENTRY_BYTES > tiff.length) {
      break;
    }
    if (view.getUint16(entry, isLittleEndian) === ORIENTATION_TAG) {
      const value = view.getUint16(entry + 8, isLittleEndian);
      const isValid =
        view.getUint16(entry + 2, isLittleEndian) === SHORT_TYPE &&
        value >= UPRIGHT_ORIENTATION &&
        value <= LAST_ORIENTATION;

      return isValid ? value : UPRIGHT_ORIENTATION;
    }
  }

  return UPRIGHT_ORIENTATION;
};

/** A little-endian TIFF block whose only tag is the orientation. */
export const buildOrientationTiff = (
  orientation: number
): Uint8Array<ArrayBuffer> => {
  const tiff = new Uint8Array(ORIENTATION_TIFF_BYTES);
  const view = new DataView(tiff.buffer);
  tiff.set([LITTLE_ENDIAN_MARK, LITTLE_ENDIAN_MARK]);
  view.setUint16(2, TIFF_MAGIC, true);
  view.setUint32(4, TIFF_HEADER_BYTES, true);
  view.setUint16(8, 1, true); // one entry
  view.setUint16(10, ORIENTATION_TAG, true);
  view.setUint16(12, SHORT_TYPE, true);
  view.setUint32(14, 1, true); // one value
  view.setUint16(18, orientation, true);

  return tiff;
};
