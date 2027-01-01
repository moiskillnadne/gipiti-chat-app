import type { AppRelease } from "./release-schema";

/**
 * The Android app's release that the site gives out, or null while there is
 * none: then `/app` and its downloads are 404. How to publish and take back:
 * `CLAUDE.md` beside this file.
 */
export const PUBLISHED_RELEASE: AppRelease | null = null;
