import { describe, expect, it } from "vitest";

import {
  buildOrientationTiff,
  readOrientation,
} from "@/client/shared/images/metadata/exif-orientation";

const ORIENTATIONS = [1, 2, 3, 4, 5, 6, 7, 8];

/** A big-endian TIFF whose IFD0 holds one other tag and the orientation. */
const bigEndianTiff = (orientation: number, type = 3): Uint8Array =>
  new Uint8Array([
    ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 2],
    ...[0x01, 0x0f, 0, 2, 0, 0, 0, 1, 0x41, 0, 0, 0],
    ...[0x01, 0x12, 0, type, 0, 0, 0, 1, 0, orientation, 0, 0],
    ...[0, 0, 0, 0],
  ]);

describe("readOrientation", () => {
  it.each(ORIENTATIONS)("reads %i in both byte orders", (orientation) => {
    // Act
    const little = readOrientation(buildOrientationTiff(orientation));
    const big = readOrientation(bigEndianTiff(orientation));

    // Assert
    expect([little, big]).toEqual([orientation, orientation]);
  });

  it.each([
    ["an empty block", new Uint8Array()],
    ["another byte order", new Uint8Array(26)],
    ["a mixed byte order", new Uint8Array([0x49, 0x4d, 42, 0, 8, 0, 0, 0])],
    ["a wrong magic number", bigEndianTiff(6).fill(0, 2, 4)],
    ["a directory outside the block", bigEndianTiff(6).fill(0xff, 4, 8)],
    ["an entry count past the end", bigEndianTiff(6).subarray(0, 24)],
    ["a tag of another type", bigEndianTiff(6, 4)],
    ["a value of 0", bigEndianTiff(0)],
    ["a value of 9", bigEndianTiff(9)],
  ])("gives 1 for %s", (_case, tiff) => {
    // Act
    const orientation = readOrientation(tiff);

    // Assert
    expect(orientation).toBe(1);
  });

  it("never throws on a block cut at any point", () => {
    // Arrange
    const tiff = bigEndianTiff(6);

    // Act
    const results = [...tiff.keys()].map((length) =>
      readOrientation(tiff.subarray(0, length))
    );

    // Assert
    expect(results.every((value) => value === 1 || value === 6)).toBe(true);
  });
});
