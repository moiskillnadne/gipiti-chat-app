/**
 * VK ID as its web SDK talks to it (VKCOM/vkid-web-sdk, `src/auth/auth.ts`):
 * the parameters of a call may sit in the query, only the secret part must be in
 * the body, so both are read. An error is told apart by the `error` key of the
 * body; the HTTP status of the real one is not known, the double answers 200.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

import type { DoubleContext } from "./context";
import {
  type CodeGrant,
  isVerifierOfChallenge,
  randomValue,
  TOKEN_TTL_SECONDS,
} from "./grants";
import { readForm, sendJson } from "./http";

const EMAIL_SCOPE = "email";
const NUMERIC_ID = /^\d{1,15}$/;

const sendError = (
  response: ServerResponse,
  error: string,
  description: string,
  status = 200
): void => {
  sendJson(response, status, { error, error_description: description });
};

/** What the SDK sends in the body only: never read from an address. */
const BODY_ONLY = ["code", "access_token"];

/** The query and the body together; the body wins. */
const readParams = async (
  request: IncomingMessage,
  query: URLSearchParams
): Promise<URLSearchParams | null> => {
  const form = await readForm(request);
  const shared = [...query].filter(([name]) => !BODY_ONLY.includes(name));

  return form && new URLSearchParams(Object.fromEntries([...shared, ...form]));
};

const findMismatch = (
  params: URLSearchParams,
  grant: CodeGrant
): string | null => {
  if (params.get("redirect_uri") !== grant.redirectUri) {
    return "another redirect_uri";
  }
  if (params.get("device_id") !== grant.deviceId) {
    return "wrong device_id";
  }
  if (params.get("state") !== grant.state) {
    return "wrong state";
  }

  return isVerifierOfChallenge(
    params.get("code_verifier") ?? "",
    grant.codeChallenge
  )
    ? null
    : "wrong code_verifier";
};

export const handleVkToken = async (
  { credentials, grants, delay }: DoubleContext,
  request: IncomingMessage,
  response: ServerResponse,
  query: URLSearchParams
): Promise<void> => {
  const params = await readParams(request, query);
  if (!params) {
    sendError(response, "invalid_request", "a form body is required");

    return;
  }
  if (params.get("client_id") !== credentials.vkClientId) {
    sendError(response, "invalid_client", "wrong client_id");

    return;
  }
  if (params.get("grant_type") !== "authorization_code") {
    sendError(response, "unsupported_grant_type", "wrong grant_type");

    return;
  }

  const grant = grants.takeCode("vk", params.get("code") ?? "");
  if (!grant) {
    sendError(response, "invalid_grant", "unknown, used or expired code");

    return;
  }
  const mismatch = findMismatch(params, grant);
  if (mismatch) {
    sendError(response, "invalid_grant", mismatch);

    return;
  }
  if (grant.answer.outcome === "down") {
    sendError(response, "server_error", "the service is down", 500);

    return;
  }
  if (grant.answer.outcome === "slow") {
    await delay(response);
  }

  const { profile } = grant.answer;
  sendJson(response, 200, {
    access_token: grants.issueToken({
      service: "vk",
      scope: grant.scope,
      profile,
      isProfileDown: grant.answer.outcome === "profile-down",
    }),
    refresh_token: randomValue(),
    id_token: randomValue(),
    token_type: "Bearer",
    expires_in: TOKEN_TTL_SECONDS,
    // A number here and a string in `user_info`, as the SDK types them.
    user_id: NUMERIC_ID.test(profile.id) ? Number(profile.id) : profile.id,
    state: grant.state,
    scope: grant.scope,
  });
};

export const handleVkUserInfo = async (
  { credentials, grants }: DoubleContext,
  request: IncomingMessage,
  response: ServerResponse,
  query: URLSearchParams
): Promise<void> => {
  const params = await readParams(request, query);
  if (params?.get("client_id") !== credentials.vkClientId) {
    sendError(response, "invalid_client", "wrong client_id");

    return;
  }
  const grant = grants.readToken("vk", params.get("access_token") ?? "");
  if (!grant) {
    sendError(response, "invalid_token", "unknown or expired token");

    return;
  }

  if (grant.isProfileDown) {
    sendError(response, "server_error", "the profile is not answering", 500);

    return;
  }

  const { id, email, firstName = "", lastName = "" } = grant.profile;
  const hasEmail = grant.scope.split(" ").includes(EMAIL_SCOPE) && email;

  sendJson(response, 200, {
    user: {
      user_id: id,
      first_name: firstName,
      last_name: lastName,
      avatar: "",
      ...(hasEmail ? { email } : {}),
    },
  });
};
