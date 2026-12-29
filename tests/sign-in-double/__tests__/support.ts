import { createHash, randomBytes } from "node:crypto";

import { DOUBLE_CREDENTIALS } from "../config";
import { answeredAuthorizeUrl } from "../helpers";
import { createSignInDouble, type SignInDoubleOptions } from "../server";
import type { DoubleAnswer, DoubleProfile, DoubleService } from "../types";

export const PROFILE: DoubleProfile = {
  id: "1234567890",
  email: "person@example.com",
  firstName: "Анна",
  lastName: "Петрова",
};

export const APPROVE: DoubleAnswer = { outcome: "approve", profile: PROFILE };

export const startDouble = async (
  options: SignInDoubleOptions = {}
): Promise<{ origin: string; close: () => Promise<void> }> => {
  const double = createSignInDouble({ env: {}, ...options });
  const origin = await double.listen(0);

  return { origin, close: double.close };
};

export type Flow = {
  service: DoubleService;
  verifier: string;
  state: string;
  redirectUri: string;
  authorizeUrl: string;
};

/** The authorize address as the app builds it, with `changes` for a bad one. */
export const createFlow = (
  origin: string,
  service: DoubleService,
  changes: Record<string, string> = {}
): Flow => {
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const redirectUri = `http://localhost:3000/api/sign-in/${service}/callback`;
  const query = new URLSearchParams({
    response_type: "code",
    client_id:
      service === "vk"
        ? DOUBLE_CREDENTIALS.vkClientId
        : DOUBLE_CREDENTIALS.yandexClientId,
    redirect_uri: redirectUri,
    scope:
      service === "vk" ? "vkid.personal_info email" : "login:email login:info",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: service === "vk" ? "s256" : "S256",
    ...changes,
  });

  return {
    service,
    verifier,
    state,
    redirectUri,
    authorizeUrl: `${origin}/${service}/authorize?${query}`,
  };
};

export const authorize = async (
  flow: Flow,
  answer: DoubleAnswer = APPROVE
): Promise<URL> => {
  const response = await fetch(
    answeredAuthorizeUrl(flow.authorizeUrl, answer),
    { redirect: "manual" }
  );

  return new URL(response.headers.get("location") ?? "about:blank");
};

export const postForm = async (
  url: string,
  form: Record<string, string>,
  signal?: AbortSignal
): Promise<{ status: number; body: Record<string, unknown> }> => {
  const response = await fetch(url, {
    method: "POST",
    body: new URLSearchParams(form),
    signal,
  });

  return { status: response.status, body: await response.json() };
};

export const yandexTokenForm = (
  flow: Flow,
  back: URL
): Record<string, string> => ({
  grant_type: "authorization_code",
  code: back.searchParams.get("code") ?? "",
  client_id: DOUBLE_CREDENTIALS.yandexClientId,
  client_secret: DOUBLE_CREDENTIALS.yandexClientSecret,
  code_verifier: flow.verifier,
});

export const vkTokenForm = (flow: Flow, back: URL): Record<string, string> => ({
  grant_type: "authorization_code",
  code: back.searchParams.get("code") ?? "",
  client_id: DOUBLE_CREDENTIALS.vkClientId,
  code_verifier: flow.verifier,
  device_id: back.searchParams.get("device_id") ?? "",
  redirect_uri: flow.redirectUri,
  state: flow.state,
});
