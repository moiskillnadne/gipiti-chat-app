import type { AddressInfo, Socket } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket, { type RawData, WebSocketServer } from "ws";

import {
  MAX_QUEUED_BYTES,
  MAX_RELAY_DURATION_MS,
  relayVoiceSocket,
} from "@/server/integrations/gateway-stt/voice-relay";

const PROTOCOLS = ["ai-gateway-transcription.v1", "ai-gateway-auth.secret"];

type Closed = { code: number; reason: string };

type UpstreamOptions = {
  /** Refuse the handshake with 401, as the gateway does for a bad token. */
  isRefusing?: boolean;
  /** Hold the handshake until `accept()` is called. */
  isHeld?: boolean;
};

type Harness = {
  client: WebSocket;
  /** The gateway's side, once the relay connected. */
  upstream: Promise<WebSocket>;
  received: { data: Buffer; isBinary: boolean }[];
  offeredProtocols: () => string | undefined;
  accept: () => void;
};

const servers: WebSocketServer[] = [];

const listen = async (server: WebSocketServer): Promise<string> => {
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));

  return `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

const closedOf = (socket: WebSocket): Promise<Closed> =>
  new Promise((resolve) => {
    socket.once("close", (code: number, reason: Buffer) =>
      resolve({ code, reason: reason.toString() })
    );
  });

const openOf = (socket: WebSocket): Promise<void> =>
  new Promise((resolve) => socket.once("open", () => resolve()));

const start = async ({
  isRefusing = false,
  isHeld = false,
}: UpstreamOptions = {}): Promise<Harness> => {
  let offered: string | undefined;
  let accept: (() => void) | undefined;
  const received: Harness["received"] = [];
  const connection = Promise.withResolvers<WebSocket>();
  const upstream = connection.promise;
  const upstreamServer = new WebSocketServer({
    port: 0,
    verifyClient: (info, done) => {
      offered = info.req.headers["sec-websocket-protocol"];
      if (isHeld) {
        accept = () => done(true);
        return;
      }
      done(!isRefusing, 401);
    },
  });
  upstreamServer.on("connection", (socket) => {
    socket.on("message", (data: RawData, isBinary: boolean) =>
      received.push({ data: data as Buffer, isBinary })
    );
    connection.resolve(socket);
  });
  const upstreamUrl = await listen(upstreamServer);

  const relayServer = new WebSocketServer({ port: 0 });
  relayServer.on("connection", (socket) =>
    relayVoiceSocket({
      client: socket,
      target: { url: upstreamUrl, protocols: PROTOCOLS },
    })
  );
  const client = new WebSocket(await listen(relayServer), PROTOCOLS);
  await openOf(client);
  if (!(isHeld || isRefusing)) {
    // The gateway's side connects before the relay's: wait until a frame
    // crosses, or a close would abort a handshake still in flight.
    const ready = new Promise((resolve) => client.once("message", resolve));
    (await upstream).send("ready");
    await ready;
  }

  return {
    client,
    upstream,
    received,
    offeredProtocols: () => offered,
    accept: () => accept?.(),
  };
};

describe("relayVoiceSocket", () => {
  const log = vi.fn();

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(log);
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    log.mockReset();
    await Promise.all(
      servers.splice(0).map((server) => {
        for (const socket of server.clients) {
          socket.terminate();
        }

        return new Promise((resolve) => server.close(resolve));
      })
    );
  });

  it("offers the gateway the client's subprotocols and accepts the client's handshake", async () => {
    const harness = await start();

    await harness.upstream;

    expect(harness.client.protocol).toBe(PROTOCOLS[0]);
    expect(harness.offeredProtocols()?.split(",")).toEqual(PROTOCOLS);
  });

  it("forwards frames both ways, keeping text and binary", async () => {
    const harness = await start();
    const upstream = await harness.upstream;
    const fromUpstream: { text: string; isBinary: boolean }[] = [];
    harness.client.on("message", (data: RawData, isBinary: boolean) =>
      fromUpstream.push({ text: data.toString(), isBinary })
    );

    harness.client.send('{"type":"start"}');
    harness.client.send(Buffer.from([1, 2, 3]));
    upstream.send('{"type":"finish"}');
    upstream.send(Buffer.from("raw"));

    await vi.waitFor(() => {
      expect(harness.received).toHaveLength(2);
      expect(fromUpstream).toHaveLength(2);
    });
    expect(harness.received[0].isBinary).toBe(false);
    expect(harness.received[0].data.toString()).toBe('{"type":"start"}');
    expect(harness.received[1]).toEqual({
      data: Buffer.from([1, 2, 3]),
      isBinary: true,
    });
    expect(fromUpstream).toEqual([
      { text: '{"type":"finish"}', isBinary: false },
      { text: "raw", isBinary: true },
    ]);
  });

  it("queues what the client sends before the gateway socket opens, in order", async () => {
    const harness = await start({ isHeld: true });
    harness.client.send("first");
    harness.client.send("second");
    await vi.waitFor(() => expect(harness.offeredProtocols()).toBeDefined());

    harness.accept();

    await vi.waitFor(() => expect(harness.received).toHaveLength(2));
    expect(harness.received.map(({ data }) => data.toString())).toEqual([
      "first",
      "second",
    ]);
  });

  it("closes the client with 1009 when the queue outgrows its cap", async () => {
    const harness = await start({ isHeld: true });
    const closed = closedOf(harness.client);

    harness.client.send(Buffer.alloc(MAX_QUEUED_BYTES + 1));

    expect((await closed).code).toBe(1009);
    // Release the held handshake, or the test server never closes.
    harness.accept();
  });

  it("closes the client with 1011 when the gateway refuses the handshake", async () => {
    const harness = await start({ isRefusing: true });

    const closed = await closedOf(harness.client);

    expect(closed.code).toBe(1011);
    expect(log).toHaveBeenCalledWith(
      "[voice] relay",
      expect.objectContaining({ isUpstreamOpened: false })
    );
  });

  it("passes the gateway's close code to the client", async () => {
    const harness = await start();
    const upstream = await harness.upstream;
    const closed = closedOf(harness.client);

    upstream.close(4001, "done");

    expect(await closed).toEqual({ code: 4001, reason: "done" });
  });

  it("closes the gateway socket when the client leaves without a status", async () => {
    const harness = await start();
    const upstream = await harness.upstream;
    const closed = closedOf(upstream);

    harness.client.close();

    expect((await closed).code).toBe(1005);
  });

  it("turns an abnormal gateway drop into 1011 for the client", async () => {
    const harness = await start();
    const upstream = await harness.upstream;
    const closed = closedOf(harness.client);

    upstream.terminate();

    expect((await closed).code).toBe(1011);
  });

  it("closes the gateway socket when the client drops", async () => {
    const harness = await start();
    const upstream = await harness.upstream;
    const closed = closedOf(upstream);

    harness.client.terminate();

    expect((await closed).code).toBe(1001);
  });

  it("closes both sides at the hard limit", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const harness = await start();
    const upstream = await harness.upstream;
    const closed = Promise.all([closedOf(harness.client), closedOf(upstream)]);

    await vi.advanceTimersByTimeAsync(MAX_RELAY_DURATION_MS);

    const [clientClosed, upstreamClosed] = await closed;
    expect(clientClosed.code).toBe(1011);
    expect(upstreamClosed.code).toBe(1001);
  });

  it("logs one line of numbers per relay, without the token", async () => {
    const harness = await start();
    const upstream = await harness.upstream;
    harness.client.send(Buffer.alloc(10));
    await vi.waitFor(() => expect(harness.received).toHaveLength(1));
    const closed = closedOf(upstream);

    harness.client.close(1000);
    await closed;

    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("[voice] relay", {
      durationMs: expect.any(Number),
      bytesUp: 10,
      framesUp: 1,
      bytesDown: 5,
      framesDown: 1,
      closeCode: 1000,
      closedBy: "client",
      isUpstreamOpened: true,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
  });

  it("closes with 1009 when the open gateway stops taking the audio", async () => {
    const harness = await start();
    const upstream = await harness.upstream;
    // Stop reading, so the relay's bytes pile up.
    (upstream as unknown as { _socket: Socket })._socket.pause();
    const closed = closedOf(harness.client);

    for (let index = 0; index < 32; index += 1) {
      harness.client.send(Buffer.alloc(1024 * 1024));
    }

    expect((await closed).code).toBe(1009);
    expect(log).toHaveBeenCalledWith(
      "[voice] relay",
      expect.objectContaining({ closedBy: "buffer" })
    );
  });
});
