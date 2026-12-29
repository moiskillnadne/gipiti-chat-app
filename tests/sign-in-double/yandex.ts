import type { IncomingMessage, ServerResponse } from "node:http";

import type { DoubleContext } from "./context";
import { isVerifierOfChallenge, TOKEN_TTL_SECONDS } from "./grants";
import { readForm, sendJson } from "./http";

const EMAIL_SCOPE = "login:email";
const AUTHORIZATION_PREFIX = "OAuth ";

const sendError = (
  response: ServerResponse,
  status: number,
  error: string,
  description: string
): void => {
  sendJson(response, status, { error, error_description: description });
};

export const handleYandexToken = async (
  { credentials, grants, delay }: DoubleContext,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> => {
  const form = await readForm(request);
  if (!form) {
    sendError(response, 400, "invalid_request", "a form body is required");

    return;
  }
  if (
    form.get("client_id") !== credentials.yandexClientId ||
    form.get("client_secret") !== credentials.yandexClientSecret
  ) {
    sendError(response, 400, "invalid_client", "wrong client id or secret");

    return;
  }
  if (form.get("grant_type") !== "authorization_code") {
    sendError(response, 400, "unsupported_grant_type", "wrong grant_type");

    return;
  }

  const grant = grants.takeCode("yandex", form.get("code") ?? "");
  if (!grant) {
    sendError(response, 400, "invalid_grant", "unknown, used or expired code");

    return;
  }
  const redirectUri = form.get("redirect_uri");
  if (redirectUri !== null && redirectUri !== grant.redirectUri) {
    sendError(response, 400, "invalid_grant", "another redirect_uri");

    return;
  }
  if (
    !isVerifierOfChallenge(form.get("code_verifier") ?? "", grant.codeChallenge)
  ) {
    sendError(response, 400, "invalid_grant", "wrong code_verifier");

    return;
  }
  if (grant.answer.outcome === "down") {
    sendError(response, 500, "server_error", "the service is down");

    return;
  }
  if (grant.answer.outcome === "slow") {
    await delay(response);
  }

  sendJson(response, 200, {
    access_token: grants.issueToken({
      service: "yandex",
      scope: grant.scope,
      profile: grant.answer.profile,
      isProfileDown: grant.answer.outcome === "profile-down",
    }),
    token_type: "bearer",
    expires_in: TOKEN_TTL_SECONDS,
  });
};

export const handleYandexInfo = (
  { credentials, grants }: DoubleContext,
  request: IncomingMessage,
  response: ServerResponse
): void => {
  const authorization = request.headers.authorization ?? "";
  const grant = authorization.startsWith(AUTHORIZATION_PREFIX)
    ? grants.readToken(
        "yandex",
        authorization.slice(AUTHORIZATION_PREFIX.length)
      )
    : undefined;
  if (!grant) {
    sendError(response, 401, "invalid_token", "unknown or expired token");

    return;
  }

  if (grant.isProfileDown) {
    sendError(response, 500, "server_error", "the profile is not answering");

    return;
  }

  const { id, email, firstName = "", lastName = "" } = grant.profile;
  const hasEmail = grant.scope.split(" ").includes(EMAIL_SCOPE) && email;
  const login = email?.split("@")[0] ?? `user-${id}`;

  sendJson(response, 200, {
    id,
    login,
    client_id: credentials.yandexClientId,
    psuid: `psuid-${id}`,
    first_name: firstName,
    last_name: lastName,
    display_name: firstName || login,
    real_name: `${firstName} ${lastName}`.trim(),
    ...(hasEmail ? { default_email: email, emails: [email] } : {}),
  });
};
