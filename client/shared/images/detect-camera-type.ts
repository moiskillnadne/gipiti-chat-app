/**
 * Formats the server does not take. Told by the first bytes, because a file may
 * carry the name and the type of a JPEG and still be one of them.
 */
export type CameraType =
  | "image/heic"
  | "image/heif"
  | "image/avif"
  | "image/tiff";

/** Enough for the list of brands at the start of an ISO-BMFF file. */
const HEADER_BYTES = 256;
const BRAND_BYTES = 4;
const BOX_TYPE_OFFSET = 4;
const MAJOR_BRAND_OFFSET = 8;
/** Size, "ftyp", major brand and minor version come before these. */
const COMPATIBLE_BRANDS_OFFSET = 16;

const TIFF_SIGNATURES: ReadonlySet<string> = new Set(["II*\0", "MM\0*"]);

/** In order of precedence: an AVIF or a HEIC lists the generic `mif1` too. */
const BRANDS_BY_TYPE: readonly [CameraType, readonly string[]][] = [
  ["image/avif", ["avif", "avis"]],
  [
    "image/heic",
    ["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs"],
  ],
  ["image/heif", ["mif1", "msf1"]],
];

/** The major and compatible brands of the `ftyp` box; empty when there is none. */
const readBrands = (header: Uint8Array): string[] => {
  const text = String.fromCharCode(...header);
  const readBrand = (offset: number): string =>
    text.slice(offset, offset + BRAND_BYTES);
  if (readBrand(BOX_TYPE_OFFSET) !== "ftyp") {
    return [];
  }
  const boxSize = new DataView(header.buffer).getUint32(0);
  // A size too small to be true does not narrow the search.
  const end =
    boxSize >= COMPATIBLE_BRANDS_OFFSET
      ? Math.min(boxSize, header.length)
      : header.length;
  const brands = [readBrand(MAJOR_BRAND_OFFSET)];
  for (
    let offset = COMPATIBLE_BRANDS_OFFSET;
    offset + BRAND_BYTES <= end;
    offset += BRAND_BYTES
  ) {
    brands.push(readBrand(offset));
  }

  return brands;
};

/**
 * The real type of a HEIC, HEIF, AVIF or TIFF file, whatever its name says.
 * `null` for any other file and for one that cannot be read. Never rejects.
 */
export const detectCameraType = async (
  file: File
): Promise<CameraType | null> => {
  try {
    const header = new Uint8Array(
      await file.slice(0, HEADER_BYTES).arrayBuffer()
    );
    if (TIFF_SIGNATURES.has(String.fromCharCode(...header.subarray(0, 4)))) {
      return "image/tiff";
    }
    const brands = readBrands(header);
    const match = BRANDS_BY_TYPE.find(([, known]) =>
      brands.some((brand) => known.includes(brand))
    );

    return match ? match[0] : null;
  } catch {
    // Unreadable: the file goes the way its name and type point to.
    return null;
  }
};
