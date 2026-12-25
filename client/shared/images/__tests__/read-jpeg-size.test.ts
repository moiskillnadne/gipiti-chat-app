import { describe, expect, it } from "vitest";

import { readJpegSize } from "@/client/shared/images/read-jpeg-size";

const START = [0xff, 0xd8];

const segment = (marker: number, payload: number[]): number[] => [
  0xff,
  marker,
  Math.floor((payload.length + 2) / 256),
  (payload.length + 2) % 256,
  ...payload,
];

const frame = (marker: number, width: number, height: number): number[] =>
  segment(marker, [
    8,
    Math.floor(height / 256),
    height % 256,
    Math.floor(width / 256),
    width % 256,
    3,
  ]);

const read = (...parts: number[][]) =>
  readJpegSize(new Uint8Array(parts.flat()));

describe("readJpegSize", () => {
  it.each([
    ["baseline", 0xc0],
    ["progressive", 0xc2],
  ])("reads a %s frame header", (_kind, marker) => {
    // Act
    const size = read(
      START,
      segment(0xdb, [0, 1, 2]),
      segment(0xc4, [0, 0, 9, 9, 9, 9]),
      frame(marker, 4032, 3024)
    );

    // Assert
    expect(size).toEqual({ width: 4032, height: 3024 });
  });

  it("skips the frame header of an EXIF thumbnail", () => {
    // Arrange
    const exif = segment(0xe1, [...START, ...frame(0xc0, 160, 120)]);

    // Act
    const size = read(START, exif, frame(0xc0, 8064, 6048));

    // Assert
    expect(size).toEqual({ width: 8064, height: 6048 });
  });

  it("passes over fill bytes before a marker", () => {
    // Act
    const size = read(START, [0xff, 0xff], frame(0xc0, 10, 20));

    // Assert
    expect(size).toEqual({ width: 10, height: 20 });
  });

  it.each([
    ["is empty", []],
    ["is a PNG", [0x89, 0x50, 0x4e, 0x47]],
    ["ends inside a segment", [...START, 0xff, 0xe1, 0xff, 0xff, 1, 2]],
    [
      "ends inside the frame header",
      [...START, ...frame(0xc0, 1, 1)].slice(0, 7),
    ],
    ["ends at a marker", [...START, 0xff]],
    ["has a segment length below 2", [...START, 0xff, 0xe0, 0, 0, 1]],
    ["has garbage between segments", [...START, 0x00, ...frame(0xc0, 1, 1)]],
    ["reaches the scan first", [...START, ...segment(0xda, [1])]],
    ["has a zero height", [...START, ...frame(0xc0, 100, 0)]],
  ])("is null for bytes that %s", (_case, bytes) => {
    // Act
    const size = readJpegSize(new Uint8Array(bytes));

    // Assert
    expect(size).toBeNull();
  });
});
