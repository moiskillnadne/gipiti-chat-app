import { head, put } from "@vercel/blob";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  type FakeBlobStore,
  startFakeBlobStore,
  TEST_BLOB_TOKEN,
} from "@/server/modules/uploads/__integration__/fake-blob-store";
import { BlobStoreError } from "../blob-store-error";
import { BlobTimeLimitError, withBlobTimeLimit } from "../blob-time-limit";
import { headBlobByPathname, STORE_HEAD_TIMEOUT_MS } from "../store";

// The real SDK against a fake store, with its own retries left as they are:
// `VERCEL_BLOB_RETRIES` is deliberately not set.

const LIMIT_MS = 300;
const STALL_MS = 3000;
const SLACK_MS = 700;

let store: FakeBlobStore;

beforeAll(async () => {
  store = await startFakeBlobStore();
});

afterEach(() => {
  store.clear();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await store.close();
});

const useStore = (): void => {
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", TEST_BLOB_TOKEN);
  vi.stubEnv("VERCEL_BLOB_API_URL", store.apiUrl);
};

const elapsedSince = (startedAt: number): number => Date.now() - startedAt;

const writeWithLimit = (callerSignal?: AbortSignal): Promise<unknown> =>
  withBlobTimeLimit(
    LIMIT_MS,
    (abortSignal) =>
      put("u/a/file.txt", Buffer.from("x"), {
        access: "public",
        token: TEST_BLOB_TOKEN,
        abortSignal,
      }),
    callerSignal
  );

describe("withBlobTimeLimit", () => {
  it("rejects at the limit and drops the request when the store stalls", async () => {
    // Arrange
    useStore();
    store.setDelayMs(STALL_MS);
    const startedAt = Date.now();

    // Act
    const writing = writeWithLimit();

    // Assert
    await expect(writing).rejects.toBeInstanceOf(BlobTimeLimitError);
    expect(elapsedSince(startedAt)).toBeLessThan(LIMIT_MS + SLACK_MS);
    await vi.waitFor(() => expect(store.inFlightRequests()).toBe(0));
  });

  it("rejects at the limit while the SDK waits between retries", async () => {
    // Arrange
    useStore();
    store.failNextCalls(100);
    const startedAt = Date.now();

    // Act
    const reading = withBlobTimeLimit(LIMIT_MS, (abortSignal) =>
      head("https://example.test/u/a/file.txt", {
        token: TEST_BLOB_TOKEN,
        abortSignal,
      })
    );

    // Assert
    await expect(reading).rejects.toBeInstanceOf(BlobTimeLimitError);
    expect(elapsedSince(startedAt)).toBeLessThan(LIMIT_MS + SLACK_MS);
  });

  it("rejects with the caller's reason when the caller cancels first", async () => {
    // Arrange
    useStore();
    store.setDelayMs(STALL_MS);
    const caller = new AbortController();
    const reason = new Error("stopped by the user");
    setTimeout(() => caller.abort(reason), LIMIT_MS / 3);

    // Act / Assert
    await expect(writeWithLimit(caller.signal)).rejects.toBe(reason);
    await vi.waitFor(() => expect(store.inFlightRequests()).toBe(0));
  });

  it("does not start a call for a caller that has already cancelled", async () => {
    // Arrange
    const run = vi.fn<() => Promise<void>>();

    // Act
    const calling = withBlobTimeLimit(LIMIT_MS, run, AbortSignal.abort());

    // Assert
    await expect(calling).rejects.toMatchObject({ name: "AbortError" });
    expect(run).not.toHaveBeenCalled();
  });

  it("answers with the result of a call that finishes in time", async () => {
    // Act / Assert
    await expect(
      withBlobTimeLimit(LIMIT_MS, () => Promise.resolve("done"))
    ).resolves.toBe("done");
  });
});

describe("a store call", () => {
  it(
    "fails as a store error at its own limit",
    async () => {
      // Arrange
      useStore();
      store.setDelayMs(STORE_HEAD_TIMEOUT_MS + STALL_MS);
      const startedAt = Date.now();

      // Act
      const reading = headBlobByPathname("u/a/file.txt");

      // Assert
      await expect(reading).rejects.toBeInstanceOf(BlobStoreError);
      expect(elapsedSince(startedAt)).toBeLessThan(
        STORE_HEAD_TIMEOUT_MS + SLACK_MS
      );
    },
    STORE_HEAD_TIMEOUT_MS * 3
  );
});
