import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { stripJpeg } from "@/client/shared/images/metadata/strip-jpeg";

import {
  findPersonalStrings,
  makePicture,
  readFixture,
  readPicture,
  strip,
  withPersonalData,
} from "./helpers";

const segment = (marker: number, payload: Buffer | number[]): Buffer => {
  const length = payload.length + 2;

  return Buffer.concat([
    Buffer.from([0xff, marker, Math.floor(length / 256), length % 256]),
    Buffer.from(payload),
  ]);
};

/** A grey 32 x 8 JPEG with a restart marker after each of its four blocks. */
const restartJpeg = (): Buffer =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xfe, Buffer.from("hello")),
    segment(0xdb, [0, ...new Array(64).fill(16)]),
    segment(0xc0, [8, 0, 8, 0, 32, 1, 1, 0x11, 0]),
    // One code of one bit in each table: DC category 4, AC end of block.
    segment(0xc4, [0x00, 1, ...new Array(15).fill(0), 4]),
    segment(0xc4, [0x10, 1, ...new Array(15).fill(0), 0]),
    segment(0xdd, [0, 1]),
    segment(0xda, [1, 1, 0x00, 0, 63, 0]),
    Buffer.from([0x43, 0xff, 0xd0, 0x4b, 0xff, 0xd1, 0x53, 0xff, 0xd2, 0x5b]),
    Buffer.from([0xff, 0xd9]),
  ]);

/** Puts bytes right after the start marker. */
const insert = (jpeg: Buffer, ...extra: Buffer[]): Buffer =>
  Buffer.concat([jpeg.subarray(0, 2), ...extra, jpeg.subarray(2)]);

describe("stripJpeg", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "keeps orientation %i and the turned pixels",
    async (orientation) => {
      // Arrange
      const input = await withPersonalData(makePicture(), orientation)
        .jpeg()
        .toBuffer();

      // Act
      const output = strip(stripJpeg, input);

      // Assert
      const metadata = await sharp(output).metadata();
      expect(metadata.orientation ?? 1).toBe(orientation);
      expect(metadata.exif === undefined).toBe(orientation === 1);
      expect(await sharp(output).rotate().raw().toBuffer()).toEqual(
        await sharp(input).rotate().raw().toBuffer()
      );
      expect(findPersonalStrings(output)).toEqual([]);
      expect(await readPicture(output)).toEqual(await readPicture(input));
    }
  );

  it.each([
    ["baseline", "srgb", () => makePicture().jpeg()],
    ["progressive", "srgb", () => makePicture().jpeg({ progressive: true })],
    ["grayscale", "b-w", () => makePicture().toColourspace("b-w").jpeg()],
    ["CMYK", "cmyk", () => makePicture().toColourspace("cmyk").jpeg()],
    ["P3", "srgb", () => makePicture().withIccProfile("p3").jpeg()],
  ])("does not re-encode a %s picture", async (_case, space, encode) => {
    // Arrange
    const input = await withPersonalData(encode(), null).toBuffer();

    // Act
    const output = strip(stripJpeg, input);

    // Assert
    expect((await sharp(output).metadata()).space).toBe(space);
    expect(output.length).toBeLessThan(input.length);
    // Adobe's colour marker tells how CMYK is stored.
    expect(output.includes("Adobe")).toBe(space === "cmyk");
    expect(findPersonalStrings(output)).toEqual([]);
    expect(await readPicture(output)).toEqual(await readPicture(input));
  });

  it("keeps restart markers", async () => {
    // Arrange
    const input = restartJpeg();

    // Act
    const output = strip(stripJpeg, input);

    // Assert
    expect(output.length).toBe(input.length - "hello".length - 4);
    expect(findPersonalStrings(output)).toEqual([]);
    expect(await readPicture(output)).toEqual(await readPicture(input));
  });

  it("keeps the whole scan when a stuffed byte is damaged", () => {
    // Arrange: `FF 00` turned into the reserved `FF 45`; read as a segment, it
    // would be two bytes long and what follows would be dropped as junk
    const picture = restartJpeg();
    const damaged = Buffer.concat([
      picture.subarray(0, -2),
      Buffer.from([0xff, 0x45, 0x00, 0x02, 0x12, 0xff, 0xd3, 0x43, 0xff, 0xd9]),
    ]);

    // Act
    const output = strip(stripJpeg, damaged);

    // Assert
    expect(output.subarray(-16)).toEqual(damaged.subarray(-16));
  });

  it("keeps every part of an ICC profile", () => {
    // Arrange
    const first = segment(0xe2, Buffer.from("ICC_PROFILE\0\x01\x02aaa"));
    const second = segment(0xe2, Buffer.from("ICC_PROFILE\0\x02\x02bbb"));
    const other = segment(0xe2, Buffer.from("MPF\0Moscow"));
    const input = insert(restartJpeg(), first, other, second);

    // Act
    const output = strip(stripJpeg, input);

    // Assert
    expect(output.includes(first)).toBe(true);
    expect(output.includes(second)).toBe(true);
    expect(output.includes("MPF")).toBe(false);
  });

  it("drops a second picture and a video after the end", async () => {
    // Arrange
    const picture = await makePicture().jpeg().toBuffer();
    const second = await withPersonalData(makePicture()).jpeg().toBuffer();
    const video = Buffer.from("\0\0\0\x18ftypmp42 Moscow");

    // Act
    const output = strip(stripJpeg, Buffer.concat([picture, second, video]));

    // Assert
    expect(output).toEqual(picture);
  });

  it("walks past the end marker of an EXIF thumbnail", async () => {
    // Arrange
    const thumbnail = await makePicture().jpeg().toBuffer();
    const exif = segment(
      0xe1,
      Buffer.concat([Buffer.from("Exif\0\0"), thumbnail])
    );
    const picture = await makePicture().jpeg().toBuffer();

    // Act
    const output = strip(stripJpeg, insert(picture, exif));

    // Assert
    expect(output).toEqual(picture);
  });

  it("passes over fill bytes and junk between segments", async () => {
    // Arrange
    const picture = await makePicture().jpeg().toBuffer();
    const input = insert(
      picture,
      Buffer.from([0xff, 0xff]),
      segment(0xfe, Buffer.from("hello")),
      Buffer.from("junk SN123\xff\0 more"),
      segment(0xed, Buffer.from("Photoshop 3.0\0Moscow"))
    );

    // Act
    const output = strip(stripJpeg, input);

    // Assert
    expect(output).toEqual(picture);
  });

  it("never throws on a file cut at any point", () => {
    // Arrange
    const input = readFixture("gps-rotated.jpg");

    // Act
    const cut = () => {
      for (let length = 0; length <= input.length; length += 1) {
        strip(stripJpeg, input.subarray(0, length));
      }
    };

    // Assert
    expect(cut).not.toThrow();
  });
});
