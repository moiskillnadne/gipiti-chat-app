import { z } from "zod/v4";
import type { OAuthFlow } from "@/server/modules/integrations/oauth-client";
import {
  openSecret,
  sealSecret,
} from "@/server/modules/integrations/sealed-secret";

const flowSchema = z.object({
  codeVerifier: z.string(),
  client: z.object({
    clientId: z.string(),
    clientSecret: z.string().optional(),
  }),
  server: z.object({
    issuer: z.string(),
    authorizationEndpoint: z.string(),
    tokenEndpoint: z.string(),
    revocationEndpoint: z.string().optional(),
  }),
});

const contextOf = (stateHash: string): string => `oauth-state|${stateHash}`;

export const sealOAuthFlow = (flow: OAuthFlow, stateHash: string): string =>
  sealSecret(JSON.stringify(flow), contextOf(stateHash));

export const openOAuthFlow = (sealed: string, stateHash: string): OAuthFlow =>
  flowSchema.parse(JSON.parse(openSecret(sealed, contextOf(stateHash))));
