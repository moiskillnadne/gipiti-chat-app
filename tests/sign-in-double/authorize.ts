import { randomInt } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { ANSWER_COOKIE, answerFromCookie, answerFromParams } from "./answer";
import { authorizePage, refusalPage } from "./authorize-page";
import { CODE_TTL_MS, type GrantStore, randomValue } from "./grants";
import { sendHtml, sendRedirect } from "./http";
import type { DoubleAnswer, DoubleService } from "./types";

/** The services' own spelling of the method: VK writes it in lower case. */
const CHALLENGE_METHODS: Record<DoubleService, string> = {
  yandex: "S256",
  vk: "s256",
};

/** The app may run on any local port, but only its callback is "registered". */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const isRegisteredRedirect = (
  service: DoubleService,
  redirectUri: string
): boolean => {
  const url = URL.parse(redirectUri);

  return (
    url !== null &&
    url.protocol === "http:" &&
    url.username === "" &&
    url.password === "" &&
    LOCAL_HOSTS.has(url.hostname) &&
    url.pathname === `/api/sign-in/${service}/callback` &&
    url.search === "" &&
    url.hash === ""
  );
};

/** Why the services would show an error page instead of their consent screen. */
const findRefusal = (
  service: DoubleService,
  clientId: string,
  query: URLSearchParams
): [error: string, description: string] | null => {
  if (query.get("client_id") !== clientId) {
    return ["invalid_client", "unknown client_id"];
  }
  if (!isRegisteredRedirect(service, query.get("redirect_uri") ?? "")) {
    return ["redirect_uri_mismatch", "redirect_uri is not the app's callback"];
  }
  if (query.get("response_type") !== "code") {
    return ["unsupported_response_type", "response_type must be code"];
  }
  if (!(query.get("state") && query.get("scope"))) {
    return ["invalid_request", "state and scope are required"];
  }
  if (
    !query.get("code_challenge") ||
    query.get("code_challenge_method") !== CHALLENGE_METHODS[service]
  ) {
    return [
      "invalid_request",
      `code_challenge with code_challenge_method=${CHALLENGE_METHODS[service]} is required`,
    ];
  }

  return null;
};

const returnAddress = (
  service: DoubleService,
  grants: GrantStore,
  query: URLSearchParams,
  answer: DoubleAnswer
): string => {
  const redirectUri = query.get("redirect_uri") ?? "";
  const state = query.get("state") ?? "";
  const url = new URL(redirectUri);
  url.searchParams.set("state", state);

  if (answer.outcome === "cancel") {
    url.searchParams.set("error", "access_denied");
    url.searchParams.set("error_description", "The person refused");

    return url.toString();
  }

  const deviceId = service === "vk" ? randomValue() : "";
  url.searchParams.set(
    "code",
    grants.issueCode({
      service,
      redirectUri,
      codeChallenge: query.get("code_challenge") ?? "",
      state,
      scope: query.get("scope") ?? "",
      deviceId,
      answer,
    })
  );
  if (service === "vk") {
    url.searchParams.set("device_id", deviceId);
    url.searchParams.set("type", "code_v2");
    url.searchParams.set("expires_in", String(CODE_TTL_MS / 1000));
    url.searchParams.set("ext_id", randomValue());
  }

  return url.toString();
};

export const handleAuthorize = ({
  service,
  clientId,
  grants,
  query,
  request,
  response,
}: {
  service: DoubleService;
  clientId: string;
  grants: GrantStore;
  query: URLSearchParams;
  request: IncomingMessage;
  response: ServerResponse;
}): void => {
  const refusal = findRefusal(service, clientId, query);
  if (refusal) {
    sendHtml(response, 400, refusalPage(...refusal));

    return;
  }

  const fromQuery = answerFromParams(query);
  const fromCookie = fromQuery ? null : answerFromCookie(request);
  const answer = fromQuery ?? fromCookie;
  if (!answer) {
    const suggestedId = String(randomInt(1_000_000_000, 10_000_000_000));
    sendHtml(response, 200, authorizePage(service, query, suggestedId));

    return;
  }

  sendRedirect(
    response,
    returnAddress(service, grants, query, answer),
    // A cookie answers once: the next visit shows the page again.
    fromCookie ? { "Set-Cookie": `${ANSWER_COOKIE}=; Path=/; Max-Age=0` } : {}
  );
};
