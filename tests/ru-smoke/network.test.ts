import { attachJson, expect, test, watchSockets } from "./host-log";
import { describeNetworkPath, readRuSmokeEnv } from "./ru-smoke-env";

const env = readRuSmokeEnv(process.env);

const IP_INFO_URL = "https://ipinfo.io/json";
const BIG_IMAGE_PATH = "/images/blog/referat/image1-big.png";
const MIN_BIG_IMAGE_BYTES = 2 * 1024 * 1024;
const CLOUDPAYMENTS_WIDGET_URL =
  "https://widget.cloudpayments.ru/bundles/cloudpayments.js";
const MIN_WIDGET_SCRIPT_BYTES = 10_000;
const ECHO_SOCKET_URL = "wss://echo.websocket.org";
const ECHO_TIMEOUT_MS = 30_000;

type EchoResult = {
  isOpened: boolean;
  isEchoed: boolean;
  error: string | null;
};

test.describe("network", () => {
  // `page.request` shares the browser context, so it goes through the proxy;
  // the plain `request` fixture does not.
  test("exit IP of the connection", async ({ page }, testInfo) => {
    const measurements: Record<string, unknown> = {};
    try {
      const response = await page.request.get(IP_INFO_URL, { timeout: 30_000 });
      const info = (await response.json()) as Record<string, string>;
      Object.assign(measurements, {
        status: response.status(),
        ip: info.ip,
        org: info.org,
        city: info.city,
        region: info.region,
        country: info.country,
      });
    } catch (error) {
      measurements.error =
        error instanceof Error ? error.message : String(error);
    } finally {
      await attachJson(testInfo, "exit-ip.json", measurements);
    }

    if (env.proxy === null) {
      // Informational only without a proxy.
      return;
    }
    expect
      .soft(
        measurements.status,
        "ipinfo.io must answer 200 through the proxy: otherwise the proxy " +
          "channel itself is broken and the other results mean little"
      )
      .toBe(200);
  });

  test("landing page loads and shows which road it took", async ({
    page,
  }, testInfo) => {
    const measurements: Record<string, unknown> = {};
    try {
      const response = await page.goto("/");
      const serverHeader = response?.headers().server;
      const networkPath = describeNetworkPath(serverHeader);
      Object.assign(measurements, {
        status: response?.status() ?? null,
        serverHeader: serverHeader ?? null,
        networkPath,
        isProxyConfigured: env.proxy !== null,
      });
      expect(response?.ok()).toBe(true);

      if (env.proxy) {
        expect
          .soft(
            networkPath,
            "Expected the Russian nginx proxy (server: nginx). A different path " +
              "means the proxy resolved gipiti.ru outside Russia, so the run does " +
              "not show what a Russian visitor gets."
          )
          .toBe("ru-proxy");
      }
    } finally {
      await attachJson(testInfo, "network-path.json", measurements);
    }
  });

  test("models page renders", async ({ page }) => {
    await page.goto("/models");

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("a 3 MB static file arrives whole over one connection", async ({
    page,
  }, testInfo) => {
    const measurements: Record<string, unknown> = {};
    try {
      const startedAt = Date.now();
      const response = await page.request.get(BIG_IMAGE_PATH, {
        timeout: 120_000,
      });
      const body = await response.body();
      const declaredLength = Number(response.headers()["content-length"]);
      Object.assign(measurements, {
        status: response.status(),
        serverHeader: response.headers().server ?? null,
        declaredLength: Number.isNaN(declaredLength) ? null : declaredLength,
        receivedBytes: body.length,
        elapsedMs: Date.now() - startedAt,
      });

      expect(response.ok()).toBe(true);
      expect(body.length).toBeGreaterThan(MIN_BIG_IMAGE_BYTES);
      if (!Number.isNaN(declaredLength)) {
        expect(body.length).toBe(declaredLength);
      }
    } finally {
      await attachJson(testInfo, "download.json", measurements);
    }
  });

  test("the CloudPayments widget script is reachable", async ({
    page,
  }, testInfo) => {
    const measurements: Record<string, unknown> = {};
    try {
      const response = await page.request.get(CLOUDPAYMENTS_WIDGET_URL, {
        timeout: 60_000,
      });
      const body = await response.body();
      Object.assign(measurements, {
        status: response.status(),
        receivedBytes: body.length,
      });

      expect(response.status()).toBe(200);
      expect(body.length).toBeGreaterThan(MIN_WIDGET_SCRIPT_BYTES);
    } finally {
      await attachJson(testInfo, "cloudpayments.json", measurements);
    }
  });

  // Control for voice dictation: a neutral public server, not ours. If this
  // fails through the proxy too, the rig or the proxy cannot carry WebSockets
  // and a voice failure is not the carrier's fault.
  test("a WebSocket to a neutral echo server works", async ({
    page,
  }, testInfo) => {
    const sockets = watchSockets(page);
    let result: EchoResult = { isOpened: false, isEchoed: false, error: null };
    try {
      // about:blank has no CSP that could block the connection.
      await page.goto("about:blank");
      result = await page.evaluate(
        ({ url, timeoutMs }) =>
          new Promise<EchoResult>((resolve) => {
            const payload = `ru-smoke-${Date.now()}`;
            const state: EchoResult = {
              isOpened: false,
              isEchoed: false,
              error: null,
            };
            const socket = new WebSocket(url);
            const timer = setTimeout(() => {
              state.error = "timeout";
              socket.close();
              resolve(state);
            }, timeoutMs);
            socket.onopen = () => {
              state.isOpened = true;
              socket.send(payload);
            };
            socket.onmessage = (event) => {
              if (event.data === payload) {
                state.isEchoed = true;
                clearTimeout(timer);
                socket.close();
                resolve(state);
              }
            };
            socket.onerror = () => {
              state.error = "socket error";
              clearTimeout(timer);
              resolve(state);
            };
          }),
        { url: ECHO_SOCKET_URL, timeoutMs: ECHO_TIMEOUT_MS }
      );
    } finally {
      await attachJson(testInfo, "websocket-echo.json", { result, sockets });
    }

    expect(result.isOpened).toBe(true);
    expect(result.isEchoed).toBe(true);
  });
});
