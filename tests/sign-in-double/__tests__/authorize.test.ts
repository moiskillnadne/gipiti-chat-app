import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ANSWER_COOKIE, answerToParams } from "../answer";
import {
  assertDoubleMayRun,
  DOUBLE_ENCRYPTION_KEY,
  doublePort,
} from "../config";
import { createSignInDouble } from "../server";
import { APPROVE, authorize, createFlow, startDouble } from "./support";

let origin: string;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ origin, close } = await startDouble());
});

afterAll(async () => {
  await close();
});

describe("where the double runs", () => {
  it.each([
    ["production", { NODE_ENV: "production" }],
    ["a Vercel deployment", { VERCEL: "1" }],
  ])("refuses to run in %s", (_name, env) => {
    expect(() => assertDoubleMayRun(env)).toThrow();
    expect(() => createSignInDouble({ env })).toThrow();
  });

  it.each([
    [{}, 4010],
    [{ PORT: "3000" }, 4010],
    [{ PORT: "3104" }, 4114],
    [{ PORT: "3104", SIGN_IN_DOUBLE_PORT: "5000" }, 5000],
  ])("takes its port from %o", (env, port) => {
    expect(doublePort(env)).toBe(port);
  });

  it("listens on the loopback address only", () => {
    expect(new URL(origin).hostname).toBe("127.0.0.1");
  });

  it("has a test sealing key of the size the app needs", () => {
    expect(Buffer.from(DOUBLE_ENCRYPTION_KEY, "base64")).toHaveLength(32);
  });
});

describe("authorize", () => {
  it("shows a page with every choice and keeps the request's query", async () => {
    const flow = createFlow(origin, "yandex", { state: '"><script>' });

    const response = await fetch(flow.authorizeUrl);
    const html = await response.text();

    expect(response.status).toBe(200);
    for (const label of [
      "Войти",
      "Отмена",
      "Service is down",
      "Slow",
      "Profile is down",
    ]) {
      expect(html).toContain(`>${label}</button>`);
    }
    expect(html).toContain('value="&quot;&gt;&lt;script&gt;"');
    expect(html).not.toContain("<script>");
  });

  it("returns a code and the state, and for VK the device and code type", async () => {
    const flow = createFlow(origin, "vk");

    const back = await authorize(flow);

    expect(`${back.origin}${back.pathname}`).toBe(flow.redirectUri);
    expect(back.searchParams.get("state")).toBe(flow.state);
    expect(back.searchParams.get("code")).toBeTruthy();
    expect(back.searchParams.get("device_id")).toBeTruthy();
    expect(back.searchParams.get("type")).toBe("code_v2");
    expect(back.searchParams.get("expires_in")).toBe("60");
    expect(back.searchParams.get("ext_id")).toBeTruthy();
  });

  it("does not keep an answer of the address in the page's hidden fields", async () => {
    const flow = createFlow(origin, "yandex", {
      double_outcome: "approve",
      double_id: "",
    });

    const html = await (await fetch(flow.authorizeUrl)).text();

    expect(html).not.toContain('type="hidden" name="double_');
    expect(html).toContain('name="double_id"');
  });

  it("returns access_denied without a code when the person cancels", async () => {
    const flow = createFlow(origin, "yandex");

    const back = await authorize(flow, { outcome: "cancel" });

    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("state")).toBe(flow.state);
    expect(back.searchParams.has("code")).toBe(false);
  });

  it("takes the answer from a cookie once", async () => {
    const flow = createFlow(origin, "yandex");
    const cookie = `${ANSWER_COOKIE}=${encodeURIComponent(answerToParams(APPROVE).toString())}`;

    const response = await fetch(flow.authorizeUrl, {
      redirect: "manual",
      headers: { cookie },
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it.each([
    ["client_id", { client_id: "someone-else" }],
    [
      "another host",
      { redirect_uri: "https://evil.test/api/sign-in/yandex/callback" },
    ],
    ["another path", { redirect_uri: "http://localhost:3000/api/other" }],
    [
      "protocol",
      { redirect_uri: "https://localhost:3000/api/sign-in/yandex/callback" },
    ],
    [
      "user name",
      { redirect_uri: "http://me@localhost:3000/api/sign-in/yandex/callback" },
    ],
    [
      "password",
      { redirect_uri: "http://:x@localhost:3000/api/sign-in/yandex/callback" },
    ],
    ["response_type", { response_type: "token" }],
    ["state", { state: "" }],
    ["challenge", { code_challenge: "" }],
    ["method of the other service", { code_challenge_method: "s256" }],
  ])(
    "refuses a request with a wrong %s and redirects nowhere",
    async (_name, changes) => {
      const flow = createFlow(origin, "yandex", changes);

      const response = await fetch(flow.authorizeUrl, { redirect: "manual" });

      expect(response.status).toBe(400);
      expect(response.headers.has("location")).toBe(false);
    }
  );
});
