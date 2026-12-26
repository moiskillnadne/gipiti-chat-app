import WebSocket, { type RawData } from "ws";

import type { VoiceRelayTarget } from "./voice-relay-target";

/**
 * Client bytes waiting for the gateway: kept while its socket opens, or not
 * yet taken by it afterwards.
 */
export const MAX_QUEUED_BYTES = 2 * 1024 * 1024;

/** A recording is at most 180 s; a socket older than this is closed. */
export const MAX_RELAY_DURATION_MS = 200_000;

const UPSTREAM_HANDSHAKE_TIMEOUT_MS = 10_000;

const CLOSE_GOING_AWAY = 1001;
const CLOSE_NO_STATUS = 1005;
const CLOSE_TOO_BIG = 1009;
const CLOSE_INTERNAL_ERROR = 1011;

type RelayFrame = { data: RawData; isBinary: boolean };

export type UpstreamFactory = (target: VoiceRelayTarget) => WebSocket;

const connectUpstream: UpstreamFactory = ({ url, protocols }) =>
  new WebSocket(url, protocols, {
    handshakeTimeout: UPSTREAM_HANDSHAKE_TIMEOUT_MS,
    perMessageDeflate: false,
  });

const ignoreSocketError = (): void => {
  // `close` follows every error and does the work; unheard, an error throws.
};

const sizeOf = (data: RawData): number =>
  Array.isArray(data)
    ? data.reduce((total, part) => total + part.byteLength, 0)
    : data.byteLength;

/** 1004, 1005, 1006 and 1015 are reserved: `close()` throws for them. */
const isSendableCloseCode = (code: number): boolean =>
  (code >= 1000 && code <= 1003) ||
  (code >= 1007 && code <= 1014) ||
  (code >= 3000 && code <= 4999);

/**
 * Closes a socket with what the other side closed with, as far as the protocol
 * allows: "no status" stays no status, any other reserved code becomes
 * `fallbackCode`.
 */
const closeSocket = (
  socket: WebSocket,
  code: number,
  fallbackCode: number,
  reason?: Buffer
): void => {
  if (code === CLOSE_NO_STATUS) {
    socket.close();
    return;
  }
  if (isSendableCloseCode(code)) {
    socket.close(code, reason);
    return;
  }
  socket.close(fallbackCode);
};

/**
 * Passes one dictation socket through to the gateway: frames go both ways
 * unchanged, text stays text and binary stays binary. Client frames sent
 * before the gateway socket opens are queued (at most `MAX_QUEUED_BYTES`).
 * Closing either side closes the other; a gateway that never opens closes the
 * client with 1011, so it sees a failure. Writes one log line when it ends,
 * with numbers only: never the token, the query or the audio.
 */
export const relayVoiceSocket = ({
  client,
  target,
  createUpstream = connectUpstream,
}: {
  client: WebSocket;
  target: VoiceRelayTarget;
  createUpstream?: UpstreamFactory;
}): void => {
  const startedAtMs = Date.now();
  const traffic = { bytesUp: 0, framesUp: 0, bytesDown: 0, framesDown: 0 };
  let queue: RelayFrame[] = [];
  let queuedBytes = 0;
  let isUpstreamOpened = false;
  let isEnded = false;
  let limitTimer: ReturnType<typeof setTimeout> | undefined;

  /** Once: stops the timer, drops the queue and writes the log line. */
  const end = (closeCode: number, closedBy: string): boolean => {
    if (isEnded) {
      return false;
    }
    isEnded = true;
    clearTimeout(limitTimer);
    queue = [];
    console.log("[voice] relay", {
      durationMs: Date.now() - startedAtMs,
      ...traffic,
      closeCode,
      closedBy,
      isUpstreamOpened,
    });

    return true;
  };

  let upstream: WebSocket;
  try {
    upstream = createUpstream(target);
  } catch {
    // `ws` throws for a malformed subprotocol list; its message quotes it.
    client.on("error", ignoreSocketError);
    end(CLOSE_INTERNAL_ERROR, "upstream");
    client.close(CLOSE_INTERNAL_ERROR);
    return;
  }

  const endBoth = (closeCode: number, closedBy: string): void => {
    if (end(closeCode, closedBy)) {
      client.close(closeCode);
      upstream.close(CLOSE_GOING_AWAY);
    }
  };

  limitTimer = setTimeout(
    () => endBoth(CLOSE_INTERNAL_ERROR, "limit"),
    MAX_RELAY_DURATION_MS
  );

  client.on("error", ignoreSocketError);
  upstream.on("error", ignoreSocketError);

  client.on("message", (data: RawData, isBinary: boolean) => {
    if (isEnded) {
      return;
    }
    traffic.framesUp += 1;
    traffic.bytesUp += sizeOf(data);
    if (upstream.readyState === WebSocket.OPEN) {
      upstream.send(data, { binary: isBinary });
      if (upstream.bufferedAmount > MAX_QUEUED_BYTES) {
        endBoth(CLOSE_TOO_BIG, "buffer");
      }
      return;
    }
    queuedBytes += sizeOf(data);
    if (queuedBytes > MAX_QUEUED_BYTES) {
      endBoth(CLOSE_TOO_BIG, "queue");
      return;
    }
    queue.push({ data, isBinary });
  });

  upstream.on("open", () => {
    isUpstreamOpened = true;
    for (const { data, isBinary } of queue) {
      upstream.send(data, { binary: isBinary });
    }
    queue = [];
  });

  upstream.on("message", (data: RawData, isBinary: boolean) => {
    if (isEnded || client.readyState !== WebSocket.OPEN) {
      return;
    }
    traffic.framesDown += 1;
    traffic.bytesDown += sizeOf(data);
    client.send(data, { binary: isBinary });
  });

  client.on("close", (code: number, reason: Buffer) => {
    if (end(code, "client")) {
      closeSocket(upstream, code, CLOSE_GOING_AWAY, reason);
    }
  });

  upstream.on("close", (code: number, reason: Buffer) => {
    if (!end(code, "upstream")) {
      return;
    }
    if (!isUpstreamOpened) {
      client.close(CLOSE_INTERNAL_ERROR, "upstream unavailable");
      return;
    }
    closeSocket(client, code, CLOSE_INTERNAL_ERROR, reason);
  });
};
