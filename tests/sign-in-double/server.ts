import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

import { handleAuthorize } from "./authorize";
import {
  assertDoubleMayRun,
  DOUBLE_CREDENTIALS,
  DOUBLE_HEALTH_PATH,
  DOUBLE_HOST,
  type DoubleEnv,
  doubleOrigin,
} from "./config";
import type { DoubleContext } from "./context";
import { createGrantStore } from "./grants";
import { sendJson } from "./http";
import { handleVkToken, handleVkUserInfo } from "./vk";
import { handleYandexInfo, handleYandexToken } from "./yandex";

/** Longer than any deadline the app gives a sign-in service. */
export const DEFAULT_SLOW_MS = 30_000;

export type SignInDoubleOptions = {
  env?: DoubleEnv;
  slowMs?: number;
  /** The clock of codes and tokens, for tests of expiry. */
  now?: () => number;
};

export type SignInDouble = {
  server: Server;
  /** Port 0 takes a free one. Resolves with the origin to give to the app. */
  listen: (port: number) => Promise<string>;
  close: () => Promise<void>;
};

const createDelay =
  (slowMs: number) =>
  (response: ServerResponse): Promise<void> =>
    new Promise((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        response.off("close", finish);
        resolve();
      };
      const timer = setTimeout(finish, slowMs);
      response.on("close", finish);
    });

const route = async (
  context: DoubleContext,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> => {
  const url = new URL(request.url ?? "/", `http://${DOUBLE_HOST}`);
  const { credentials, grants } = context;
  const query = url.searchParams;

  switch (`${request.method} ${url.pathname}`) {
    case `GET ${DOUBLE_HEALTH_PATH}`:
      sendJson(response, 200, { status: "ok" });
      return;
    case "GET /yandex/authorize":
      handleAuthorize({
        service: "yandex",
        clientId: credentials.yandexClientId,
        grants,
        query,
        request,
        response,
      });
      return;
    case "GET /vk/authorize":
      handleAuthorize({
        service: "vk",
        clientId: credentials.vkClientId,
        grants,
        query,
        request,
        response,
      });
      return;
    case "POST /yandex/token":
      await handleYandexToken(context, request, response);
      return;
    case "GET /yandex/info":
      handleYandexInfo(context, request, response);
      return;
    case "POST /vk/oauth2/auth":
      await handleVkToken(context, request, response, query);
      return;
    case "POST /vk/oauth2/user_info":
      await handleVkUserInfo(context, request, response, query);
      return;
    default:
      sendJson(response, 404, { error: "not_found" });
  }
};

export const createSignInDouble = ({
  env = process.env,
  slowMs = DEFAULT_SLOW_MS,
  now = Date.now,
}: SignInDoubleOptions = {}): SignInDouble => {
  assertDoubleMayRun(env);

  const context: DoubleContext = {
    credentials: DOUBLE_CREDENTIALS,
    grants: createGrantStore(now),
    delay: createDelay(slowMs),
  };
  const server = createServer((request, response) => {
    route(context, request, response).catch((error: unknown) => {
      console.error("[sign-in-double] a request failed", error);
      if (!response.headersSent) {
        sendJson(response, 500, { error: "server_error" });
      }
    });
  });

  return {
    server,
    listen: (port) =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, DOUBLE_HOST, () => {
          server.off("error", reject);
          resolve(doubleOrigin((server.address() as AddressInfo).port));
        });
      }),
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
};
