import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  ANTHROPIC_IMAGE_LIMITS,
  classifySource,
  FIT_LONG_SIDE_PX,
  fitImageBytes,
  type ImageFacts,
  type ImageInputLimits,
} from "../fit-image-bytes";

const NOISE_LIMITS: ImageInputLimits = { maxSidePx: 1000, maxBytes: 1_500_000 };

const toBytes = (buffer: Buffer): Uint8Array => new Uint8Array(buffer);

const solidImage = async (
  width: number,
  height: number,
  format: "png" | "jpeg",
  orientation?: number
): Promise<Uint8Array> => {
  const base = sharp({
    create: { width, height, channels: 3, background: "#3366cc" },
  });
  const pipeline = orientation ? base.withMetadata({ orientation }) : base;
  return toBytes(
    format === "png"
      ? await pipeline.png().toBuffer()
      : await pipeline.jpeg().toBuffer()
  );
};

const noiseImage = async (
  width: number,
  height: number,
  format: "png" | "jpeg"
): Promise<Uint8Array> => {
  const raw = Buffer.alloc(width * height * 3);
  // A cheap deterministic generator: noise that PNG cannot compress.
  let state = 123_456_789;
  for (let index = 0; index < raw.length; index += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    raw[index] = state & 255;
  }
  const pipeline = sharp(raw, { raw: { width, height, channels: 3 } });
  return toBytes(
    format === "png"
      ? await pipeline.png().toBuffer()
      : await pipeline.jpeg().toBuffer()
  );
};

const NOISE_PNG_TIMEOUT_MS = 20_000;

describe("fitImageBytes", () => {
  it("returns fits for a small JPEG", async () => {
    const bytes = await solidImage(100, 80, "jpeg");

    const result = await fitImageBytes(bytes, NOISE_LIMITS);

    expect(result).toEqual({ kind: "fits", width: 100, height: 80 });
  });

  it("shrinks a PNG that is too tall to the target long side and keeps PNG", async () => {
    const bytes = await solidImage(300, 9000, "png");

    const result = await fitImageBytes(bytes, ANTHROPIC_IMAGE_LIMITS);

    expect(result.kind).toBe("fitted");
    if (result.kind !== "fitted") {
      return;
    }
    expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(
      FIT_LONG_SIDE_PX
    );
    expect(result.mediaType).toBe("image/png");
    expect(result.bytes.byteLength).toBeLessThanOrEqual(
      ANTHROPIC_IMAGE_LIMITS.maxBytes
    );
    expect(result.sourceHeight).toBe(9000);
  });

  it(
    "re-encodes a noise PNG over the byte limit as a JPEG under it",
    async () => {
      const bytes = await noiseImage(1000, 1000, "png");
      expect(bytes.byteLength).toBeGreaterThan(NOISE_LIMITS.maxBytes);

      const result = await fitImageBytes(bytes, NOISE_LIMITS);

      expect(result.kind).toBe("fitted");
      if (result.kind !== "fitted") {
        return;
      }
      expect(result.mediaType).toBe("image/jpeg");
      expect(result.bytes.byteLength).toBeLessThanOrEqual(
        NOISE_LIMITS.maxBytes
      );
    },
    NOISE_PNG_TIMEOUT_MS
  );

  it("applies the EXIF orientation", async () => {
    const bytes = await solidImage(9000, 100, "jpeg", 6);

    const result = await fitImageBytes(bytes, ANTHROPIC_IMAGE_LIMITS);

    expect(result.kind).toBe("fitted");
    if (result.kind !== "fitted") {
      return;
    }
    expect(result.height).toBeGreaterThan(result.width);
    expect(result.height).toBeLessThanOrEqual(FIT_LONG_SIDE_PX);
  });

  it("rejects bytes that are not an image", async () => {
    const garbage = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

    await expect(fitImageBytes(garbage, NOISE_LIMITS)).rejects.toThrow();
  });

  it(
    "gives byte-identical output for the same input",
    async () => {
      const bytes = await noiseImage(1000, 1000, "png");

      const first = await fitImageBytes(bytes, NOISE_LIMITS);
      const second = await fitImageBytes(bytes, NOISE_LIMITS);

      expect(first.kind).toBe("fitted");
      expect(first).toEqual(second);
    },
    NOISE_PNG_TIMEOUT_MS
  );

  it("reports too_many_pixels without decoding a huge image", async () => {
    const bytes = await solidImage(15_000, 15_000, "png");

    const result = await fitImageBytes(bytes, ANTHROPIC_IMAGE_LIMITS);

    expect(result).toEqual({
      kind: "too_many_pixels",
      width: 15_000,
      height: 15_000,
    });
  });

  it("reports unfittable when even the smallest attempt is too big", async () => {
    const bytes = await noiseImage(1000, 1000, "png");

    const result = await fitImageBytes(bytes, {
      maxSidePx: 1000,
      maxBytes: 100,
    });

    expect(result.kind).toBe("unfittable");
  });

  it("fits a JPEG whose tail is cut off instead of refusing it", async () => {
    const whole = await solidImage(9000, 3000, "jpeg");
    const truncated = whole.slice(0, whole.byteLength - 40);

    const result = await fitImageBytes(truncated, ANTHROPIC_IMAGE_LIMITS);

    expect(result.kind).toBe("fitted");
  });

  it("refuses SVG bytes that are over the limits, without rasterizing them", async () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="9000" height="9000">' +
        '<rect width="9000" height="9000" fill="red"/></svg>'
    );

    const result = await fitImageBytes(svg, ANTHROPIC_IMAGE_LIMITS);

    expect(result.kind).toBe("unsupported_format");
  });
});

describe("classifySource", () => {
  const facts = (overrides: Partial<ImageFacts>): ImageFacts => ({
    width: 14_000,
    height: 14_000,
    bytes: 2_000_000,
    format: "png",
    decodeBytes: 14_000 * 14_000 * 4,
    isProgressive: false,
    ...overrides,
  });

  it("keeps an image that fits whatever its format", () => {
    const result = classifySource(
      facts({ width: 100, height: 100, format: "svg" }),
      ANTHROPIC_IMAGE_LIMITS
    );

    expect(result).toBe("fits");
  });

  it("streams a plain PNG and a JPEG however large they are", () => {
    expect(classifySource(facts({}), ANTHROPIC_IMAGE_LIMITS)).toBe("needs_fit");
    expect(
      classifySource(facts({ format: "jpeg" }), ANTHROPIC_IMAGE_LIMITS)
    ).toBe("needs_fit");
  });

  it.each([
    ["an interlaced PNG", { format: "png", isProgressive: true }],
    ["a WebP", { format: "webp" }],
    ["a GIF", { format: "gif" }],
  ])("gives up on %s whose full decode is too big", (_name, overrides) => {
    expect(classifySource(facts(overrides), ANTHROPIC_IMAGE_LIMITS)).toBe(
      "too_many_pixels"
    );
  });

  it("decodes a small GIF over the byte limit", () => {
    const small = facts({
      format: "gif",
      bytes: 5_000_000,
      width: 3000,
      height: 3000,
      decodeBytes: 3000 * 3000 * 4,
    });

    expect(classifySource(small, ANTHROPIC_IMAGE_LIMITS)).toBe("needs_fit");
  });

  it("refuses formats outside the allowlist", () => {
    const result = classifySource(
      facts({ format: "tiff" }),
      ANTHROPIC_IMAGE_LIMITS
    );

    expect(result).toBe("unsupported_format");
  });
});
