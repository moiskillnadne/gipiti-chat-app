import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildOrientationTiff } from "@/client/shared/images/metadata/exif-orientation";
import { toSendableImage } from "@/client/shared/images/to-sendable-image";

import { findPersonalStrings, readFixture, readPicture } from "./helpers";

vi.mock("@/lib/client-logger", () => ({ clientLog: { error: vi.fn() } }));

const toFile = (bytes: Buffer, name: string, type: string): File =>
  new File([new Uint8Array(bytes)], name, { type, lastModified: 42 });

const send = async (file: File): Promise<Buffer> =>
  Buffer.from(await (await toSendableImage(file)).arrayBuffer());

type Leftovers = {
  strings: string[];
  xmp: Buffer | undefined;
  iptc: Buffer | undefined;
  exif: string | undefined;
  orientation: number | undefined;
};

const readLeftovers = async (bytes: Buffer): Promise<Leftovers> => {
  const { exif, xmp, iptc, orientation } = await sharp(bytes).metadata();

  return {
    strings: findPersonalStrings(bytes),
    xmp,
    iptc,
    exif: exif?.toString("latin1").replace("Exif\0\0", ""),
    orientation,
  };
};

/** The EXIF is the orientation and nothing else, so no GPS directory either. */
const CLEAN: Leftovers = {
  strings: [],
  xmp: undefined,
  iptc: undefined,
  exif: Buffer.from(buildOrientationTiff(6)).toString("latin1"),
  orientation: 6,
};

/** The first libvips call of a run takes seconds on a busy machine. */
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn().mockRejectedValue(new Error("no decoder"))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("toSendableImage with a picture sent as it was picked", () => {
  it.each([
    ["gps-rotated.jpg", "image/jpeg"],
    ["gps-rotated.png", "image/png"],
  ] as const)("removes the metadata of %s", async (name, type) => {
    // Arrange
    const original = readFixture(name);

    // Act
    const sent = await send(toFile(original, name, type));

    // Assert
    expect(await readLeftovers(sent)).toEqual(CLEAN);
    expect(await readPicture(sent)).toEqual(await readPicture(original));
    expect(await sharp(sent).rotate().raw().toBuffer()).toEqual(
      await sharp(original).rotate().raw().toBuffer()
    );
  });

  it("removes it from a large JPEG whose conversion failed", async () => {
    // Arrange: over the compression threshold by what follows the picture
    const original = Buffer.concat([
      readFixture("gps-rotated.jpg"),
      Buffer.alloc(1_600_000),
    ]);

    // Act
    const sent = await send(toFile(original, "IMG_1.jpg", "image/jpeg"));

    // Assert
    expect(await readLeftovers(sent)).toEqual(CLEAN);
    expect(sent.length).toBeLessThan(10_000);
  });

  it("keeps the name, the type and the date", async () => {
    // Arrange
    const file = toFile(
      readFixture("gps-rotated.jpg"),
      "IMG_1.jpg",
      "image/jpeg"
    );

    // Act
    const sent = await toSendableImage(file);

    // Assert
    expect(sent).not.toBe(file);
    expect(sent).toMatchObject({
      name: "IMG_1.jpg",
      type: "image/jpeg",
      lastModified: 42,
    });
  });
});
