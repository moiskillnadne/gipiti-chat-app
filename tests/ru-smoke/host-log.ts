import {
  test as base,
  expect as baseExpect,
  type Page,
  type TestInfo,
} from "@playwright/test";

export const expect = baseExpect;

type HostStats = {
  requests: number;
  failures: { count: number; errors: string[] };
  httpErrors: Record<string, number>;
};

/**
 * One WebSocket. It counts as opened only when a frame crossed it: the
 * browser's `websocket` event fires on creation, before any handshake result.
 */
export type SocketRecord = {
  target: string;
  createdAtMs: number;
  firstFrameAtMs: number | null;
  framesSent: number;
  framesReceived: number;
  socketError: string | null;
  closedAtMs: number | null;
};

/** Drops the query string and fragment: signed URLs and tokens live there. */
export const stripQuery = (rawUrl: string): string => {
  try {
    const url = new URL(rawUrl);
    return `${url.host}${url.pathname}`;
  } catch {
    return "unparsable-url";
  }
};

const pathnameOf = (rawUrl: string): string => {
  try {
    return new URL(rawUrl).pathname;
  } catch {
    return "";
  }
};

const hostOf = (rawUrl: string): string => {
  try {
    return new URL(rawUrl).host;
  } catch {
    return "unparsable-url";
  }
};

/** Attaches a JSON value to the report. */
export const attachJson = (
  testInfo: TestInfo,
  name: string,
  value: unknown
): Promise<void> =>
  testInfo.attach(name, {
    body: JSON.stringify(value, null, 2),
    contentType: "application/json",
  });

/**
 * Records the page's WebSockets (target without query string, frame counts,
 * errors, close). `isTracked` can narrow it by host and path.
 */
export const watchSockets = (
  page: Page,
  isTracked: (socketHost: string, socketPathname: string) => boolean = () =>
    true
): SocketRecord[] => {
  const startedAt = Date.now();
  const records: SocketRecord[] = [];
  page.on("websocket", (socket) => {
    if (!isTracked(hostOf(socket.url()), pathnameOf(socket.url()))) {
      return;
    }
    const record: SocketRecord = {
      target: stripQuery(socket.url()),
      createdAtMs: Date.now() - startedAt,
      firstFrameAtMs: null,
      framesSent: 0,
      framesReceived: 0,
      socketError: null,
      closedAtMs: null,
    };
    records.push(record);
    const markFrame = (): void => {
      record.firstFrameAtMs ??= Date.now() - startedAt;
    };
    socket.on("framesent", () => {
      record.framesSent += 1;
      markFrame();
    });
    socket.on("framereceived", () => {
      record.framesReceived += 1;
      markFrame();
    });
    socket.on("socketerror", (error) => {
      record.socketError = error;
    });
    socket.on("close", () => {
      record.closedAtMs = Date.now() - startedAt;
    });
  });
  return records;
};

/**
 * Per test: every host the page talked to (with failures), the responses with
 * status >= 400, and every WebSocket. Attached as `hosts.json`. Hosts such as
 * Vercel Blob and the AI Gateway bypass the nginx proxy, so this is the list
 * that shows which of them the mobile network reached.
 */
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const hosts = new Map<string, HostStats>();
    const statsOf = (host: string): HostStats => {
      const existing = hosts.get(host);
      if (existing) {
        return existing;
      }
      const created: HostStats = {
        requests: 0,
        failures: { count: 0, errors: [] },
        httpErrors: {},
      };
      hosts.set(host, created);
      return created;
    };

    page.on("request", (request) => {
      statsOf(hostOf(request.url())).requests += 1;
    });
    page.on("requestfailed", (request) => {
      const stats = statsOf(hostOf(request.url()));
      stats.failures.count += 1;
      const text = `${request.failure()?.errorText ?? "unknown"} ${stripQuery(request.url())}`;
      if (stats.failures.errors.length < 10) {
        stats.failures.errors.push(text);
      }
    });
    page.on("response", (response) => {
      if (response.status() < 400) {
        return;
      }
      const stats = statsOf(hostOf(response.url()));
      const key = `${response.status()} ${stripQuery(response.url())}`;
      stats.httpErrors[key] = (stats.httpErrors[key] ?? 0) + 1;
    });
    const sockets = watchSockets(page);

    await use(page);

    await attachJson(testInfo, "hosts.json", {
      hosts: Object.fromEntries(hosts),
      websockets: sockets,
    });
  },
});
