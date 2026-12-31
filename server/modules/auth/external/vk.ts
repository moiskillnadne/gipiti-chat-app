import { z } from "zod/v4";

import {
  type ExternalService,
  ExternalServiceError,
  formRequest,
  providerUserIdSchema,
  requestService,
  serviceEmailSchema,
  withQuery,
} from "@/server/modules/auth/external/external-service";
import { getServiceAddresses } from "@/server/modules/auth/external/service-addresses";

// Checked against `VKCOM/vkid-web-sdk` (src/auth/auth.ts, src/utils/url/url.ts,
// src/constants.ts): the host `id.vk.ru`, the paths, `s256`, `device_id`, the
// echoed `state`. The SDK puts the exchange's parameters in the query and only
// the code or token in the body; we put all of them in the body, so that the
// verifier is in no address. Unproven until the live check: that VK takes them
// there, the scope names, and that the email comes back.
const SCOPE = "vkid.personal_info email";

const tokenSchema = z.object({
  access_token: z.string().min(1),
  state: z.string(),
});

const userInfoSchema = z.object({
  user: z.object({
    user_id: providerUserIdSchema,
    email: serviceEmailSchema.optional(),
  }),
});

export const vkService: ExternalService = {
  buildAuthorizationUrl: ({
    clientId,
    redirectUri,
    state,
    codeChallenge,
    isConsentForced,
  }) =>
    withQuery(getServiceAddresses("vk").authorize, {
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: SCOPE,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "s256",
      // VK ID's `prompt`: the permission form is shown also to a person who
      // agreed before.
      ...(isConsentForced && { prompt: "consent" }),
    }),

  fetchProfile: async ({
    credentials,
    redirectUri,
    code,
    codeVerifier,
    state,
    deviceId,
  }) => {
    if (!deviceId) {
      throw new ExternalServiceError("token", "no device_id came back");
    }
    const addresses = getServiceAddresses("vk");
    const token = await requestService({
      url: addresses.token,
      init: formRequest({
        grant_type: "authorization_code",
        code,
        client_id: credentials.clientId,
        code_verifier: codeVerifier,
        device_id: deviceId,
        redirect_uri: redirectUri,
        state,
      }),
      step: "token",
      schema: tokenSchema,
    });
    if (token.state !== state) {
      throw new ExternalServiceError("token", "another state came back");
    }
    const { user } = await requestService({
      url: addresses.profile,
      init: formRequest({
        access_token: token.access_token,
        client_id: credentials.clientId,
      }),
      step: "profile",
      schema: userInfoSchema,
    });

    return { providerUserId: user.user_id, email: user.email ?? null };
  },
};
