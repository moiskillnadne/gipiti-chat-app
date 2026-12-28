import { z } from "zod/v4";
import {
  openSecret,
  sealSecret,
} from "@/server/modules/integrations/sealed-secret";

const oauthCredentialsSchema = z.object({
  // Absent, as in every row sealed before there was a second kind.
  kind: z.undefined().optional(),
  accessToken: z.string(),
  refreshToken: z.string().optional(),
  client: z.object({
    clientId: z.string(),
    clientSecret: z.string().optional(),
  }),
  tokenEndpoint: z.string(),
  revocationEndpoint: z.string().optional(),
});

/** A token the user pasted: nothing renews it or ends it. */
const tokenCredentialsSchema = z.object({
  kind: z.literal("token"),
  accessToken: z.string(),
});

const credentialsSchema = z.union([
  tokenCredentialsSchema,
  oauthCredentialsSchema,
]);

export type OAuthCredentials = z.infer<typeof oauthCredentialsSchema>;

/** What is needed to call a service and to renew or end the access. */
export type IntegrationCredentials = z.infer<typeof credentialsSchema>;

/** Binds the sealed value to its row: it does not open in another one. */
type Owner = { userId: string; provider: string };

const contextOf = ({ userId, provider }: Owner): string =>
  `connection|${userId}|${provider}`;

export const sealCredentials = (
  credentials: IntegrationCredentials,
  owner: Owner
): string => sealSecret(JSON.stringify(credentials), contextOf(owner));

export const openCredentials = (
  sealed: string,
  owner: Owner
): IntegrationCredentials =>
  credentialsSchema.parse(JSON.parse(openSecret(sealed, contextOf(owner))));
