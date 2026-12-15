import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type FakeClient = {
  on: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn>;
  emit: (event: string, error?: Error) => void;
};

const { createClientMock, createContextMock, afterMock } = vi.hoisted(() => ({
  createClientMock: vi.fn(),
  createContextMock: vi.fn(),
  afterMock: vi.fn(),
}));

vi.mock("redis", () => ({ createClient: createClientMock }));
vi.mock("resumable-stream", () => ({
  createResumableStreamContext: createContextMock,
}));
vi.mock("next/server", () => ({ after: afterMock }));

const buildFakeClient = (): FakeClient => {
  const listeners = new Map<string, (error?: Error) => void>();
  return {
    on: vi.fn((event: string, listener: (error?: Error) => void) => {
      listeners.set(event, listener);
    }),
    connect: vi.fn().mockResolvedValue(undefined),
    emit: (event, error) => listeners.get(event)?.(error),
  };
};

const loadGetStreamContext = async () =>
  (await import("../stream-context")).getStreamContext;

describe("getStreamContext", () => {
  let clients: FakeClient[];

  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.stubEnv("REDIS_URL", "");
    vi.stubEnv("KV_URL", "");
    clients = [];
    createClientMock.mockReset();
    createClientMock.mockImplementation(() => {
      const client = buildFakeClient();
      clients.push(client);
      return client;
    });
    createContextMock.mockReset();
    createContextMock.mockReturnValue({ kind: "context" });
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("gives both clients an error listener before connecting and survives an error event", async () => {
    // Arrange
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    const getStreamContext = await loadGetStreamContext();

    // Act
    const context = getStreamContext();

    // Assert
    expect(context).toEqual({ kind: "context" });
    expect(clients).toHaveLength(2);
    for (const client of clients) {
      expect(client.on).toHaveBeenCalledWith("error", expect.any(Function));
      expect(client.on.mock.invocationCallOrder[0]).toBeLessThan(
        client.connect.mock.invocationCallOrder[0]
      );
      expect(() =>
        client.emit("error", new Error("Socket closed unexpectedly"))
      ).not.toThrow();
    }
    expect(console.warn).toHaveBeenCalledTimes(2);
  });

  it("logs the first error of an episode with its message only, and the recovery", async () => {
    // Arrange
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.spyOn(console, "info").mockReturnValue(undefined);
    const getStreamContext = await loadGetStreamContext();
    getStreamContext();
    const publisher = clients[0];

    // Act
    publisher.emit("error", new Error("Socket closed unexpectedly"));
    publisher.emit("error", new Error("connect ECONNREFUSED"));

    // Assert
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(
      "[chat-stream] redis client error",
      {
        role: "publisher",
        error: "Socket closed unexpectedly",
      }
    );
    expect(console.info).not.toHaveBeenCalled();

    // Act: Redis is back, then drops again
    publisher.emit("ready");
    publisher.emit("error", new Error("Socket closed unexpectedly"));

    // Assert
    expect(console.info).toHaveBeenCalledTimes(1);
    expect(console.info).toHaveBeenCalledWith(
      "[chat-stream] redis client reconnected",
      { role: "publisher" }
    );
    expect(console.warn).toHaveBeenCalledTimes(2);
  });

  it("passes both connected clients and waitUntil to the library", async () => {
    // Arrange
    vi.stubEnv("KV_URL", "rediss://localhost:6380");
    const getStreamContext = await loadGetStreamContext();

    // Act
    getStreamContext();

    // Assert
    expect(createClientMock).toHaveBeenCalledWith({
      url: "rediss://localhost:6380",
    });
    for (const client of clients) {
      expect(client.connect).toHaveBeenCalledTimes(1);
    }
    expect(createContextMock).toHaveBeenCalledWith({
      waitUntil: afterMock,
      publisher: clients[0],
      subscriber: clients[1],
    });
  });

  it("logs a failed connect instead of leaving a rejection unhandled", async () => {
    // Arrange
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    const failure = new Error("refused");
    createClientMock.mockImplementation(() => {
      const client = buildFakeClient();
      client.connect.mockRejectedValue(failure);
      clients.push(client);
      return client;
    });
    const getStreamContext = await loadGetStreamContext();

    // Act
    getStreamContext();
    await Promise.resolve();

    // Assert
    expect(console.warn).toHaveBeenCalledWith(
      "[chat-stream] redis connect failed",
      { role: "publisher" },
      failure
    );
  });

  it("returns the same context on every call", async () => {
    // Arrange
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    const getStreamContext = await loadGetStreamContext();

    // Act
    const first = getStreamContext();
    const second = getStreamContext();

    // Assert
    expect(second).toBe(first);
    expect(createContextMock).toHaveBeenCalledTimes(1);
  });

  it("returns null and logs once when no URL is set", async () => {
    // Arrange
    const getStreamContext = await loadGetStreamContext();

    // Act
    const results = [getStreamContext(), getStreamContext()];

    // Assert
    expect(results).toEqual([null, null]);
    expect(console.log).toHaveBeenCalledTimes(1);
    expect(console.log).toHaveBeenCalledWith(
      " > Resumable streams are disabled due to missing REDIS_URL"
    );
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("returns null with one warning for a URL that is not redis", async () => {
    // Arrange
    vi.stubEnv("REDIS_URL", "https://example.upstash.io");
    const getStreamContext = await loadGetStreamContext();

    // Act
    const results = [getStreamContext(), getStreamContext()];

    // Assert
    expect(results).toEqual([null, null]);
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(createClientMock).not.toHaveBeenCalled();
  });
});
