import { randomUUID } from "node:crypto";

import { createClient } from "redis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  createTurnStream,
  RESUMABLE_STREAM_START_TIMEOUT_MS,
} from "../resumable-turn-stream";
import { getStreamContext } from "../stream-context";

/**
 * Pins the root-cause fix on a real Redis: our publisher and subscriber carry
 * an `error` listener, so when Redis closes their sockets they reconnect and
 * the next turn gets a resumable stream instead of waiting in the offline
 * queue. Skipped unless `TEST_REDIS_URL` is set (the `integration` CI job sets
 * it). Only the two connections of this test are killed, by id: other files
 * share the server.
 */
const redisUrl = process.env.TEST_REDIS_URL;

type RedisClient = ReturnType<typeof createClient>;

// `after()` only exists inside a request; the library's keep-alive promise is
// simply observed here.
vi.mock("next/server", () => ({
  after: (promise: Promise<unknown>) => {
    promise.catch(() => {
      // the library logs its own failures
    });
  },
}));

// Records the clients that `stream-context.ts` creates, so the test knows
// their connection ids. The real client is returned.
const { createdClients } = vi.hoisted(() => ({
  createdClients: [] as unknown[],
}));
vi.mock("redis", async () => {
  const actual = await vi.importActual<typeof import("redis")>("redis");
  return {
    ...actual,
    createClient: (...args: Parameters<typeof actual.createClient>) => {
      const client = actual.createClient(...args);
      createdClients.push(client);
      return client;
    },
  };
});

const LOG_CONTEXT = { chatId: "chat-integration", turnId: "turn-integration" };

const readAll = async (stream: ReadableStream<string>): Promise<string> => {
  const reader = stream.getReader();
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      return text;
    }
    text += value;
  }
};

const POLL_TIMEOUT_MS = 3000;
const POLL_INTERVAL_MS = 25;
const KEY_PREFIX = "resumable-stream:rs";

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Polls until `check` is true; fails the test after `POLL_TIMEOUT_MS`. */
const waitUntil = async (
  description: string,
  check: () => boolean | Promise<boolean>
): Promise<void> => {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (!(await check())) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${description}`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
};

/** True when `spy` was called with `message` and an object holding `role`. */
const hasLoggedFor = (
  spy: { mock: { calls: unknown[][] } },
  message: string,
  role: string
): boolean =>
  spy.mock.calls.some(
    ([text, details]) =>
      text === message &&
      typeof details === "object" &&
      details !== null &&
      (details as { role?: string }).role === role
  );

let adminClient: RedisClient | undefined;

beforeAll(async () => {
  if (!redisUrl) {
    return;
  }
  adminClient = createClient({ url: redisUrl });
  adminClient.on("error", () => {
    // a failing admin connection fails the test through its commands
  });
  await adminClient.connect();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await adminClient?.quit();
  for (const client of createdClients.slice(1) as RedisClient[]) {
    await client.quit().catch(() => client.destroy());
  }
});

describe.skipIf(!redisUrl)("resumable streams on a real Redis", () => {
  it("reconnects after Redis closes both connections and streams resumably again", async () => {
    // Arrange
    vi.stubEnv("REDIS_URL", redisUrl);
    const streamContext = getStreamContext();
    expect(streamContext).not.toBeNull();
    // The admin client is the first one created; ours are the next two,
    // publisher then subscriber. Ids are read before the subscriber enters
    // subscribe mode, where it takes no ordinary commands.
    const [publisher, subscriber] = createdClients.slice(1) as RedisClient[];
    const connectionIds = await Promise.all([
      publisher.clientId(),
      subscriber.clientId(),
    ]);
    const makeStream = vi.fn(
      () =>
        new ReadableStream<string>({
          start(controller) {
            controller.enqueue("chunk");
            controller.close();
          },
        })
    );
    const onFallback = vi.fn();
    const warnSpy = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const infoSpy = vi.spyOn(console, "info").mockReturnValue(undefined);
    let lastStreamId = "";
    const createTurn = () => {
      lastStreamId = `integration-${randomUUID()}`;
      return createTurnStream({
        streamContext: streamContext as NonNullable<typeof streamContext>,
        streamId: lastStreamId,
        makeStream,
        logContext: LOG_CONTEXT,
        onFallback,
      });
    };
    const firstTurn = await createTurn();
    expect(await readAll(firstTurn.stream)).toBe("chunk");

    // The library's cleanup of the first turn (sentinel DONE, unsubscribe)
    // runs inside its read loop: killing a connection under it would be an
    // unhandled rejection. Wait until it is finished.
    const sentinelKey = `${KEY_PREFIX}:sentinel:${lastStreamId}`;
    const requestChannel = `${KEY_PREFIX}:request:${lastStreamId}`;
    await waitUntil("the first turn's cleanup", async () => {
      const sentinel = await adminClient?.get(sentinelKey);
      const subscribers = await adminClient?.pubSubNumSub(requestChannel);
      return sentinel === "DONE" && subscribers?.[requestChannel] === 0;
    });
    await sleep(100);

    // Act
    for (const id of connectionIds) {
      await adminClient?.clientKill({ filter: "ID", id });
    }
    // Start the second turn only once both clients have seen the drop, so its
    // SET waits in the offline queue while they reconnect (the production
    // case). No error listener of the test's own: the one in
    // stream-context.ts is what is under test.
    await waitUntil("both clients to log the drop", () =>
      ["publisher", "subscriber"].every((role) =>
        hasLoggedFor(warnSpy, "[chat-stream] redis client error", role)
      )
    );
    const startedAt = Date.now();
    const secondTurn = await createTurn();
    const elapsedMs = Date.now() - startedAt;

    // Assert
    expect(firstTurn.isResumable).toBe(true);
    expect(secondTurn.isResumable).toBe(true);
    expect(onFallback).not.toHaveBeenCalled();
    expect(elapsedMs).toBeLessThan(RESUMABLE_STREAM_START_TIMEOUT_MS);
    expect(await readAll(secondTurn.stream)).toBe("chunk");
    expect(makeStream).toHaveBeenCalledTimes(2);
    await waitUntil("both clients to log the reconnect", () =>
      ["publisher", "subscriber"].every((role) =>
        hasLoggedFor(infoSpy, "[chat-stream] redis client reconnected", role)
      )
    );
  }, 30_000);
});
