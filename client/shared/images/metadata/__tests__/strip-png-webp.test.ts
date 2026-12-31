import { crc32 } from "node:zlib";

import sharp, { type Sharp } from "sharp";
import { describe, expect, it } from "vitest";

import { stripPng } from "@/client/shared/images/metadata/strip-png";
import { stripWebp } from "@/client/shared/images/metadata/strip-webp";

import {
  decodePixels,
  findPersonalStrings,
  makePicture,
  readFixture,
  readPicture,
  strip,
  withPersonalData,
} from "./helpers";

const pngChunk = (type: string, data: string): Buffer => {
  const body = Buffer.from(`${type}${data}`, "latin1");
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);

  return chunk;
};

/** Puts chunks right after IHDR. */
const insert = (png: Buffer, ...chunks: Buffer[]): Buffer =>
  Buffer.concat([png.subarray(0, 33), ...chunks, png.subarray(33)]);

/** Every trace of the personal data, and the orientation that must stay. */
type Leftovers = {
  strings: string[];
  hasXmp: boolean;
  hasMake: boolean;
  orientation: number | undefined;
};

const readLeftovers = async (bytes: Buffer): Promise<Leftovers> => {
  const { exif, xmp, orientation } = await sharp(bytes).metadata();

  return {
    strings: findPersonalStrings(bytes),
    hasXmp: xmp !== undefined,
    hasMake: exif?.includes("TestCam") ?? false,
    orientation,
  };
};

const CLEAN = {
  strings: [],
  hasXmp: false,
  hasMake: false,
  orientation: 6,
};

const makeAnimation = (): Sharp => {
  const pixels = Buffer.alloc(8 * 16 * 3, 10);
  pixels.fill(200, pixels.length / 2);

  return sharp(pixels, {
    raw: { width: 8, height: 16, channels: 3, pageHeight: 8 },
  });
};

describe("stripPng", () => {
  it.each([
    ["RGB", () => makePicture().png()],
    ["palette with transparency", () => makePicture(4).png({ palette: true })],
    ["16-bit", () => makePicture().toColourspace("rgb16").png()],
    ["interlaced", () => makePicture(4).png({ progressive: true })],
  ])("does not re-encode a %s picture", async (_case, encode) => {
    // Arrange
    const input = insert(
      await withPersonalData(encode()).toBuffer(),
      pngChunk("tEXt", "Comment\0hello"),
      pngChunk("caBX", "Moscow"),
      pngChunk("prVt", "SN123")
    );

    // Act
    const output = strip(stripPng, input);

    // Assert
    expect(await readLeftovers(output)).toEqual(CLEAN);
    expect(await readPicture(output)).toEqual(await readPicture(input));
  });

  it("writes the orientation chunk with a correct checksum", () => {
    // Act
    const output = strip(stripPng, readFixture("gps-rotated.png"));

    // Assert
    const start = output.indexOf("eXIf");
    const length = output.readUInt32BE(start - 4);
    expect(output.readUInt32BE(start + 4 + length)).toBe(
      crc32(output.subarray(start, start + 4 + length))
    );
  });

  it("drops what follows IEND", async () => {
    // Arrange
    const picture = await makePicture().png().toBuffer();

    // Act
    const output = strip(
      stripPng,
      Buffer.concat([picture, Buffer.from("Moscow")])
    );

    // Assert
    expect(output).toEqual(picture);
  });

  it("never throws on a file cut at any point", () => {
    // Arrange
    const input = readFixture("gps-rotated.png").subarray(0, 700);

    // Act
    const cut = () => {
      for (let length = 0; length <= input.length; length += 1) {
        strip(stripPng, input.subarray(0, length));
      }
    };

    // Assert
    expect(cut).not.toThrow();
  });
});

describe("stripWebp", () => {
  it.each([
    ["lossy", () => makePicture().webp()],
    ["lossless", () => makePicture().webp({ lossless: true })],
    ["transparent", () => makePicture(4).webp()],
    ["animated", () => makeAnimation().webp()],
    ["P3", () => makePicture().withIccProfile("p3").webp()],
  ])("does not re-encode a %s picture", async (_case, encode) => {
    // Arrange
    const input = await withPersonalData(encode()).toBuffer();
    const untouched = Buffer.from(input);

    // Act
    const output = strip(stripWebp, input);

    // Assert
    expect(input).toEqual(untouched);
    expect(output.readUInt32LE(4)).toBe(output.length - 8);
    // EXIF flag set for the orientation, XMP flag cleared.
    expect(output[output.indexOf("VP8X") + 8] & 0x0c).toBe(0x08);
    expect(await readLeftovers(output)).toEqual(CLEAN);
    expect(await readPicture(output)).toEqual(await readPicture(input));
  });

  it("clears the flags when no orientation is needed", async () => {
    // Arrange
    const input = await withPersonalData(makePicture().webp(), 1).toBuffer();

    // Act
    const output = strip(stripWebp, input);

    // Assert
    expect(output.includes("EXIF")).toBe(false);
    expect(output[output.indexOf("VP8X") + 8] & 0x0c).toBe(0);
    expect(await decodePixels(output)).toEqual(await decodePixels(input));
  });

  it("drops what follows the RIFF size", async () => {
    // Arrange
    const picture = await makePicture().webp().toBuffer();

    // Act
    const output = strip(
      stripWebp,
      Buffer.concat([picture, Buffer.from("Moscow")])
    );

    // Assert
    expect(output).toEqual(picture);
  });

  it("drops an odd chunk with its padding and reads a prefixed EXIF", async () => {
    // Arrange
    const source = await withPersonalData(makePicture().webp()).toBuffer();
    const chunk = (type: string, data: Buffer): Buffer => {
      const header = Buffer.alloc(8);
      header.write(type);
      header.writeUInt32LE(data.length, 4);

      return Buffer.concat([header, data, Buffer.alloc(data.length % 2)]);
    };
    const exifStart = source.indexOf("EXIF");
    const tiff = source.subarray(
      exifStart + 8,
      exifStart + 8 + source.readUInt32LE(exifStart + 4)
    );
    const prefix = tiff.subarray(0, 4).toString() === "Exif" ? "" : "Exif\0\0";
    const input = Buffer.concat([
      source.subarray(0, exifStart),
      chunk("odd ", Buffer.from("SN123..")),
      chunk("EXIF", Buffer.concat([Buffer.from(prefix), tiff])),
    ]);
    input.writeUInt32LE(input.length - 8, 4);

    // Act
    const output = strip(stripWebp, input);

    // Assert
    expect(findPersonalStrings(output)).toEqual([]);
    expect((await sharp(output).metadata()).orientation).toBe(6);
  });

  it("never throws on a file cut at any point", async () => {
    // Arrange
    const input = await withPersonalData(makePicture().webp()).toBuffer();

    // Act
    const cut = () => {
      for (let length = 0; length <= input.length; length += 1) {
        strip(stripWebp, input.subarray(0, length));
      }
    };

    // Assert
    expect(cut).not.toThrow();
  });
});
