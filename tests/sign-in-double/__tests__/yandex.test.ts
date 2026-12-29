import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CODE_TTL_MS } from "../grants";
import {
  APPROVE,
  authorize,
  createFlow,
  PROFILE,
  postForm,
  startDouble,
  yandexTokenForm,
} from "./support";

let origin: string;
let close: () => Promise<void>;
let time = Date.now();

beforeAll(async () => {
  ({ origin, close } = await startDouble({ now: () => time, slowMs: 100 }));
});

afterAll(async () => {
  await close();
});

const startExchange = async (answer = APPROVE) => {
  const flow = createFlow(origin, "yandex");
  const back = await authorize(flow, answer);

  return { flow, form: yandexTokenForm(flow, back) };
};

const readInfo = (token: unknown, scheme = "OAuth") =>
  fetch(`${origin}/yandex/info?format=json`, {
    headers: { Authorization: `${scheme} ${token}` },
  });

describe("Yandex", () => {
  it("exchanges a code for a token that reads the profile", async () => {
    const { form } = await startExchange();

    const token = await postForm(`${origin}/yandex/token`, form);
    const info = await (await readInfo(token.body.access_token)).json();

    expect(token.body).toMatchObject({
      token_type: "bearer",
      expires_in: 3600,
    });
    expect(info).toMatchObject({
      id: PROFILE.id,
      login: "person",
      default_email: PROFILE.email,
    });
  });

  it("gives no address for a profile without one", async () => {
    const { form } = await startExchange({
      outcome: "approve",
      profile: { id: "7" },
    });

    const token = await postForm(`${origin}/yandex/token`, form);
    const info = await (await readInfo(token.body.access_token)).json();

    expect(info).not.toHaveProperty("default_email");
  });

  it.each([
    ["client_id", "invalid_client"],
    ["client_secret", "invalid_client"],
    ["grant_type", "unsupported_grant_type"],
    ["code", "invalid_grant"],
    ["code_verifier", "invalid_grant"],
  ])("refuses a wrong %s", async (field, error) => {
    const { form } = await startExchange();

    const token = await postForm(`${origin}/yandex/token`, {
      ...form,
      [field]: "x".repeat(43),
    });

    expect(token.status).toBe(400);
    expect(token.body).toMatchObject({ error });
    expect(token.body.error_description).toBeTruthy();
  });

  it("refuses another redirect_uri when one is sent", async () => {
    const { form } = await startExchange();

    const token = await postForm(`${origin}/yandex/token`, {
      ...form,
      redirect_uri: "http://localhost:3000/other",
    });

    expect(token.body).toMatchObject({ error: "invalid_grant" });
  });

  it("takes a code once", async () => {
    const { form } = await startExchange();

    await postForm(`${origin}/yandex/token`, form);
    const second = await postForm(`${origin}/yandex/token`, form);

    expect(second.body).toMatchObject({ error: "invalid_grant" });
  });

  it("refuses an expired code", async () => {
    const { form } = await startExchange();
    time += CODE_TTL_MS;

    const token = await postForm(`${origin}/yandex/token`, form);

    expect(token.body).toMatchObject({ error: "invalid_grant" });
  });

  it("refuses an unknown token and another scheme", async () => {
    const { form } = await startExchange();
    const token = await postForm(`${origin}/yandex/token`, form);

    const unknown = await readInfo("nothing");
    const bearer = await readInfo(token.body.access_token, "Bearer");

    expect([unknown.status, bearer.status]).toEqual([401, 401]);
  });

  it("answers 500 to the token call when the service is down", async () => {
    const { form } = await startExchange({
      outcome: "down",
      profile: PROFILE,
    });

    const token = await postForm(`${origin}/yandex/token`, form);

    expect(token.status).toBe(500);
  });

  it("gives a good token and then 500 to the profile call", async () => {
    const { form } = await startExchange({
      outcome: "profile-down",
      profile: PROFILE,
    });

    const token = await postForm(`${origin}/yandex/token`, form);
    const info = await readInfo(token.body.access_token);

    expect([token.status, info.status]).toEqual([200, 500]);
  });

  it("answers a slow token call late, so a shorter deadline passes", async () => {
    const slow = { outcome: "slow", profile: PROFILE } as const;
    const first = await startExchange(slow);
    const second = await startExchange(slow);

    const abandoned = postForm(
      `${origin}/yandex/token`,
      first.form,
      AbortSignal.timeout(20)
    );
    const patient = postForm(`${origin}/yandex/token`, second.form);

    await expect(abandoned).rejects.toThrow();
    expect((await patient).status).toBe(200);
  });
});
