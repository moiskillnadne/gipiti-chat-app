import { after } from "next/server";
import { createClient } from "redis";
import {
  createResumableStreamContext,
  type ResumableStreamContext,
} from "resumable-stream";

import { isRedisUrl, resolveRedisUrl } from "./redis-url";

/**
 * The resumable-stream context, built on our own Redis clients. The library's
 * default clients have no `error` listener: when Redis closes an idle socket
 * the emit throws, the reconnect never runs and every later command waits in
 * the offline queue forever, which hung `POST /api/chat` until the function
 * timeout. Ours log the error and so reconnect.
 */

type ClientRole = "publisher" | "subscriber";

let globalStreamContext: ResumableStreamContext | null = null;
// "Disabled" is decided once per process: no URL or a URL we cannot use.
let isStreamContextDisabled = false;

const createRedisClient = (
  url: string,
  role: ClientRole
): ReturnType<typeof createClient> => {
  const client = createClient({ url });
  // Before connecting: an unhandled `error` event breaks the reconnect. While
  // Redis is down every reconnect attempt emits `error` (about one a second),
  // so only the first error of an episode is logged, and the recovery.
  let isInEpisode = false;
  client.on("error", (error: unknown) => {
    if (isInEpisode) {
      return;
    }
    isInEpisode = true;
    console.warn("[chat-stream] redis client error", {
      role,
      error: error instanceof Error ? error.message : String(error),
    });
  });
  client.on("ready", () => {
    if (!isInEpisode) {
      return;
    }
    isInEpisode = false;
    console.info("[chat-stream] redis client reconnected", { role });
  });
  // Not awaited: commands issued before the socket is ready are queued. The
  // library does not connect clients that are passed in.
  client.connect().catch((error: unknown) => {
    console.warn("[chat-stream] redis connect failed", { role }, error);
  });
  return client;
};

/**
 * Lazily create the Redis-backed resumable stream context. Returns null (and
 * logs once) when REDIS_URL is missing or not a redis:// URL — resumable
 * streams degrade gracefully.
 */
export function getStreamContext(): ResumableStreamContext | null {
  if (globalStreamContext || isStreamContextDisabled) {
    return globalStreamContext;
  }

  // Same lookup as the library's default clients.
  const url = resolveRedisUrl();
  if (!url) {
    isStreamContextDisabled = true;
    console.log(" > Resumable streams are disabled due to missing REDIS_URL");
    return null;
  }
  if (!isRedisUrl(url)) {
    isStreamContextDisabled = true;
    console.warn(
      "[chat-stream] resumable streams are disabled: the Redis URL is not redis:// or rediss://"
    );
    return null;
  }

  try {
    globalStreamContext = createResumableStreamContext({
      waitUntil: after,
      publisher: createRedisClient(url, "publisher"),
      subscriber: createRedisClient(url, "subscriber"),
    });
  } catch (error: unknown) {
    isStreamContextDisabled = true;
    console.error("[chat-stream] could not create the stream context", error);
  }

  return globalStreamContext;
}
