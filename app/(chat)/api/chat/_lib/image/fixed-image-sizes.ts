/**
 * Dedicated image models that must be told an exact `size`, never an
 * `aspectRatio`: either they are billed by the pixels they render, or their
 * gateway adapter does not support `aspectRatio` at all.
 *
 * FLUX 3.1 Image (probed 2026-12-11): a call with no size, or with only an
 * aspectRatio, renders about 1 MP but is billed at the $0.14 top tier; a
 * `size` of 1024x1024 or 1344x768 is billed $0.015. An edit with no size is
 * billed $0.14 too.
 *
 * MiniMax H3 Image: the default render is 16 MP (5472x3072 for 16:9) and an
 * edit with no size returns 4096x4096 at $0.073; `size` and `aspectRatio`
 * together are a 400 ("size cannot be combined with aspect_ratio"). The sizes
 * below keep one pixel budget of about 2 MP (1440x1440 was accepted, $0.021).
 *
 * Recraft V4.1 Pro (probed 2026-12-13): the gateway drops `aspectRatio` with a
 * warning ("not supported, use size") and the model picks its own ratio. `size`
 * is honoured exactly and the price is flat ($0.21). Each ratio has exactly
 * one valid 2K size (Recraft's API appendix).
 *
 * Muse Image 2.0 (probed 2026-12-22): `aspectRatio` is dropped with a warning
 * ("Use `size` instead"), and with no size the model picks the ratio itself.
 * These sizes were honoured exactly; the price is flat ($0.01).
 */
export type FixedImageSize = `${number}x${number}`;

export type FixedImageSizeTable = {
  /** Size for each aspect ratio the model's picker offers. */
  sizes: Record<string, FixedImageSize>;
  /**
   * The picker option used when the requested ratio has no entry (a setting
   * the picker never offered). A missed lookup must still send a size: sending
   * nothing is the expensive path.
   */
  fallbackAspectRatio: string;
};

/** Keyed by gateway model id. */
export const FIXED_IMAGE_SIZE_TABLES: Record<string, FixedImageSizeTable> = {
  "bfl/flux-3.1-image": {
    sizes: {
      "1:1": "1024x1024",
      "16:9": "1344x768",
      "9:16": "768x1344",
    },
    fallbackAspectRatio: "1:1",
  },
  "minimax/minimax-h3-image": {
    sizes: {
      "1:1": "1440x1440",
      "16:9": "1920x1080",
      "9:16": "1080x1920",
    },
    fallbackAspectRatio: "1:1",
  },
  "recraft/recraft-v4.1-pro": {
    sizes: {
      "1:1": "2048x2048",
      "4:3": "2432x1792",
      "3:4": "1792x2432",
      "16:9": "2688x1536",
      "9:16": "1536x2688",
      "3:2": "2560x1664",
      "2:3": "1664x2560",
    },
    fallbackAspectRatio: "1:1",
  },
  "meta/muse-image-2.0": {
    sizes: {
      "1:1": "1536x1536",
      "4:3": "1792x1344",
      "3:4": "1344x1792",
      "16:9": "2048x1152",
      "9:16": "1152x2048",
      "3:2": "1824x1216",
      "2:3": "1216x1824",
    },
    fallbackAspectRatio: "1:1",
  },
};

/**
 * The `size` to send for a gateway model that needs one, or undefined for a
 * model that does not use a fixed size table.
 */
export const resolveFixedImageSize = (
  gatewayModelId: string,
  aspectRatio: string | undefined
): FixedImageSize | undefined => {
  const table = FIXED_IMAGE_SIZE_TABLES[gatewayModelId];
  if (!table) {
    return;
  }
  return (
    table.sizes[aspectRatio ?? ""] ?? table.sizes[table.fallbackAspectRatio]
  );
};
