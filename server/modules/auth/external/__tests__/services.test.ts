import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { vkService } from "@/server/modules/auth/external/vk";
import { yandexService } from "@/server/modules/auth/external/yandex";

const request = {
  credentials: { clientId: "client", clientSecret: "secret" },
  redirectUri: "https://gipiti.ru/api/sign-in/vk/callback",
  code: "the-code",
  codeVerifier: "the-verifier",
  state: "the-state",
  deviceId: "device-1",
};

const answer = (...bodies: unknown[]) => {
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  for (const body of bodies) {
    fetchSpy.mockResolvedValueOnce(Response.json(body));
  }

  return fetchSpy;
};

beforeEach(() => vi.stubEnv("SIGN_IN_SERVICE_DOUBLE_ORIGIN", ""));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("yandex", () => {
  it("sends the verifier and reads id and default_email", async () => {
    const fetchSpy = answer(
      { access_token: "token" },
      { id: "42", default_email: "ivan@yandex.ru" }
    );

    const profile = await yandexService.fetchProfile(request);

    expect(profile).toEqual({
      providerUserId: "42",
      email: "ivan@yandex.ru",
    });
    expect(String(fetchSpy.mock.calls[0]?.[1]?.body)).toContain(
      "code_verifier=the-verifier"
    );
    expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({ redirect: "error" });
    expect(fetchSpy.mock.calls[1]?.[1]?.headers).toEqual({
      authorization: "OAuth token",
    });
  });

  it("treats an unusable address as none", async () => {
    answer({ access_token: "token" }, { id: "42", default_email: "nope" });

    expect((await yandexService.fetchProfile(request)).email).toBeNull();
  });
});

describe("vk", () => {
  it("sends the device id and makes a numeric id a string", async () => {
    const fetchSpy = answer(
      { access_token: "token", state: "the-state" },
      { user: { user_id: 1_234_567 } }
    );

    const profile = await vkService.fetchProfile(request);

    expect(profile).toEqual({ providerUserId: "1234567", email: null });
    expect(String(fetchSpy.mock.calls[0]?.[1]?.body)).toContain(
      "device_id=device-1"
    );
  });

  it.each([
    ["an error with status 200", { error: "invalid_grant" }],
    ["another state", { access_token: "token", state: "someone-else" }],
    ["an answer too large", { access_token: "a".repeat(70_000), state: "s" }],
  ])("fails on %s", async (_case, body) => {
    answer(body);

    await expect(vkService.fetchProfile(request)).rejects.toMatchObject({
      name: "ExternalServiceError",
      step: "token",
    });
  });

  it("asks nothing without a device id", async () => {
    const fetchSpy = answer();

    await expect(
      vkService.fetchProfile({ ...request, deviceId: null })
    ).rejects.toThrow("device_id");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
