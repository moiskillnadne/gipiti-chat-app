const REDIS_URL_PATTERN = /^rediss?:\/\//;

/** The Redis URL the app is configured with (same lookup as resumable-stream). */
export const resolveRedisUrl = (): string | undefined =>
  process.env.REDIS_URL || process.env.KV_URL;

/** True for a `redis://` or `rediss://` URL (not an Upstash https REST URL). */
export const isRedisUrl = (url: string): boolean => REDIS_URL_PATTERN.test(url);
