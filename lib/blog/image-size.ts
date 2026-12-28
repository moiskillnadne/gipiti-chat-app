import "server-only";

import path from "node:path";
import sharp from "sharp";

// Only these files are shipped with the article function (`next.config.ts`),
// which renders the page again on revalidation.
const BODY_IMAGES_PREFIX = "/images/blog/";
const BODY_IMAGES_DIR = path.join(process.cwd(), "public", "images", "blog");

/**
 * The real size of a body image, so it takes its place before it loads. `null`
 * for any other address or an unreadable file: the image is then served as is.
 */
export const readImageSize = async (
  src: string
): Promise<{ width: number; height: number } | null> => {
  if (!src.startsWith(BODY_IMAGES_PREFIX)) {
    return null;
  }

  try {
    // The address is percent-encoded, the file name on the disk is not.
    const name = decodeURIComponent(src.slice(BODY_IMAGES_PREFIX.length));
    const file = path.join(BODY_IMAGES_DIR, name);

    if (!file.startsWith(`${BODY_IMAGES_DIR}${path.sep}`)) {
      return null;
    }

    const { width, height } = await sharp(file).metadata();

    return width && height ? { width, height } : null;
  } catch (error) {
    console.warn("[blog] cannot read an image size", { src, error });
    return null;
  }
};
