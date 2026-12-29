import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DOUBLE_CREDENTIALS } from "../config";
import {
  APPROVE,
  authorize,
  createFlow,
  PROFILE,
  postForm,
  startDouble,
  vkTokenForm,
} from "./support";

let origin: string;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ origin, close } = await startDouble());
});

afterAll(async () => {
  await close();
});

const startExchange = async (
  answer = APPROVE,
  changes: Record<string, string> = {}
) => {
  const flow = createFlow(origin, "vk", changes);
  const back = await authorize(flow, answer);

  return { flow, form: vkTokenForm(flow, back) };
};

const userInfo = (
  token: unknown,
  clientId: string = DOUBLE_CREDENTIALS.vkClientId
) =>
  postForm(`${origin}/vk/oauth2/user_info`, {
    access_token: String(token),
    client_id: clientId,
  });

describe("VK ID", () => {
  it("exchanges a code for tokens that read the user", async () => {
    const { flow, form } = await startExchange();

    const token = await postForm(`${origin}/vk/oauth2/auth`, form);
    const info = await userInfo(token.body.access_token);

    expect(token.body).toMatchObject({
      user_id: Number(PROFILE.id),
      state: flow.state,
      token_type: "Bearer",
    });
    expect(info.body).toEqual({
      user: {
        user_id: PROFILE.id,
        first_name: PROFILE.firstName,
        last_name: PROFILE.lastName,
        avatar: "",
        email: PROFILE.email,
      },
    });
  });

  it("takes the parameters in the query and the code in the body, as the SDK sends them", async () => {
    const { form } = await startExchange();
    const { code, ...query } = form;

    const token = await postForm(
      `${origin}/vk/oauth2/auth?${new URLSearchParams(query)}`,
      { code }
    );

    expect(token.body).toHaveProperty("access_token");
  });

  it("gives no address when the scope does not ask for it", async () => {
    const { form } = await startExchange(APPROVE, {
      scope: "vkid.personal_info",
    });

    const token = await postForm(`${origin}/vk/oauth2/auth`, form);
    const info = await userInfo(token.body.access_token);

    expect(info.body.user).not.toHaveProperty("email");
  });

  it.each([
    ["client_id", "invalid_client"],
    ["grant_type", "unsupported_grant_type"],
    ["code", "invalid_grant"],
    ["code_verifier", "invalid_grant"],
    ["device_id", "invalid_grant"],
    ["redirect_uri", "invalid_grant"],
    ["state", "invalid_grant"],
  ])("refuses a wrong %s", async (field, error) => {
    const { form } = await startExchange();

    const token = await postForm(`${origin}/vk/oauth2/auth`, {
      ...form,
      [field]: "x".repeat(43),
    });

    expect(token.body).toMatchObject({ error });
    expect(token.body).not.toHaveProperty("access_token");
  });

  it("does not read the code from the address", async () => {
    const { form } = await startExchange();

    const token = await postForm(
      `${origin}/vk/oauth2/auth?${new URLSearchParams(form)}`,
      {}
    );

    expect(token.body).toMatchObject({ error: "invalid_grant" });
  });

  it("does not read the access token from the address", async () => {
    const { form } = await startExchange();
    const token = await postForm(`${origin}/vk/oauth2/auth`, form);
    const query = new URLSearchParams({
      access_token: String(token.body.access_token),
    });

    const info = await postForm(`${origin}/vk/oauth2/user_info?${query}`, {
      client_id: DOUBLE_CREDENTIALS.vkClientId,
    });

    expect(info.body).toMatchObject({ error: "invalid_token" });
  });

  it("gives a good token and then 500 to the profile call", async () => {
    const { form } = await startExchange({
      outcome: "profile-down",
      profile: PROFILE,
    });

    const token = await postForm(`${origin}/vk/oauth2/auth`, form);
    const info = await userInfo(token.body.access_token);

    expect(token.body).toHaveProperty("access_token");
    expect(info.status).toBe(500);
  });

  it("takes a code once", async () => {
    const { form } = await startExchange();

    await postForm(`${origin}/vk/oauth2/auth`, form);
    const second = await postForm(`${origin}/vk/oauth2/auth`, form);

    expect(second.body).toMatchObject({ error: "invalid_grant" });
  });

  it("refuses user_info with an unknown token or another client", async () => {
    const { form } = await startExchange();
    const token = await postForm(`${origin}/vk/oauth2/auth`, form);

    const unknown = await userInfo("nothing");
    const stranger = await userInfo(token.body.access_token, "1");

    expect(unknown.body).toMatchObject({ error: "invalid_token" });
    expect(stranger.body).toMatchObject({ error: "invalid_client" });
  });

  it("answers 500 to the token call when the service is down", async () => {
    const { form } = await startExchange({
      outcome: "down",
      profile: PROFILE,
    });

    const token = await postForm(`${origin}/vk/oauth2/auth`, form);

    expect(token.status).toBe(500);
  });
});
