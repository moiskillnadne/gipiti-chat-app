import { z } from "zod/v4";

import {
  type ExternalService,
  formRequest,
  providerUserIdSchema,
  requestService,
  serviceEmailSchema,
  withQuery,
} from "@/server/modules/auth/external/external-service";
import { getServiceAddresses } from "@/server/modules/auth/external/service-addresses";

// Unproven until the live check: the scope names, and that `default_email`
// comes back with them.
const SCOPE = "login:email login:info";

const tokenSchema = z.object({ access_token: z.string().min(1) });

const profileSchema = z.object({
  id: providerUserIdSchema,
  default_email: serviceEmailSchema.optional(),
});

export const yandexService: ExternalService = {
  buildAuthorizationUrl: ({
    clientId,
    redirectUri,
    state,
    codeChallenge,
    isConsentForced,
  }) =>
    withQuery(getServiceAddresses("yandex").authorize, {
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: SCOPE,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      ...(isConsentForced && { force_confirm: "yes" }),
    }),

  fetchProfile: async ({ credentials, code, codeVerifier }) => {
    const addresses = getServiceAddresses("yandex");
    const token = await requestService({
      url: addresses.token,
      init: formRequest({
        grant_type: "authorization_code",
        code,
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret ?? "",
        code_verifier: codeVerifier,
      }),
      step: "token",
      schema: tokenSchema,
    });
    const profile = await requestService({
      url: addresses.profile,
      init: { headers: { authorization: `OAuth ${token.access_token}` } },
      step: "profile",
      schema: profileSchema,
    });

    return {
      providerUserId: profile.id,
      email: profile.default_email ?? null,
    };
  },
};
