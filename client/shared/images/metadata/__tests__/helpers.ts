import { readFileSync } from "node:fs";
import { join } from "node:path";

import sharp, { type Sharp } from "sharp";

/** Synthetic pictures: GPS, a serial number, XMP, IPTC, Orientation 6, P3. */
export const readFixture = (
  name: "gps-rotated.jpg" | "gps-rotated.png"
): Buffer => readFileSync(join(__dirname, "fixtures", name));

export const PERSONAL_STRINGS = ["SN123", "Moscow", "hello", "TestCam"];

export const findPersonalStrings = (bytes: Buffer): string[] =>
  PERSONAL_STRINGS.filter((text) => bytes.includes(text));

type Stripper = (
  bytes: Uint8Array<ArrayBuffer>
) => Uint8Array<ArrayBuffer>[] | null;

/** What the stripper leaves: the input itself when it finds nothing. */
export const strip = (stripper: Stripper, input: Uint8Array): Buffer => {
  const bytes = new Uint8Array(input);

  return Buffer.concat(stripper(bytes) ?? [bytes]);
};

/** The pixels as stored, of every frame, at the picture's own depth. */
export const decodePixels = async (bytes: Buffer): Promise<Buffer> => {
  const { depth } = await sharp(bytes).metadata();

  return sharp(bytes, { animated: true })
    .raw({ depth: depth === "ushort" ? "ushort" : "uchar" })
    .toBuffer();
};

const readIcc = async (bytes: Buffer): Promise<Buffer | undefined> =>
  (await sharp(bytes).metadata()).icc;

/** What must not change: the colour profile and every stored pixel. */
export const readPicture = async (
  bytes: Buffer
): Promise<{ icc: Buffer | undefined; pixels: Buffer }> => ({
  icc: await readIcc(bytes),
  pixels: await decodePixels(bytes),
});

/** A small picture with a gradient, so that a changed pixel shows. */
export const makePicture = (channels: 3 | 4 = 3): Sharp => {
  const width = 40;
  const height = 24;
  const pixels = Buffer.alloc(width * height * channels);
  for (let index = 0; index < pixels.length; index += 1) {
    pixels[index] = (index * 7) % 251;
  }

  return sharp(pixels, { raw: { width, height, channels } });
};

/**
 * With `orientation: null` the picture keeps its colour space: sharp converts
 * to sRGB when it is asked to write an orientation.
 */
export const withPersonalData = (
  picture: Sharp,
  orientation: number | null = 6
): Sharp => {
  const tagged = picture
    .withExif({
      IFD0: { Make: "TestCam" },
      IFD2: { BodySerialNumber: "SN123" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "55/1 45/1 0/1" },
    })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><!-- Moscow --></x:xmpmeta>');

  return orientation === null ? tagged : tagged.withMetadata({ orientation });
};
